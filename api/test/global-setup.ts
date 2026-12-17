// nexxo-fp: 056be3cd
// Once per test run: create a fresh database, apply every migration, share its URL, drop it afterwards.
import type { TestProject } from 'vitest/node';
import { createPool } from '../src/db/pool.ts';
import { migrate } from '../src/db/migrate.ts';
import { createTestDatabase } from './db.ts';

declare module 'vitest' {
  export interface ProvidedContext {
    databaseUrl: string;
  }
}

export default async function setup(project: TestProject): Promise<() => Promise<void>> {
  const db = await createTestDatabase();
  const pool = createPool(db.url);
  try {
    await migrate(pool);
  } finally {
    await pool.end();
  }
  project.provide('databaseUrl', db.url);
  return () => db.drop();
}
