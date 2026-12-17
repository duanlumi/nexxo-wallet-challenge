// nexxo-fp: 2d9a5317
// Shapes shared by the web modules: the API's JSON as the browser sees it (amounts are digit strings of cents).
import type { AuthenticationResponseJSON, RegistrationResponseJSON } from '@simplewebauthn/browser';

export interface Me {
  handle: string;
  accountId: string;
}

export interface HistoryEntry {
  id: string;
  entryId: string;
  direction: 'in' | 'out';
  amount: string; // cents, digits only
  counterparty: string | null; // a handle, or "top-up" for test money
  createdAt: string; // ISO 8601
  balanceAfter: string; // cents, digits only
}

export interface HistoryPage {
  balance: string; // cents, digits only
  entries: HistoryEntry[]; // newest first
  nextBefore: string | null; // pass as `before` to get older entries; null on the last page
}

export interface TopupResult {
  entryId: string;
  amount: string;
}

export interface TransferResult {
  entryId: string;
  to: string;
  amount: string;
}

/** The API under /api. Every method throws ApiError (HTTP answer with an error) or NetworkError (no answer). */
export interface ApiClient {
  me(): Promise<Me>;
  signUpOptions(handle: string): Promise<unknown>; // WebAuthn creation options JSON
  signUpVerify(response: RegistrationResponseJSON): Promise<Me>;
  signInOptions(): Promise<unknown>; // WebAuthn request options JSON
  signInVerify(response: AuthenticationResponseJSON): Promise<Me>;
  signOut(): Promise<void>;
  history(opts?: { limit?: number; before?: string }): Promise<HistoryPage>;
  topup(amountCents: string, idempotencyKey: string): Promise<TopupResult>;
  transfer(to: string, amountCents: string, idempotencyKey: string): Promise<TransferResult>;
}
