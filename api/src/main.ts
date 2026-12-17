// nexxo-fp: e6a5d0fb
// Process entry point: load config, start the server, shut down cleanly on SIGTERM/SIGINT.
import { loadConfig } from './config.ts';
import { createPool } from './db/pool.ts';
import { buildApp } from './server.ts';

const config = loadConfig();
const pool = createPool(config.databaseUrl);
const app = await buildApp({
  pool,
  logger: true,
  auth: { origin: config.origin, rpId: config.rpId },
  trustProxyHops: config.trustProxyHops,
});

async function shutdown(signal: string): Promise<void> {
  app.log.info({ signal }, 'shutting down');
  await app.close();
  await pool.end();
}
process.once('SIGTERM', () => void shutdown('SIGTERM'));
process.once('SIGINT', () => void shutdown('SIGINT'));

await app.listen({ host: '0.0.0.0', port: config.port });
