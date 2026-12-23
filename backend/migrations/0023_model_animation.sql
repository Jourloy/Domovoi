-- Animation jobs use the project's existing modeller and artist.
ALTER TABLE models ADD COLUMN is_animation boolean NOT NULL DEFAULT false;
ALTER TABLE models DROP CONSTRAINT models_stage_check;
ALTER TABLE models ADD CONSTRAINT models_stage_check CHECK (
    stage IN ('idea', 'saved') OR
    (is_animation AND stage IN ('finding', 'source_review', 'motion_references', 'motion_review',
                                'animating', 'animation_review', 'saving_animation')) OR
    (NOT is_animation AND stage IN ('references', 'references_review', 'planning', 'parts', 'modeling',
                                    'model_check', 'model_review', 'saving'))
);
ALTER TABLE model_versions DROP CONSTRAINT model_versions_stage_check;
ALTER TABLE model_versions ADD CONSTRAINT model_versions_stage_check
    CHECK (stage IN ('references', 'modeling', 'finding', 'motion_references', 'animating'));
