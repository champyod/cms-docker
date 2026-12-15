-- PostgreSQL database dump


-- Dumped from database version 15.20 (Debian 15.20-1.pgdg13+1)
-- Dumped by pg_dump version 15.20 (Debian 15.20-1.pgdg13+1)


-- Name: cms_legacy; Type: SCHEMA; Schema: -; Owner: -

CREATE SCHEMA cms_legacy;


-- Name: codename; Type: DOMAIN; Schema: public; Owner: -

CREATE DOMAIN public.codename AS character varying
	CONSTRAINT codename_check CHECK (((VALUE)::text ~ '^[A-Za-z0-9_-]+$'::text));


-- Name: compilation_outcome; Type: TYPE; Schema: public; Owner: -

CREATE TYPE public.compilation_outcome AS ENUM (
    'ok',
    'fail'
);


-- Name: digest; Type: DOMAIN; Schema: public; Owner: -

CREATE DOMAIN public.digest AS character varying
	CONSTRAINT digest_check CHECK (((VALUE)::text ~ '^([0-9a-f]{40}|x)$'::text));


-- Name: evaluation_outcome; Type: TYPE; Schema: public; Owner: -

CREATE TYPE public.evaluation_outcome AS ENUM (
    'ok'
);


-- Name: feedback_level; Type: TYPE; Schema: public; Owner: -

CREATE TYPE public.feedback_level AS ENUM (
    'full',
    'restricted',
    'oi_restricted'
);


-- Name: filename; Type: DOMAIN; Schema: public; Owner: -

CREATE DOMAIN public.filename AS character varying
	CONSTRAINT filename_check CHECK (((VALUE)::text ~ '^[A-Za-z0-9_.-]+$'::text))
	CONSTRAINT filename_check1 CHECK (((VALUE)::text <> '.'::text))
	CONSTRAINT filename_check2 CHECK (((VALUE)::text <> '..'::text));


-- Name: filename_schema; Type: DOMAIN; Schema: public; Owner: -

CREATE DOMAIN public.filename_schema AS character varying
	CONSTRAINT filename_schema_check CHECK (((VALUE)::text ~ '^[A-Za-z0-9_.-]+(.%l)?$'::text))
	CONSTRAINT filename_schema_check1 CHECK (((VALUE)::text <> '.'::text))
	CONSTRAINT filename_schema_check2 CHECK (((VALUE)::text <> '..'::text));


-- Name: filename_schema_array; Type: DOMAIN; Schema: public; Owner: -

CREATE DOMAIN public.filename_schema_array AS character varying[]
	CONSTRAINT filename_schema_array_check CHECK ((array_to_string(VALUE, ''::text) ~ '^[A-Za-z0-9_.%-]*$'::text))
	CONSTRAINT filename_schema_array_check1 CHECK ((array_to_string(VALUE, ','::text) ~ '^([A-Za-z0-9_.-]+(.%l)?(,|$))*$'::text))
	CONSTRAINT filename_schema_array_check2 CHECK (('.'::text <> ALL ((VALUE)::text[])))
	CONSTRAINT filename_schema_array_check3 CHECK (('..'::text <> ALL ((VALUE)::text[])));


-- Name: question_resolution_kind; Type: TYPE; Schema: public; Owner: -

CREATE TYPE public.question_resolution_kind AS ENUM (
    'clarification_needed',
    'settled_by_statement'
);


-- Name: score_mode; Type: TYPE; Schema: public; Owner: -

CREATE TYPE public.score_mode AS ENUM (
    'max_tokened_last',
    'max',
    'max_subtask'
);


-- Name: token_mode; Type: TYPE; Schema: public; Owner: -

CREATE TYPE public.token_mode AS ENUM (
    'disabled',
    'finite',
    'infinite'
);


-- Name: username_policy; Type: TYPE; Schema: public; Owner: -

CREATE TYPE public.username_policy AS ENUM (
    'allow',
    'deny'
);


-- Name: username_policy_scope; Type: TYPE; Schema: public; Owner: -

CREATE TYPE public.username_policy_scope AS ENUM (
    'contest',
    'user',
    'group'
);


-- Name: cms_actor(); Type: FUNCTION; Schema: public; Owner: -

CREATE FUNCTION public.cms_actor() RETURNS text
    LANGUAGE sql STABLE
    AS $$
    SELECT nullif(current_setting('cms.actor', true), '')
  $$;


-- Name: cms_actor_admin_id(); Type: FUNCTION; Schema: public; Owner: -

CREATE FUNCTION public.cms_actor_admin_id() RETURNS integer
    LANGUAGE sql STABLE
    AS $_$
    SELECT CASE
             WHEN public.cms_actor() ~ '^admin:[0-9]{1,9}$'
             THEN split_part(public.cms_actor(), ':', 2)::integer
           END
  $_$;


-- Name: cms_actor_any(text[]); Type: FUNCTION; Schema: public; Owner: -

CREATE FUNCTION public.cms_actor_any(names text[]) RETURNS boolean
    LANGUAGE sql STABLE
    AS $$
    SELECT public.cms_actor() LIKE 'system:%' AND public.cms_actor() = ANY(names)
  $$;


-- Name: cms_actor_is_staff(); Type: FUNCTION; Schema: public; Owner: -

CREATE FUNCTION public.cms_actor_is_staff() RETURNS boolean
    LANGUAGE sql STABLE
    AS $$
    SELECT public.cms_actor_admin_id() IS NOT NULL
        OR public.cms_actor_any(ARRAY['system:core', 'system:cli', 'system:migration', 'system:scheduler'])
  $$;


-- Name: cms_actor_is_staff_or_auth(); Type: FUNCTION; Schema: public; Owner: -

CREATE FUNCTION public.cms_actor_is_staff_or_auth() RETURNS boolean
    LANGUAGE sql STABLE
    AS $$
    SELECT public.cms_actor_admin_id() IS NOT NULL
        OR public.cms_actor_any(ARRAY['system:core', 'system:cli', 'system:migration', 'system:scheduler', 'system:auth'])
  $$;


-- Name: cms_admin_security_audit(); Type: FUNCTION; Schema: public; Owner: -

CREATE FUNCTION public.cms_admin_security_audit() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
DECLARE
  changed text[] := '{}';
  old_prefix text;
  new_prefix text;
  before_row jsonb;
  after_row jsonb;
  _actor_id integer := public.cms_actor_admin_id();
  _actor_before text := coalesce(current_setting('cms.actor', true), '');
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF OLD.authentication IS DISTINCT FROM NEW.authentication THEN changed := array_append(changed, 'authentication'); END IF;
    IF OLD.enabled IS DISTINCT FROM NEW.enabled THEN changed := array_append(changed, 'enabled'); END IF;
    IF OLD.username IS DISTINCT FROM NEW.username THEN changed := array_append(changed, 'username'); END IF;
    IF OLD.name IS DISTINCT FROM NEW.name THEN changed := array_append(changed, 'name'); END IF;
    IF cardinality(changed) = 0 THEN RETURN NULL; END IF;
  ELSE
    changed := ARRAY['row'];
  END IF;

  old_prefix := CASE WHEN TG_OP = 'INSERT' THEN NULL ELSE left(OLD.authentication, 12) END;
  new_prefix := CASE WHEN TG_OP = 'DELETE' THEN NULL ELSE left(NEW.authentication, 12) END;
  before_row := CASE WHEN TG_OP = 'INSERT' THEN NULL ELSE jsonb_build_object(
    'enabled', OLD.enabled, 'username', OLD.username, 'name', OLD.name,
    'authentication_prefix', old_prefix) END;
  after_row := CASE WHEN TG_OP = 'DELETE' THEN NULL ELSE jsonb_build_object(
    'enabled', NEW.enabled, 'username', NEW.username, 'name', NEW.name,
    'authentication_prefix', new_prefix) END;

  PERFORM set_config('cms.actor', 'system:admin-audit', true);
  INSERT INTO public.audit_log
    (actor_id, verb, entity, entity_id, before_values, after_values, reason, result)
  VALUES
    (_actor_id, TG_OP, 'admin', COALESCE(NEW.id, OLD.id)::text, before_row, after_row,
     format('security-column change: %s (db_user=%s, actor=%s)',
            array_to_string(changed, ','), session_user,
            coalesce(nullif(_actor_before, ''), 'none')),
     'success');
  PERFORM set_config('cms.actor', _actor_before, true);
  RETURN NULL;
END;
$$;


-- Name: cms_audit_anchor_guard(); Type: FUNCTION; Schema: public; Owner: -

CREATE FUNCTION public.cms_audit_anchor_guard() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  RAISE EXCEPTION 'audit_log_retention is append-only: % refused (actor=%)',
      TG_OP, coalesce(public.cms_actor(), '<none>')
    USING ERRCODE = 'insufficient_privilege',
          HINT = 'Anchors are never deleted or edited; a corrected prune is another anchor.';
END
$$;


-- Name: cms_audit_log_guard(); Type: FUNCTION; Schema: public; Owner: -

CREATE FUNCTION public.cms_audit_log_guard() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
  _actor text := coalesce(public.cms_actor(), '<none>');
BEGIN
  IF TG_OP = 'TRUNCATE' THEN
    RAISE EXCEPTION 'audit_log is append-only: TRUNCATE refused (actor=%)', _actor
      USING ERRCODE = 'insufficient_privilege',
            HINT = 'Retention removes rows oldest-first through public.cms_audit_prune(); it is the only path that deletes.';

  ELSIF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'audit_log is append-only: UPDATE of row % refused (actor=%)', OLD.id, _actor
      USING ERRCODE = 'insufficient_privilege',
            HINT = 'A correction is a new row, never an edit: the chain hashes every field of the row it commits to.';
  END IF;

  -- DELETE: exactly one identity, and only outside the window.
  IF NOT public.cms_actor_any(ARRAY['system:audit-retention']) THEN
    RAISE EXCEPTION 'audit_log is append-only: DELETE of row % refused (actor=%)', OLD.id, _actor
      USING ERRCODE = 'insufficient_privilege',
            HINT = 'Only system:audit-retention prunes, and only through public.cms_audit_prune().';
  END IF;

  IF OLD."timestamp" >= public.cms_audit_retention_cutoff() THEN
    RAISE EXCEPTION 'audit_log retention refused: row % is inside the %-day window (timestamp=%)',
      OLD.id, public.cms_audit_retention_days(), OLD."timestamp"
      USING ERRCODE = 'insufficient_privilege',
            HINT = 'The window is a decision, not a knob: shorten it with a migration, not with a DELETE.';
  END IF;

  RETURN OLD;
END
$$;


-- Name: cms_audit_log_statement_guard(); Type: FUNCTION; Schema: public; Owner: -

CREATE FUNCTION public.cms_audit_log_statement_guard() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
  _actor text := coalesce(public.cms_actor(), '<none>');
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'audit_log is append-only: UPDATE refused (actor=%)', _actor
      USING ERRCODE = 'insufficient_privilege',
            HINT = 'A correction is a new row, never an edit.';
  END IF;
  IF TG_OP = 'TRUNCATE' THEN
    RAISE EXCEPTION 'audit_log is append-only: TRUNCATE refused (actor=%)', _actor
      USING ERRCODE = 'insufficient_privilege',
            HINT = 'Retention removes rows oldest-first through public.cms_audit_prune().';
  END IF;
  IF NOT public.cms_actor_any(ARRAY['system:audit-retention']) THEN
    RAISE EXCEPTION 'audit_log is append-only: DELETE refused (actor=%)', _actor
      USING ERRCODE = 'insufficient_privilege',
            HINT = 'Only system:audit-retention prunes, and only through public.cms_audit_prune().';
  END IF;
  RETURN NULL;
END
$$;


-- Name: cms_audit_prune(integer); Type: FUNCTION; Schema: public; Owner: -

CREATE FUNCTION public.cms_audit_prune(p_batch integer DEFAULT 5000) RETURNS TABLE(deleted bigint, anchor_id bigint, cutoff timestamp without time zone, retained_from bigint)
    LANGUAGE plpgsql
    AS $$
DECLARE
  _cutoff timestamp(6) := public.cms_audit_retention_cutoff();
  _first bigint;
  _last bigint;
  _last_hash text;
  _tip bigint;
  _removed bigint := 0;
  _prev text;
  _hash text;
  _anchor bigint;
  _retained bigint;
BEGIN
  IF NOT public.cms_actor_any(ARRAY['system:audit-retention']) THEN
    RAISE EXCEPTION 'cms_audit_prune refused: actor % is not system:audit-retention',
      coalesce(public.cms_actor(), '<none>')
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT max(id) INTO _tip FROM public.audit_log;
  SELECT min(id) INTO _first FROM public.audit_log WHERE "timestamp" < _cutoff AND id < _tip;
  IF _first IS NULL THEN
    RETURN;
  END IF;

  SELECT id, entry_hash INTO _last, _last_hash
    FROM public.audit_log
   WHERE "timestamp" < _cutoff AND id < _tip
   ORDER BY id DESC LIMIT 1;

  DELETE FROM public.audit_log a
   WHERE a.id IN (
     SELECT id FROM public.audit_log
      WHERE "timestamp" < _cutoff AND id < _tip
      ORDER BY id ASC
      LIMIT greatest(p_batch, 1)
   );
  GET DIAGNOSTICS _removed = ROW_COUNT;

  SELECT min(id) INTO _retained FROM public.audit_log;

  -- The anchor chains to the previous anchor: sha256 over prev_hash || '|' || canonical, the same
  -- shape audit.ts uses for log rows. The canonical line is built from coalesced text so it is
  -- byte-stable across SQL and TypeScript (no JSON formatting to disagree about);
  -- admin-panel/src/lib/audit-chain.ts#canonicaliseAnchorRow is the other half.
  SELECT entry_hash INTO _prev FROM public.audit_log_retention ORDER BY id DESC LIMIT 1;
  _hash := encode(sha256(convert_to(
    coalesce(_prev, '') || '|' ||
    public.cms_audit_retention_days()::text || '|' ||
    to_char(_cutoff, 'YYYY-MM-DD"T"HH24:MI:SS.US') || '|' ||
    _removed::text || '|' ||
    coalesce(_first::text, '') || '|' ||
    coalesce(_last::text, '') || '|' ||
    coalesce(_last_hash, '') || '|' ||
    coalesce(_retained::text, '') || '|' ||
    public.cms_actor(), 'UTF8')), 'hex');

  INSERT INTO public.audit_log_retention
    (window_days, cutoff, deleted_count, first_deleted_id, last_deleted_id, last_deleted_hash,
     retained_from_id, actor, entry_hash, prev_hash)
  VALUES
    (public.cms_audit_retention_days(), _cutoff, _removed, _first, _last, _last_hash,
     _retained, public.cms_actor(), _hash, _prev)
  RETURNING id INTO _anchor;

  RETURN QUERY SELECT _removed, _anchor, _cutoff, _retained;
END
$$;


-- Name: cms_audit_retention_cutoff(); Type: FUNCTION; Schema: public; Owner: -

CREATE FUNCTION public.cms_audit_retention_cutoff() RETURNS timestamp without time zone
    LANGUAGE sql STABLE
    AS $$
    SELECT (now() - make_interval(days => public.cms_audit_retention_days()))::timestamp(6)
  $$;


-- Name: cms_audit_retention_days(); Type: FUNCTION; Schema: public; Owner: -

CREATE FUNCTION public.cms_audit_retention_days() RETURNS integer
    LANGUAGE sql IMMUTABLE
    AS $$
    SELECT 400
  $$;


-- Name: FUNCTION cms_audit_retention_days(); Type: COMMENT; Schema: public; Owner: -

COMMENT ON FUNCTION public.cms_audit_retention_days() IS 'Audit-log retention window in days. The ONLY place the number lives: the guard trigger, the retention service and the operator verifier all read it here. Changing it is a migration.';


-- Name: cms_revoke_ranking_sessions_for_admin_row(); Type: FUNCTION; Schema: public; Owner: -

CREATE FUNCTION public.cms_revoke_ranking_sessions_for_admin_row() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
BEGIN
  DELETE FROM public.ranking_sessions WHERE admin_id = COALESCE(NEW.id, OLD.id);
  RETURN NULL;
END;
$$;


-- Name: cms_revoke_ranking_sessions_for_member(); Type: FUNCTION; Schema: public; Owner: -

CREATE FUNCTION public.cms_revoke_ranking_sessions_for_member() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
BEGIN
  DELETE FROM public.ranking_sessions WHERE admin_id = COALESCE(NEW.admin_id, OLD.admin_id);
  RETURN NULL;
END;
$$;


-- Name: ranking_control_notify(); Type: FUNCTION; Schema: public; Owner: -

CREATE FUNCTION public.ranking_control_notify() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  PERFORM pg_notify('ranking_control', TG_TABLE_NAME || ' ' || lower(TG_OP));
  RETURN NULL;
END;
$$;


-- Name: ranking_notify(); Type: FUNCTION; Schema: public; Owner: -

CREATE FUNCTION public.ranking_notify() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
  row_key text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    row_key := OLD.key;
  ELSE
    row_key := NEW.key;
  END IF;
  PERFORM pg_notify('ranking_entities', TG_TABLE_NAME || ' ' || lower(TG_OP) || ' ' || row_key);
  RETURN NULL;
END;
$$;




-- Name: _legacy_admin_permissions; Type: TABLE; Schema: cms_legacy; Owner: -

CREATE TABLE cms_legacy._legacy_admin_permissions (
    id integer NOT NULL,
    permission_all boolean,
    permission_messaging boolean,
    permission_tasks boolean,
    permission_users boolean,
    permission_contests boolean
);


-- Name: _prisma_migrations; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public._prisma_migrations (
    id character varying(36) NOT NULL,
    checksum character varying(64) NOT NULL,
    finished_at timestamp with time zone,
    migration_name character varying(255) NOT NULL,
    logs text,
    rolled_back_at timestamp with time zone,
    started_at timestamp with time zone DEFAULT now() NOT NULL,
    applied_steps_count integer DEFAULT 0 NOT NULL
);


