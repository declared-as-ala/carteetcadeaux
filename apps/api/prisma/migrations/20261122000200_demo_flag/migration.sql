-- Marque les commerces de demonstration (separables des donnees reelles).
ALTER TABLE merchants ADD COLUMN is_demo BOOLEAN NOT NULL DEFAULT false;
