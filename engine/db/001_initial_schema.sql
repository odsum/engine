-- Multiplayer City Game Engine — PostgreSQL starter schema
-- Version: 001_initial_schema.sql
-- PostgreSQL 15+
-- This is an initial, runnable foundation. Apply in a fresh database.
-- Currency is integer minor units. UUIDs are internal identifiers.

BEGIN;
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS citext;

CREATE TABLE player_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  global_player_code varchar(24) NOT NULL UNIQUE,
  email citext,
  password_hash text,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','closed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
-- citext is optional; enable it explicitly or change email to text with a unique lower(email) index.

CREATE TABLE registered_clients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_key text NOT NULL UNIQUE,
  display_name text NOT NULL,
  client_type text NOT NULL CHECK (client_type IN ('public','confidential','first_party')),
  enabled boolean NOT NULL DEFAULT true,
  scopes text[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE platform_identities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES player_accounts(id) ON DELETE CASCADE,
  provider text NOT NULL,
  provider_user_id text NOT NULL,
  provider_tenant_id text,
  display_name text,
  verified_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(provider, provider_user_id, provider_tenant_id)
);
CREATE INDEX platform_identities_account_idx ON platform_identities(account_id);

CREATE TABLE client_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES player_accounts(id) ON DELETE CASCADE,
  client_id uuid REFERENCES registered_clients(id),
  refresh_token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz
);
CREATE INDEX client_sessions_account_idx ON client_sessions(account_id);

CREATE TABLE account_link_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES player_accounts(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  intended_provider text,
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE account_security_events (
  id bigserial PRIMARY KEY,
  account_id uuid REFERENCES player_accounts(id) ON DELETE SET NULL,
  event_type text NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE worlds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  name text NOT NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','maintenance','archived')),
  config jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE cities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  world_id uuid NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
  slug text NOT NULL,
  name text NOT NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','paused','archived')),
  config jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(world_id, slug),
  UNIQUE(id, world_id)
);

CREATE TABLE districts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  world_id uuid NOT NULL,
  city_id uuid NOT NULL,
  slug text NOT NULL,
  name text NOT NULL,
  security_rating integer NOT NULL DEFAULT 50 CHECK (security_rating BETWEEN 0 AND 100),
  economic_rating integer NOT NULL DEFAULT 50 CHECK (economic_rating BETWEEN 0 AND 100),
  config jsonb NOT NULL DEFAULT '{}',
  FOREIGN KEY(city_id, world_id) REFERENCES cities(id, world_id) ON DELETE CASCADE,
  UNIQUE(city_id, slug),
  UNIQUE(id, world_id, city_id)
);