-- Name: admin_groups; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.admin_groups (
    id integer NOT NULL,
    admin_id integer NOT NULL,
    group_id integer NOT NULL
);

ALTER TABLE ONLY public.admin_groups FORCE ROW LEVEL SECURITY;


-- Name: admin_groups_id_seq; Type: SEQUENCE; Schema: public; Owner: -

CREATE SEQUENCE public.admin_groups_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


-- Name: admin_groups_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -

ALTER SEQUENCE public.admin_groups_id_seq OWNED BY public.admin_groups.id;


-- Name: admin_permission_overrides; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.admin_permission_overrides (
    id integer NOT NULL,
    admin_id integer NOT NULL,
    permission_id integer NOT NULL,
    effect character varying NOT NULL,
    reason character varying
);

ALTER TABLE ONLY public.admin_permission_overrides FORCE ROW LEVEL SECURITY;


-- Name: admin_permission_overrides_id_seq; Type: SEQUENCE; Schema: public; Owner: -

CREATE SEQUENCE public.admin_permission_overrides_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


-- Name: admin_permission_overrides_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -

ALTER SEQUENCE public.admin_permission_overrides_id_seq OWNED BY public.admin_permission_overrides.id;


-- Name: admins; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.admins (
    id integer NOT NULL,
    name character varying NOT NULL,
    username public.codename NOT NULL,
    authentication character varying NOT NULL,
    enabled boolean NOT NULL,
    last_login_at timestamp(3) without time zone
);

ALTER TABLE ONLY public.admins FORCE ROW LEVEL SECURITY;


-- Name: admins_id_seq; Type: SEQUENCE; Schema: public; Owner: -

CREATE SEQUENCE public.admins_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


-- Name: admins_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -

ALTER SEQUENCE public.admins_id_seq OWNED BY public.admins.id;


-- Name: announcements; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.announcements (
    id integer NOT NULL,
    "timestamp" timestamp without time zone NOT NULL,
    subject character varying NOT NULL,
    text character varying NOT NULL,
    contest_id integer NOT NULL,
    admin_id integer
);

ALTER TABLE ONLY public.announcements FORCE ROW LEVEL SECURITY;


-- Name: announcements_id_seq; Type: SEQUENCE; Schema: public; Owner: -

CREATE SEQUENCE public.announcements_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


-- Name: announcements_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -

ALTER SEQUENCE public.announcements_id_seq OWNED BY public.announcements.id;


-- Name: attachments; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.attachments (
    id integer NOT NULL,
    task_id integer NOT NULL,
    filename public.filename NOT NULL,
    digest public.digest NOT NULL
);

ALTER TABLE ONLY public.attachments FORCE ROW LEVEL SECURITY;


-- Name: attachments_id_seq; Type: SEQUENCE; Schema: public; Owner: -

CREATE SEQUENCE public.attachments_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


-- Name: attachments_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -

ALTER SEQUENCE public.attachments_id_seq OWNED BY public.attachments.id;


-- Name: audit_log; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.audit_log (
    id bigint NOT NULL,
    actor_id integer,
    "timestamp" timestamp(6) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    verb character varying NOT NULL,
    entity character varying NOT NULL,
    entity_id character varying,
    before_values jsonb,
    after_values jsonb,
    reason character varying,
    ip character varying,
    session_id character varying,
    result character varying NOT NULL,
    entry_hash character varying,
    prev_hash character varying
);

ALTER TABLE ONLY public.audit_log FORCE ROW LEVEL SECURITY;


-- Name: audit_log_id_seq; Type: SEQUENCE; Schema: public; Owner: -

CREATE SEQUENCE public.audit_log_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


-- Name: audit_log_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -

ALTER SEQUENCE public.audit_log_id_seq OWNED BY public.audit_log.id;


-- Name: audit_log_retention; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.audit_log_retention (
    id bigint NOT NULL,
    performed_at timestamp(6) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    window_days integer NOT NULL,
    cutoff timestamp(6) without time zone NOT NULL,
    deleted_count integer NOT NULL,
    first_deleted_id bigint,
    last_deleted_id bigint,
    last_deleted_hash character varying,
    retained_from_id bigint,
    actor character varying NOT NULL,
    entry_hash character varying,
    prev_hash character varying
);

ALTER TABLE ONLY public.audit_log_retention FORCE ROW LEVEL SECURITY;


-- Name: audit_log_retention_id_seq; Type: SEQUENCE; Schema: public; Owner: -

CREATE SEQUENCE public.audit_log_retention_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


-- Name: audit_log_retention_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -

ALTER SEQUENCE public.audit_log_retention_id_seq OWNED BY public.audit_log_retention.id;


-- Name: backup_runs; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.backup_runs (
    id text NOT NULL,
    "scheduleId" text,
    kind text NOT NULL,
    tables character varying[],
    status text NOT NULL,
    "startedAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "finishedAt" timestamp(3) without time zone,
    message text,
    "manifestTs" text
);

ALTER TABLE ONLY public.backup_runs FORCE ROW LEVEL SECURITY;


-- Name: backup_schedules; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.backup_schedules (
    id text NOT NULL,
    name text NOT NULL,
    tables character varying[],
    "intervalMins" integer NOT NULL,
    enabled boolean DEFAULT true NOT NULL,
    "lastRunAt" timestamp(3) without time zone,
    "nextRunAt" timestamp(3) without time zone NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL,
    "locationId" text
);

ALTER TABLE ONLY public.backup_schedules FORCE ROW LEVEL SECURITY;


-- Name: contest_exposures; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.contest_exposures (
    id integer NOT NULL,
    hostname character varying,
    path character varying DEFAULT '/'::character varying NOT NULL,
    tls boolean DEFAULT true NOT NULL,
    tailnet character varying,
    created_at timestamp(6) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    service_id integer NOT NULL
);

ALTER TABLE ONLY public.contest_exposures FORCE ROW LEVEL SECURITY;


-- Name: contest_exposures_id_seq; Type: SEQUENCE; Schema: public; Owner: -

CREATE SEQUENCE public.contest_exposures_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


-- Name: contest_exposures_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -

ALTER SEQUENCE public.contest_exposures_id_seq OWNED BY public.contest_exposures.id;


-- Name: contest_tasks; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.contest_tasks (
    contest_id integer NOT NULL,
    task_id integer NOT NULL,
    num integer
);

ALTER TABLE ONLY public.contest_tasks FORCE ROW LEVEL SECURITY;


-- Name: contest_teams; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.contest_teams (
    contest_id integer NOT NULL,
    team_id integer NOT NULL,
    registerable boolean DEFAULT true NOT NULL
);

ALTER TABLE ONLY public.contest_teams FORCE ROW LEVEL SECURITY;


-- Name: contest_usernames; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.contest_usernames (
    id integer NOT NULL,
    participation_id integer NOT NULL,
    contest_id integer NOT NULL,
    user_id integer NOT NULL,
    username character varying NOT NULL,
    updated_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_by_admin_id integer
);

ALTER TABLE ONLY public.contest_usernames FORCE ROW LEVEL SECURITY;


-- Name: contest_usernames_history; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.contest_usernames_history (
    id integer NOT NULL,
    contest_id integer NOT NULL,
    user_id integer NOT NULL,
    username character varying,
    set_at timestamp(6) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    set_by_admin_id integer
);

ALTER TABLE ONLY public.contest_usernames_history FORCE ROW LEVEL SECURITY;


-- Name: contest_usernames_history_id_seq; Type: SEQUENCE; Schema: public; Owner: -

CREATE SEQUENCE public.contest_usernames_history_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


-- Name: contest_usernames_history_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -

ALTER SEQUENCE public.contest_usernames_history_id_seq OWNED BY public.contest_usernames_history.id;


-- Name: contest_usernames_id_seq; Type: SEQUENCE; Schema: public; Owner: -

CREATE SEQUENCE public.contest_usernames_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


-- Name: contest_usernames_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -

ALTER SEQUENCE public.contest_usernames_id_seq OWNED BY public.contest_usernames.id;


-- Name: contestant_group_memberships; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.contestant_group_memberships (
    id integer NOT NULL,
    user_id integer NOT NULL,
    group_id integer NOT NULL,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);

ALTER TABLE ONLY public.contestant_group_memberships FORCE ROW LEVEL SECURITY;


-- Name: contestant_group_memberships_id_seq; Type: SEQUENCE; Schema: public; Owner: -

CREATE SEQUENCE public.contestant_group_memberships_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


-- Name: contestant_group_memberships_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -

ALTER SEQUENCE public.contestant_group_memberships_id_seq OWNED BY public.contestant_group_memberships.id;


-- Name: contestant_groups; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.contestant_groups (
    id integer NOT NULL,
    name character varying NOT NULL,
    description character varying,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);

ALTER TABLE ONLY public.contestant_groups FORCE ROW LEVEL SECURITY;


-- Name: contestant_groups_id_seq; Type: SEQUENCE; Schema: public; Owner: -

CREATE SEQUENCE public.contestant_groups_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


-- Name: contestant_groups_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -

ALTER SEQUENCE public.contestant_groups_id_seq OWNED BY public.contestant_groups.id;


-- Name: contests; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.contests (
    id integer NOT NULL,
    name public.codename NOT NULL,
    description character varying NOT NULL,
    allowed_localizations character varying[] NOT NULL,
    languages character varying[] NOT NULL,
    submissions_download_allowed boolean NOT NULL,
    allow_questions boolean NOT NULL,
    allow_user_tests boolean NOT NULL,
    allow_unofficial_submission_before_analysis_mode boolean NOT NULL,
    block_hidden_participations boolean NOT NULL,
    allow_password_authentication boolean NOT NULL,
    allow_registration boolean NOT NULL,
    ip_restriction boolean NOT NULL,
    ip_autologin boolean NOT NULL,
    token_mode public.token_mode NOT NULL,
    token_max_number integer,
    token_min_interval interval NOT NULL,
    token_gen_initial integer NOT NULL,
    token_gen_number integer NOT NULL,
    token_gen_interval interval NOT NULL,
    token_gen_max integer,
    start timestamp without time zone NOT NULL,
    stop timestamp without time zone NOT NULL,
    analysis_enabled boolean NOT NULL,
    analysis_start timestamp without time zone NOT NULL,
    analysis_stop timestamp without time zone NOT NULL,
    timezone character varying,
    per_user_time interval,
    max_submission_number integer,
    max_user_test_number integer,
    min_submission_interval interval,
    min_submission_interval_grace_period interval,
    min_user_test_interval interval,
    evaluation_throttle_delay_s integer NOT NULL,
    evaluation_throttle_window_s integer NOT NULL,
    evaluation_throttle_max integer NOT NULL,
    evaluation_final_open boolean NOT NULL,
    evaluation_final_open_at timestamp without time zone,
    queue_fairness_penalty_seconds integer NOT NULL,
    score_precision integer NOT NULL,
    is_active boolean NOT NULL,
    CONSTRAINT contests_check CHECK ((start <= stop)),
    CONSTRAINT contests_check1 CHECK ((stop <= analysis_start)),
    CONSTRAINT contests_check2 CHECK ((analysis_start <= analysis_stop)),
    CONSTRAINT contests_check3 CHECK ((token_gen_initial <= token_gen_max)),
    CONSTRAINT contests_evaluation_throttle_delay_s_check CHECK ((evaluation_throttle_delay_s >= 0)),
    CONSTRAINT contests_evaluation_throttle_max_check CHECK ((evaluation_throttle_max >= 0)),
    CONSTRAINT contests_evaluation_throttle_window_s_check CHECK ((evaluation_throttle_window_s >= 0)),
    CONSTRAINT contests_max_submission_number_check CHECK ((max_submission_number > 0)),
    CONSTRAINT contests_max_user_test_number_check CHECK ((max_user_test_number > 0)),
    CONSTRAINT contests_min_submission_interval_check CHECK ((min_submission_interval > '00:00:00'::interval)),
    CONSTRAINT contests_min_submission_interval_grace_period_check CHECK ((min_submission_interval_grace_period > '00:00:00'::interval)),
    CONSTRAINT contests_min_user_test_interval_check CHECK ((min_user_test_interval > '00:00:00'::interval)),
    CONSTRAINT contests_per_user_time_check CHECK ((per_user_time >= '00:00:00'::interval)),
    CONSTRAINT contests_queue_fairness_penalty_seconds_check CHECK ((queue_fairness_penalty_seconds >= 0)),
    CONSTRAINT contests_score_precision_check CHECK ((score_precision >= 0)),
    CONSTRAINT contests_token_gen_initial_check CHECK ((token_gen_initial >= 0)),
    CONSTRAINT contests_token_gen_interval_check CHECK ((token_gen_interval > '00:00:00'::interval)),
    CONSTRAINT contests_token_gen_max_check CHECK ((token_gen_max > 0)),
    CONSTRAINT contests_token_gen_number_check CHECK ((token_gen_number >= 0)),
    CONSTRAINT contests_token_max_number_check CHECK ((token_max_number > 0)),
    CONSTRAINT contests_token_min_interval_check CHECK ((token_min_interval >= '00:00:00'::interval))
);

ALTER TABLE ONLY public.contests FORCE ROW LEVEL SECURITY;


-- Name: contests_id_seq; Type: SEQUENCE; Schema: public; Owner: -

CREATE SEQUENCE public.contests_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


-- Name: contests_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -

ALTER SEQUENCE public.contests_id_seq OWNED BY public.contests.id;


-- Name: datasets; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.datasets (
    id integer NOT NULL,
    task_id integer NOT NULL,
    description character varying NOT NULL,
    autojudge boolean NOT NULL,
    time_limit double precision,
    memory_limit bigint,
    task_type character varying NOT NULL,
    task_type_parameters jsonb NOT NULL,
    score_type character varying NOT NULL,
    score_type_parameters jsonb NOT NULL,
    CONSTRAINT datasets_memory_limit_check CHECK ((memory_limit > 0)),
    CONSTRAINT datasets_memory_limit_check1 CHECK ((mod(memory_limit, (1048576)::bigint) = 0)),
    CONSTRAINT datasets_time_limit_check CHECK ((time_limit > (0)::double precision))
);

ALTER TABLE ONLY public.datasets FORCE ROW LEVEL SECURITY;


-- Name: datasets_id_seq; Type: SEQUENCE; Schema: public; Owner: -

CREATE SEQUENCE public.datasets_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


-- Name: datasets_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -

ALTER SEQUENCE public.datasets_id_seq OWNED BY public.datasets.id;


-- Name: evaluations; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.evaluations (
    id integer NOT NULL,
    submission_id integer NOT NULL,
    dataset_id integer NOT NULL,
    testcase_id integer NOT NULL,
    outcome character varying,
    text character varying[] NOT NULL,
    admin_text character varying,
    execution_time double precision,
    execution_wall_clock_time double precision,
    execution_memory bigint,
    evaluation_shard integer,
    evaluation_sandbox_paths character varying[],
    evaluation_sandbox_digests character varying[]
);

ALTER TABLE ONLY public.evaluations FORCE ROW LEVEL SECURITY;


-- Name: evaluations_id_seq; Type: SEQUENCE; Schema: public; Owner: -

CREATE SEQUENCE public.evaluations_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


-- Name: evaluations_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -

ALTER SEQUENCE public.evaluations_id_seq OWNED BY public.evaluations.id;


-- Name: executables; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.executables (
    id integer NOT NULL,
    submission_id integer NOT NULL,
    dataset_id integer NOT NULL,
    filename public.filename NOT NULL,
    digest public.digest NOT NULL
);

ALTER TABLE ONLY public.executables FORCE ROW LEVEL SECURITY;


-- Name: executables_id_seq; Type: SEQUENCE; Schema: public; Owner: -

CREATE SEQUENCE public.executables_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


-- Name: executables_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -

ALTER SEQUENCE public.executables_id_seq OWNED BY public.executables.id;


-- Name: files; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.files (
    id integer NOT NULL,
    submission_id integer NOT NULL,
    filename public.filename_schema NOT NULL,
    digest public.digest NOT NULL
);

ALTER TABLE ONLY public.files FORCE ROW LEVEL SECURITY;


-- Name: files_id_seq; Type: SEQUENCE; Schema: public; Owner: -

CREATE SEQUENCE public.files_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


-- Name: files_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -

ALTER SEQUENCE public.files_id_seq OWNED BY public.files.id;


-- Name: fsobjects; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.fsobjects (
    digest character varying NOT NULL,
    loid oid NOT NULL,
    description character varying
);

ALTER TABLE ONLY public.fsobjects FORCE ROW LEVEL SECURITY;


-- Name: group_permissions; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.group_permissions (
    id integer NOT NULL,
    group_id integer NOT NULL,
    permission_id integer NOT NULL
);

ALTER TABLE ONLY public.group_permissions FORCE ROW LEVEL SECURITY;


-- Name: group_permissions_id_seq; Type: SEQUENCE; Schema: public; Owner: -

CREATE SEQUENCE public.group_permissions_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


-- Name: group_permissions_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -

ALTER SEQUENCE public.group_permissions_id_seq OWNED BY public.group_permissions.id;


-- Name: groups; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.groups (
    id integer NOT NULL,
    name character varying NOT NULL,
    description character varying,
    is_seeded boolean DEFAULT false NOT NULL,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);

ALTER TABLE ONLY public.groups FORCE ROW LEVEL SECURITY;


-- Name: groups_id_seq; Type: SEQUENCE; Schema: public; Owner: -

CREATE SEQUENCE public.groups_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


-- Name: groups_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -

ALTER SEQUENCE public.groups_id_seq OWNED BY public.groups.id;


-- Name: login_surfaces; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.login_surfaces (
    id integer NOT NULL,
    key character varying NOT NULL,
    label character varying NOT NULL,
    created_at timestamp(6) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);

ALTER TABLE ONLY public.login_surfaces FORCE ROW LEVEL SECURITY;


-- Name: login_surfaces_id_seq; Type: SEQUENCE; Schema: public; Owner: -

CREATE SEQUENCE public.login_surfaces_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


-- Name: login_surfaces_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -

ALTER SEQUENCE public.login_surfaces_id_seq OWNED BY public.login_surfaces.id;


