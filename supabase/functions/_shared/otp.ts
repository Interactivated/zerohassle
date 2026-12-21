/**
 * 6-digit one-time code from the cryptographic random source.
 * Rejection sampling keeps every code from 100000 to 999999 equally likely.
 */
export function generateOTP(): string {
  const RANGE = 900000;
  const LIMIT = Math.floor(0x100000000 / RANGE) * RANGE;
  const buffer = new Uint32Array(1);
  let value: number;
  do {
    crypto.getRandomValues(buffer);
    value = buffer[0];
  } while (value >= LIMIT);
  return (100000 + (value % RANGE)).toString();
}