CREATE TABLE characters (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES player_accounts(id) ON DELETE CASCADE,
  world_id uuid NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
  city_id uuid,
  district_id uuid,
  name text NOT NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','jailed','inactive','deleted')),
  level integer NOT NULL DEFAULT 1 CHECK (level >= 1),
  experience bigint NOT NULL DEFAULT 0 CHECK (experience >= 0),
  reputation integer NOT NULL DEFAULT 0,
  health integer NOT NULL DEFAULT 100 CHECK (health >= 0),
  max_health integer NOT NULL DEFAULT 100 CHECK (max_health > 0),
  stamina integer NOT NULL DEFAULT 100 CHECK (stamina >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(city_id, world_id) REFERENCES cities(id, world_id),
  FOREIGN KEY(district_id, world_id, city_id) REFERENCES districts(id, world_id, city_id),
  UNIQUE(account_id, world_id),
  UNIQUE(id, world_id, city_id)
);
CREATE INDEX characters_city_idx ON characters(world_id, city_id, status);

CREATE TABLE character_stats (
  character_id uuid PRIMARY KEY REFERENCES characters(id) ON DELETE CASCADE,
  strength integer NOT NULL DEFAULT 10 CHECK (strength BETWEEN 0 AND 1000),
  agility integer NOT NULL DEFAULT 10 CHECK (agility BETWEEN 0 AND 1000),
  intelligence integer NOT NULL DEFAULT 10 CHECK (intelligence BETWEEN 0 AND 1000),
  charisma integer NOT NULL DEFAULT 10 CHECK (charisma BETWEEN 0 AND 1000),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE character_progression (
  character_id uuid PRIMARY KEY REFERENCES characters(id) ON DELETE CASCADE,
  skill_points integer NOT NULL DEFAULT 0 CHECK (skill_points >= 0),
  achievements_count integer NOT NULL DEFAULT 0 CHECK (achievements_count >= 0),
  metadata jsonb NOT NULL DEFAULT '{}'
);

CREATE TABLE character_locations (
  character_id uuid PRIMARY KEY REFERENCES characters(id) ON DELETE CASCADE,
  world_id uuid NOT NULL,
  city_id uuid NOT NULL,
  district_id uuid,
  moved_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(character_id, world_id, city_id) REFERENCES characters(id, world_id, city_id) ON DELETE CASCADE,
  FOREIGN KEY(district_id, world_id, city_id) REFERENCES districts(id, world_id, city_id)
);

CREATE TABLE cooldowns (
  id bigserial PRIMARY KEY,
  character_id uuid NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  action_key text NOT NULL,
  available_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(character_id, action_key)
);

CREATE TABLE idempotency_records (
  id bigserial PRIMARY KEY,
  account_id uuid NOT NULL REFERENCES player_accounts(id) ON DELETE CASCADE,
  request_id uuid NOT NULL,
  action text NOT NULL,
  status text NOT NULL DEFAULT 'processing' CHECK (status IN ('processing','completed','failed')),
  response jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  UNIQUE(account_id, request_id)
);

-- Ledger accounts are explicitly owned by one entity. Exactly one owner column is populated.
CREATE TABLE ledger_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  world_id uuid NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
  character_id uuid REFERENCES characters(id) ON DELETE CASCADE,
  business_id uuid,
  organization_id uuid,
  city_id uuid REFERENCES cities(id) ON DELETE CASCADE,
  account_code text NOT NULL,
  account_kind text NOT NULL CHECK (account_kind IN ('wallet','bank','business','organization','city_treasury','system')),
  allow_negative boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (num_nonnulls(character_id,business_id,organization_id,city_id) <= 1),
  UNIQUE(world_id, account_code),
  UNIQUE(id, world_id)
);

CREATE TABLE financial_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  world_id uuid NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
  request_id uuid,
  transaction_type text NOT NULL,
  description text,
  metadata jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(world_id, request_id)
);

CREATE TABLE transaction_entries (
  id bigserial PRIMARY KEY,
  transaction_id uuid NOT NULL REFERENCES financial_transactions(id) ON DELETE RESTRICT,
  ledger_account_id uuid NOT NULL REFERENCES ledger_accounts(id) ON DELETE RESTRICT,
  amount_minor bigint NOT NULL CHECK (amount_minor <> 0),
  memo text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX transaction_entries_account_idx ON transaction_entries(ledger_account_id, created_at);

-- Item catalogue and character inventory.
CREATE TABLE items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  world_id uuid REFERENCES worlds(id) ON DELETE CASCADE,
  item_key text NOT NULL,
  name text NOT NULL,
  category text NOT NULL,
  description text,
  stackable boolean NOT NULL DEFAULT true,
  base_value_minor bigint NOT NULL DEFAULT 0 CHECK (base_value_minor >= 0),
  max_stack integer NOT NULL DEFAULT 999 CHECK (max_stack > 0),
  metadata jsonb NOT NULL DEFAULT '{}',
  UNIQUE(world_id, item_key)
);

CREATE TABLE inventory_stacks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  character_id uuid NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  item_id uuid NOT NULL REFERENCES items(id),
  quantity integer NOT NULL CHECK (quantity > 0),
  condition_percent integer NOT NULL DEFAULT 100 CHECK (condition_percent BETWEEN 0 AND 100),
  metadata jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(character_id, item_id)
);

