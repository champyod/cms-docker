-- 20261120120000_admin_login_stamp_guard/migration.sql — WS-75
--
-- WHY this trigger exists: `cms_public_update` on public.admins is `USING (true) WITH CHECK (true)` so the
-- pre-session login path can stamp `last_login_at` with no actor (ranking-web's touch_last_login and the
-- panel's own login write one column and nothing else). RLS is row-level, so that policy also admits an
-- actor-less connection rewriting `authentication` (the credential hash), `enabled`, `username` and `name` —
-- an account takeover in one UPDATE, and the reason the row policy alone is not the control.
--
-- WHAT it enforces: a BEFORE UPDATE row trigger raises SQLSTATE 42501 when any of those four columns changes
-- and `public.cms_actor_is_staff_or_auth()` is not true (NULL counts as not true — see below). That predicate
-- is the AUTH_BOOTSTRAP set — an `admin:<id>`
-- actor or one of system:core / system:cli / system:migration / system:scheduler / system:auth — so every
-- legitimate writer (the panel's admin edit action, the permission seed, migrations) still passes.
-- An update that changes `last_login_at` only is not refused: the guard asks whether a security column
-- changed, so the no-actor stamp the policy exists for keeps working.
--
-- WHY `IS NOT TRUE` rather than `NOT …`: `cms_actor_is_staff_or_auth()` is NULL, not false, when no actor is
-- set — `cms_actor_any()` compares against a NULL `cms_actor()` and returns NULL, and the OR of
-- false-with-NULL is NULL. RLS treats NULL as "no" for a USING clause, but a PL/pgSQL IF does not: `NOT NULL`
-- is NULL and the branch is skipped, which would leave the columns writable with no actor at all. Every
-- "allowed unless…" branch in a trigger has to ask the question this way.
--
-- WHY `IS DISTINCT FROM` rather than `<>`: an UPDATE that rewrites a guarded column with its current value
-- (Prisma sends the changed fields, but a hand-written statement may not) is not a change and must not be
-- refused, and the comparison stays correct for the nullable `last_login_at`-style columns.
--
-- WHY the search_path pin: the trigger body calls `public.cms_actor_is_staff_or_auth()` schema-qualified and
-- pins `pg_catalog, public`, so a caller that prepends its own schema to `search_path` cannot shadow the
-- predicate (or a pg_catalog function) with a version that returns true. A function without the pin is only
-- safe while every reference in it happens to stay qualified.
--
-- RESIDUAL, named deliberately:
--   * `cms.actor` is a GUC, not an authenticated token. Any caller that can run `set_config('cms.actor', …)`
--     can name `system:cli` (or an `admin:<id>`) and pass this guard. That is WS-78's problem: it needs the
--     connection to be an identity the database can verify, not the value the client claims.
--   * cmsuser owns public.admins (ownership survives the demotion in 20260912000500_owner_hardening), so the
--     owner can `ALTER TABLE public.admins DISABLE TRIGGER …` or `DROP TRIGGER`, and can drop this function.
--     This closes the no-actor application path; it is not a defence against owner-level SQL.
--
-- `cms_public_update` is kept on purpose. Dropping it would close the account-takeover path by breaking the
-- login stamp — the console would stop recording logins — and the next fix would be to re-add an
-- `UPDATE ... USING (true)` policy without a column guard. The policy admits the write; this trigger decides
-- which columns it may touch.

CREATE OR REPLACE FUNCTION public.cms_admins_guard_security_columns() RETURNS trigger
  LANGUAGE plpgsql
  SECURITY INVOKER
  SET search_path = pg_catalog, public
AS $$
BEGIN
  IF (NEW.authentication IS DISTINCT FROM OLD.authentication
      OR NEW.enabled     IS DISTINCT FROM OLD.enabled
      OR NEW.username    IS DISTINCT FROM OLD.username
      OR NEW.name        IS DISTINCT FROM OLD.name)
     AND public.cms_actor_is_staff_or_auth() IS NOT TRUE THEN
    RAISE EXCEPTION
      'admins: authentication, enabled, username and name require an identified actor (WS-75)'
      USING ERRCODE = '42501',
            HINT = 'Set cms.actor to an admin:<id> or a staff system identity before editing a security column; last_login_at alone needs no actor.';
  END IF;
  RETURN NEW;
END;
$$;

-- WHY DROP IF EXISTS: the migration history is forward-only and re-applied on restored databases; a trigger
-- with this name may already exist from a partially applied attempt.
DROP TRIGGER IF EXISTS admins_guard_security_columns ON public.admins;

CREATE TRIGGER admins_guard_security_columns
  BEFORE UPDATE ON public.admins
  FOR EACH ROW
  EXECUTE FUNCTION public.cms_admins_guard_security_columns();

-- Read the result back rather than trusting the CREATE: the trigger and its pin are what the guard is, and a
-- later statement in this file (or a restore) must not leave the table guarded by a different definition.
DO $$
DECLARE _def text; _enabled "char"; _cfg text[];
BEGIN
  SELECT pg_get_triggerdef(t.oid), t.tgenabled
    INTO _def, _enabled
    FROM pg_trigger t
   WHERE t.tgrelid = 'public.admins'::regclass
     AND t.tgname = 'admins_guard_security_columns';
  IF _def IS NULL THEN
    RAISE EXCEPTION 'WS-75: admins_guard_security_columns is missing after CREATE TRIGGER';
  END IF;
  IF _def NOT LIKE 'CREATE TRIGGER % BEFORE UPDATE ON public.admins FOR EACH ROW %' THEN
    RAISE EXCEPTION 'WS-75: unexpected trigger definition: %', _def;
  END IF;
  IF _enabled <> 'O' THEN
    RAISE EXCEPTION 'WS-75: admins_guard_security_columns is present but not enabled (tgenabled=%)', _enabled;
  END IF;

  SELECT p.proconfig INTO _cfg
    FROM pg_proc p
   WHERE p.oid = 'public.cms_admins_guard_security_columns()'::regprocedure;
  IF _cfg IS NULL OR NOT ('search_path=pg_catalog, public' = ANY (_cfg)) THEN
    RAISE EXCEPTION 'WS-75: the guard function does not pin search_path = pg_catalog, public (proconfig=%)', _cfg;
  END IF;
END $$;