-- Name: managers; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.managers (
    id integer NOT NULL,
    dataset_id integer NOT NULL,
    filename public.filename NOT NULL,
    digest public.digest NOT NULL
);

ALTER TABLE ONLY public.managers FORCE ROW LEVEL SECURITY;


-- Name: managers_id_seq; Type: SEQUENCE; Schema: public; Owner: -

CREATE SEQUENCE public.managers_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


-- Name: managers_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -

ALTER SEQUENCE public.managers_id_seq OWNED BY public.managers.id;


-- Name: messages; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.messages (
    id integer NOT NULL,
    "timestamp" timestamp without time zone NOT NULL,
    subject character varying NOT NULL,
    text character varying NOT NULL,
    participation_id integer NOT NULL,
    admin_id integer
);

ALTER TABLE ONLY public.messages FORCE ROW LEVEL SECURITY;


-- Name: messages_id_seq; Type: SEQUENCE; Schema: public; Owner: -

CREATE SEQUENCE public.messages_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


-- Name: messages_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -

ALTER SEQUENCE public.messages_id_seq OWNED BY public.messages.id;


-- Name: monitor_targets; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.monitor_targets (
    id text NOT NULL,
    url text NOT NULL,
    "interval" integer DEFAULT 60 NOT NULL,
    timeout integer DEFAULT 5 NOT NULL,
    "expectedStatus" integer DEFAULT 200 NOT NULL,
    "alertDiscord" boolean DEFAULT true NOT NULL,
    enabled boolean DEFAULT true NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);

ALTER TABLE ONLY public.monitor_targets FORCE ROW LEVEL SECURITY;


-- Name: participations; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.participations (
    id integer NOT NULL,
    ip cidr[],
    starting_time timestamp without time zone,
    delay_time interval NOT NULL,
    extra_time interval NOT NULL,
    password character varying,
    hidden boolean NOT NULL,
    unrestricted boolean NOT NULL,
    contest_id integer NOT NULL,
    user_id integer NOT NULL,
    team_id integer,
    CONSTRAINT participations_delay_time_check CHECK ((delay_time >= '00:00:00'::interval)),
    CONSTRAINT participations_extra_time_check CHECK ((extra_time >= '00:00:00'::interval))
);

ALTER TABLE ONLY public.participations FORCE ROW LEVEL SECURITY;


-- Name: participations_id_seq; Type: SEQUENCE; Schema: public; Owner: -

CREATE SEQUENCE public.participations_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


-- Name: participations_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -

ALTER SEQUENCE public.participations_id_seq OWNED BY public.participations.id;


-- Name: permissions; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.permissions (
    id integer NOT NULL,
    key character varying NOT NULL,
    module character varying NOT NULL,
    verb character varying NOT NULL,
    description character varying
);

ALTER TABLE ONLY public.permissions FORCE ROW LEVEL SECURITY;


-- Name: permissions_id_seq; Type: SEQUENCE; Schema: public; Owner: -

CREATE SEQUENCE public.permissions_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


-- Name: permissions_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -

ALTER SEQUENCE public.permissions_id_seq OWNED BY public.permissions.id;


-- Name: questions; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.questions (
    id integer NOT NULL,
    question_timestamp timestamp without time zone NOT NULL,
    subject character varying NOT NULL,
    text character varying NOT NULL,
    reply_timestamp timestamp without time zone,
    ignored boolean NOT NULL,
    reply_subject character varying,
    reply_text character varying,
    resolution_kind public.question_resolution_kind,
    participation_id integer NOT NULL,
    admin_id integer
);

ALTER TABLE ONLY public.questions FORCE ROW LEVEL SECURITY;


-- Name: questions_id_seq; Type: SEQUENCE; Schema: public; Owner: -

CREATE SEQUENCE public.questions_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


-- Name: questions_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -

ALTER SEQUENCE public.questions_id_seq OWNED BY public.questions.id;


-- Name: ranking_config; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.ranking_config (
    id bigint NOT NULL,
    target_kind character varying NOT NULL,
    target_key character varying NOT NULL,
    reason character varying,
    active boolean DEFAULT true NOT NULL,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    created_by integer,
    ended_at timestamp(3) without time zone,
    ended_by integer
);

ALTER TABLE ONLY public.ranking_config FORCE ROW LEVEL SECURITY;


-- Name: ranking_config_id_seq; Type: SEQUENCE; Schema: public; Owner: -

CREATE SEQUENCE public.ranking_config_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


-- Name: ranking_config_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -

ALTER SEQUENCE public.ranking_config_id_seq OWNED BY public.ranking_config.id;


-- Name: ranking_contests; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.ranking_contests (
    key character varying NOT NULL,
    name character varying NOT NULL,
    begin integer NOT NULL,
    "end" integer NOT NULL,
    score_precision integer NOT NULL,
    updated_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    contest_id integer
);

ALTER TABLE ONLY public.ranking_contests FORCE ROW LEVEL SECURITY;


-- Name: ranking_hidden; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.ranking_hidden (
    key character varying NOT NULL,
    contest_id integer NOT NULL,
    updated_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);

ALTER TABLE ONLY public.ranking_hidden FORCE ROW LEVEL SECURITY;


-- Name: ranking_overrides; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.ranking_overrides (
    id bigint NOT NULL,
    contest_id integer NOT NULL,
    target_kind character varying NOT NULL,
    target_key character varying NOT NULL,
    action character varying NOT NULL,
    payload jsonb,
    reason character varying,
    active boolean DEFAULT true NOT NULL,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    created_by integer,
    ended_at timestamp(3) without time zone,
    ended_by integer
);

ALTER TABLE ONLY public.ranking_overrides FORCE ROW LEVEL SECURITY;


-- Name: ranking_overrides_id_seq; Type: SEQUENCE; Schema: public; Owner: -

CREATE SEQUENCE public.ranking_overrides_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


-- Name: ranking_overrides_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -

ALTER SEQUENCE public.ranking_overrides_id_seq OWNED BY public.ranking_overrides.id;


-- Name: ranking_sessions; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.ranking_sessions (
    session_id character varying(64) NOT NULL,
    admin_id integer NOT NULL,
    username character varying NOT NULL,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    expires_at timestamp(3) without time zone NOT NULL
);

ALTER TABLE ONLY public.ranking_sessions FORCE ROW LEVEL SECURITY;


-- Name: ranking_settings; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.ranking_settings (
    id integer DEFAULT 1 NOT NULL,
    title character varying,
    subtitle character varying,
    organisation character varying,
    logo_asset character varying,
    favicon_asset character varying,
    theme jsonb,
    columns jsonb,
    score_format jsonb,
    footer_text character varying,
    credits_text character varying,
    access_mode character varying DEFAULT 'public'::character varying NOT NULL,
    updated_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_by integer,
    credits jsonb,
    perspectives jsonb,
    display_name character varying,
    wording_overrides jsonb,
    CONSTRAINT ranking_settings_access_mode_check CHECK (((access_mode)::text = ANY ((ARRAY['public'::character varying, 'protected'::character varying])::text[])))
);

ALTER TABLE ONLY public.ranking_settings FORCE ROW LEVEL SECURITY;


-- Name: ranking_subchanges; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.ranking_subchanges (
    key character varying NOT NULL,
    submission character varying NOT NULL,
    "time" integer NOT NULL,
    score double precision,
    token boolean,
    extra jsonb,
    updated_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);

ALTER TABLE ONLY public.ranking_subchanges FORCE ROW LEVEL SECURITY;


-- Name: ranking_submissions; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.ranking_submissions (
    key character varying NOT NULL,
    "user" character varying NOT NULL,
    task character varying NOT NULL,
    "time" integer NOT NULL,
    updated_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);

ALTER TABLE ONLY public.ranking_submissions FORCE ROW LEVEL SECURITY;


-- Name: ranking_tasks; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.ranking_tasks (
    key character varying NOT NULL,
    name character varying NOT NULL,
    short_name character varying NOT NULL,
    contest character varying NOT NULL,
    max_score double precision NOT NULL,
    score_precision integer NOT NULL,
    extra_headers jsonb NOT NULL,
    display_order integer NOT NULL,
    score_mode character varying NOT NULL,
    updated_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    contest_id integer
);

ALTER TABLE ONLY public.ranking_tasks FORCE ROW LEVEL SECURITY;


-- Name: ranking_teams; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.ranking_teams (
    key character varying NOT NULL,
    name character varying NOT NULL,
    updated_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);

ALTER TABLE ONLY public.ranking_teams FORCE ROW LEVEL SECURITY;


-- Name: ranking_users; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.ranking_users (
    key character varying NOT NULL,
    f_name character varying NOT NULL,
    l_name character varying NOT NULL,
    team character varying,
    updated_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);

ALTER TABLE ONLY public.ranking_users FORCE ROW LEVEL SECURITY;


-- Name: security_blocks; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.security_blocks (
    id bigint NOT NULL,
    kind character varying NOT NULL,
    source character varying NOT NULL,
    ip character varying,
    subject character varying,
    detail jsonb,
    started_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    expires_at timestamp(3) without time zone,
    ended_at timestamp(3) without time zone,
    ended_by integer,
    active boolean DEFAULT true NOT NULL,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    surface_id integer
);

ALTER TABLE ONLY public.security_blocks FORCE ROW LEVEL SECURITY;


-- Name: security_blocks_id_seq; Type: SEQUENCE; Schema: public; Owner: -

CREATE SEQUENCE public.security_blocks_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


-- Name: security_blocks_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -

ALTER SEQUENCE public.security_blocks_id_seq OWNED BY public.security_blocks.id;


-- Name: security_finding_flips; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.security_finding_flips (
    id integer NOT NULL,
    finding_id integer NOT NULL,
    host character varying,
    severity character varying,
    finding_key character varying NOT NULL,
    from_verdict character varying NOT NULL,
    waiver_id integer NOT NULL,
    flipped_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    cleared_at timestamp(3) without time zone
);

ALTER TABLE ONLY public.security_finding_flips FORCE ROW LEVEL SECURITY;


-- Name: security_finding_flips_id_seq; Type: SEQUENCE; Schema: public; Owner: -

CREATE SEQUENCE public.security_finding_flips_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


-- Name: security_finding_flips_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -

ALTER SEQUENCE public.security_finding_flips_id_seq OWNED BY public.security_finding_flips.id;


-- Name: security_findings; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.security_findings (
    id integer NOT NULL,
    source character varying NOT NULL,
    key character varying NOT NULL,
    kind character varying NOT NULL,
    severity character varying,
    subject character varying NOT NULL,
    installed character varying,
    available character varying,
    title character varying,
    url character varying,
    host character varying,
    detail jsonb,
    first_seen timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    last_seen timestamp(3) without time zone NOT NULL,
    resolved_at timestamp(3) without time zone,
    reachability character varying DEFAULT 'unknown'::character varying NOT NULL
);

ALTER TABLE ONLY public.security_findings FORCE ROW LEVEL SECURITY;


-- Name: security_findings_id_seq; Type: SEQUENCE; Schema: public; Owner: -

CREATE SEQUENCE public.security_findings_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


-- Name: security_findings_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -

ALTER SEQUENCE public.security_findings_id_seq OWNED BY public.security_findings.id;


-- Name: security_host_modules; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.security_host_modules (
    host text NOT NULL,
    kernel_release character varying NOT NULL,
    loaded text[],
    blocked text[],
    recorded_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);

ALTER TABLE ONLY public.security_host_modules FORCE ROW LEVEL SECURITY;


-- Name: security_waivers; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.security_waivers (
    id integer NOT NULL,
    source character varying NOT NULL,
    match character varying NOT NULL,
    reason text NOT NULL,
    review_by timestamp(3) without time zone NOT NULL,
    created_by integer NOT NULL,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    ended_at timestamp(3) without time zone
);

ALTER TABLE ONLY public.security_waivers FORCE ROW LEVEL SECURITY;


-- Name: security_waivers_id_seq; Type: SEQUENCE; Schema: public; Owner: -

CREATE SEQUENCE public.security_waivers_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


-- Name: security_waivers_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -

ALTER SEQUENCE public.security_waivers_id_seq OWNED BY public.security_waivers.id;


-- Name: services; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.services (
    id integer NOT NULL,
    name character varying NOT NULL,
    role character varying NOT NULL,
    shard integer DEFAULT 0 NOT NULL,
    host character varying NOT NULL,
    http_port integer,
    rpc_port integer,
    db_profile character varying DEFAULT 'default'::character varying NOT NULL,
    contest_id integer,
    enabled boolean DEFAULT true NOT NULL,
    created_at timestamp(6) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) without time zone NOT NULL,
    image character varying,
    pull_policy character varying DEFAULT 'missing'::character varying NOT NULL
);

ALTER TABLE ONLY public.services FORCE ROW LEVEL SECURITY;


-- Name: services_id_seq; Type: SEQUENCE; Schema: public; Owner: -

CREATE SEQUENCE public.services_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


-- Name: services_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -

ALTER SEQUENCE public.services_id_seq OWNED BY public.services.id;


-- Name: statements; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.statements (
    id integer NOT NULL,
    task_id integer NOT NULL,
    language character varying NOT NULL,
    digest public.digest NOT NULL
);

ALTER TABLE ONLY public.statements FORCE ROW LEVEL SECURITY;


-- Name: statements_id_seq; Type: SEQUENCE; Schema: public; Owner: -

CREATE SEQUENCE public.statements_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


-- Name: statements_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -

ALTER SEQUENCE public.statements_id_seq OWNED BY public.statements.id;


-- Name: submission_results; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.submission_results (
    submission_id integer NOT NULL,
    dataset_id integer NOT NULL,
    compilation_outcome public.compilation_outcome,
    compilation_text character varying[] NOT NULL,
    compilation_tries integer NOT NULL,
    compilation_stdout character varying,
    compilation_stderr character varying,
    compilation_time double precision,
    compilation_wall_clock_time double precision,
    compilation_memory bigint,
    compilation_shard integer,
    compilation_sandbox_paths character varying[],
    compilation_sandbox_digests character varying[],
    evaluation_outcome public.evaluation_outcome,
    evaluation_tries integer NOT NULL,
    score double precision,
    score_details jsonb,
    scored_at timestamp without time zone,
    public_score double precision,
    public_score_details jsonb,
    ranking_score_details character varying[]
);

ALTER TABLE ONLY public.submission_results FORCE ROW LEVEL SECURITY;


-- Name: submissions; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.submissions (
    opaque_id bigint NOT NULL,
    id integer NOT NULL,
    participation_id integer NOT NULL,
    task_id integer NOT NULL,
    "timestamp" timestamp without time zone NOT NULL,
    language character varying,
    comment character varying NOT NULL,
    official boolean NOT NULL
);

ALTER TABLE ONLY public.submissions FORCE ROW LEVEL SECURITY;


-- Name: submissions_id_seq; Type: SEQUENCE; Schema: public; Owner: -

CREATE SEQUENCE public.submissions_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


-- Name: submissions_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -

ALTER SEQUENCE public.submissions_id_seq OWNED BY public.submissions.id;


-- Name: tasks; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.tasks (
    id integer NOT NULL,
    name public.codename NOT NULL,
    title character varying NOT NULL,
    submission_format public.filename_schema_array NOT NULL,
    primary_statements character varying[] NOT NULL,
    allowed_languages character varying[],
    token_mode public.token_mode NOT NULL,
    token_max_number integer,
    token_min_interval interval NOT NULL,
    token_gen_initial integer NOT NULL,
    token_gen_number integer NOT NULL,
    token_gen_interval interval NOT NULL,
    token_gen_max integer,
    max_submission_number integer,
    max_user_test_number integer,
    min_submission_interval interval,
    min_user_test_interval interval,
    evaluation_throttle_delay_s integer,
    feedback_level public.feedback_level NOT NULL,
    score_precision integer NOT NULL,
    score_mode public.score_mode NOT NULL,
    active_dataset_id integer,
    CONSTRAINT tasks_check CHECK ((token_gen_initial <= token_gen_max)),
    CONSTRAINT tasks_evaluation_throttle_delay_s_check CHECK ((evaluation_throttle_delay_s >= 0)),
    CONSTRAINT tasks_max_submission_number_check CHECK ((max_submission_number > 0)),
    CONSTRAINT tasks_max_user_test_number_check CHECK ((max_user_test_number > 0)),
    CONSTRAINT tasks_min_submission_interval_check CHECK ((min_submission_interval > '00:00:00'::interval)),
    CONSTRAINT tasks_min_user_test_interval_check CHECK ((min_user_test_interval > '00:00:00'::interval)),
    CONSTRAINT tasks_score_precision_check CHECK ((score_precision >= 0)),
    CONSTRAINT tasks_token_gen_initial_check CHECK ((token_gen_initial >= 0)),
    CONSTRAINT tasks_token_gen_interval_check CHECK ((token_gen_interval > '00:00:00'::interval)),
    CONSTRAINT tasks_token_gen_max_check CHECK ((token_gen_max > 0)),
    CONSTRAINT tasks_token_gen_number_check CHECK ((token_gen_number >= 0)),
    CONSTRAINT tasks_token_max_number_check CHECK ((token_max_number > 0)),
    CONSTRAINT tasks_token_min_interval_check CHECK ((token_min_interval >= '00:00:00'::interval))
);

ALTER TABLE ONLY public.tasks FORCE ROW LEVEL SECURITY;


-- Name: tasks_id_seq; Type: SEQUENCE; Schema: public; Owner: -

CREATE SEQUENCE public.tasks_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


-- Name: tasks_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -

ALTER SEQUENCE public.tasks_id_seq OWNED BY public.tasks.id;


-- Name: teams; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.teams (
    id integer NOT NULL,
    code public.codename NOT NULL,
    name character varying NOT NULL,
    registerable boolean NOT NULL,
    organization text,
    leader_id integer
);

ALTER TABLE ONLY public.teams FORCE ROW LEVEL SECURITY;


-- Name: teams_id_seq; Type: SEQUENCE; Schema: public; Owner: -

CREATE SEQUENCE public.teams_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


-- Name: teams_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -

ALTER SEQUENCE public.teams_id_seq OWNED BY public.teams.id;


