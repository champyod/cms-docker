-- Projection bootstrap for the proxy cutover oracle.
--
-- WHY: these are the panel migrations the runtime itself applies, in order, so
-- the oracle cannot drift from production DDL. The harness skips CREATE TYPE
-- and CREATE TRIGGER statements already supplied by the frozen schema or not
-- needed to compare rows.
\i /home/cmsuser/src/admin-panel/prisma/migrations/20261009150000_ranking_tables/migration.sql
\i /home/cmsuser/src/admin-panel/prisma/migrations/20261015160000_ranking_hidden/migration.sql
\i /home/cmsuser/src/admin-panel/prisma/migrations/20261016120000_ranking_contest_reference/migration.sql
\i /home/cmsuser/src/admin-panel/prisma/migrations/20261016180000_ranking_config/migration.sql
