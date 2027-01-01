const CROCKFORD_ALPHABET = '23456789ABCDEFGHJKMNPQRSTVWXYZ';

/**
 * Generates a compact, unambiguous client-side request ID for idempotency (<= 11 chars).
 * Create ONCE when opening a form/action and reuse if the user retries the same submission.
 */
export function createRequestId(prefix = 'R'): string {
  const tag = (prefix.replace(/[^a-zA-Z0-9]/g, '').charAt(0) || 'R').toUpperCase();
  const len = 10;
  let randomPart = '';
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const buf = new Uint8Array(len);
    crypto.getRandomValues(buf);
    for (let i = 0; i < len; i++) {
      randomPart += CROCKFORD_ALPHABET[buf[i] % CROCKFORD_ALPHABET.length];
    }
  } else {
    for (let i = 0; i < len; i++) {
      randomPart += CROCKFORD_ALPHABET[Math.floor(Math.random() * CROCKFORD_ALPHABET.length)];
    }
  }
  return `${tag}${randomPart}`;
}
