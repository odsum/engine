BEGIN;
-- Every money movement must be traceable to a request.
ALTER TABLE financial_transactions ALTER COLUMN request_id SET NOT NULL;

-- NULL tenant / NULL world no longer bypasses uniqueness.
ALTER TABLE platform_identities DROP CONSTRAINT platform_identities_provider_provider_user_id_provider_tena_key;
ALTER TABLE platform_identities ADD UNIQUE NULLS NOT DISTINCT (provider, provider_user_id, provider_tenant_id);
ALTER TABLE items DROP CONSTRAINT items_world_id_item_key_key;
ALTER TABLE items ADD UNIQUE NULLS NOT DISTINCT (world_id, item_key);

-- Balance is enforced at commit, even for code that skips post_ledger_transaction().
CREATE FUNCTION check_transaction_balanced() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (SELECT SUM(amount_minor) FROM transaction_entries WHERE transaction_id = NEW.transaction_id) <> 0 THEN
    RAISE EXCEPTION 'Unbalanced ledger transaction %', NEW.transaction_id;
  END IF;
  IF EXISTS (SELECT 1 FROM transaction_entries e
             JOIN ledger_accounts a ON a.id = e.ledger_account_id
             JOIN financial_transactions t ON t.id = e.transaction_id
             WHERE e.transaction_id = NEW.transaction_id AND a.world_id <> t.world_id) THEN
    RAISE EXCEPTION 'Ledger entry crosses worlds';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER transaction_entries_balanced AFTER INSERT ON transaction_entries
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_transaction_balanced();

-- Ledger history is append-only; corrections are new transactions.
CREATE FUNCTION forbid_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION '% is append-only', TG_TABLE_NAME; END $$;
CREATE TRIGGER transaction_entries_immutable BEFORE UPDATE OR DELETE ON transaction_entries
  FOR EACH ROW EXECUTE FUNCTION forbid_change();

-- Same request ID with different parameters must be rejected, not replayed.
ALTER TABLE idempotency_records ADD COLUMN request_hash text NOT NULL;

-- Spec section 17: event UUID and six visibility classes.
ALTER TABLE game_events ADD COLUMN event_uuid uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE;
ALTER TABLE game_events DROP CONSTRAINT game_events_visibility_check;
ALTER TABLE game_events ALTER COLUMN visibility SET DEFAULT 'character_private';
ALTER TABLE game_events ADD CHECK (visibility IN
  ('public','character_private','organization_private','business_private','police_private','admin_private'));

-- Spec section 10: GENERATED state, a per-acceptance deadline, and a typeable mission code.
ALTER TABLE hustle_missions DROP CONSTRAINT hustle_missions_status_check;
ALTER TABLE hustle_missions ADD CHECK (status IN
  ('generated','available','accepted','in_progress','completed','failed','expired','cancelled'));
ALTER TABLE hustle_missions ADD COLUMN deadline_at timestamptz;
ALTER TABLE hustle_missions ADD COLUMN code bigserial NOT NULL UNIQUE;
COMMIT;
