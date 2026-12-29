-- A role names only its agents: an agent works on the model of its own settings everywhere. What has begun on another model
-- is finished on it.
UPDATE roles SET hands = (SELECT jsonb_agg(x.hand - 'model' ORDER BY x.n)
                          FROM jsonb_array_elements(hands) WITH ORDINALITY AS x(hand, n))
WHERE hands <> '[]';
