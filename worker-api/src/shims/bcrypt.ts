// Password hashing for Workers. New hashes use PBKDF2-SHA256 via WebCrypto (cheap on CPU);
// legacy bcrypt hashes ($2a/$2b) are still verified with bcryptjs.
import bcryptjs from "bcryptjs";

const ITERATIONS = 100_000;
const enc = new TextEncoder();
const b64 = (buf: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function derive(password: string, salt: Uint8Array, iterations: number) {
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  return crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, key, 256);
}

export async function hash(password: string, _rounds?: number | string) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const bits = await derive(password, salt, ITERATIONS);
  return `pbkdf2$${ITERATIONS}$${b64(salt)}$${b64(bits)}`;
}

export async function compare(password: string, stored: string) {
  if (stored.startsWith("pbkdf2$")) {
    const [, iter, salt, expected] = stored.split("$");
    const bits = b64(await derive(password, unb64(salt), Number(iter)));
    if (bits.length !== expected.length) return false;
    let diff = 0;
    for (let i = 0; i < bits.length; i++) diff |= bits.charCodeAt(i) ^ expected.charCodeAt(i);
    return diff === 0;
  }
  if (stored.startsWith("$2")) return bcryptjs.compare(password, stored);
  return false;
}

export default { hash, compare };
