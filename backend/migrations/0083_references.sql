-- References on their own: an agent draws them, a person accepts them, and that can be all. A person may also turn the
-- accepted ones into an ordinary issue, a model, a set or an animation.
ALTER TABLE models ADD COLUMN is_reference boolean NOT NULL DEFAULT false
    CHECK (NOT (is_reference AND (is_set OR is_animation)));
ALTER TABLE models DROP CONSTRAINT models_stage_check;
ALTER TABLE models ADD CONSTRAINT models_stage_check CHECK (
    stage IN ('idea', 'saved') OR
    (is_animation AND stage IN ('finding', 'source_review', 'motion_references', 'motion_review',
                                'animating', 'animation_review', 'saving_animation')) OR
    (is_set AND stage IN ('references', 'references_review', 'asset_plan', 'assets')) OR
    (is_reference AND stage IN ('references', 'references_review')) OR
    (NOT is_animation AND NOT is_set AND NOT is_reference
        AND stage IN ('references', 'references_review', 'planning', 'parts', 'modeling', 'model_check',
                      'model_review', 'saving'))
);
