// nexxo-fp: efb51932
// Reads runtime settings from the environment once, at start-up. Missing required values stop the process.
export interface Config {
  databaseUrl: string;
  port: number;
  /** Web origin the browser uses, checked during passkey ceremonies (AC-AUTH-07). */
  origin: string;
  /** WebAuthn relying-party ID: the site's registrable domain. */
  rpId: string;
  /** Proxy hops trusted for the client IP (TRUST_PROXY_HOPS, default 0; 1 on Fly.io). */
  trustProxyHops: number;
}

function required(env: NodeJS.ProcessEnv, name: string): string {
  const value = env[name];
  if (!value) throw new Error(`Missing environment variable ${name}`);
  return value;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const port = Number.parseInt(env.PORT ?? '3000', 10);
  if (!Number.isInteger(port) || port <= 0 || port > 65_535) throw new Error(`Invalid PORT: ${env.PORT}`);
  const trustProxyHops = Number.parseInt(env.TRUST_PROXY_HOPS ?? '0', 10);
  if (!Number.isInteger(trustProxyHops) || trustProxyHops < 0 || trustProxyHops > 5) {
    throw new Error(`Invalid TRUST_PROXY_HOPS: ${env.TRUST_PROXY_HOPS}`);
  }
  return {
    databaseUrl: required(env, 'DATABASE_URL'),
    port,
    origin: required(env, 'ORIGIN'),
    rpId: required(env, 'RP_ID'),
    trustProxyHops,
  };
}