-- Name: testcases; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.testcases (
    id integer NOT NULL,
    dataset_id integer NOT NULL,
    codename public.codename NOT NULL,
    public boolean NOT NULL,
    input public.digest NOT NULL,
    output public.digest NOT NULL
);

ALTER TABLE ONLY public.testcases FORCE ROW LEVEL SECURITY;


-- Name: testcases_id_seq; Type: SEQUENCE; Schema: public; Owner: -

CREATE SEQUENCE public.testcases_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


-- Name: testcases_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -

ALTER SEQUENCE public.testcases_id_seq OWNED BY public.testcases.id;


-- Name: tokens; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.tokens (
    id integer NOT NULL,
    submission_id integer NOT NULL,
    "timestamp" timestamp without time zone NOT NULL
);

ALTER TABLE ONLY public.tokens FORCE ROW LEVEL SECURITY;


-- Name: tokens_id_seq; Type: SEQUENCE; Schema: public; Owner: -

CREATE SEQUENCE public.tokens_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


-- Name: tokens_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -

ALTER SEQUENCE public.tokens_id_seq OWNED BY public.tokens.id;


-- Name: user_test_executables; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.user_test_executables (
    id integer NOT NULL,
    user_test_id integer NOT NULL,
    dataset_id integer NOT NULL,
    filename public.filename NOT NULL,
    digest public.digest NOT NULL
);

ALTER TABLE ONLY public.user_test_executables FORCE ROW LEVEL SECURITY;


-- Name: user_test_executables_id_seq; Type: SEQUENCE; Schema: public; Owner: -

CREATE SEQUENCE public.user_test_executables_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


-- Name: user_test_executables_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -

ALTER SEQUENCE public.user_test_executables_id_seq OWNED BY public.user_test_executables.id;


-- Name: user_test_files; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.user_test_files (
    id integer NOT NULL,
    user_test_id integer NOT NULL,
    filename public.filename_schema NOT NULL,
    digest public.digest NOT NULL
);

ALTER TABLE ONLY public.user_test_files FORCE ROW LEVEL SECURITY;


-- Name: user_test_files_id_seq; Type: SEQUENCE; Schema: public; Owner: -

CREATE SEQUENCE public.user_test_files_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


-- Name: user_test_files_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -

ALTER SEQUENCE public.user_test_files_id_seq OWNED BY public.user_test_files.id;


-- Name: user_test_managers; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.user_test_managers (
    id integer NOT NULL,
    user_test_id integer NOT NULL,
    filename public.filename NOT NULL,
    digest public.digest NOT NULL
);

ALTER TABLE ONLY public.user_test_managers FORCE ROW LEVEL SECURITY;


-- Name: user_test_managers_id_seq; Type: SEQUENCE; Schema: public; Owner: -

CREATE SEQUENCE public.user_test_managers_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


-- Name: user_test_managers_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -

ALTER SEQUENCE public.user_test_managers_id_seq OWNED BY public.user_test_managers.id;


-- Name: user_test_results; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.user_test_results (
    user_test_id integer NOT NULL,
    dataset_id integer NOT NULL,
    output public.digest,
    compilation_outcome character varying,
    compilation_text character varying[] NOT NULL,
    compilation_tries integer NOT NULL,
    compilation_stdout character varying,
    compilation_stderr character varying,
    compilation_time double precision,
    compilation_wall_clock_time double precision,
    compilation_memory bigint,
    compilation_shard integer,
    compilation_sandbox_paths character varying[],
    compilation_sandbox_digests character varying[],
    evaluation_outcome character varying,
    evaluation_text character varying[] NOT NULL,
    evaluation_tries integer NOT NULL,
    execution_time double precision,
    execution_wall_clock_time double precision,
    execution_memory bigint,
    evaluation_shard integer,
    evaluation_sandbox_paths character varying[],
    evaluation_sandbox_digests character varying[]
);

ALTER TABLE ONLY public.user_test_results FORCE ROW LEVEL SECURITY;


-- Name: user_tests; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.user_tests (
    id integer NOT NULL,
    participation_id integer NOT NULL,
    task_id integer NOT NULL,
    "timestamp" timestamp without time zone NOT NULL,
    language character varying,
    input public.digest NOT NULL
);

ALTER TABLE ONLY public.user_tests FORCE ROW LEVEL SECURITY;


-- Name: user_tests_id_seq; Type: SEQUENCE; Schema: public; Owner: -

CREATE SEQUENCE public.user_tests_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


-- Name: user_tests_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -

ALTER SEQUENCE public.user_tests_id_seq OWNED BY public.user_tests.id;


-- Name: username_policies; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.username_policies (
    id integer NOT NULL,
    scope public.username_policy_scope NOT NULL,
    scope_id integer NOT NULL,
    policy public.username_policy NOT NULL,
    updated_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_by integer
);

ALTER TABLE ONLY public.username_policies FORCE ROW LEVEL SECURITY;


-- Name: username_policies_id_seq; Type: SEQUENCE; Schema: public; Owner: -

CREATE SEQUENCE public.username_policies_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


-- Name: username_policies_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -

ALTER SEQUENCE public.username_policies_id_seq OWNED BY public.username_policies.id;


-- Name: users; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.users (
    id integer NOT NULL,
    first_name character varying NOT NULL,
    last_name character varying NOT NULL,
    username public.codename NOT NULL,
    password character varying NOT NULL,
    email character varying,
    timezone character varying,
    preferred_languages character varying[] NOT NULL,
    last_login_at timestamp without time zone,
    status text,
    organization text,
    country text
);

ALTER TABLE ONLY public.users FORCE ROW LEVEL SECURITY;


-- Name: users_id_seq; Type: SEQUENCE; Schema: public; Owner: -

CREATE SEQUENCE public.users_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


-- Name: users_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -

ALTER SEQUENCE public.users_id_seq OWNED BY public.users.id;


-- Name: wirings; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.wirings (
    id integer NOT NULL,
    from_service_id integer NOT NULL,
    to_service_id integer NOT NULL,
    relation character varying NOT NULL,
    enabled boolean DEFAULT true NOT NULL,
    created_at timestamp(6) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);

ALTER TABLE ONLY public.wirings FORCE ROW LEVEL SECURITY;


-- Name: wirings_id_seq; Type: SEQUENCE; Schema: public; Owner: -

CREATE SEQUENCE public.wirings_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


-- Name: wirings_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -

ALTER SEQUENCE public.wirings_id_seq OWNED BY public.wirings.id;


-- Name: admin_groups id; Type: DEFAULT; Schema: public; Owner: -

ALTER TABLE ONLY public.admin_groups ALTER COLUMN id SET DEFAULT nextval('public.admin_groups_id_seq'::regclass);


-- Name: admin_permission_overrides id; Type: DEFAULT; Schema: public; Owner: -

ALTER TABLE ONLY public.admin_permission_overrides ALTER COLUMN id SET DEFAULT nextval('public.admin_permission_overrides_id_seq'::regclass);


-- Name: admins id; Type: DEFAULT; Schema: public; Owner: -

ALTER TABLE ONLY public.admins ALTER COLUMN id SET DEFAULT nextval('public.admins_id_seq'::regclass);


-- Name: announcements id; Type: DEFAULT; Schema: public; Owner: -

ALTER TABLE ONLY public.announcements ALTER COLUMN id SET DEFAULT nextval('public.announcements_id_seq'::regclass);


-- Name: attachments id; Type: DEFAULT; Schema: public; Owner: -

ALTER TABLE ONLY public.attachments ALTER COLUMN id SET DEFAULT nextval('public.attachments_id_seq'::regclass);


-- Name: audit_log id; Type: DEFAULT; Schema: public; Owner: -

ALTER TABLE ONLY public.audit_log ALTER COLUMN id SET DEFAULT nextval('public.audit_log_id_seq'::regclass);


-- Name: audit_log_retention id; Type: DEFAULT; Schema: public; Owner: -

ALTER TABLE ONLY public.audit_log_retention ALTER COLUMN id SET DEFAULT nextval('public.audit_log_retention_id_seq'::regclass);


-- Name: contest_exposures id; Type: DEFAULT; Schema: public; Owner: -

ALTER TABLE ONLY public.contest_exposures ALTER COLUMN id SET DEFAULT nextval('public.contest_exposures_id_seq'::regclass);


-- Name: contest_usernames id; Type: DEFAULT; Schema: public; Owner: -

ALTER TABLE ONLY public.contest_usernames ALTER COLUMN id SET DEFAULT nextval('public.contest_usernames_id_seq'::regclass);


-- Name: contest_usernames_history id; Type: DEFAULT; Schema: public; Owner: -

ALTER TABLE ONLY public.contest_usernames_history ALTER COLUMN id SET DEFAULT nextval('public.contest_usernames_history_id_seq'::regclass);


-- Name: contestant_group_memberships id; Type: DEFAULT; Schema: public; Owner: -

ALTER TABLE ONLY public.contestant_group_memberships ALTER COLUMN id SET DEFAULT nextval('public.contestant_group_memberships_id_seq'::regclass);


-- Name: contestant_groups id; Type: DEFAULT; Schema: public; Owner: -

ALTER TABLE ONLY public.contestant_groups ALTER COLUMN id SET DEFAULT nextval('public.contestant_groups_id_seq'::regclass);


-- Name: contests id; Type: DEFAULT; Schema: public; Owner: -

ALTER TABLE ONLY public.contests ALTER COLUMN id SET DEFAULT nextval('public.contests_id_seq'::regclass);


-- Name: datasets id; Type: DEFAULT; Schema: public; Owner: -

ALTER TABLE ONLY public.datasets ALTER COLUMN id SET DEFAULT nextval('public.datasets_id_seq'::regclass);


-- Name: evaluations id; Type: DEFAULT; Schema: public; Owner: -

ALTER TABLE ONLY public.evaluations ALTER COLUMN id SET DEFAULT nextval('public.evaluations_id_seq'::regclass);


-- Name: executables id; Type: DEFAULT; Schema: public; Owner: -

ALTER TABLE ONLY public.executables ALTER COLUMN id SET DEFAULT nextval('public.executables_id_seq'::regclass);


-- Name: files id; Type: DEFAULT; Schema: public; Owner: -

ALTER TABLE ONLY public.files ALTER COLUMN id SET DEFAULT nextval('public.files_id_seq'::regclass);


-- Name: group_permissions id; Type: DEFAULT; Schema: public; Owner: -

ALTER TABLE ONLY public.group_permissions ALTER COLUMN id SET DEFAULT nextval('public.group_permissions_id_seq'::regclass);


-- Name: groups id; Type: DEFAULT; Schema: public; Owner: -

ALTER TABLE ONLY public.groups ALTER COLUMN id SET DEFAULT nextval('public.groups_id_seq'::regclass);


-- Name: login_surfaces id; Type: DEFAULT; Schema: public; Owner: -

ALTER TABLE ONLY public.login_surfaces ALTER COLUMN id SET DEFAULT nextval('public.login_surfaces_id_seq'::regclass);


-- Name: managers id; Type: DEFAULT; Schema: public; Owner: -

ALTER TABLE ONLY public.managers ALTER COLUMN id SET DEFAULT nextval('public.managers_id_seq'::regclass);


-- Name: messages id; Type: DEFAULT; Schema: public; Owner: -

ALTER TABLE ONLY public.messages ALTER COLUMN id SET DEFAULT nextval('public.messages_id_seq'::regclass);


-- Name: participations id; Type: DEFAULT; Schema: public; Owner: -

ALTER TABLE ONLY public.participations ALTER COLUMN id SET DEFAULT nextval('public.participations_id_seq'::regclass);


-- Name: permissions id; Type: DEFAULT; Schema: public; Owner: -

ALTER TABLE ONLY public.permissions ALTER COLUMN id SET DEFAULT nextval('public.permissions_id_seq'::regclass);


-- Name: questions id; Type: DEFAULT; Schema: public; Owner: -

ALTER TABLE ONLY public.questions ALTER COLUMN id SET DEFAULT nextval('public.questions_id_seq'::regclass);


-- Name: ranking_config id; Type: DEFAULT; Schema: public; Owner: -

ALTER TABLE ONLY public.ranking_config ALTER COLUMN id SET DEFAULT nextval('public.ranking_config_id_seq'::regclass);


-- Name: ranking_overrides id; Type: DEFAULT; Schema: public; Owner: -

ALTER TABLE ONLY public.ranking_overrides ALTER COLUMN id SET DEFAULT nextval('public.ranking_overrides_id_seq'::regclass);


-- Name: security_blocks id; Type: DEFAULT; Schema: public; Owner: -

ALTER TABLE ONLY public.security_blocks ALTER COLUMN id SET DEFAULT nextval('public.security_blocks_id_seq'::regclass);


-- Name: security_finding_flips id; Type: DEFAULT; Schema: public; Owner: -

ALTER TABLE ONLY public.security_finding_flips ALTER COLUMN id SET DEFAULT nextval('public.security_finding_flips_id_seq'::regclass);


-- Name: security_findings id; Type: DEFAULT; Schema: public; Owner: -

ALTER TABLE ONLY public.security_findings ALTER COLUMN id SET DEFAULT nextval('public.security_findings_id_seq'::regclass);


-- Name: security_waivers id; Type: DEFAULT; Schema: public; Owner: -

ALTER TABLE ONLY public.security_waivers ALTER COLUMN id SET DEFAULT nextval('public.security_waivers_id_seq'::regclass);


-- Name: services id; Type: DEFAULT; Schema: public; Owner: -

ALTER TABLE ONLY public.services ALTER COLUMN id SET DEFAULT nextval('public.services_id_seq'::regclass);


-- Name: statements id; Type: DEFAULT; Schema: public; Owner: -

ALTER TABLE ONLY public.statements ALTER COLUMN id SET DEFAULT nextval('public.statements_id_seq'::regclass);


-- Name: submissions id; Type: DEFAULT; Schema: public; Owner: -

ALTER TABLE ONLY public.submissions ALTER COLUMN id SET DEFAULT nextval('public.submissions_id_seq'::regclass);


-- Name: tasks id; Type: DEFAULT; Schema: public; Owner: -

ALTER TABLE ONLY public.tasks ALTER COLUMN id SET DEFAULT nextval('public.tasks_id_seq'::regclass);


-- Name: teams id; Type: DEFAULT; Schema: public; Owner: -

ALTER TABLE ONLY public.teams ALTER COLUMN id SET DEFAULT nextval('public.teams_id_seq'::regclass);


-- Name: testcases id; Type: DEFAULT; Schema: public; Owner: -

ALTER TABLE ONLY public.testcases ALTER COLUMN id SET DEFAULT nextval('public.testcases_id_seq'::regclass);


-- Name: tokens id; Type: DEFAULT; Schema: public; Owner: -

ALTER TABLE ONLY public.tokens ALTER COLUMN id SET DEFAULT nextval('public.tokens_id_seq'::regclass);


-- Name: user_test_executables id; Type: DEFAULT; Schema: public; Owner: -

ALTER TABLE ONLY public.user_test_executables ALTER COLUMN id SET DEFAULT nextval('public.user_test_executables_id_seq'::regclass);


-- Name: user_test_files id; Type: DEFAULT; Schema: public; Owner: -

ALTER TABLE ONLY public.user_test_files ALTER COLUMN id SET DEFAULT nextval('public.user_test_files_id_seq'::regclass);


-- Name: user_test_managers id; Type: DEFAULT; Schema: public; Owner: -

ALTER TABLE ONLY public.user_test_managers ALTER COLUMN id SET DEFAULT nextval('public.user_test_managers_id_seq'::regclass);


-- Name: user_tests id; Type: DEFAULT; Schema: public; Owner: -

ALTER TABLE ONLY public.user_tests ALTER COLUMN id SET DEFAULT nextval('public.user_tests_id_seq'::regclass);


-- Name: username_policies id; Type: DEFAULT; Schema: public; Owner: -

ALTER TABLE ONLY public.username_policies ALTER COLUMN id SET DEFAULT nextval('public.username_policies_id_seq'::regclass);


-- Name: users id; Type: DEFAULT; Schema: public; Owner: -

ALTER TABLE ONLY public.users ALTER COLUMN id SET DEFAULT nextval('public.users_id_seq'::regclass);


-- Name: wirings id; Type: DEFAULT; Schema: public; Owner: -

ALTER TABLE ONLY public.wirings ALTER COLUMN id SET DEFAULT nextval('public.wirings_id_seq'::regclass);


-- Name: _legacy_admin_permissions _legacy_admin_permissions_pkey; Type: CONSTRAINT; Schema: cms_legacy; Owner: -

ALTER TABLE ONLY cms_legacy._legacy_admin_permissions
    ADD CONSTRAINT _legacy_admin_permissions_pkey PRIMARY KEY (id);


-- Name: _prisma_migrations _prisma_migrations_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public._prisma_migrations
    ADD CONSTRAINT _prisma_migrations_pkey PRIMARY KEY (id);


-- Name: admin_groups admin_groups_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.admin_groups
    ADD CONSTRAINT admin_groups_pkey PRIMARY KEY (id);


-- Name: admin_permission_overrides admin_permission_overrides_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.admin_permission_overrides
    ADD CONSTRAINT admin_permission_overrides_pkey PRIMARY KEY (id);


-- Name: admins admins_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.admins
    ADD CONSTRAINT admins_pkey PRIMARY KEY (id);


-- Name: admins admins_username_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.admins
    ADD CONSTRAINT admins_username_key UNIQUE (username);


-- Name: announcements announcements_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.announcements
    ADD CONSTRAINT announcements_pkey PRIMARY KEY (id);


-- Name: attachments attachments_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.attachments
    ADD CONSTRAINT attachments_pkey PRIMARY KEY (id);


-- Name: attachments attachments_task_id_filename_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.attachments
    ADD CONSTRAINT attachments_task_id_filename_key UNIQUE (task_id, filename);


-- Name: audit_log audit_log_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.audit_log
    ADD CONSTRAINT audit_log_pkey PRIMARY KEY (id);