CREATE TABLE item_transfers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  item_id uuid NOT NULL REFERENCES items(id),
  from_character_id uuid REFERENCES characters(id),
  to_character_id uuid REFERENCES characters(id),
  quantity integer NOT NULL CHECK (quantity > 0),
  reason text NOT NULL,
  request_id uuid NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (from_character_id IS DISTINCT FROM to_character_id)
);

-- Jobs and employment.
CREATE TABLE job_definitions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  world_id uuid NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
  job_key text NOT NULL,
  title text NOT NULL,
  career_type text NOT NULL CHECK (career_type IN ('salaried','hourly','shift','contract','appointment','self_employed','dealer','police','teacher','sex_worker','other')),
  base_pay_minor bigint NOT NULL DEFAULT 0 CHECK (base_pay_minor >= 0),
  pay_period text NOT NULL DEFAULT 'shift' CHECK (pay_period IN ('shift','hour','day','week','contract')),
  min_level integer NOT NULL DEFAULT 1 CHECK (min_level >= 1),
  active boolean NOT NULL DEFAULT true,
  config jsonb NOT NULL DEFAULT '{}',
  UNIQUE(world_id, job_key)
);

CREATE TABLE employment_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  character_id uuid NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  job_id uuid NOT NULL REFERENCES job_definitions(id),
  employer_business_id uuid,
  rank_key text NOT NULL DEFAULT 'entry',
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('applied','active','suspended','ended')),
  started_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz,
  config jsonb NOT NULL DEFAULT '{}',
  CHECK (ended_at IS NULL OR ended_at >= started_at)
);
CREATE UNIQUE INDEX employment_one_active_primary_idx ON employment_records(character_id) WHERE status='active';

CREATE TABLE job_applications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  character_id uuid NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  job_id uuid NOT NULL REFERENCES job_definitions(id),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','rejected','withdrawn')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(character_id, job_id, status)
);

CREATE TABLE employee_shifts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employment_id uuid NOT NULL REFERENCES employment_records(id) ON DELETE CASCADE,
  started_at timestamptz NOT NULL,
  ended_at timestamptz,
  performance_score integer CHECK (performance_score BETWEEN 0 AND 100),
  gross_pay_minor bigint CHECK (gross_pay_minor >= 0),
  payroll_transaction_id uuid REFERENCES financial_transactions(id),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','completed','cancelled','paid')),
  CHECK (ended_at IS NULL OR ended_at >= started_at)
);

CREATE TABLE payroll_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employment_id uuid NOT NULL REFERENCES employment_records(id),
  period_start timestamptz NOT NULL,
  period_end timestamptz NOT NULL,
  amount_minor bigint NOT NULL CHECK (amount_minor >= 0),
  transaction_id uuid REFERENCES financial_transactions(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (period_end > period_start),
  UNIQUE(employment_id, period_start, period_end)
);

-- Businesses.
CREATE TABLE businesses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  world_id uuid NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
  city_id uuid NOT NULL,
  district_id uuid,
  owner_character_id uuid REFERENCES characters(id),
  business_key text NOT NULL,
  name text NOT NULL,
  business_type text NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed','suspended')),
  reputation integer NOT NULL DEFAULT 0,
  config jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(world_id, city_id, business_key),
  UNIQUE(id, world_id, city_id),
  FOREIGN KEY(city_id, world_id) REFERENCES cities(id, world_id) ON DELETE CASCADE,
  FOREIGN KEY(district_id, world_id, city_id) REFERENCES districts(id, world_id, city_id)
);
ALTER TABLE employment_records ADD CONSTRAINT employment_employer_business_fk FOREIGN KEY (employer_business_id) REFERENCES businesses(id);
ALTER TABLE ledger_accounts ADD CONSTRAINT ledger_business_fk FOREIGN KEY (business_id) REFERENCES businesses(id) ON DELETE CASCADE;

