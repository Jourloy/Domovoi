-- The name a computer has until its app tells the real one.
ALTER TABLE computers ALTER COLUMN name SET DEFAULT 'Computer';
UPDATE computers SET name = 'Computer' WHERE name = 'Компьютер';
UPDATE measurements SET computer_name = 'Computer' WHERE computer_name = 'Компьютер';

UPDATE users SET name = 'Bug intake' WHERE kind = 'intake' AND name = 'Приём багов';

-- Assessments are compared by the names of their criteria.
UPDATE project_assessments SET scores = (
    SELECT jsonb_agg(
        CASE WHEN names.new IS NULL THEN s.score ELSE jsonb_set(s.score, '{name}', to_jsonb(names.new)) END
        ORDER BY s.position
    )
    FROM jsonb_array_elements(scores) WITH ORDINALITY AS s (score, position)
    LEFT JOIN (VALUES
        ('Главный сценарий', 'Main journey'),
        ('Полнота', 'Completeness'),
        ('Внешний вид', 'Appearance'),
        ('Удобство', 'Ease of use'),
        ('Устойчивость', 'Robustness'),
        ('Скорость', 'Speed'),
        ('Техническое состояние', 'Technical state')
    ) AS names (old, new) ON names.old = s.score->>'name'
)
WHERE jsonb_typeof(scores) = 'array' AND jsonb_array_length(scores) > 0;
