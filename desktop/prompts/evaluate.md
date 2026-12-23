Assess only "{{name}}" for {{project}}, {{id}} "{{title}}".
{{context}}

Your one criterion is "{{name}}". {{check}}

Give an integer from 0 to 10. Use 0 for a missing or entirely broken requirement, 1–3 for a major failure, 4–6 for partial implementation, 7–8 for a useful result with a concrete defect, 9 for a verified result with at most a negligible imperfection and 10 for a complete match. Do not penalize unrequested features. If evidence is limited, identify the limitation and do not award 9 or 10 without verification. If the assigned item cannot be read at all, return {"error":"reason"} instead of inventing a score.

Return one JSON object {"score":7,"reason":"Evidence and specific change if needed"}. Give one or two short sentences, up to 500 characters. Name the observed detail, file, view or reproducible step. No other criteria or overall verdict.
