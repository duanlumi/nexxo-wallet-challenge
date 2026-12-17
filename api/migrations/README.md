<!-- nexxo-fp: 09c4d287 -->
# Migrations

Plain SQL files, applied by `npm run migrate` in filename order, once each, one transaction per file (AC-OPS-02).

- Name: `NNNN_short_name.sql` (`0001_ledger.sql`). Never edit or rename a file once it is committed; add a new one.
- First line: the fingerprint comment (`-- nexxo-fp: <hash>`).
- Money columns are `BIGINT` minor units; journal tables are append-only (`AGENTS.md`, "Money").