-- Name: audit_log_retention audit_log_retention_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.audit_log_retention
    ADD CONSTRAINT audit_log_retention_pkey PRIMARY KEY (id);


-- Name: backup_runs backup_runs_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.backup_runs
    ADD CONSTRAINT backup_runs_pkey PRIMARY KEY (id);


-- Name: backup_schedules backup_schedules_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.backup_schedules
    ADD CONSTRAINT backup_schedules_pkey PRIMARY KEY (id);


-- Name: contest_exposures contest_exposures_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.contest_exposures
    ADD CONSTRAINT contest_exposures_pkey PRIMARY KEY (id);


-- Name: contest_tasks contest_tasks_contest_id_num_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.contest_tasks
    ADD CONSTRAINT contest_tasks_contest_id_num_key UNIQUE (contest_id, num);


-- Name: contest_tasks contest_tasks_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.contest_tasks
    ADD CONSTRAINT contest_tasks_pkey PRIMARY KEY (contest_id, task_id);


-- Name: contest_teams contest_teams_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.contest_teams
    ADD CONSTRAINT contest_teams_pkey PRIMARY KEY (contest_id, team_id);


-- Name: contest_usernames_history contest_usernames_history_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.contest_usernames_history
    ADD CONSTRAINT contest_usernames_history_pkey PRIMARY KEY (id);


-- Name: contest_usernames contest_usernames_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.contest_usernames
    ADD CONSTRAINT contest_usernames_pkey PRIMARY KEY (id);


-- Name: contestant_group_memberships contestant_group_memberships_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.contestant_group_memberships
    ADD CONSTRAINT contestant_group_memberships_pkey PRIMARY KEY (id);


-- Name: contestant_groups contestant_groups_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.contestant_groups
    ADD CONSTRAINT contestant_groups_pkey PRIMARY KEY (id);


-- Name: contests contests_name_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.contests
    ADD CONSTRAINT contests_name_key UNIQUE (name);


-- Name: contests contests_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.contests
    ADD CONSTRAINT contests_pkey PRIMARY KEY (id);


-- Name: datasets datasets_id_task_id_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.datasets
    ADD CONSTRAINT datasets_id_task_id_key UNIQUE (id, task_id);


-- Name: datasets datasets_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.datasets
    ADD CONSTRAINT datasets_pkey PRIMARY KEY (id);


-- Name: datasets datasets_task_id_description_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.datasets
    ADD CONSTRAINT datasets_task_id_description_key UNIQUE (task_id, description);


-- Name: evaluations evaluations_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.evaluations
    ADD CONSTRAINT evaluations_pkey PRIMARY KEY (id);


-- Name: evaluations evaluations_submission_id_dataset_id_testcase_id_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.evaluations
    ADD CONSTRAINT evaluations_submission_id_dataset_id_testcase_id_key UNIQUE (submission_id, dataset_id, testcase_id);


-- Name: executables executables_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.executables
    ADD CONSTRAINT executables_pkey PRIMARY KEY (id);


-- Name: executables executables_submission_id_dataset_id_filename_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.executables
    ADD CONSTRAINT executables_submission_id_dataset_id_filename_key UNIQUE (submission_id, dataset_id, filename);


-- Name: files files_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.files
    ADD CONSTRAINT files_pkey PRIMARY KEY (id);


-- Name: files files_submission_id_filename_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.files
    ADD CONSTRAINT files_submission_id_filename_key UNIQUE (submission_id, filename);


-- Name: fsobjects fsobjects_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.fsobjects
    ADD CONSTRAINT fsobjects_pkey PRIMARY KEY (digest);


-- Name: group_permissions group_permissions_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.group_permissions
    ADD CONSTRAINT group_permissions_pkey PRIMARY KEY (id);


-- Name: groups groups_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.groups
    ADD CONSTRAINT groups_pkey PRIMARY KEY (id);


-- Name: login_surfaces login_surfaces_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.login_surfaces
    ADD CONSTRAINT login_surfaces_pkey PRIMARY KEY (id);


-- Name: managers managers_dataset_id_filename_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.managers
    ADD CONSTRAINT managers_dataset_id_filename_key UNIQUE (dataset_id, filename);


-- Name: managers managers_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.managers
    ADD CONSTRAINT managers_pkey PRIMARY KEY (id);


-- Name: messages messages_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.messages
    ADD CONSTRAINT messages_pkey PRIMARY KEY (id);


-- Name: monitor_targets monitor_targets_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.monitor_targets
    ADD CONSTRAINT monitor_targets_pkey PRIMARY KEY (id);


-- Name: submissions participation_opaque_unique; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.submissions
    ADD CONSTRAINT participation_opaque_unique UNIQUE (participation_id, opaque_id);


-- Name: participations participations_contest_id_user_id_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.participations
    ADD CONSTRAINT participations_contest_id_user_id_key UNIQUE (contest_id, user_id);


-- Name: participations participations_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.participations
    ADD CONSTRAINT participations_pkey PRIMARY KEY (id);


-- Name: permissions permissions_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.permissions
    ADD CONSTRAINT permissions_pkey PRIMARY KEY (id);


-- Name: questions questions_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.questions
    ADD CONSTRAINT questions_pkey PRIMARY KEY (id);


-- Name: ranking_config ranking_config_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.ranking_config
    ADD CONSTRAINT ranking_config_pkey PRIMARY KEY (id);


-- Name: ranking_contests ranking_contests_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.ranking_contests
    ADD CONSTRAINT ranking_contests_pkey PRIMARY KEY (key);


-- Name: ranking_hidden ranking_hidden_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.ranking_hidden
    ADD CONSTRAINT ranking_hidden_pkey PRIMARY KEY (key, contest_id);


-- Name: ranking_overrides ranking_overrides_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.ranking_overrides
    ADD CONSTRAINT ranking_overrides_pkey PRIMARY KEY (id);


-- Name: ranking_sessions ranking_sessions_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.ranking_sessions
    ADD CONSTRAINT ranking_sessions_pkey PRIMARY KEY (session_id);


-- Name: ranking_settings ranking_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.ranking_settings
    ADD CONSTRAINT ranking_settings_pkey PRIMARY KEY (id);


-- Name: ranking_subchanges ranking_subchanges_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.ranking_subchanges
    ADD CONSTRAINT ranking_subchanges_pkey PRIMARY KEY (key);


-- Name: ranking_submissions ranking_submissions_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.ranking_submissions
    ADD CONSTRAINT ranking_submissions_pkey PRIMARY KEY (key);


-- Name: ranking_tasks ranking_tasks_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.ranking_tasks
    ADD CONSTRAINT ranking_tasks_pkey PRIMARY KEY (key);


-- Name: ranking_teams ranking_teams_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.ranking_teams
    ADD CONSTRAINT ranking_teams_pkey PRIMARY KEY (key);


-- Name: ranking_users ranking_users_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.ranking_users
    ADD CONSTRAINT ranking_users_pkey PRIMARY KEY (key);


-- Name: security_blocks security_blocks_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.security_blocks
    ADD CONSTRAINT security_blocks_pkey PRIMARY KEY (id);


-- Name: security_finding_flips security_finding_flips_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.security_finding_flips
    ADD CONSTRAINT security_finding_flips_pkey PRIMARY KEY (id);


-- Name: security_findings security_findings_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.security_findings
    ADD CONSTRAINT security_findings_pkey PRIMARY KEY (id);


-- Name: security_host_modules security_host_modules_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.security_host_modules
    ADD CONSTRAINT security_host_modules_pkey PRIMARY KEY (host);


-- Name: security_waivers security_waivers_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.security_waivers
    ADD CONSTRAINT security_waivers_pkey PRIMARY KEY (id);


-- Name: services services_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.services
    ADD CONSTRAINT services_pkey PRIMARY KEY (id);


-- Name: statements statements_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.statements
    ADD CONSTRAINT statements_pkey PRIMARY KEY (id);


-- Name: statements statements_task_id_language_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.statements
    ADD CONSTRAINT statements_task_id_language_key UNIQUE (task_id, language);


-- Name: submission_results submission_results_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.submission_results
    ADD CONSTRAINT submission_results_pkey PRIMARY KEY (submission_id, dataset_id);


-- Name: submissions submissions_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.submissions
    ADD CONSTRAINT submissions_pkey PRIMARY KEY (id);


-- Name: tasks tasks_name_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.tasks
    ADD CONSTRAINT tasks_name_key UNIQUE (name);


-- Name: tasks tasks_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.tasks
    ADD CONSTRAINT tasks_pkey PRIMARY KEY (id);


-- Name: teams teams_code_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.teams
    ADD CONSTRAINT teams_code_key UNIQUE (code);


-- Name: teams teams_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.teams
    ADD CONSTRAINT teams_pkey PRIMARY KEY (id);


-- Name: testcases testcases_dataset_id_codename_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.testcases
    ADD CONSTRAINT testcases_dataset_id_codename_key UNIQUE (dataset_id, codename);


-- Name: testcases testcases_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.testcases
    ADD CONSTRAINT testcases_pkey PRIMARY KEY (id);


-- Name: tokens tokens_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.tokens
    ADD CONSTRAINT tokens_pkey PRIMARY KEY (id);


-- Name: tokens tokens_submission_id_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.tokens
    ADD CONSTRAINT tokens_submission_id_key UNIQUE (submission_id);


-- Name: user_test_executables user_test_executables_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.user_test_executables
    ADD CONSTRAINT user_test_executables_pkey PRIMARY KEY (id);


-- Name: user_test_executables user_test_executables_user_test_id_dataset_id_filename_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.user_test_executables
    ADD CONSTRAINT user_test_executables_user_test_id_dataset_id_filename_key UNIQUE (user_test_id, dataset_id, filename);


-- Name: user_test_files user_test_files_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.user_test_files
    ADD CONSTRAINT user_test_files_pkey PRIMARY KEY (id);


-- Name: user_test_files user_test_files_user_test_id_filename_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.user_test_files
    ADD CONSTRAINT user_test_files_user_test_id_filename_key UNIQUE (user_test_id, filename);


-- Name: user_test_managers user_test_managers_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.user_test_managers
    ADD CONSTRAINT user_test_managers_pkey PRIMARY KEY (id);


-- Name: user_test_managers user_test_managers_user_test_id_filename_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.user_test_managers
    ADD CONSTRAINT user_test_managers_user_test_id_filename_key UNIQUE (user_test_id, filename);


-- Name: user_test_results user_test_results_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.user_test_results
    ADD CONSTRAINT user_test_results_pkey PRIMARY KEY (user_test_id, dataset_id);


-- Name: user_tests user_tests_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.user_tests
    ADD CONSTRAINT user_tests_pkey PRIMARY KEY (id);


-- Name: username_policies username_policies_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.username_policies
    ADD CONSTRAINT username_policies_pkey PRIMARY KEY (id);


-- Name: users users_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_pkey PRIMARY KEY (id);


-- Name: users users_username_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_username_key UNIQUE (username);


-- Name: wirings wirings_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.wirings
    ADD CONSTRAINT wirings_pkey PRIMARY KEY (id);


-- Name: admin_groups_admin_id_group_id_key; Type: INDEX; Schema: public; Owner: -

CREATE UNIQUE INDEX admin_groups_admin_id_group_id_key ON public.admin_groups USING btree (admin_id, group_id);


-- Name: admin_permission_overrides_admin_id_permission_id_key; Type: INDEX; Schema: public; Owner: -

CREATE UNIQUE INDEX admin_permission_overrides_admin_id_permission_id_key ON public.admin_permission_overrides USING btree (admin_id, permission_id);


-- Name: backup_schedules_name_key; Type: INDEX; Schema: public; Owner: -

CREATE UNIQUE INDEX backup_schedules_name_key ON public.backup_schedules USING btree (name);


-- Name: contest_exposures_service_id_hostname_path_key; Type: INDEX; Schema: public; Owner: -

CREATE UNIQUE INDEX contest_exposures_service_id_hostname_path_key ON public.contest_exposures USING btree (service_id, hostname, path);


-- Name: contest_usernames_contest_id_username_key; Type: INDEX; Schema: public; Owner: -

CREATE UNIQUE INDEX contest_usernames_contest_id_username_key ON public.contest_usernames USING btree (contest_id, username);


-- Name: contest_usernames_participation_id_key; Type: INDEX; Schema: public; Owner: -

CREATE UNIQUE INDEX contest_usernames_participation_id_key ON public.contest_usernames USING btree (participation_id);


-- Name: contestant_group_memberships_user_id_group_id_key; Type: INDEX; Schema: public; Owner: -

CREATE UNIQUE INDEX contestant_group_memberships_user_id_group_id_key ON public.contestant_group_memberships USING btree (user_id, group_id);


-- Name: contestant_groups_name_key; Type: INDEX; Schema: public; Owner: -

CREATE UNIQUE INDEX contestant_groups_name_key ON public.contestant_groups USING btree (name);


-- Name: contests_single_active_key; Type: INDEX; Schema: public; Owner: -

CREATE UNIQUE INDEX contests_single_active_key ON public.contests USING btree (is_active) WHERE is_active;


-- Name: group_permissions_group_id_permission_id_key; Type: INDEX; Schema: public; Owner: -

CREATE UNIQUE INDEX group_permissions_group_id_permission_id_key ON public.group_permissions USING btree (group_id, permission_id);


-- Name: groups_name_key; Type: INDEX; Schema: public; Owner: -

CREATE UNIQUE INDEX groups_name_key ON public.groups USING btree (name);


-- Name: ix_admin_groups_admin_id; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_admin_groups_admin_id ON public.admin_groups USING btree (admin_id);


-- Name: ix_admin_groups_group_id; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_admin_groups_group_id ON public.admin_groups USING btree (group_id);


-- Name: ix_admin_permission_overrides_admin_id; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_admin_permission_overrides_admin_id ON public.admin_permission_overrides USING btree (admin_id);


-- Name: ix_announcements_admin_id; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_announcements_admin_id ON public.announcements USING btree (admin_id);


-- Name: ix_announcements_contest_id; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_announcements_contest_id ON public.announcements USING btree (contest_id);


-- Name: ix_attachments_task_id; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_attachments_task_id ON public.attachments USING btree (task_id);


-- Name: ix_audit_log_actor_id; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_audit_log_actor_id ON public.audit_log USING btree (actor_id);


-- Name: ix_audit_log_entity; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_audit_log_entity ON public.audit_log USING btree (entity);


-- Name: ix_audit_log_retention_performed_at; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_audit_log_retention_performed_at ON public.audit_log_retention USING btree (performed_at);


-- Name: ix_audit_log_timestamp; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_audit_log_timestamp ON public.audit_log USING btree ("timestamp");


-- Name: ix_backup_runs_started_at; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_backup_runs_started_at ON public.backup_runs USING btree ("startedAt");


-- Name: ix_backup_schedules_enabled_next_run_at; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_backup_schedules_enabled_next_run_at ON public.backup_schedules USING btree (enabled, "nextRunAt");


-- Name: ix_contest_exposures_service_id; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_contest_exposures_service_id ON public.contest_exposures USING btree (service_id);


-- Name: ix_contest_tasks_task_id; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_contest_tasks_task_id ON public.contest_tasks USING btree (task_id);


-- Name: ix_contest_teams_team_id; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_contest_teams_team_id ON public.contest_teams USING btree (team_id);


-- Name: ix_contest_usernames_contest_id; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_contest_usernames_contest_id ON public.contest_usernames USING btree (contest_id);


-- Name: ix_contest_usernames_history_contest_id; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_contest_usernames_history_contest_id ON public.contest_usernames_history USING btree (contest_id);


-- Name: ix_contest_usernames_history_set_by_admin_id; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_contest_usernames_history_set_by_admin_id ON public.contest_usernames_history USING btree (set_by_admin_id);


-- Name: ix_contest_usernames_history_user_id; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_contest_usernames_history_user_id ON public.contest_usernames_history USING btree (user_id);


-- Name: ix_contest_usernames_updated_by_admin_id; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_contest_usernames_updated_by_admin_id ON public.contest_usernames USING btree (updated_by_admin_id);


-- Name: ix_contest_usernames_user_id; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_contest_usernames_user_id ON public.contest_usernames USING btree (user_id);


-- Name: ix_contestant_group_memberships_group_id; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_contestant_group_memberships_group_id ON public.contestant_group_memberships USING btree (group_id);


-- Name: ix_contestant_group_memberships_user_id; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_contestant_group_memberships_user_id ON public.contestant_group_memberships USING btree (user_id);


-- Name: ix_evaluations_dataset_id; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_evaluations_dataset_id ON public.evaluations USING btree (dataset_id);


-- Name: ix_evaluations_submission_id; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_evaluations_submission_id ON public.evaluations USING btree (submission_id);


-- Name: ix_evaluations_testcase_id; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_evaluations_testcase_id ON public.evaluations USING btree (testcase_id);


-- Name: ix_executables_dataset_id; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_executables_dataset_id ON public.executables USING btree (dataset_id);


-- Name: ix_executables_submission_id; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_executables_submission_id ON public.executables USING btree (submission_id);


-- Name: ix_files_submission_id; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_files_submission_id ON public.files USING btree (submission_id);


-- Name: ix_group_permissions_group_id; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_group_permissions_group_id ON public.group_permissions USING btree (group_id);


-- Name: ix_group_permissions_permission_id; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_group_permissions_permission_id ON public.group_permissions USING btree (permission_id);


-- Name: ix_managers_dataset_id; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_managers_dataset_id ON public.managers USING btree (dataset_id);


-- Name: ix_messages_admin_id; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_messages_admin_id ON public.messages USING btree (admin_id);


-- Name: ix_messages_participation_id; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_messages_participation_id ON public.messages USING btree (participation_id);


-- Name: ix_participations_contest_id; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_participations_contest_id ON public.participations USING btree (contest_id);


-- Name: ix_participations_user_id; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_participations_user_id ON public.participations USING btree (user_id);


-- Name: ix_permissions_module; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_permissions_module ON public.permissions USING btree (module);


-- Name: ix_questions_admin_id; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_questions_admin_id ON public.questions USING btree (admin_id);


-- Name: ix_questions_participation_id; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_questions_participation_id ON public.questions USING btree (participation_id);


