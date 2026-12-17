// nexxo-fp: a889b58f
// Test databases: each caller gets a fresh, empty PostgreSQL database and drops it when done.
import { randomBytes } from 'node:crypto';
import pg from 'pg';

/** Server used to create test databases: DATABASE_URL, or the docker compose database. */
export const ADMIN_URL = process.env.DATABASE_URL ?? 'postgres://wallet:wallet_local@localhost:5432/wallet';

export interface TestDatabase {
  url: string;
  drop(): Promise<void>;
}

export async function createTestDatabase(): Promise<TestDatabase> {
  const name = `wallet_test_${randomBytes(6).toString('hex')}`;
  const admin = new pg.Client({ connectionString: ADMIN_URL });
  await admin.connect();
  try {
    await admin.query(`CREATE DATABASE ${name}`);
  } finally {
    await admin.end();
  }
  const url = new URL(ADMIN_URL);
  url.pathname = `/${name}`;
  return {
    url: url.toString(),
    async drop() {
      const client = new pg.Client({ connectionString: ADMIN_URL });
      await client.connect();
      try {
        await client.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
      } finally {
        await client.end();
      }
    },
  };
}
