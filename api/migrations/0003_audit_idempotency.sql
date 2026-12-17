-- nexxo-fp: b8076353
-- Audit chain and idempotency keys (AC-AUD-01, AC-TRF-01, AC-TOP-01, AC-TRF-04).

-- AC-AUD-01: every record stores the SHA-256 of the previous record (serialisation: api/src/audit/audit.ts).
-- `payload` is the canonical JSON text the hash was computed over, never jsonb, so it re-hashes byte for byte.
CREATE TABLE audit_log (
  seq           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kind          text NOT NULL,
  actor_user_id uuid REFERENCES users (id),
  payload       text NOT NULL,
  occurred_at   timestamptz NOT NULL,
  prev_hash     bytea NOT NULL CHECK (octet_length(prev_hash) = 32),
  hash          bytea NOT NULL UNIQUE CHECK (octet_length(hash) = 32)
);
CREATE INDEX audit_log_actor_idx ON audit_log (actor_user_id, seq);

-- One row: the hash of the newest record. Appenders lock it (SELECT ... FOR UPDATE) for the rest of their
-- transaction, so records are chained one after another and the chain cannot fork.
CREATE TABLE audit_head (
  id        smallint PRIMARY KEY CHECK (id = 1),
  last_seq  bigint,
  last_hash bytea NOT NULL CHECK (octet_length(last_hash) = 32)
);
INSERT INTO audit_head (id, last_seq, last_hash) VALUES (1, NULL, decode(repeat('00', 32), 'hex'));

CREATE FUNCTION refuse_append_only_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% on % is not allowed: the table is append-only', TG_OP, TG_TABLE_NAME
    USING ERRCODE = 'restrict_violation';
END $$;

CREATE TRIGGER audit_log_append_only BEFORE UPDATE OR DELETE ON audit_log
  FOR EACH ROW EXECUTE FUNCTION refuse_append_only_change();
CREATE TRIGGER audit_log_no_truncate BEFORE TRUNCATE ON audit_log
  FOR EACH STATEMENT EXECUTE FUNCTION refuse_append_only_change();
REVOKE UPDATE, DELETE, TRUNCATE ON audit_log FROM PUBLIC;

-- AC-TRF-01, AC-TOP-01: one row per (user, key), written in the same transaction as the money movement.
-- request_hash is the SHA-256 of the method, path and canonical body; the stored response is replayed verbatim.
CREATE TABLE idempotency_keys (
  user_id         uuid NOT NULL REFERENCES users (id),
  key             text NOT NULL CHECK (key ~ '^[A-Za-z0-9_.:-]{1,128}$'),
  request_hash    bytea NOT NULL CHECK (octet_length(request_hash) = 32),
  response_status smallint NOT NULL,
  response_body   text NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, key)
);

CREATE TRIGGER idempotency_keys_append_only BEFORE UPDATE OR DELETE ON idempotency_keys
  FOR EACH ROW EXECUTE FUNCTION refuse_append_only_change();
CREATE TRIGGER idempotency_keys_no_truncate BEFORE TRUNCATE ON idempotency_keys
  FOR EACH STATEMENT EXECUTE FUNCTION refuse_append_only_change();
REVOKE UPDATE, DELETE, TRUNCATE ON idempotency_keys FROM PUBLIC;