-- Name: ix_ranking_config_active; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_ranking_config_active ON public.ranking_config USING btree (active);


-- Name: ix_ranking_config_target; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_ranking_config_target ON public.ranking_config USING btree (target_kind, target_key);


-- Name: ix_ranking_contests_contest_id; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_ranking_contests_contest_id ON public.ranking_contests USING btree (contest_id);


-- Name: ix_ranking_hidden_contest; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_ranking_hidden_contest ON public.ranking_hidden USING btree (contest_id);


-- Name: ix_ranking_overrides_active; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_ranking_overrides_active ON public.ranking_overrides USING btree (active);


-- Name: ix_ranking_overrides_contest; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_ranking_overrides_contest ON public.ranking_overrides USING btree (contest_id, active, target_kind);


-- Name: ix_ranking_overrides_target; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_ranking_overrides_target ON public.ranking_overrides USING btree (target_kind, target_key);


-- Name: ix_ranking_sessions_admin_id; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_ranking_sessions_admin_id ON public.ranking_sessions USING btree (admin_id);


-- Name: ix_ranking_sessions_expires_at; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_ranking_sessions_expires_at ON public.ranking_sessions USING btree (expires_at);


-- Name: ix_ranking_subchanges_submission; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_ranking_subchanges_submission ON public.ranking_subchanges USING btree (submission);


-- Name: ix_ranking_subchanges_time; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_ranking_subchanges_time ON public.ranking_subchanges USING btree ("time");


-- Name: ix_ranking_submissions_time; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_ranking_submissions_time ON public.ranking_submissions USING btree ("time");


-- Name: ix_ranking_submissions_user_task; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_ranking_submissions_user_task ON public.ranking_submissions USING btree ("user", task);


-- Name: ix_ranking_tasks_contest; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_ranking_tasks_contest ON public.ranking_tasks USING btree (contest);


-- Name: ix_ranking_tasks_contest_id; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_ranking_tasks_contest_id ON public.ranking_tasks USING btree (contest_id);


-- Name: ix_ranking_tasks_order; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_ranking_tasks_order ON public.ranking_tasks USING btree (display_order);


-- Name: ix_ranking_users_team; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_ranking_users_team ON public.ranking_users USING btree (team);


-- Name: ix_security_blocks_active_kind; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_security_blocks_active_kind ON public.security_blocks USING btree (active, kind);


-- Name: ix_security_blocks_ip; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_security_blocks_ip ON public.security_blocks USING btree (ip);


-- Name: ix_security_blocks_started_at; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_security_blocks_started_at ON public.security_blocks USING btree (started_at);


-- Name: ix_security_blocks_surface_id; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_security_blocks_surface_id ON public.security_blocks USING btree (surface_id);


-- Name: ix_services_contest_id; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_services_contest_id ON public.services USING btree (contest_id);


-- Name: ix_services_role; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_services_role ON public.services USING btree (role);


-- Name: ix_services_role_shard; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_services_role_shard ON public.services USING btree (role, shard);


-- Name: ix_statements_task_id; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_statements_task_id ON public.statements USING btree (task_id);


-- Name: ix_submissions_participation_id; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_submissions_participation_id ON public.submissions USING btree (participation_id);


-- Name: ix_submissions_task_id; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_submissions_task_id ON public.submissions USING btree (task_id);


-- Name: ix_testcases_dataset_id; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_testcases_dataset_id ON public.testcases USING btree (dataset_id);


-- Name: ix_tokens_submission_id; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_tokens_submission_id ON public.tokens USING btree (submission_id);


-- Name: ix_user_test_executables_dataset_id; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_user_test_executables_dataset_id ON public.user_test_executables USING btree (dataset_id);


-- Name: ix_user_test_executables_user_test_id; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_user_test_executables_user_test_id ON public.user_test_executables USING btree (user_test_id);


-- Name: ix_user_test_files_user_test_id; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_user_test_files_user_test_id ON public.user_test_files USING btree (user_test_id);


-- Name: ix_user_test_managers_user_test_id; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_user_test_managers_user_test_id ON public.user_test_managers USING btree (user_test_id);


-- Name: ix_user_tests_participation_id; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_user_tests_participation_id ON public.user_tests USING btree (participation_id);


-- Name: ix_user_tests_task_id; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_user_tests_task_id ON public.user_tests USING btree (task_id);


-- Name: ix_username_policies_scope_id; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_username_policies_scope_id ON public.username_policies USING btree (scope_id);


-- Name: ix_username_policies_updated_by; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_username_policies_updated_by ON public.username_policies USING btree (updated_by);


-- Name: ix_wirings_from_service_id; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_wirings_from_service_id ON public.wirings USING btree (from_service_id);


-- Name: ix_wirings_to_service_id; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_wirings_to_service_id ON public.wirings USING btree (to_service_id);


-- Name: login_surfaces_key_key; Type: INDEX; Schema: public; Owner: -

CREATE UNIQUE INDEX login_surfaces_key_key ON public.login_surfaces USING btree (key);


-- Name: permissions_key_key; Type: INDEX; Schema: public; Owner: -

CREATE UNIQUE INDEX permissions_key_key ON public.permissions USING btree (key);


-- Name: security_finding_flips_cleared_at_host_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX security_finding_flips_cleared_at_host_idx ON public.security_finding_flips USING btree (cleared_at, host);


-- Name: security_finding_flips_cleared_at_severity_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX security_finding_flips_cleared_at_severity_idx ON public.security_finding_flips USING btree (cleared_at, severity);


-- Name: security_finding_flips_finding_id_key; Type: INDEX; Schema: public; Owner: -

CREATE UNIQUE INDEX security_finding_flips_finding_id_key ON public.security_finding_flips USING btree (finding_id);


-- Name: security_findings_open_first_seen_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX security_findings_open_first_seen_idx ON public.security_findings USING btree (first_seen) WHERE (resolved_at IS NULL);


-- Name: security_findings_open_fix_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX security_findings_open_fix_idx ON public.security_findings USING btree (source) WHERE ((resolved_at IS NULL) AND (available IS NOT NULL));


-- Name: security_findings_open_last_seen_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX security_findings_open_last_seen_idx ON public.security_findings USING btree (last_seen DESC, id) WHERE (resolved_at IS NULL);


-- Name: security_findings_open_reachability_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX security_findings_open_reachability_idx ON public.security_findings USING btree (reachability, last_seen DESC, id) WHERE (resolved_at IS NULL);


-- Name: security_findings_open_source_severity_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX security_findings_open_source_severity_idx ON public.security_findings USING btree (source, severity) WHERE (resolved_at IS NULL);


-- Name: security_findings_resolved_at_severity_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX security_findings_resolved_at_severity_idx ON public.security_findings USING btree (resolved_at, severity);


-- Name: security_findings_source_key_key; Type: INDEX; Schema: public; Owner: -

CREATE UNIQUE INDEX security_findings_source_key_key ON public.security_findings USING btree (source, key);


-- Name: security_waivers_source_match_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX security_waivers_source_match_idx ON public.security_waivers USING btree (source, match);


-- Name: services_name_key; Type: INDEX; Schema: public; Owner: -

CREATE UNIQUE INDEX services_name_key ON public.services USING btree (name);


-- Name: username_policies_scope_scope_id_key; Type: INDEX; Schema: public; Owner: -

CREATE UNIQUE INDEX username_policies_scope_scope_id_key ON public.username_policies USING btree (scope, scope_id);


-- Name: wirings_from_service_id_to_service_id_relation_key; Type: INDEX; Schema: public; Owner: -

CREATE UNIQUE INDEX wirings_from_service_id_to_service_id_relation_key ON public.wirings USING btree (from_service_id, to_service_id, relation);


-- Name: admin_groups cms_admin_groups_revoke_ranking_sessions; Type: TRIGGER; Schema: public; Owner: -

CREATE TRIGGER cms_admin_groups_revoke_ranking_sessions AFTER INSERT OR DELETE OR UPDATE ON public.admin_groups FOR EACH ROW EXECUTE FUNCTION public.cms_revoke_ranking_sessions_for_member();


-- Name: admin_permission_overrides cms_admin_overrides_revoke_ranking_sessions; Type: TRIGGER; Schema: public; Owner: -

CREATE TRIGGER cms_admin_overrides_revoke_ranking_sessions AFTER INSERT OR DELETE OR UPDATE ON public.admin_permission_overrides FOR EACH ROW EXECUTE FUNCTION public.cms_revoke_ranking_sessions_for_member();


-- Name: admins cms_admin_security_audit; Type: TRIGGER; Schema: public; Owner: -

CREATE TRIGGER cms_admin_security_audit AFTER INSERT OR DELETE OR UPDATE ON public.admins FOR EACH ROW EXECUTE FUNCTION public.cms_admin_security_audit();


-- Name: admins cms_admins_revoke_ranking_sessions; Type: TRIGGER; Schema: public; Owner: -

CREATE TRIGGER cms_admins_revoke_ranking_sessions AFTER UPDATE OF authentication, enabled, username ON public.admins FOR EACH ROW EXECUTE FUNCTION public.cms_revoke_ranking_sessions_for_admin_row();


-- Name: audit_log cms_audit_log_append_only; Type: TRIGGER; Schema: public; Owner: -

CREATE TRIGGER cms_audit_log_append_only BEFORE DELETE OR UPDATE ON public.audit_log FOR EACH ROW EXECUTE FUNCTION public.cms_audit_log_guard();


-- Name: audit_log cms_audit_log_no_bulk_write; Type: TRIGGER; Schema: public; Owner: -

CREATE TRIGGER cms_audit_log_no_bulk_write BEFORE DELETE OR UPDATE ON public.audit_log FOR EACH STATEMENT EXECUTE FUNCTION public.cms_audit_log_statement_guard();


-- Name: audit_log cms_audit_log_no_truncate; Type: TRIGGER; Schema: public; Owner: -

CREATE TRIGGER cms_audit_log_no_truncate BEFORE TRUNCATE ON public.audit_log FOR EACH STATEMENT EXECUTE FUNCTION public.cms_audit_log_guard();


-- Name: audit_log_retention cms_audit_retention_append_only; Type: TRIGGER; Schema: public; Owner: -

CREATE TRIGGER cms_audit_retention_append_only BEFORE DELETE OR UPDATE ON public.audit_log_retention FOR EACH ROW EXECUTE FUNCTION public.cms_audit_anchor_guard();


-- Name: audit_log_retention cms_audit_retention_no_truncate; Type: TRIGGER; Schema: public; Owner: -

CREATE TRIGGER cms_audit_retention_no_truncate BEFORE TRUNCATE ON public.audit_log_retention FOR EACH STATEMENT EXECUTE FUNCTION public.cms_audit_anchor_guard();


-- Name: ranking_config ranking_control_notify_config; Type: TRIGGER; Schema: public; Owner: -

CREATE TRIGGER ranking_control_notify_config AFTER INSERT OR DELETE OR UPDATE ON public.ranking_config FOR EACH ROW EXECUTE FUNCTION public.ranking_control_notify();


-- Name: ranking_overrides ranking_control_notify_overrides; Type: TRIGGER; Schema: public; Owner: -

CREATE TRIGGER ranking_control_notify_overrides AFTER INSERT OR DELETE OR UPDATE ON public.ranking_overrides FOR EACH ROW EXECUTE FUNCTION public.ranking_control_notify();


-- Name: ranking_settings ranking_control_notify_settings; Type: TRIGGER; Schema: public; Owner: -

CREATE TRIGGER ranking_control_notify_settings AFTER INSERT OR DELETE OR UPDATE ON public.ranking_settings FOR EACH ROW EXECUTE FUNCTION public.ranking_control_notify();


-- Name: ranking_contests ranking_notify_contests; Type: TRIGGER; Schema: public; Owner: -

CREATE TRIGGER ranking_notify_contests AFTER INSERT OR DELETE OR UPDATE ON public.ranking_contests FOR EACH ROW EXECUTE FUNCTION public.ranking_notify();


-- Name: ranking_hidden ranking_notify_hidden; Type: TRIGGER; Schema: public; Owner: -

CREATE TRIGGER ranking_notify_hidden AFTER INSERT OR DELETE OR UPDATE ON public.ranking_hidden FOR EACH ROW EXECUTE FUNCTION public.ranking_notify();


-- Name: ranking_subchanges ranking_notify_subchanges; Type: TRIGGER; Schema: public; Owner: -

CREATE TRIGGER ranking_notify_subchanges AFTER INSERT OR DELETE OR UPDATE ON public.ranking_subchanges FOR EACH ROW EXECUTE FUNCTION public.ranking_notify();


-- Name: ranking_submissions ranking_notify_submissions; Type: TRIGGER; Schema: public; Owner: -

CREATE TRIGGER ranking_notify_submissions AFTER INSERT OR DELETE OR UPDATE ON public.ranking_submissions FOR EACH ROW EXECUTE FUNCTION public.ranking_notify();


-- Name: ranking_tasks ranking_notify_tasks; Type: TRIGGER; Schema: public; Owner: -

CREATE TRIGGER ranking_notify_tasks AFTER INSERT OR DELETE OR UPDATE ON public.ranking_tasks FOR EACH ROW EXECUTE FUNCTION public.ranking_notify();


-- Name: ranking_teams ranking_notify_teams; Type: TRIGGER; Schema: public; Owner: -

CREATE TRIGGER ranking_notify_teams AFTER INSERT OR DELETE OR UPDATE ON public.ranking_teams FOR EACH ROW EXECUTE FUNCTION public.ranking_notify();


-- Name: ranking_users ranking_notify_users; Type: TRIGGER; Schema: public; Owner: -

CREATE TRIGGER ranking_notify_users AFTER INSERT OR DELETE OR UPDATE ON public.ranking_users FOR EACH ROW EXECUTE FUNCTION public.ranking_notify();


-- Name: admin_groups admin_groups_admin_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.admin_groups
    ADD CONSTRAINT admin_groups_admin_id_fkey FOREIGN KEY (admin_id) REFERENCES public.admins(id) ON UPDATE CASCADE ON DELETE CASCADE;


-- Name: admin_groups admin_groups_group_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.admin_groups
    ADD CONSTRAINT admin_groups_group_id_fkey FOREIGN KEY (group_id) REFERENCES public.groups(id) ON UPDATE CASCADE ON DELETE CASCADE;


-- Name: admin_permission_overrides admin_permission_overrides_admin_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.admin_permission_overrides
    ADD CONSTRAINT admin_permission_overrides_admin_id_fkey FOREIGN KEY (admin_id) REFERENCES public.admins(id) ON UPDATE CASCADE ON DELETE CASCADE;


-- Name: admin_permission_overrides admin_permission_overrides_permission_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.admin_permission_overrides
    ADD CONSTRAINT admin_permission_overrides_permission_id_fkey FOREIGN KEY (permission_id) REFERENCES public.permissions(id) ON UPDATE CASCADE ON DELETE CASCADE;


-- Name: announcements announcements_admin_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.announcements
    ADD CONSTRAINT announcements_admin_id_fkey FOREIGN KEY (admin_id) REFERENCES public.admins(id) ON UPDATE CASCADE ON DELETE SET NULL;


-- Name: announcements announcements_contest_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.announcements
    ADD CONSTRAINT announcements_contest_id_fkey FOREIGN KEY (contest_id) REFERENCES public.contests(id) ON UPDATE CASCADE ON DELETE CASCADE;


-- Name: attachments attachments_task_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.attachments
    ADD CONSTRAINT attachments_task_id_fkey FOREIGN KEY (task_id) REFERENCES public.tasks(id) ON UPDATE CASCADE ON DELETE CASCADE;


-- Name: audit_log audit_log_actor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.audit_log
    ADD CONSTRAINT audit_log_actor_id_fkey FOREIGN KEY (actor_id) REFERENCES public.admins(id) ON UPDATE CASCADE ON DELETE SET NULL;


-- Name: contest_exposures contest_exposures_service_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.contest_exposures
    ADD CONSTRAINT contest_exposures_service_id_fkey FOREIGN KEY (service_id) REFERENCES public.services(id) ON UPDATE CASCADE ON DELETE CASCADE;


-- Name: contest_tasks contest_tasks_contest_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.contest_tasks
    ADD CONSTRAINT contest_tasks_contest_id_fkey FOREIGN KEY (contest_id) REFERENCES public.contests(id) ON UPDATE CASCADE ON DELETE CASCADE;


-- Name: contest_tasks contest_tasks_task_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.contest_tasks
    ADD CONSTRAINT contest_tasks_task_id_fkey FOREIGN KEY (task_id) REFERENCES public.tasks(id) ON UPDATE CASCADE ON DELETE CASCADE;


-- Name: contest_teams contest_teams_contest_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.contest_teams
    ADD CONSTRAINT contest_teams_contest_id_fkey FOREIGN KEY (contest_id) REFERENCES public.contests(id) ON UPDATE CASCADE ON DELETE CASCADE;


-- Name: contest_teams contest_teams_team_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.contest_teams
    ADD CONSTRAINT contest_teams_team_id_fkey FOREIGN KEY (team_id) REFERENCES public.teams(id) ON UPDATE CASCADE ON DELETE CASCADE;


-- Name: contest_usernames contest_usernames_contest_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.contest_usernames
    ADD CONSTRAINT contest_usernames_contest_id_fkey FOREIGN KEY (contest_id) REFERENCES public.contests(id) ON UPDATE CASCADE ON DELETE CASCADE;


-- Name: contest_usernames_history contest_usernames_history_set_by_admin_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.contest_usernames_history
    ADD CONSTRAINT contest_usernames_history_set_by_admin_id_fkey FOREIGN KEY (set_by_admin_id) REFERENCES public.admins(id) ON UPDATE CASCADE ON DELETE SET NULL;


-- Name: contest_usernames contest_usernames_participation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.contest_usernames
    ADD CONSTRAINT contest_usernames_participation_id_fkey FOREIGN KEY (participation_id) REFERENCES public.participations(id) ON UPDATE CASCADE ON DELETE CASCADE;


