// nexxo-fp: 7bad6f8e
// Verify command: `DATABASE_URL=... node api/src/audit/verify.ts` (AC-AUD-01). Prints the first broken link and
// exits 1; exits 0 when the whole chain verifies.
import { createPool } from '../db/pool.ts';
import { verifyChain } from './audit.ts';

if (import.meta.main) {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error('Missing environment variable DATABASE_URL');
    process.exit(1);
  }
  const pool = createPool(url);
  try {
    const result = await verifyChain(pool);
    if (result.ok) {
      console.log(`Audit chain OK: ${result.records} records`);
    } else {
      console.error(
        result.brokenSeq === null
          ? `Audit chain BROKEN: ${result.reason}`
          : `Audit chain BROKEN at record seq ${result.brokenSeq}: ${result.reason}`,
      );
      process.exitCode = 1;
    }
  } catch (err) {
    console.error((err as Error).message);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}