CREATE TABLE business_employees (
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  character_id uuid NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  employment_id uuid REFERENCES employment_records(id),
  role text NOT NULL DEFAULT 'employee',
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','ended')),
  PRIMARY KEY(business_id, character_id)
);

CREATE TABLE business_inventory (
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  item_id uuid NOT NULL REFERENCES items(id),
  quantity integer NOT NULL DEFAULT 0 CHECK (quantity >= 0),
  unit_price_minor bigint NOT NULL DEFAULT 0 CHECK (unit_price_minor >= 0),
  PRIMARY KEY(business_id, item_id)
);

CREATE TABLE business_financial_records (
  id bigserial PRIMARY KEY,
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  transaction_id uuid REFERENCES financial_transactions(id),
  record_type text NOT NULL,
  amount_minor bigint NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Organizations / crews / gangs.
CREATE TABLE organizations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  world_id uuid NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
  city_id uuid REFERENCES cities(id) ON DELETE CASCADE,
  name text NOT NULL,
  organization_type text NOT NULL CHECK (organization_type IN ('crew','gang','business_group','political_party','union','other')),
  founder_character_id uuid REFERENCES characters(id),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','disbanded','suspended')),
  reputation integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(world_id, name)
);
ALTER TABLE ledger_accounts ADD CONSTRAINT ledger_organization_fk FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE;

CREATE TABLE organization_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  role_key text NOT NULL,
  permissions text[] NOT NULL DEFAULT '{}',
  UNIQUE(organization_id, role_key)
);

CREATE TABLE organization_members (
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  character_id uuid NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  role_id uuid REFERENCES organization_roles(id),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('invited','active','left','removed')),
  joined_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(organization_id, character_id)
);

-- Crime and police. Wanted heat and case suspicion are separate.
CREATE TABLE wanted_status (
  character_id uuid PRIMARY KEY REFERENCES characters(id) ON DELETE CASCADE,
  heat_score integer NOT NULL DEFAULT 0 CHECK (heat_score BETWEEN 0 AND 100),
  wanted_stars smallint NOT NULL DEFAULT 0 CHECK (wanted_stars BETWEEN 0 AND 5),
  last_decay_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE crime_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  world_id uuid NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
  city_id uuid NOT NULL REFERENCES cities(id) ON DELETE CASCADE,
  district_id uuid REFERENCES districts(id),
  primary_character_id uuid REFERENCES characters(id),
  crime_type text NOT NULL CHECK (crime_type IN ('fight','assault','robbery','bank_robbery','theft','other')),
  outcome text NOT NULL CHECK (outcome IN ('success','partial','failed','interrupted')),
  heat_added integer NOT NULL DEFAULT 0 CHECK (heat_added >= 0),
  metadata jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE police_departments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  world_id uuid NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
  city_id uuid NOT NULL REFERENCES cities(id) ON DELETE CASCADE,
  name text NOT NULL,
  config jsonb NOT NULL DEFAULT '{}',
  UNIQUE(city_id, name)
);

CREATE TABLE police_officers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  department_id uuid NOT NULL REFERENCES police_departments(id) ON DELETE CASCADE,
  character_id uuid NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  rank_key text NOT NULL DEFAULT 'recruit',
  permissions text[] NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','dismissed')),
  UNIQUE(department_id, character_id)
);

CREATE TABLE police_cases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  world_id uuid NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
  city_id uuid NOT NULL REFERENCES cities(id) ON DELETE CASCADE,
  department_id uuid REFERENCES police_departments(id),
  crime_record_id uuid REFERENCES crime_records(id),
  case_type text NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','active','review','closed','unfounded')),
  opened_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz,
  metadata jsonb NOT NULL DEFAULT '{}'
);

