// nexxo-fp: 2dda4327
// End-to-end smoke test against a deployed app (evals/README.md, "End to end"). Usage: BASE_URL=https://... node evals/live-smoke.ts
// Signs up two qa_ users with a software passkey, signs in, tops up (with a replay), sends, reads history, signs out.
import { randomUUID } from 'node:crypto';
import { SoftwareAuthenticator } from '../api/test/helpers/authenticator.ts';

const BASE = process.env.BASE_URL ?? 'https://nexxo-wallet-challenge.fly.dev';
const ORIGIN = BASE;
const RP_ID = new URL(BASE).hostname;

async function call(method: string, path: string, body?: unknown, cookie?: string, key?: string) {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (cookie) headers.cookie = cookie;
  if (key) headers['idempotency-key'] = key;
  const res = await fetch(BASE + '/api' + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  return { status: res.status, json: text ? JSON.parse(text) : null, setCookie: res.headers.get('set-cookie') ?? '' };
}

function cookieOf(setCookie: string) {
  return setCookie.split(';')[0]!;
}

async function signUp(handle: string) {
  const authn = new SoftwareAuthenticator({ origin: ORIGIN, rpId: RP_ID });
  const opts = await call('POST', '/auth/sign-up/options', { handle });
  const res = await call('POST', '/auth/sign-up/verify', { response: authn.createCredential(opts.json) });
  return { authn, res };
}

const stamp = Date.now().toString(36);
const a = await signUp(`qa_${stamp}_a`);
const b = await signUp(`qa_${stamp}_b`);
console.log('sign-up a', a.res.status, 'b', b.res.status);
const flags = a.res.setCookie;
console.log('cookie flags HttpOnly', /HttpOnly/i.test(flags), 'Secure', /Secure/i.test(flags), 'SameSite=Lax', /SameSite=Lax/i.test(flags));

const signInOpts = await call('POST', '/auth/sign-in/options');
const signIn = await call('POST', '/auth/sign-in/verify', { response: a.authn.getAssertion(signInOpts.json) });
console.log('sign-in a', signIn.status, signIn.json?.handle === `qa_${stamp}_a`);
const ca = cookieOf(signIn.setCookie);
const cb = cookieOf(b.res.setCookie);

const topKey = randomUUID();
const top1 = await call('POST', '/topups', { amount: '2500' }, ca, topKey);
const top2 = await call('POST', '/topups', { amount: '2500' }, ca, topKey);
console.log('top-up', top1.status, 'replay', top2.status, 'same body', JSON.stringify(top1.json) === JSON.stringify(top2.json));
const over = await call('POST', '/topups', { amount: '100001' }, ca, randomUUID());
console.log('top-up over limit', over.status);

const send = await call('POST', '/transfers', { to: `qa_${stamp}_b`, amount: '1050' }, ca, randomUUID());
const tooMuch = await call('POST', '/transfers', { to: `qa_${stamp}_b`, amount: '999999' }, ca, randomUUID());
const float = await call('POST', '/transfers', { to: `qa_${stamp}_b`, amount: '10.50' }, ca, randomUUID());
console.log('send', send.status, 'overdraw', tooMuch.status, 'decimal amount', float.status);

const ha = await call('GET', '/history', undefined, ca);
const hb = await call('GET', '/history', undefined, cb);
console.log('balance a', ha.json.balance, 'entries', ha.json.entries.length, '| balance b', hb.json.balance, 'entries', hb.json.entries.length);

const out = await call('POST', '/auth/sign-out', undefined, ca);
const after = await call('GET', '/me', undefined, ca);
console.log('sign-out', out.status, 'me after', after.status);