-- Name: contest_usernames contest_usernames_updated_by_admin_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.contest_usernames
    ADD CONSTRAINT contest_usernames_updated_by_admin_id_fkey FOREIGN KEY (updated_by_admin_id) REFERENCES public.admins(id) ON UPDATE CASCADE ON DELETE SET NULL;


-- Name: contest_usernames contest_usernames_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.contest_usernames
    ADD CONSTRAINT contest_usernames_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON UPDATE CASCADE ON DELETE CASCADE;


-- Name: contestant_group_memberships contestant_group_memberships_group_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.contestant_group_memberships
    ADD CONSTRAINT contestant_group_memberships_group_id_fkey FOREIGN KEY (group_id) REFERENCES public.contestant_groups(id) ON UPDATE CASCADE ON DELETE CASCADE;


-- Name: contestant_group_memberships contestant_group_memberships_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.contestant_group_memberships
    ADD CONSTRAINT contestant_group_memberships_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON UPDATE CASCADE ON DELETE CASCADE;


-- Name: datasets datasets_task_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.datasets
    ADD CONSTRAINT datasets_task_id_fkey FOREIGN KEY (task_id) REFERENCES public.tasks(id) ON UPDATE CASCADE ON DELETE CASCADE;


-- Name: evaluations evaluations_dataset_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.evaluations
    ADD CONSTRAINT evaluations_dataset_id_fkey FOREIGN KEY (dataset_id) REFERENCES public.datasets(id) ON UPDATE CASCADE ON DELETE CASCADE;


-- Name: evaluations evaluations_submission_id_dataset_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.evaluations
    ADD CONSTRAINT evaluations_submission_id_dataset_id_fkey FOREIGN KEY (submission_id, dataset_id) REFERENCES public.submission_results(submission_id, dataset_id) ON UPDATE CASCADE ON DELETE CASCADE;


-- Name: evaluations evaluations_submission_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.evaluations
    ADD CONSTRAINT evaluations_submission_id_fkey FOREIGN KEY (submission_id) REFERENCES public.submissions(id) ON UPDATE CASCADE ON DELETE CASCADE;


-- Name: evaluations evaluations_testcase_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.evaluations
    ADD CONSTRAINT evaluations_testcase_id_fkey FOREIGN KEY (testcase_id) REFERENCES public.testcases(id) ON UPDATE CASCADE ON DELETE CASCADE;


-- Name: executables executables_dataset_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.executables
    ADD CONSTRAINT executables_dataset_id_fkey FOREIGN KEY (dataset_id) REFERENCES public.datasets(id) ON UPDATE CASCADE ON DELETE CASCADE;


-- Name: executables executables_submission_id_dataset_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.executables
    ADD CONSTRAINT executables_submission_id_dataset_id_fkey FOREIGN KEY (submission_id, dataset_id) REFERENCES public.submission_results(submission_id, dataset_id) ON UPDATE CASCADE ON DELETE CASCADE;


-- Name: executables executables_submission_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.executables
    ADD CONSTRAINT executables_submission_id_fkey FOREIGN KEY (submission_id) REFERENCES public.submissions(id) ON UPDATE CASCADE ON DELETE CASCADE;


-- Name: files files_submission_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.files
    ADD CONSTRAINT files_submission_id_fkey FOREIGN KEY (submission_id) REFERENCES public.submissions(id) ON UPDATE CASCADE ON DELETE CASCADE;


-- Name: tasks fk_active_dataset_id; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.tasks
    ADD CONSTRAINT fk_active_dataset_id FOREIGN KEY (id, active_dataset_id) REFERENCES public.datasets(task_id, id) ON UPDATE SET NULL ON DELETE SET NULL;


-- Name: group_permissions group_permissions_group_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.group_permissions
    ADD CONSTRAINT group_permissions_group_id_fkey FOREIGN KEY (group_id) REFERENCES public.groups(id) ON UPDATE CASCADE ON DELETE CASCADE;


-- Name: group_permissions group_permissions_permission_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.group_permissions
    ADD CONSTRAINT group_permissions_permission_id_fkey FOREIGN KEY (permission_id) REFERENCES public.permissions(id) ON UPDATE CASCADE ON DELETE CASCADE;


-- Name: managers managers_dataset_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.managers
    ADD CONSTRAINT managers_dataset_id_fkey FOREIGN KEY (dataset_id) REFERENCES public.datasets(id) ON UPDATE CASCADE ON DELETE CASCADE;


-- Name: messages messages_admin_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.messages
    ADD CONSTRAINT messages_admin_id_fkey FOREIGN KEY (admin_id) REFERENCES public.admins(id) ON UPDATE CASCADE ON DELETE SET NULL;


-- Name: messages messages_participation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.messages
    ADD CONSTRAINT messages_participation_id_fkey FOREIGN KEY (participation_id) REFERENCES public.participations(id) ON UPDATE CASCADE ON DELETE CASCADE;


-- Name: participations participations_contest_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.participations
    ADD CONSTRAINT participations_contest_id_fkey FOREIGN KEY (contest_id) REFERENCES public.contests(id) ON UPDATE CASCADE ON DELETE CASCADE;


-- Name: participations participations_team_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.participations
    ADD CONSTRAINT participations_team_id_fkey FOREIGN KEY (team_id) REFERENCES public.teams(id) ON UPDATE CASCADE ON DELETE SET NULL;


-- Name: participations participations_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.participations
    ADD CONSTRAINT participations_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON UPDATE CASCADE ON DELETE CASCADE;


-- Name: questions questions_admin_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.questions
    ADD CONSTRAINT questions_admin_id_fkey FOREIGN KEY (admin_id) REFERENCES public.admins(id) ON UPDATE CASCADE ON DELETE SET NULL;


-- Name: questions questions_participation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.questions
    ADD CONSTRAINT questions_participation_id_fkey FOREIGN KEY (participation_id) REFERENCES public.participations(id) ON UPDATE CASCADE ON DELETE CASCADE;


-- Name: ranking_sessions ranking_sessions_admin_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.ranking_sessions
    ADD CONSTRAINT ranking_sessions_admin_id_fkey FOREIGN KEY (admin_id) REFERENCES public.admins(id) ON UPDATE CASCADE ON DELETE CASCADE;


-- Name: security_blocks security_blocks_surface_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.security_blocks
    ADD CONSTRAINT security_blocks_surface_id_fkey FOREIGN KEY (surface_id) REFERENCES public.login_surfaces(id) ON UPDATE CASCADE ON DELETE SET NULL;


-- Name: security_finding_flips security_finding_flips_finding_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.security_finding_flips
    ADD CONSTRAINT security_finding_flips_finding_id_fkey FOREIGN KEY (finding_id) REFERENCES public.security_findings(id) ON UPDATE CASCADE ON DELETE CASCADE;


-- Name: services services_contest_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.services
    ADD CONSTRAINT services_contest_id_fkey FOREIGN KEY (contest_id) REFERENCES public.contests(id) ON UPDATE CASCADE ON DELETE SET NULL;


-- Name: statements statements_task_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.statements
    ADD CONSTRAINT statements_task_id_fkey FOREIGN KEY (task_id) REFERENCES public.tasks(id) ON UPDATE CASCADE ON DELETE CASCADE;


-- Name: submission_results submission_results_dataset_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.submission_results
    ADD CONSTRAINT submission_results_dataset_id_fkey FOREIGN KEY (dataset_id) REFERENCES public.datasets(id) ON UPDATE CASCADE ON DELETE CASCADE;


-- Name: submission_results submission_results_submission_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.submission_results
    ADD CONSTRAINT submission_results_submission_id_fkey FOREIGN KEY (submission_id) REFERENCES public.submissions(id) ON UPDATE CASCADE ON DELETE CASCADE;


-- Name: submissions submissions_participation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.submissions
    ADD CONSTRAINT submissions_participation_id_fkey FOREIGN KEY (participation_id) REFERENCES public.participations(id) ON UPDATE CASCADE ON DELETE CASCADE;


-- Name: submissions submissions_task_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.submissions
    ADD CONSTRAINT submissions_task_id_fkey FOREIGN KEY (task_id) REFERENCES public.tasks(id) ON UPDATE CASCADE ON DELETE CASCADE;


-- Name: teams teams_leader_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.teams
    ADD CONSTRAINT teams_leader_id_fkey FOREIGN KEY (leader_id) REFERENCES public.users(id) ON UPDATE CASCADE ON DELETE SET NULL;


-- Name: testcases testcases_dataset_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.testcases
    ADD CONSTRAINT testcases_dataset_id_fkey FOREIGN KEY (dataset_id) REFERENCES public.datasets(id) ON UPDATE CASCADE ON DELETE CASCADE;


-- Name: tokens tokens_submission_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.tokens
    ADD CONSTRAINT tokens_submission_id_fkey FOREIGN KEY (submission_id) REFERENCES public.submissions(id) ON UPDATE CASCADE ON DELETE CASCADE;


-- Name: user_test_executables user_test_executables_dataset_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.user_test_executables
    ADD CONSTRAINT user_test_executables_dataset_id_fkey FOREIGN KEY (dataset_id) REFERENCES public.datasets(id) ON UPDATE CASCADE ON DELETE CASCADE;


-- Name: user_test_executables user_test_executables_user_test_id_dataset_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.user_test_executables
    ADD CONSTRAINT user_test_executables_user_test_id_dataset_id_fkey FOREIGN KEY (user_test_id, dataset_id) REFERENCES public.user_test_results(user_test_id, dataset_id) ON UPDATE CASCADE ON DELETE CASCADE;


-- Name: user_test_executables user_test_executables_user_test_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.user_test_executables
    ADD CONSTRAINT user_test_executables_user_test_id_fkey FOREIGN KEY (user_test_id) REFERENCES public.user_tests(id) ON UPDATE CASCADE ON DELETE CASCADE;


-- Name: user_test_files user_test_files_user_test_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.user_test_files
    ADD CONSTRAINT user_test_files_user_test_id_fkey FOREIGN KEY (user_test_id) REFERENCES public.user_tests(id) ON UPDATE CASCADE ON DELETE CASCADE;


-- Name: user_test_managers user_test_managers_user_test_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.user_test_managers
    ADD CONSTRAINT user_test_managers_user_test_id_fkey FOREIGN KEY (user_test_id) REFERENCES public.user_tests(id) ON UPDATE CASCADE ON DELETE CASCADE;


-- Name: user_test_results user_test_results_dataset_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.user_test_results
    ADD CONSTRAINT user_test_results_dataset_id_fkey FOREIGN KEY (dataset_id) REFERENCES public.datasets(id) ON UPDATE CASCADE ON DELETE CASCADE;


-- Name: user_test_results user_test_results_user_test_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.user_test_results
    ADD CONSTRAINT user_test_results_user_test_id_fkey FOREIGN KEY (user_test_id) REFERENCES public.user_tests(id) ON UPDATE CASCADE ON DELETE CASCADE;


-- Name: user_tests user_tests_participation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.user_tests
    ADD CONSTRAINT user_tests_participation_id_fkey FOREIGN KEY (participation_id) REFERENCES public.participations(id) ON UPDATE CASCADE ON DELETE CASCADE;


-- Name: user_tests user_tests_task_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.user_tests
    ADD CONSTRAINT user_tests_task_id_fkey FOREIGN KEY (task_id) REFERENCES public.tasks(id) ON UPDATE CASCADE ON DELETE CASCADE;


-- Name: username_policies username_policies_updated_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.username_policies
    ADD CONSTRAINT username_policies_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES public.admins(id) ON UPDATE CASCADE ON DELETE SET NULL;


-- Name: wirings wirings_from_service_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.wirings
    ADD CONSTRAINT wirings_from_service_id_fkey FOREIGN KEY (from_service_id) REFERENCES public.services(id) ON UPDATE CASCADE ON DELETE CASCADE;


-- Name: wirings wirings_to_service_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.wirings
    ADD CONSTRAINT wirings_to_service_id_fkey FOREIGN KEY (to_service_id) REFERENCES public.services(id) ON UPDATE CASCADE ON DELETE CASCADE;


-- Name: admin_groups; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.admin_groups ENABLE ROW LEVEL SECURITY;

-- Name: admin_permission_overrides; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.admin_permission_overrides ENABLE ROW LEVEL SECURITY;

-- Name: admins; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.admins ENABLE ROW LEVEL SECURITY;

-- Name: announcements; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.announcements ENABLE ROW LEVEL SECURITY;

-- Name: attachments; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.attachments ENABLE ROW LEVEL SECURITY;

-- Name: audit_log; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.audit_log ENABLE ROW LEVEL SECURITY;

-- Name: audit_log_retention; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.audit_log_retention ENABLE ROW LEVEL SECURITY;

-- Name: backup_runs; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.backup_runs ENABLE ROW LEVEL SECURITY;

-- Name: backup_schedules; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.backup_schedules ENABLE ROW LEVEL SECURITY;

-- Name: announcements cms_actor_all; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_actor_all ON public.announcements TO cmsuser USING (public.cms_actor_is_staff()) WITH CHECK (public.cms_actor_is_staff());


-- Name: attachments cms_actor_all; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_actor_all ON public.attachments TO cmsuser USING (public.cms_actor_is_staff()) WITH CHECK (public.cms_actor_is_staff());


-- Name: backup_runs cms_actor_all; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_actor_all ON public.backup_runs TO cmsuser USING (public.cms_actor_is_staff()) WITH CHECK (public.cms_actor_is_staff());


-- Name: backup_schedules cms_actor_all; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_actor_all ON public.backup_schedules TO cmsuser USING (public.cms_actor_is_staff()) WITH CHECK (public.cms_actor_is_staff());


-- Name: contest_exposures cms_actor_all; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_actor_all ON public.contest_exposures TO cmsuser USING (public.cms_actor_is_staff()) WITH CHECK (public.cms_actor_is_staff());


-- Name: contest_tasks cms_actor_all; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_actor_all ON public.contest_tasks TO cmsuser USING (public.cms_actor_is_staff()) WITH CHECK (public.cms_actor_is_staff());


-- Name: contest_teams cms_actor_all; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_actor_all ON public.contest_teams TO cmsuser USING (public.cms_actor_is_staff()) WITH CHECK (public.cms_actor_is_staff());


-- Name: contest_usernames cms_actor_all; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_actor_all ON public.contest_usernames TO cmsuser USING (public.cms_actor_is_staff()) WITH CHECK (public.cms_actor_is_staff());


-- Name: contest_usernames_history cms_actor_all; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_actor_all ON public.contest_usernames_history TO cmsuser USING (public.cms_actor_is_staff()) WITH CHECK (public.cms_actor_is_staff());


-- Name: contestant_group_memberships cms_actor_all; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_actor_all ON public.contestant_group_memberships TO cmsuser USING (public.cms_actor_is_staff()) WITH CHECK (public.cms_actor_is_staff());


-- Name: contestant_groups cms_actor_all; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_actor_all ON public.contestant_groups TO cmsuser USING (public.cms_actor_is_staff()) WITH CHECK (public.cms_actor_is_staff());


-- Name: contests cms_actor_all; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_actor_all ON public.contests TO cmsuser USING (public.cms_actor_is_staff()) WITH CHECK (public.cms_actor_is_staff());


-- Name: datasets cms_actor_all; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_actor_all ON public.datasets TO cmsuser USING (public.cms_actor_is_staff()) WITH CHECK (public.cms_actor_is_staff());


-- Name: evaluations cms_actor_all; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_actor_all ON public.evaluations TO cmsuser USING (public.cms_actor_is_staff()) WITH CHECK (public.cms_actor_is_staff());


-- Name: executables cms_actor_all; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_actor_all ON public.executables TO cmsuser USING (public.cms_actor_is_staff()) WITH CHECK (public.cms_actor_is_staff());


-- Name: files cms_actor_all; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_actor_all ON public.files TO cmsuser USING (public.cms_actor_is_staff()) WITH CHECK (public.cms_actor_is_staff());


-- Name: fsobjects cms_actor_all; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_actor_all ON public.fsobjects TO cmsuser USING (public.cms_actor_is_staff()) WITH CHECK (public.cms_actor_is_staff());


-- Name: groups cms_actor_all; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_actor_all ON public.groups TO cmsuser USING (public.cms_actor_is_staff_or_auth()) WITH CHECK (public.cms_actor_is_staff_or_auth());


-- Name: login_surfaces cms_actor_all; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_actor_all ON public.login_surfaces TO cmsuser USING (public.cms_actor_is_staff_or_auth()) WITH CHECK (public.cms_actor_is_staff_or_auth());


-- Name: managers cms_actor_all; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_actor_all ON public.managers TO cmsuser USING (public.cms_actor_is_staff()) WITH CHECK (public.cms_actor_is_staff());


-- Name: messages cms_actor_all; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_actor_all ON public.messages TO cmsuser USING (public.cms_actor_is_staff()) WITH CHECK (public.cms_actor_is_staff());


-- Name: monitor_targets cms_actor_all; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_actor_all ON public.monitor_targets TO cmsuser USING (public.cms_actor_is_staff()) WITH CHECK (public.cms_actor_is_staff());


-- Name: participations cms_actor_all; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_actor_all ON public.participations TO cmsuser USING (public.cms_actor_is_staff()) WITH CHECK (public.cms_actor_is_staff());


-- Name: questions cms_actor_all; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_actor_all ON public.questions TO cmsuser USING (public.cms_actor_is_staff()) WITH CHECK (public.cms_actor_is_staff());


-- Name: ranking_sessions cms_actor_all; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_actor_all ON public.ranking_sessions TO cmsuser USING (public.cms_actor_is_staff_or_auth()) WITH CHECK (public.cms_actor_is_staff_or_auth());


-- Name: security_waivers cms_actor_all; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_actor_all ON public.security_waivers TO cmsuser USING (public.cms_actor_is_staff()) WITH CHECK (public.cms_actor_is_staff());


-- Name: statements cms_actor_all; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_actor_all ON public.statements TO cmsuser USING (public.cms_actor_is_staff()) WITH CHECK (public.cms_actor_is_staff());


-- Name: submission_results cms_actor_all; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_actor_all ON public.submission_results TO cmsuser USING (public.cms_actor_is_staff()) WITH CHECK (public.cms_actor_is_staff());