CREATE TABLE police_case_suspects (
  case_id uuid NOT NULL REFERENCES police_cases(id) ON DELETE CASCADE,
  character_id uuid NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  suspicion_score integer NOT NULL DEFAULT 0 CHECK (suspicion_score BETWEEN 0 AND 100),
  status text NOT NULL DEFAULT 'unknown' CHECK (status IN ('unknown','person_of_interest','active_suspect','prime_suspect','cleared')),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(case_id, character_id)
);

CREATE TABLE police_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id uuid NOT NULL REFERENCES police_cases(id) ON DELETE CASCADE,
  submitted_by uuid REFERENCES characters(id),
  report_type text NOT NULL,
  visibility text NOT NULL DEFAULT 'private' CHECK (visibility IN ('private','restricted','public_summary')),
  content jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE arrests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id uuid REFERENCES police_cases(id),
  character_id uuid NOT NULL REFERENCES characters(id),
  officer_id uuid REFERENCES police_officers(id),
  reason_code text NOT NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','dismissed','released')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE jail_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  arrest_id uuid REFERENCES arrests(id),
  character_id uuid NOT NULL REFERENCES characters(id),
  sentence_seconds integer NOT NULL CHECK (sentence_seconds >= 0),
  started_at timestamptz NOT NULL DEFAULT now(),
  release_at timestamptz NOT NULL,
  released_at timestamptz,
  status text NOT NULL DEFAULT 'incarcerated' CHECK (status IN ('incarcerated','released','appealed')),
  CHECK (release_at >= started_at)
);

-- Bank robbery: abstract game activity only.
CREATE TABLE bank_locations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  world_id uuid NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
  city_id uuid NOT NULL REFERENCES cities(id) ON DELETE CASCADE,
  business_id uuid REFERENCES businesses(id),
  name text NOT NULL,
  difficulty integer NOT NULL DEFAULT 50 CHECK (difficulty BETWEEN 1 AND 100),
  min_reward_minor bigint NOT NULL DEFAULT 0 CHECK (min_reward_minor >= 0),
  max_reward_minor bigint NOT NULL DEFAULT 0 CHECK (max_reward_minor >= min_reward_minor),
  cooldown_seconds integer NOT NULL DEFAULT 3600 CHECK (cooldown_seconds >= 0),
  max_payout_minor bigint NOT NULL DEFAULT 0 CHECK (max_payout_minor >= 0),
  active boolean NOT NULL DEFAULT true
);

CREATE TABLE bank_robberies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bank_id uuid NOT NULL REFERENCES bank_locations(id),
  world_id uuid NOT NULL REFERENCES worlds(id),
  city_id uuid NOT NULL REFERENCES cities(id),
  leader_character_id uuid NOT NULL REFERENCES characters(id),
  crime_record_id uuid REFERENCES crime_records(id),
  status text NOT NULL CHECK (status IN ('started','success','failed','interrupted')),
  crew_rating numeric(8,2),
  reward_total_minor bigint NOT NULL DEFAULT 0 CHECK (reward_total_minor >= 0),
  request_id uuid NOT NULL UNIQUE,
  started_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  metadata jsonb NOT NULL DEFAULT '{}'
);

CREATE TABLE bank_robbery_participants (
  robbery_id uuid NOT NULL REFERENCES bank_robberies(id) ON DELETE CASCADE,
  character_id uuid NOT NULL REFERENCES characters(id),
  share_percent numeric(5,2) NOT NULL CHECK (share_percent >= 0 AND share_percent <= 100),
  paid_minor bigint NOT NULL DEFAULT 0 CHECK (paid_minor >= 0),
  suspicion_score integer NOT NULL DEFAULT 0 CHECK (suspicion_score BETWEEN 0 AND 100),
  PRIMARY KEY(robbery_id, character_id)
);

