-- Raw source tables keep every imported row (including import-retry copies).
-- The v_* views apply the dataset's rules: deduplicate identical source IDs.

CREATE TABLE IF NOT EXISTS event (
  event_name text, history_start date, history_end date,
  event_starts_at timestamp, event_ends_at timestamp, timezone text, currency text
);

CREATE TABLE IF NOT EXISTS targets (
  row_id serial PRIMARY KEY,
  effective_at timestamp NOT NULL,
  identified_external_people_goal int, registration_goal int,
  unique_external_visitors_goal int, marketing_budget_inr int,
  target_version text,
  source text NOT NULL DEFAULT 'import'
);

CREATE TABLE IF NOT EXISTS campaigns (
  campaign_id text PRIMARY KEY,
  campaign_name text NOT NULL, channel text, target_audience text, objective text,
  owner_id text, owner_name text,
  created_at timestamp, planned_start_at timestamp, planned_end_at timestamp,
  -- management fields (editable in the app)
  status text NOT NULL DEFAULT 'active',          -- active | paused | stopped
  planned_budget_inr int,                         -- plan allocation for this campaign
  scale_cpr_inr int,                              -- trailing cost per registration at or below: scale
  stop_cpr_inr int,                               -- trailing cost per registration above: stop
  notes text
);

CREATE TABLE IF NOT EXISTS daily_marketing (
  row_id serial PRIMARY KEY,
  activity_id text NOT NULL, campaign_id text, campaign_name text, owner_id text, owner_name text,
  activity_date date NOT NULL,
  impressions int, clicks int, reported_reach int, landing_page_sessions int,
  registration_starts int, marketing_spend_inr int, platform text,
  source text NOT NULL DEFAULT 'import'
);

CREATE TABLE IF NOT EXISTS people (
  row_id serial PRIMARY KEY,
  person_id text NOT NULL, person_name text, person_type text,
  first_seen_at timestamp, first_touch_source text,
  first_campaign_id text, first_campaign_name text, owner_id text, owner_name text
);

CREATE TABLE IF NOT EXISTS interactions (
  row_id serial PRIMARY KEY,
  interaction_id text NOT NULL, person_id text, person_name text,
  campaign_id text, campaign_name text, owner_id text, owner_name text,
  occurred_at timestamp, event_type text, detail text
);

CREATE TABLE IF NOT EXISTS registrations (
  row_id serial PRIMARY KEY,
  registration_id text NOT NULL, person_id text, person_name text,
  campaign_id text, campaign_name text, owner_id text, owner_name text,
  registered_at timestamp
);

CREATE TABLE IF NOT EXISTS registration_history (
  row_id serial PRIMARY KEY,
  history_id text NOT NULL, registration_id text, person_id text, person_name text,
  campaign_id text, campaign_name text, owner_id text, owner_name text,
  effective_at timestamp, status text
);

CREATE TABLE IF NOT EXISTS checkins (
  row_id serial PRIMARY KEY,
  event_id text NOT NULL, person_id text, person_name text, registration_id text,
  campaign_id text, campaign_name text, owner_id text, owner_name text,
  occurred_at timestamp, result text, verification text, source text
);

CREATE TABLE IF NOT EXISTS tasks (
  id serial PRIMARY KEY,
  title text NOT NULL,
  campaign_id text,
  owner_name text,
  due_date date,
  status text NOT NULL DEFAULT 'todo',            -- todo | doing | done
  priority text NOT NULL DEFAULT 'medium',        -- high | medium | low
  reason text,
  created_by text NOT NULL DEFAULT 'user',        -- user | copilot
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS settings (
  key text PRIMARY KEY,
  value text NOT NULL
);

CREATE TABLE IF NOT EXISTS change_log (
  id serial PRIMARY KEY,
  at timestamp NOT NULL DEFAULT now(),
  actor text NOT NULL,
  action text NOT NULL,
  details text
);

-- Deduplicated copies: one row per stable source ID (the first imported copy).
-- Materialized and indexed for speed; refreshed after every change to the raw tables (see refreshClean()).
CREATE MATERIALIZED VIEW IF NOT EXISTS v_daily AS
  SELECT DISTINCT ON (activity_id) * FROM daily_marketing ORDER BY activity_id, row_id;
CREATE MATERIALIZED VIEW IF NOT EXISTS v_people AS
  SELECT DISTINCT ON (person_id) * FROM people ORDER BY person_id, row_id;
CREATE MATERIALIZED VIEW IF NOT EXISTS v_interactions AS
  SELECT DISTINCT ON (interaction_id) * FROM interactions ORDER BY interaction_id, row_id;
CREATE MATERIALIZED VIEW IF NOT EXISTS v_registrations AS
  SELECT DISTINCT ON (registration_id) * FROM registrations ORDER BY registration_id, row_id;
CREATE MATERIALIZED VIEW IF NOT EXISTS v_history AS
  SELECT DISTINCT ON (history_id) * FROM registration_history ORDER BY history_id, row_id;
CREATE MATERIALIZED VIEW IF NOT EXISTS v_checkins AS
  SELECT DISTINCT ON (event_id) * FROM checkins ORDER BY event_id, row_id;

CREATE UNIQUE INDEX IF NOT EXISTS ux_v_daily ON v_daily(activity_id);
CREATE INDEX IF NOT EXISTS ix_v_daily_c ON v_daily(campaign_id, activity_date);
CREATE UNIQUE INDEX IF NOT EXISTS ux_v_people ON v_people(person_id);
CREATE INDEX IF NOT EXISTS ix_v_people_t ON v_people(person_type, first_seen_at);
CREATE UNIQUE INDEX IF NOT EXISTS ux_v_int ON v_interactions(interaction_id);
CREATE INDEX IF NOT EXISTS ix_v_int_p ON v_interactions(person_id, event_type);
CREATE UNIQUE INDEX IF NOT EXISTS ux_v_reg ON v_registrations(registration_id);
CREATE INDEX IF NOT EXISTS ix_v_reg_p ON v_registrations(person_id);
CREATE UNIQUE INDEX IF NOT EXISTS ux_v_hist ON v_history(history_id);
CREATE INDEX IF NOT EXISTS ix_v_hist_r ON v_history(registration_id, effective_at);
CREATE UNIQUE INDEX IF NOT EXISTS ux_v_chk ON v_checkins(event_id);
CREATE INDEX IF NOT EXISTS ix_v_chk_p ON v_checkins(person_id);

CREATE INDEX IF NOT EXISTS ix_people_pid ON people(person_id);
CREATE INDEX IF NOT EXISTS ix_reg_pid ON registrations(person_id);
CREATE INDEX IF NOT EXISTS ix_hist_rid ON registration_history(registration_id);
CREATE INDEX IF NOT EXISTS ix_chk_pid ON checkins(person_id);
CREATE INDEX IF NOT EXISTS ix_int_pid ON interactions(person_id);
