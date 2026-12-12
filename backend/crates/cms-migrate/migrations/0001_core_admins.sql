CREATE DOMAIN codename AS VARCHAR CHECK (VALUE ~ '^[A-Za-z0-9_-]+$');

CREATE TABLE admins (
    id SERIAL PRIMARY KEY,
    name VARCHAR NOT NULL,
    username CODENAME NOT NULL,
    authentication VARCHAR NOT NULL,
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    CONSTRAINT admins_username_key UNIQUE (username)
);
