-- Contraintes metier non exprimables en Prisma : CHECK, triggers d'immutabilite, coherence carte/operation/recompense.

ALTER TABLE loyalty_programs ADD CONSTRAINT chk_threshold_positive CHECK (threshold >= 1 AND rules_version >= 1);
ALTER TABLE loyalty_cards ADD CONSTRAINT chk_stamps_nonneg CHECK (stamp_count >= 0 AND op_seq >= 0);
ALTER TABLE loyalty_operations ADD CONSTRAINT chk_op_balances CHECK (
  stamps_before >= 0 AND stamps_after >= 0 AND rewards_avail_before >= 0 AND rewards_avail_after >= 0 AND seq >= 1);
ALTER TABLE loyalty_operations ADD CONSTRAINT chk_reversal_reason CHECK (
  type <> 'PURCHASE_REVERSAL' OR (reason IS NOT NULL AND length(btrim(reason)) >= 3 AND reverses_operation_id IS NOT NULL));
ALTER TABLE merchants ADD CONSTRAINT chk_slug_format CHECK (slug ~ '^[a-z0-9]([a-z0-9-]{0,62}[a-z0-9])?$');
ALTER TABLE merchants ADD CONSTRAINT chk_colors CHECK (primary_color ~ '^#[0-9A-Fa-f]{6}$' AND accent_color ~ '^#[0-9A-Fa-f]{6}$');

-- Journal immuable : aucune modification ni suppression d'une operation ou d'une trace d'audit.
CREATE FUNCTION av_forbid_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Table % is append-only (% forbidden)', TG_TABLE_NAME, TG_OP USING ERRCODE = 'integrity_constraint_violation';
END $$;
CREATE TRIGGER trg_ops_immutable BEFORE UPDATE OR DELETE ON loyalty_operations FOR EACH ROW EXECUTE FUNCTION av_forbid_mutation();
CREATE TRIGGER trg_audit_immutable BEFORE UPDATE OR DELETE ON audit_logs FOR EACH ROW EXECUTE FUNCTION av_forbid_mutation();
CREATE TRIGGER trg_idem_immutable BEFORE UPDATE OR DELETE ON idempotency_requests FOR EACH ROW EXECUTE FUNCTION av_forbid_mutation();

-- Une recompense ne change jamais de carte/commerce/operation source et n'est jamais supprimee ; les transitions autorisees sont
-- AVAILABLE -> REDEEMED et AVAILABLE -> CANCELLED (une seule fois).
CREATE FUNCTION av_reward_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'rewards cannot be deleted' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF NEW.merchant_id <> OLD.merchant_id OR NEW.card_id <> OLD.card_id OR NEW.source_operation_id <> OLD.source_operation_id THEN
    RAISE EXCEPTION 'reward identity is immutable' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF OLD.status <> 'AVAILABLE' AND NEW.status <> OLD.status THEN
    RAISE EXCEPTION 'reward in final state % cannot change', OLD.status USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_reward_guard BEFORE UPDATE OR DELETE ON rewards FOR EACH ROW EXECUTE FUNCTION av_reward_guard();

-- Coherence : la recompense appartient a la meme carte que son operation source.
CREATE FUNCTION av_reward_card_match() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE op_card uuid;
BEGIN
  SELECT card_id INTO op_card FROM loyalty_operations WHERE id = NEW.source_operation_id;
  IF op_card IS DISTINCT FROM NEW.card_id THEN
    RAISE EXCEPTION 'reward card must match source operation card' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_reward_card_match BEFORE INSERT ON rewards FOR EACH ROW EXECUTE FUNCTION av_reward_card_match();

-- Une carte ne change jamais de proprietaire, de commerce ni de programme.
CREATE FUNCTION av_card_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'cards cannot be deleted' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF NEW.merchant_id <> OLD.merchant_id OR NEW.user_id <> OLD.user_id OR NEW.program_id <> OLD.program_id OR NEW.qr_token <> OLD.qr_token THEN
    RAISE EXCEPTION 'card identity is immutable' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_card_guard BEFORE UPDATE OR DELETE ON loyalty_cards FOR EACH ROW EXECUTE FUNCTION av_card_guard();

-- Regles d'un programme actif : seuil / version non modifiables par un simple UPDATE.
-- Une migration explicite doit poser SET LOCAL av.allow_rules_migration = 'on' (procedure documentee, hors V1 courant).
CREATE FUNCTION av_program_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.activated_at IS NOT NULL
     AND (NEW.threshold <> OLD.threshold OR NEW.rules_version <> OLD.rules_version OR NEW.activated_at IS DISTINCT FROM OLD.activated_at)
     AND coalesce(current_setting('av.allow_rules_migration', true), 'off') <> 'on' THEN
    RAISE EXCEPTION 'rules of an activated program cannot be changed without explicit migration' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_program_guard BEFORE UPDATE ON loyalty_programs FOR EACH ROW EXECUTE FUNCTION av_program_guard();
