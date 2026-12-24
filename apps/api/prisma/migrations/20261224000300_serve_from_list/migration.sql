-- V6 : un salarie ne credite depuis la liste des clients que s il y est explicitement habilite par le gerant (defaut : non).
ALTER TABLE "merchant_memberships" ADD COLUMN "can_serve_from_list" BOOLEAN NOT NULL DEFAULT false;
