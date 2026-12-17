-- nexxo-fp: c8138fe5
-- Ledger core: accounts, journal entries, postings (AC-LED-01..05). Amounts are BIGINT cents (USD).

CREATE TABLE accounts (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind       text NOT NULL CHECK (kind IN ('user', 'funding')),
  -- Owner of a user account. No foreign key yet: the auth migration adds the users table and the FK.
  owner_id   uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((kind = 'user' AND owner_id IS NOT NULL) OR (kind = 'funding' AND owner_id IS NULL))
);
CREATE UNIQUE INDEX accounts_one_per_owner ON accounts (owner_id) WHERE owner_id IS NOT NULL;
CREATE UNIQUE INDEX accounts_one_funding ON accounts (kind) WHERE kind = 'funding';

INSERT INTO accounts (kind) VALUES ('funding');

CREATE TABLE journal_entries (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- AC-LED-04: a correction is a new entry that points at the entry it reverses (at most one reversal each).
  reverses_entry_id  uuid UNIQUE REFERENCES journal_entries (id),
  memo               text,
  created_at         timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE postings (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  entry_id    uuid NOT NULL REFERENCES journal_entries (id),
  account_id  uuid NOT NULL REFERENCES accounts (id),
  amount      bigint NOT NULL CHECK (amount <> 0), -- signed cents: credit positive, debit negative
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX postings_account_idx ON postings (account_id, id);
CREATE INDEX postings_entry_idx ON postings (entry_id);

-- AC-LED-02: at commit, every entry has at least two postings and they sum to zero.
CREATE FUNCTION check_entry_balanced() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  eid uuid;
  n bigint;
  total numeric;
BEGIN
  IF TG_TABLE_NAME = 'journal_entries' THEN eid := NEW.id; ELSE eid := NEW.entry_id; END IF;
  SELECT count(*), coalesce(sum(amount), 0) INTO n, total FROM postings WHERE entry_id = eid;
  IF n < 2 THEN
    RAISE EXCEPTION 'journal entry % has % postings, at least 2 required', eid, n
      USING ERRCODE = 'check_violation';
  END IF;
  IF total <> 0 THEN
    RAISE EXCEPTION 'journal entry % is unbalanced: postings sum to %', eid, total
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END $$;

CREATE CONSTRAINT TRIGGER journal_entries_balanced
  AFTER INSERT ON journal_entries DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION check_entry_balanced();
CREATE CONSTRAINT TRIGGER postings_balanced
  AFTER INSERT ON postings DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION check_entry_balanced();

-- AC-LED-05: a user account never ends a transaction below zero. The funding account is exempt (AC-TOP-04).
-- The account row is locked first, so concurrent writers to one account are serialised and each sees the
-- other's committed postings.
CREATE FUNCTION check_user_balance_not_negative() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  acc_kind text;
  bal numeric;
BEGIN
  SELECT kind INTO acc_kind FROM accounts WHERE id = NEW.account_id FOR UPDATE;
  IF acc_kind = 'user' THEN
    SELECT coalesce(sum(amount), 0) INTO bal FROM postings WHERE account_id = NEW.account_id;
    IF bal < 0 THEN
      RAISE EXCEPTION 'account % would have a negative balance (%)', NEW.account_id, bal
        USING ERRCODE = 'check_violation', CONSTRAINT = 'user_balance_not_negative';
    END IF;
  END IF;
  RETURN NULL;
END $$;

CREATE CONSTRAINT TRIGGER postings_user_balance_not_negative
  AFTER INSERT ON postings DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION check_user_balance_not_negative();

-- AC-LED-04: append-only. Corrections are reversing entries.
CREATE FUNCTION refuse_journal_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% on % is not allowed: the journal is append-only', TG_OP, TG_TABLE_NAME
    USING ERRCODE = 'restrict_violation';
END $$;

CREATE TRIGGER journal_entries_append_only BEFORE UPDATE OR DELETE ON journal_entries
  FOR EACH ROW EXECUTE FUNCTION refuse_journal_change();
CREATE TRIGGER postings_append_only BEFORE UPDATE OR DELETE ON postings
  FOR EACH ROW EXECUTE FUNCTION refuse_journal_change();
CREATE TRIGGER journal_entries_no_truncate BEFORE TRUNCATE ON journal_entries
  FOR EACH STATEMENT EXECUTE FUNCTION refuse_journal_change();
CREATE TRIGGER postings_no_truncate BEFORE TRUNCATE ON postings
  FOR EACH STATEMENT EXECUTE FUNCTION refuse_journal_change();

REVOKE UPDATE, DELETE, TRUNCATE ON journal_entries, postings FROM PUBLIC;
