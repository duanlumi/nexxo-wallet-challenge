// nexxo-fp: 4dc040e9
// Builds the Fastify app: API routes under /api, and the built web app from dist/web when it exists.
import { existsSync } from 'node:fs';
import path from 'node:path';
import Fastify, { type FastifyInstance } from 'fastify';
import fastifyStatic from '@fastify/static';
import type pg from 'pg';
import { healthRoutes } from './routes/health.ts';

export interface AppDeps {
  pool: pg.Pool;
  /** Folder with the built web app; skipped when it does not exist (tests, API-only development). */
  webDir?: string;
  logger?: boolean;
}

export const WEB_DIR = path.join(import.meta.dirname, '..', '..', 'dist', 'web');

export async function buildApp({ pool, webDir = WEB_DIR, logger = false }: AppDeps): Promise<FastifyInstance> {
  const app = Fastify({ logger });
  await app.register(
    async (api) => {
      healthRoutes(api, pool);
    },
    { prefix: '/api' },
  );
  if (existsSync(webDir)) {
    await app.register(fastifyStatic, { root: webDir });
  }
  return app;
}