-- Hustle side missions.
CREATE TABLE hustle_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  world_id uuid NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
  template_key text NOT NULL,
  title_template text NOT NULL,
  description_template text NOT NULL,
  mission_type text NOT NULL CHECK (mission_type IN ('deliver_item','buy_deliver','supply_business','collection','errand','timed')),
  item_id uuid REFERENCES items(id),
  min_quantity integer NOT NULL DEFAULT 1 CHECK (min_quantity > 0),
  max_quantity integer NOT NULL DEFAULT 1 CHECK (max_quantity >= min_quantity),
  base_reward_minor bigint NOT NULL DEFAULT 0 CHECK (base_reward_minor >= 0),
  xp_reward integer NOT NULL DEFAULT 0 CHECK (xp_reward >= 0),
  reputation_reward integer NOT NULL DEFAULT 0,
  difficulty text NOT NULL DEFAULT 'normal' CHECK (difficulty IN ('easy','normal','hard','elite')),
  recommended_level integer NOT NULL DEFAULT 1 CHECK (recommended_level >= 1),
  time_limit_seconds integer NOT NULL DEFAULT 3600 CHECK (time_limit_seconds > 0),
  active boolean NOT NULL DEFAULT true,
  config jsonb NOT NULL DEFAULT '{}',
  UNIQUE(world_id, template_key)
);

CREATE TABLE hustle_missions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  template_id uuid NOT NULL REFERENCES hustle_templates(id),
  world_id uuid NOT NULL REFERENCES worlds(id),
  city_id uuid NOT NULL REFERENCES cities(id),
  requester_business_id uuid REFERENCES businesses(id),
  target_business_id uuid REFERENCES businesses(id),
  assigned_character_id uuid REFERENCES characters(id),
  item_id uuid REFERENCES items(id),
  required_quantity integer NOT NULL CHECK (required_quantity > 0),
  reward_minor bigint NOT NULL CHECK (reward_minor >= 0),
  xp_reward integer NOT NULL DEFAULT 0 CHECK (xp_reward >= 0),
  reputation_reward integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'available' CHECK (status IN ('available','accepted','in_progress','completed','failed','expired','cancelled')),
  expires_at timestamptz NOT NULL,
  accepted_at timestamptz,
  completed_at timestamptz,
  request_id uuid UNIQUE,
  metadata jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX hustle_available_idx ON hustle_missions(world_id, city_id, status, expires_at);
CREATE INDEX hustle_assigned_idx ON hustle_missions(assigned_character_id, status);

CREATE TABLE hustle_deliveries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  mission_id uuid NOT NULL REFERENCES hustle_missions(id) ON DELETE CASCADE,
  character_id uuid NOT NULL REFERENCES characters(id),
  target_business_id uuid REFERENCES businesses(id),
  item_id uuid NOT NULL REFERENCES items(id),
  quantity integer NOT NULL CHECK (quantity > 0),
  completed_at timestamptz NOT NULL DEFAULT now(),
  request_id uuid NOT NULL UNIQUE
);

