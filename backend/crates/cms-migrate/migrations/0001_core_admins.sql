-- Name: codename; Type: DOMAIN; Schema: public; Owner: -

CREATE DOMAIN public.codename AS character varying
	CONSTRAINT codename_check CHECK (((VALUE)::text ~ '^[A-Za-z0-9_-]+$'::text));


-- Name: admins; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.admins (
    id integer NOT NULL,
    name character varying NOT NULL,
    username public.codename NOT NULL,
    authentication character varying NOT NULL,
    enabled boolean NOT NULL
);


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


-- Name: admins id; Type: DEFAULT; Schema: public; Owner: -

ALTER TABLE ONLY public.admins ALTER COLUMN id SET DEFAULT nextval('public.admins_id_seq'::regclass);


-- Name: admins admins_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.admins
    ADD CONSTRAINT admins_pkey PRIMARY KEY (id);


-- Name: admins admins_username_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.admins
    ADD CONSTRAINT admins_username_key UNIQUE (username);


