-- Roles the schema's policies name. Creation only: passwords belong to deployment.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cms_admin_login') THEN
    CREATE ROLE "cms_admin_login" NOLOGIN;
  END IF;
END $$;

