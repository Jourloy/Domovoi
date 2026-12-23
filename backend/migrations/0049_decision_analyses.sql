ALTER TABLE idea_analyses
    DROP CONSTRAINT idea_analyses_stage_check,
    ADD CHECK (stage IN ('naming','market','strategy','landscape','preferences','opportunities',
                         'context','comparison','conclusion','done','failed'));
