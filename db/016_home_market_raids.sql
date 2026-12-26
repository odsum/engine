BEGIN;
ALTER TABLE property_deeds ADD COLUMN IF NOT EXISTS id uuid NOT NULL DEFAULT gen_random_uuid();
CREATE UNIQUE INDEX IF NOT EXISTS property_deeds_id_idx ON property_deeds(id);
ALTER TABLE property_deeds ADD COLUMN IF NOT EXISTS is_home boolean NOT NULL DEFAULT false;
ALTER TABLE property_deeds ADD COLUMN IF NOT EXISTS mortgage_minor bigint NOT NULL DEFAULT 0 CHECK(mortgage_minor>=0);
ALTER TABLE property_deeds ADD COLUMN IF NOT EXISTS raid_ready_at timestamptz;
ALTER TABLE property_deeds ADD COLUMN IF NOT EXISTS alarm_installed boolean NOT NULL DEFAULT false;
ALTER TABLE property_deeds ADD COLUMN IF NOT EXISTS patrol_until timestamptz;
-- Existing owners retain every deed and get one initial home per city.
WITH first_deeds AS (
  SELECT DISTINCT ON (character_id,city_id) id FROM property_deeds p
  WHERE NOT EXISTS(SELECT 1 FROM property_deeds q WHERE q.character_id=p.character_id AND q.city_id=p.city_id AND q.is_home)
  ORDER BY character_id,city_id,acquired_at,id
) UPDATE property_deeds SET is_home=true WHERE id IN (SELECT id FROM first_deeds);
CREATE UNIQUE INDEX IF NOT EXISTS property_one_home_per_city ON property_deeds(character_id,city_id) WHERE is_home;
ALTER TABLE ledger_accounts DROP CONSTRAINT IF EXISTS ledger_accounts_account_kind_check;
ALTER TABLE ledger_accounts ADD CONSTRAINT ledger_accounts_account_kind_check CHECK(account_kind IN ('wallet','bank','business','organization','city_treasury','system','vault'));
ALTER TABLE crime_records DROP CONSTRAINT IF EXISTS crime_records_crime_type_check;
ALTER TABLE crime_records ADD CONSTRAINT crime_records_crime_type_check CHECK(crime_type IN ('fight','assault','robbery','bank_robbery','theft','other','burglary','aggravated_burglary','business_robbery'));
ALTER TABLE crime_records DROP CONSTRAINT IF EXISTS crime_records_outcome_check;
ALTER TABLE crime_records ADD CONSTRAINT crime_records_outcome_check CHECK(outcome IN ('success','partial','failed','interrupted','arrested'));
CREATE TABLE IF NOT EXISTS home_incidents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  deed_id uuid NOT NULL, 
  owner_id uuid NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  attacker_id uuid NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  property_name text NOT NULL,
  sleeping boolean NOT NULL,
  defended boolean NOT NULL,
  alarm boolean NOT NULL DEFAULT false,
  patrol boolean NOT NULL DEFAULT false,
  outcome text NOT NULL CHECK(outcome IN ('success','failed','arrested')),
  lost_minor bigint NOT NULL DEFAULT 0 CHECK(lost_minor>=0),
  occurred_at timestamptz NOT NULL DEFAULT now(),
  crime_id uuid REFERENCES crime_records(id) ON DELETE SET NULL
);
ALTER TABLE home_incidents ADD COLUMN IF NOT EXISTS alarm boolean NOT NULL DEFAULT false;
ALTER TABLE home_incidents ADD COLUMN IF NOT EXISTS patrol boolean NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS home_incidents_owner_idx ON home_incidents(owner_id,occurred_at DESC);
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS raid_ready_at timestamptz;
-- Preserve custom settings, including in the blueprint copied to future worlds.
UPDATE worlds SET config=jsonb_build_object(
 'propertyMarketSwingPercent',12,'propertyDownPaymentPercent',30,'propertyMortgageFeePercent',10,
 'homeRaidCooldownSeconds',1800,'businessRaidCooldownSeconds',900,'homeRaidLossCap',150,
 'homeRaidLossPercent',20,'homeRaidMinLevel',2,'sleepingBurglarySentencePercent',175,
 'businessRaidCashCap',120,'homeAlarmCost',120,'homePatrolCost',100,'homePatrolSeconds',1800,
 'homeAlarmWinPenaltyPercent',12,'homePatrolWinPenaltyPercent',18,'homeAlarmCatchBonusPercent',15,'homePatrolCatchBonusPercent',27
)||config;
UPDATE game_blueprints SET payload=jsonb_set(payload,'{DEFAULTS}',jsonb_build_object(
 'propertyMarketSwingPercent',12,'propertyDownPaymentPercent',30,'propertyMortgageFeePercent',10,
 'homeRaidCooldownSeconds',1800,'businessRaidCooldownSeconds',900,'homeRaidLossCap',150,
 'homeRaidLossPercent',20,'homeRaidMinLevel',2,'sleepingBurglarySentencePercent',175,
 'businessRaidCashCap',120,'homeAlarmCost',120,'homePatrolCost',100,'homePatrolSeconds',1800,
 'homeAlarmWinPenaltyPercent',12,'homePatrolWinPenaltyPercent',18,'homeAlarmCatchBonusPercent',15,'homePatrolCatchBonusPercent',27
)||(payload->'DEFAULTS')) WHERE key='default';
COMMIT;
