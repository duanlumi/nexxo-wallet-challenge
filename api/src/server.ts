// nexxo-fp: 4dc040e9
// Builds the Fastify app: API routes under /api, and the built web app from dist/web when it exists.
import { existsSync } from 'node:fs';
import path from 'node:path';
import Fastify, { type FastifyInstance } from 'fastify';
import fastifyStatic from '@fastify/static';
import type pg from 'pg';
import fastifyCookie from '@fastify/cookie';
import { authRoutes, type AuthConfig, type AuthLimits } from './auth/routes.ts';
import { createAuthGuard } from './auth/session.ts';
import { historyRoutes } from './money/history.ts';
import { topupRoutes } from './money/topups.ts';
import { transferRoutes } from './money/transfers.ts';
import { healthRoutes } from './routes/health.ts';

export interface AppDeps {
  pool: pg.Pool;
  /** Folder with the built web app; skipped when it does not exist (tests, API-only development). */
  webDir?: string;
  logger?: boolean;
  /** Passkey settings (config.origin, config.rpId). */
  auth: AuthConfig;
  /** Rate-limit overrides, for tests. */
  authLimits?: AuthLimits;
  /**
   * Proxy hops to trust for the client address (AC-AUTH-12). 0 ignores X-Forwarded-For, so a client cannot choose
   * its own IP; 1 behind the Fly.io proxy takes the address the proxy appended.
   */
  trustProxyHops?: number;
}

export const WEB_DIR = path.join(import.meta.dirname, '..', '..', 'dist', 'web');

export async function buildApp({
  pool,
  webDir = WEB_DIR,
  logger = false,
  auth,
  authLimits,
  trustProxyHops = 0,
}: AppDeps): Promise<FastifyInstance> {
  // Trust the first `trustProxyHops` addresses counted from the socket; the next one is the client.
  const trustProxy = trustProxyHops > 0 ? (_address: string, hop: number) => hop < trustProxyHops : false;
  const app = Fastify({ logger, trustProxy });
  await app.register(fastifyCookie);
  const requireAuth = createAuthGuard(pool);
  await app.register(
    async (api) => {
      healthRoutes(api, pool);
      await authRoutes(api, pool, auth, requireAuth, authLimits);
      transferRoutes(api, pool, requireAuth);
      topupRoutes(api, pool, requireAuth);
      historyRoutes(api, pool, requireAuth);
    },
    { prefix: '/api' },
  );
  if (existsSync(webDir)) {
    await app.register(fastifyStatic, { root: webDir });
  }
  return app;
}
