-- The same assets in another look: a variant of a set, and each model of it, remember what they are made from.
-- Without the original a variant goes on as an ordinary set.
ALTER TABLE models ADD COLUMN variant_of uuid REFERENCES models ON DELETE SET NULL;
CREATE INDEX models_variant_of ON models (variant_of) WHERE variant_of IS NOT NULL;
