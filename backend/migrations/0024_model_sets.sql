-- A set owns the accepted style sheet. Each asset is a full model with its own job and review.
ALTER TABLE models ADD COLUMN is_set boolean NOT NULL DEFAULT false CHECK (NOT (is_set AND is_animation));
ALTER TABLE models DROP CONSTRAINT models_stage_check;
ALTER TABLE models ADD CONSTRAINT models_stage_check CHECK (
    stage IN ('idea', 'saved') OR
    (is_animation AND stage IN ('finding', 'source_review', 'motion_references', 'motion_review',
                                'animating', 'animation_review', 'saving_animation')) OR
    (is_set AND stage IN ('references', 'references_review', 'asset_plan', 'assets')) OR
    (NOT is_animation AND NOT is_set AND stage IN ('references', 'references_review', 'planning', 'parts',
                                                   'modeling', 'model_check', 'model_review', 'saving'))
);
ALTER TABLE models ADD COLUMN asset_count int CHECK (asset_count BETWEEN 1 AND 12);
ALTER TABLE models ADD COLUMN requested_assets text[] NOT NULL DEFAULT '{}';
ALTER TABLE models ADD COLUMN set_id uuid REFERENCES models;
CREATE INDEX models_set_id ON models (set_id) WHERE set_id IS NOT NULL;
