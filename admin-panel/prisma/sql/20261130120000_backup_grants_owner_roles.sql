-- superuser-only

-- 20261130120000_backup_grants_owner_roles.sql — extend the backup read grant to every owning role.
--
-- WHY: 20260912000150_backup_grants declared `ALTER DEFAULT PRIVILEGES FOR ROLE cmsuser` only. After the
-- admin ownership separation, migrations create tables as cms_platform_migrator, so a table created later
-- (public.ranking_sessions, 20261122140000) inherited no SELECT for cms_backup, pg_dump failed its
-- `LOCK TABLE public.ranking_sessions` with 42501, and the safety backup aborted the update before any
-- service restarted.
--
-- WHY superuser-only: ALTER DEFAULT PRIVILEGES FOR ROLE <other> needs a member of that role or superuser,
-- and the demoted owner the application connects as is neither. scripts/__apply_sql.sh --bootstrap-roles
-- runs this file as postgres, before the backup step that needs it.
--
-- WHY the explicit GRANT: default privileges only cover objects created after the statement, so the table
-- that already exists needs the schema-wide grant re-applied.

DO $$
DECLARE
  owning_role text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cms_backup') THEN
    RAISE NOTICE 'cms_backup is missing — skipping the backup grant repair';
    RETURN;
  END IF;

  EXECUTE 'GRANT USAGE ON SCHEMA public TO cms_backup';
  EXECUTE 'GRANT SELECT ON ALL TABLES IN SCHEMA public TO cms_backup';
  EXECUTE 'GRANT SELECT ON ALL SEQUENCES IN SCHEMA public TO cms_backup';

  FOREACH owning_role IN ARRAY ARRAY['cmsuser', 'cms_platform_migrator', 'cms_platform_owner'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = owning_role) THEN
      BEGIN
        EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public GRANT SELECT ON TABLES TO cms_backup', owning_role);
        EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public GRANT SELECT ON SEQUENCES TO cms_backup', owning_role);
      EXCEPTION WHEN insufficient_privilege THEN
        RAISE NOTICE 'default privileges for % require superuser or membership — skipped', owning_role;
      END;
    END IF;
  END LOOP;
END $$;
