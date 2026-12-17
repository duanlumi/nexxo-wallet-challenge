// nexxo-fp: f5e790cb
// PostgreSQL connection pool. BIGINT columns arrive as strings (pg default); money code converts them to bigint.
import pg from 'pg';

export function createPool(connectionString: string): pg.Pool {
  return new pg.Pool({ connectionString, max: 10 });
}
