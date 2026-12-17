// nexxo-fp: 1348ce70
// Handle rules for the sign-up form (AC-WEB-01, AC-AUTH-06).

const HANDLE_CHARS = /^[a-z0-9_]+$/;

/** Lower-cases the handle as typed. Does not trim. */
export function normaliseHandle(input: string): string {
  return input.toLowerCase();
}

/** Returns null when the handle is valid, otherwise a plain-words message. */
export function validateHandle(handle: string): string | null {
  if (handle.length < 3) return 'Handles need at least 3 characters';
  if (handle.length > 30) return 'Handles can be at most 30 characters';
  if (!HANDLE_CHARS.test(handle)) return 'Handles use only lower-case letters a-z, digits 0-9 and underscore';
  return null;
}