-- Name: submissions cms_actor_all; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_actor_all ON public.submissions TO cmsuser USING (public.cms_actor_is_staff()) WITH CHECK (public.cms_actor_is_staff());


-- Name: tasks cms_actor_all; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_actor_all ON public.tasks TO cmsuser USING (public.cms_actor_is_staff()) WITH CHECK (public.cms_actor_is_staff());


-- Name: teams cms_actor_all; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_actor_all ON public.teams TO cmsuser USING (public.cms_actor_is_staff()) WITH CHECK (public.cms_actor_is_staff());


-- Name: testcases cms_actor_all; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_actor_all ON public.testcases TO cmsuser USING (public.cms_actor_is_staff()) WITH CHECK (public.cms_actor_is_staff());


-- Name: tokens cms_actor_all; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_actor_all ON public.tokens TO cmsuser USING (public.cms_actor_is_staff()) WITH CHECK (public.cms_actor_is_staff());


-- Name: user_test_executables cms_actor_all; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_actor_all ON public.user_test_executables TO cmsuser USING (public.cms_actor_is_staff()) WITH CHECK (public.cms_actor_is_staff());


-- Name: user_test_files cms_actor_all; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_actor_all ON public.user_test_files TO cmsuser USING (public.cms_actor_is_staff()) WITH CHECK (public.cms_actor_is_staff());


-- Name: user_test_managers cms_actor_all; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_actor_all ON public.user_test_managers TO cmsuser USING (public.cms_actor_is_staff()) WITH CHECK (public.cms_actor_is_staff());


-- Name: user_test_results cms_actor_all; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_actor_all ON public.user_test_results TO cmsuser USING (public.cms_actor_is_staff()) WITH CHECK (public.cms_actor_is_staff());


-- Name: user_tests cms_actor_all; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_actor_all ON public.user_tests TO cmsuser USING (public.cms_actor_is_staff()) WITH CHECK (public.cms_actor_is_staff());


-- Name: username_policies cms_actor_all; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_actor_all ON public.username_policies TO cmsuser USING (public.cms_actor_is_staff()) WITH CHECK (public.cms_actor_is_staff());


-- Name: users cms_actor_all; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_actor_all ON public.users TO cmsuser USING (public.cms_actor_is_staff()) WITH CHECK (public.cms_actor_is_staff());


-- Name: wirings cms_actor_all; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_actor_all ON public.wirings TO cmsuser USING (public.cms_actor_is_staff()) WITH CHECK (public.cms_actor_is_staff());


-- Name: audit_log cms_actor_append; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_actor_append ON public.audit_log FOR INSERT TO cmsuser WITH CHECK (((public.cms_actor_is_staff() OR public.cms_actor_any(ARRAY['system:ingest'::text, 'system:admin-audit'::text])) AND ((public.cms_actor_admin_id() IS NULL) OR (actor_id IS NULL) OR (actor_id = public.cms_actor_admin_id()))));


-- Name: audit_log_retention cms_actor_append; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_actor_append ON public.audit_log_retention FOR INSERT TO cmsuser WITH CHECK ((public.cms_actor_is_staff() OR public.cms_actor_any(ARRAY['system:audit-retention'::text])));


-- Name: security_blocks cms_actor_append; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_actor_append ON public.security_blocks FOR INSERT TO cmsuser WITH CHECK ((public.cms_actor_is_staff() OR public.cms_actor_any(ARRAY['system:auth'::text])));


-- Name: security_finding_flips cms_actor_append; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_actor_append ON public.security_finding_flips FOR INSERT TO cmsuser WITH CHECK ((public.cms_actor_is_staff() OR public.cms_actor_any(ARRAY['system:ingest'::text])));


-- Name: security_findings cms_actor_append; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_actor_append ON public.security_findings FOR INSERT TO cmsuser WITH CHECK ((public.cms_actor_is_staff() OR public.cms_actor_any(ARRAY['system:ingest'::text])));


-- Name: security_host_modules cms_actor_append; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_actor_append ON public.security_host_modules FOR INSERT TO cmsuser WITH CHECK (public.cms_actor_any(ARRAY['system:ingest'::text]));


-- Name: security_blocks cms_actor_delete; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_actor_delete ON public.security_blocks FOR DELETE TO cmsuser USING (public.cms_actor_is_staff());


-- Name: security_finding_flips cms_actor_delete; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_actor_delete ON public.security_finding_flips FOR DELETE TO cmsuser USING (public.cms_actor_is_staff());


-- Name: security_findings cms_actor_delete; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_actor_delete ON public.security_findings FOR DELETE TO cmsuser USING (public.cms_actor_is_staff());


-- Name: audit_log cms_actor_read; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_actor_read ON public.audit_log FOR SELECT TO cmsuser USING ((public.cms_actor_is_staff() OR public.cms_actor_any(ARRAY['system:audit-retention'::text]) OR public.cms_actor_any(ARRAY['system:ingest'::text])));


-- Name: audit_log_retention cms_actor_read; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_actor_read ON public.audit_log_retention FOR SELECT TO cmsuser USING ((public.cms_actor_is_staff() OR public.cms_actor_any(ARRAY['system:audit-retention'::text])));


-- Name: security_blocks cms_actor_read; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_actor_read ON public.security_blocks FOR SELECT TO cmsuser USING ((public.cms_actor_is_staff() OR public.cms_actor_any(ARRAY['system:auth'::text])));


-- Name: security_finding_flips cms_actor_read; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_actor_read ON public.security_finding_flips FOR SELECT TO cmsuser USING ((public.cms_actor_is_staff() OR public.cms_actor_any(ARRAY['system:ingest'::text])));


-- Name: security_findings cms_actor_read; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_actor_read ON public.security_findings FOR SELECT TO cmsuser USING ((public.cms_actor_is_staff() OR public.cms_actor_any(ARRAY['system:ingest'::text])));


-- Name: security_host_modules cms_actor_read; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_actor_read ON public.security_host_modules FOR SELECT TO cmsuser USING ((public.cms_actor_is_staff() OR public.cms_actor_any(ARRAY['system:ingest'::text])));


-- Name: security_blocks cms_actor_update; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_actor_update ON public.security_blocks FOR UPDATE TO cmsuser USING ((public.cms_actor_is_staff() OR public.cms_actor_any(ARRAY['system:auth'::text]))) WITH CHECK ((public.cms_actor_is_staff() OR public.cms_actor_any(ARRAY['system:auth'::text])));


-- Name: security_finding_flips cms_actor_update; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_actor_update ON public.security_finding_flips FOR UPDATE TO cmsuser USING ((public.cms_actor_is_staff() OR public.cms_actor_any(ARRAY['system:ingest'::text]))) WITH CHECK ((public.cms_actor_is_staff() OR public.cms_actor_any(ARRAY['system:ingest'::text])));


-- Name: security_findings cms_actor_update; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_actor_update ON public.security_findings FOR UPDATE TO cmsuser USING ((public.cms_actor_is_staff() OR public.cms_actor_any(ARRAY['system:ingest'::text]))) WITH CHECK ((public.cms_actor_is_staff() OR public.cms_actor_any(ARRAY['system:ingest'::text])));


-- Name: security_host_modules cms_actor_update; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_actor_update ON public.security_host_modules FOR UPDATE TO cmsuser USING (public.cms_actor_any(ARRAY['system:ingest'::text])) WITH CHECK (public.cms_actor_any(ARRAY['system:ingest'::text]));


-- Name: admin_groups cms_actor_write; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_actor_write ON public.admin_groups TO cmsuser USING (public.cms_actor_is_staff_or_auth()) WITH CHECK (public.cms_actor_is_staff_or_auth());


-- Name: admin_permission_overrides cms_actor_write; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_actor_write ON public.admin_permission_overrides TO cmsuser USING (public.cms_actor_is_staff_or_auth()) WITH CHECK (public.cms_actor_is_staff_or_auth());


-- Name: admins cms_actor_write; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_actor_write ON public.admins TO cmsuser USING (public.cms_actor_is_staff_or_auth()) WITH CHECK (public.cms_actor_is_staff_or_auth());


-- Name: group_permissions cms_actor_write; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_actor_write ON public.group_permissions TO cmsuser USING (public.cms_actor_is_staff_or_auth()) WITH CHECK (public.cms_actor_is_staff_or_auth());


-- Name: permissions cms_actor_write; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_actor_write ON public.permissions TO cmsuser USING (public.cms_actor_is_staff_or_auth()) WITH CHECK (public.cms_actor_is_staff_or_auth());


-- Name: ranking_config cms_actor_write; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_actor_write ON public.ranking_config TO cmsuser USING (public.cms_actor_is_staff()) WITH CHECK (public.cms_actor_is_staff());


-- Name: ranking_contests cms_actor_write; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_actor_write ON public.ranking_contests TO cmsuser USING (public.cms_actor_is_staff()) WITH CHECK (public.cms_actor_is_staff());


-- Name: ranking_hidden cms_actor_write; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_actor_write ON public.ranking_hidden TO cmsuser USING (public.cms_actor_is_staff()) WITH CHECK (public.cms_actor_is_staff());


-- Name: ranking_overrides cms_actor_write; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_actor_write ON public.ranking_overrides TO cmsuser USING (public.cms_actor_is_staff()) WITH CHECK (public.cms_actor_is_staff());


-- Name: ranking_settings cms_actor_write; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_actor_write ON public.ranking_settings TO cmsuser USING (public.cms_actor_is_staff()) WITH CHECK (public.cms_actor_is_staff());


-- Name: ranking_subchanges cms_actor_write; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_actor_write ON public.ranking_subchanges TO cmsuser USING (public.cms_actor_is_staff()) WITH CHECK (public.cms_actor_is_staff());


-- Name: ranking_submissions cms_actor_write; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_actor_write ON public.ranking_submissions TO cmsuser USING (public.cms_actor_is_staff()) WITH CHECK (public.cms_actor_is_staff());


-- Name: ranking_tasks cms_actor_write; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_actor_write ON public.ranking_tasks TO cmsuser USING (public.cms_actor_is_staff()) WITH CHECK (public.cms_actor_is_staff());


-- Name: ranking_teams cms_actor_write; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_actor_write ON public.ranking_teams TO cmsuser USING (public.cms_actor_is_staff()) WITH CHECK (public.cms_actor_is_staff());


-- Name: ranking_users cms_actor_write; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_actor_write ON public.ranking_users TO cmsuser USING (public.cms_actor_is_staff()) WITH CHECK (public.cms_actor_is_staff());


-- Name: services cms_actor_write; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_actor_write ON public.services TO cmsuser USING (public.cms_actor_is_staff()) WITH CHECK (public.cms_actor_is_staff());


-- Name: admins cms_admin_login_select; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_admin_login_select ON public.admins FOR SELECT TO cms_admin_login USING (true);


-- Name: audit_log cms_audit_retention_delete; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_audit_retention_delete ON public.audit_log FOR DELETE TO cmsuser USING (public.cms_actor_any(ARRAY['system:audit-retention'::text]));


-- Name: admin_groups cms_public_read; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_public_read ON public.admin_groups FOR SELECT TO cmsuser USING (true);


-- Name: admin_permission_overrides cms_public_read; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_public_read ON public.admin_permission_overrides FOR SELECT TO cmsuser USING (true);


-- Name: admins cms_public_read; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_public_read ON public.admins FOR SELECT TO cmsuser USING (true);


-- Name: group_permissions cms_public_read; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_public_read ON public.group_permissions FOR SELECT TO cmsuser USING (true);


-- Name: permissions cms_public_read; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_public_read ON public.permissions FOR SELECT TO cmsuser USING (true);


-- Name: ranking_config cms_public_read; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_public_read ON public.ranking_config FOR SELECT TO cmsuser USING (true);


-- Name: ranking_contests cms_public_read; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_public_read ON public.ranking_contests FOR SELECT TO cmsuser USING (true);


-- Name: ranking_hidden cms_public_read; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_public_read ON public.ranking_hidden FOR SELECT TO cmsuser USING (true);


-- Name: ranking_overrides cms_public_read; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_public_read ON public.ranking_overrides FOR SELECT TO cmsuser USING (true);


-- Name: ranking_settings cms_public_read; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_public_read ON public.ranking_settings FOR SELECT TO cmsuser USING (true);


-- Name: ranking_subchanges cms_public_read; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_public_read ON public.ranking_subchanges FOR SELECT TO cmsuser USING (true);


-- Name: ranking_submissions cms_public_read; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_public_read ON public.ranking_submissions FOR SELECT TO cmsuser USING (true);


-- Name: ranking_tasks cms_public_read; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_public_read ON public.ranking_tasks FOR SELECT TO cmsuser USING (true);


-- Name: ranking_teams cms_public_read; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_public_read ON public.ranking_teams FOR SELECT TO cmsuser USING (true);


-- Name: ranking_users cms_public_read; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_public_read ON public.ranking_users FOR SELECT TO cmsuser USING (true);


-- Name: services cms_public_read; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_public_read ON public.services FOR SELECT TO cmsuser USING (true);


-- Name: admins cms_public_update; Type: POLICY; Schema: public; Owner: -

CREATE POLICY cms_public_update ON public.admins FOR UPDATE TO cmsuser USING (true) WITH CHECK (true);


-- Name: contest_exposures; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.contest_exposures ENABLE ROW LEVEL SECURITY;

-- Name: contest_tasks; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.contest_tasks ENABLE ROW LEVEL SECURITY;

-- Name: contest_teams; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.contest_teams ENABLE ROW LEVEL SECURITY;

-- Name: contest_usernames; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.contest_usernames ENABLE ROW LEVEL SECURITY;

-- Name: contest_usernames_history; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.contest_usernames_history ENABLE ROW LEVEL SECURITY;

-- Name: contestant_group_memberships; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.contestant_group_memberships ENABLE ROW LEVEL SECURITY;

-- Name: contestant_groups; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.contestant_groups ENABLE ROW LEVEL SECURITY;

-- Name: contests; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.contests ENABLE ROW LEVEL SECURITY;

-- Name: datasets; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.datasets ENABLE ROW LEVEL SECURITY;

-- Name: evaluations; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.evaluations ENABLE ROW LEVEL SECURITY;

-- Name: executables; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.executables ENABLE ROW LEVEL SECURITY;

-- Name: files; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.files ENABLE ROW LEVEL SECURITY;

-- Name: fsobjects; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.fsobjects ENABLE ROW LEVEL SECURITY;

-- Name: group_permissions; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.group_permissions ENABLE ROW LEVEL SECURITY;

-- Name: groups; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.groups ENABLE ROW LEVEL SECURITY;

-- Name: login_surfaces; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.login_surfaces ENABLE ROW LEVEL SECURITY;

-- Name: managers; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.managers ENABLE ROW LEVEL SECURITY;

-- Name: messages; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;

-- Name: monitor_targets; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.monitor_targets ENABLE ROW LEVEL SECURITY;

-- Name: participations; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.participations ENABLE ROW LEVEL SECURITY;

-- Name: permissions; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.permissions ENABLE ROW LEVEL SECURITY;

-- Name: questions; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.questions ENABLE ROW LEVEL SECURITY;

-- Name: ranking_config; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.ranking_config ENABLE ROW LEVEL SECURITY;

-- Name: ranking_contests; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.ranking_contests ENABLE ROW LEVEL SECURITY;

-- Name: ranking_hidden; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.ranking_hidden ENABLE ROW LEVEL SECURITY;

-- Name: ranking_overrides; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.ranking_overrides ENABLE ROW LEVEL SECURITY;

-- Name: ranking_sessions; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.ranking_sessions ENABLE ROW LEVEL SECURITY;

-- Name: ranking_settings; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.ranking_settings ENABLE ROW LEVEL SECURITY;

-- Name: ranking_subchanges; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.ranking_subchanges ENABLE ROW LEVEL SECURITY;

-- Name: ranking_submissions; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.ranking_submissions ENABLE ROW LEVEL SECURITY;

-- Name: ranking_tasks; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.ranking_tasks ENABLE ROW LEVEL SECURITY;

-- Name: ranking_teams; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.ranking_teams ENABLE ROW LEVEL SECURITY;

-- Name: ranking_users; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.ranking_users ENABLE ROW LEVEL SECURITY;

-- Name: security_blocks; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.security_blocks ENABLE ROW LEVEL SECURITY;

-- Name: security_finding_flips; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.security_finding_flips ENABLE ROW LEVEL SECURITY;

-- Name: security_findings; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.security_findings ENABLE ROW LEVEL SECURITY;

-- Name: security_host_modules; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.security_host_modules ENABLE ROW LEVEL SECURITY;

-- Name: security_waivers; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.security_waivers ENABLE ROW LEVEL SECURITY;

-- Name: services; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.services ENABLE ROW LEVEL SECURITY;

-- Name: statements; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.statements ENABLE ROW LEVEL SECURITY;

-- Name: submission_results; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.submission_results ENABLE ROW LEVEL SECURITY;

-- Name: submissions; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.submissions ENABLE ROW LEVEL SECURITY;

-- Name: tasks; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.tasks ENABLE ROW LEVEL SECURITY;

-- Name: teams; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.teams ENABLE ROW LEVEL SECURITY;

-- Name: testcases; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.testcases ENABLE ROW LEVEL SECURITY;

-- Name: tokens; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.tokens ENABLE ROW LEVEL SECURITY;

-- Name: user_test_executables; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.user_test_executables ENABLE ROW LEVEL SECURITY;

-- Name: user_test_files; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.user_test_files ENABLE ROW LEVEL SECURITY;

-- Name: user_test_managers; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.user_test_managers ENABLE ROW LEVEL SECURITY;

-- Name: user_test_results; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.user_test_results ENABLE ROW LEVEL SECURITY;

-- Name: user_tests; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.user_tests ENABLE ROW LEVEL SECURITY;

-- Name: username_policies; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.username_policies ENABLE ROW LEVEL SECURITY;

-- Name: users; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;

-- Name: wirings; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.wirings ENABLE ROW LEVEL SECURITY;

-- PostgreSQL database dump complete


