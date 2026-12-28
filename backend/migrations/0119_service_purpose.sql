-- unlimited: agents spend while the account has credits; the limits are kept for when the owner turns them on again.
-- purpose: what the owner wants made with the service, in their own words.
ALTER TABLE agent_services
    ADD COLUMN unlimited boolean NOT NULL DEFAULT false,
    ADD COLUMN purpose text NOT NULL DEFAULT '';
