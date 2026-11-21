# Claude Code — ART VISION Fidélité QR

Read `MASTER_PROMPT_CLAUDE.md` first. Read all content of both original PDFs under `docs/source/`. The PDFs are the source of truth, `docs/PLAN_TECHNIQUE_ART_VISION_FIDELITE.md` is an architecture recommendation.

Implement a secure, production-oriented French-first multi-tenant QR loyalty platform; do not stop after a proposal. Proceed in testable slices and keep `docs/PROGRESS.md` updated. Never claim a feature is complete without tests or proof. Preserve the original source PDFs. Never commit credentials or deploy to production without owner authorization.

Skills: read the exact SKILL.md files of the three supplied/installed skills. Let the first lead visual direction, use other skills for non-conflicting design system and audit tasks. PDF requirements, security, multi-tenant isolation, and accessibility always take precedence. Record real skill names and paths in `docs/SKILLS_USAGE.md`.

Mandatory acceptance: T01–T16 as defined in the specification, incl. replay-safe idempotency, database transaction and row lock, reward exactly-once use, strict correction, OTP rate limits, revoked staff sessions, isolated tenant data and exports, actual iOS/Android pilot checklist.
