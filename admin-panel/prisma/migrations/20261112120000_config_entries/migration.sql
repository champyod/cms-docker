-- config_entries: the flat long tail of configuration, one row per scalar setting.
--
-- WHY a table and not columns on the typed tables: services, wirings, contest_exposures,
-- backup_schedules and monitor_targets describe facts that are queried by their columns; a scalar
-- setting is read by name. One table keyed by (section, key) is what lets the panel write a setting,
-- audit the write and reject a value that fails its declared type without a migration per setting.
-- A key lives in exactly one of those places, never both (the declared set is config/config-spec.tsv).
--
-- WHY the CHECK on swap_class: the writer reads that column to decide whether a hot write is legal,
-- so a row outside the three classes is a row it cannot interpret. The database refuses it here
-- rather than letting it read as "not hot" later.
--
-- WHY revision: a reader caches an entry for five seconds; the revision is how it tells the entry it
-- holds from the one now stored without comparing the value (which is masked for secrets).
CREATE TABLE IF NOT EXISTS public.config_entries (
    id text NOT NULL,
    section text NOT NULL,
    key text NOT NULL,
    value text NOT NULL,
    value_type text NOT NULL,
    swap_class text NOT NULL,
    updated_by text,
    updated_at timestamp(3) without time zone NOT NULL DEFAULT now(),
    revision integer NOT NULL DEFAULT 1,
    CONSTRAINT config_entries_pkey PRIMARY KEY (id)
);

CREATE UNIQUE INDEX IF NOT EXISTS ux_config_entries_section_key
    ON public.config_entries (section, key);
CREATE INDEX IF NOT EXISTS ix_config_entries_section
    ON public.config_entries (section);

-- Guarded add: the constraint has no IF NOT EXISTS form, and this file is re-runnable on a
-- database that already carries it (the migration ledger is not the only apply path).
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.config_entries'::regclass
      AND conname = 'config_entries_swap_class_check'
  ) THEN
    ALTER TABLE public.config_entries
      ADD CONSTRAINT config_entries_swap_class_check
      CHECK (swap_class IN ('hot', 'recreate', 'render'));
  END IF;
END $$;

-- RLS: every verb requires an identified actor. This table holds database passwords and API tokens,
-- so it is the strict class — the same policy scripts/__generate_rls_sql.sh emits for it, written
-- here with the table so a fresh database is never momentarily readable without an actor.
ALTER TABLE public.config_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.config_entries FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS cmsuser_all ON public.config_entries;
DROP POLICY IF EXISTS cmsuser_select ON public.config_entries;
DROP POLICY IF EXISTS cmsuser_insert ON public.config_entries;
DROP POLICY IF EXISTS cmsuser_update ON public.config_entries;
DROP POLICY IF EXISTS cmsuser_delete ON public.config_entries;
DROP POLICY IF EXISTS cms_actor_all ON public.config_entries;
CREATE POLICY cms_actor_all ON public.config_entries FOR ALL TO cmsuser
    USING (public.cms_actor_is_staff())
    WITH CHECK (public.cms_actor_is_staff());
