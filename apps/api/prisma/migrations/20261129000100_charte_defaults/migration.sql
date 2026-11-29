-- Couleurs par defaut d un nouveau commerce = charte Carte et Cadeaux (vert sapin / orange vif). Les commerces existants ne changent pas.
ALTER TABLE merchants ALTER COLUMN primary_color SET DEFAULT '#0B5743', ALTER COLUMN accent_color SET DEFAULT '#E45906';