-- Domain events, audit trail, durable scheduled jobs.
CREATE TABLE game_events (
  id bigserial PRIMARY KEY,
  world_id uuid NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
  city_id uuid REFERENCES cities(id) ON DELETE CASCADE,
  actor_character_id uuid REFERENCES characters(id),
  event_type text NOT NULL,
  visibility text NOT NULL DEFAULT 'private' CHECK (visibility IN ('private','city_public','world_public','restricted')),
  payload jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX game_events_scope_idx ON game_events(world_id, city_id, id);

CREATE TABLE audit_logs (
  id bigserial PRIMARY KEY,
  account_id uuid REFERENCES player_accounts(id),
  character_id uuid REFERENCES characters(id),
  world_id uuid REFERENCES worlds(id),
  city_id uuid REFERENCES cities(id),
  action text NOT NULL,
  target_type text,
  target_id uuid,
  reason text,
  before_state jsonb,
  after_state jsonb,
  request_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE scheduled_jobs (
  id bigserial PRIMARY KEY,
  job_type text NOT NULL,
  unique_key text NOT NULL UNIQUE,
  payload jsonb NOT NULL DEFAULT '{}',
  run_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','running','completed','failed','cancelled')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  locked_at timestamptz,
  completed_at timestamptz,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX scheduled_jobs_due_idx ON scheduled_jobs(run_at) WHERE status='pending';

-- Helper: derive wanted stars from the bounded heat score.
CREATE OR REPLACE FUNCTION wanted_stars_for_heat(p_heat integer)
RETURNS smallint LANGUAGE sql IMMUTABLE STRICT AS $$
  SELECT CASE
    WHEN p_heat < 10 THEN 0
    WHEN p_heat < 25 THEN 1
    WHEN p_heat < 45 THEN 2
    WHEN p_heat < 65 THEN 3
    WHEN p_heat < 85 THEN 4
    ELSE 5
  END::smallint;
$$;

-- Post a balanced ledger transaction. Entries are JSON array objects:
-- [{"ledger_account_id":"uuid","amount_minor":-100,"memo":"debit"}, ...]
-- Negative amounts are debits; positive amounts are credits. The caller must
-- perform related inventory/domain writes in the same outer transaction.
CREATE OR REPLACE FUNCTION post_ledger_transaction(
  p_world_id uuid,
  p_request_id uuid,
  p_transaction_type text,
  p_description text,
  p_entries jsonb
) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE
  v_tx_id uuid;
  v_total numeric;
  v_entry jsonb;
  v_account_id uuid;
  v_amount bigint;
  v_account_world uuid;
  v_allow_negative boolean;
  v_current_balance numeric;
BEGIN
  IF jsonb_typeof(p_entries) <> 'array' OR jsonb_array_length(p_entries) < 2 THEN
    RAISE EXCEPTION 'A ledger transaction requires at least two entries';
  END IF;

  SELECT COALESCE(SUM((e->>'amount_minor')::numeric),0)
    INTO v_total
    FROM jsonb_array_elements(p_entries) e;
  IF v_total <> 0 THEN
    RAISE EXCEPTION 'Unbalanced ledger transaction: total %', v_total;
  END IF;

  -- Lock all affected ledger accounts in stable UUID order to reduce deadlocks.
  FOR v_account_id IN
    SELECT DISTINCT (e->>'ledger_account_id')::uuid
    FROM jsonb_array_elements(p_entries) e
    ORDER BY 1
  LOOP
    PERFORM 1 FROM ledger_accounts WHERE id=v_account_id AND world_id=p_world_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Ledger account not found in world'; END IF;
  END LOOP;

  FOR v_account_id, v_amount IN
    SELECT (e->>'ledger_account_id')::uuid, SUM((e->>'amount_minor')::bigint)::bigint
    FROM jsonb_array_elements(p_entries) e
    GROUP BY (e->>'ledger_account_id')::uuid
    ORDER BY 1
  LOOP
    SELECT allow_negative INTO v_allow_negative FROM ledger_accounts WHERE id=v_account_id;
    SELECT COALESCE(SUM(te.amount_minor),0) INTO v_current_balance
      FROM transaction_entries te WHERE te.ledger_account_id=v_account_id;
    IF NOT v_allow_negative AND v_current_balance + v_amount < 0 THEN
      RAISE EXCEPTION 'Insufficient funds in ledger account %', v_account_id;
    END IF;
  END LOOP;

  INSERT INTO financial_transactions(world_id, request_id, transaction_type, description)
  VALUES (p_world_id, p_request_id, p_transaction_type, p_description)
  RETURNING id INTO v_tx_id;

  FOR v_entry IN SELECT * FROM jsonb_array_elements(p_entries)
  LOOP
    INSERT INTO transaction_entries(transaction_id, ledger_account_id, amount_minor, memo)
    VALUES (
      v_tx_id,
      (v_entry->>'ledger_account_id')::uuid,
      (v_entry->>'amount_minor')::bigint,
      v_entry->>'memo'
    );
  END LOOP;
  RETURN v_tx_id;
END;
$$;

COMMIT;
