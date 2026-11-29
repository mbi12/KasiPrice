// Nicole Beauty Parlour — Server-side auth primitives (no runtime deps).
// Uses node:crypto only. Passwords are stored as scrypt hashes; tokens are
// HMAC-signed and expire. There is intentionally NO offline/default fallback:
// if the required secrets are missing the caller must refuse the operation.
import crypto from 'node:crypto';

const TOKEN_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
const LOGIN_MAX_FAILURES = 5;
const LOGIN_WINDOW_MS = 15 * 60 * 1000; // 15 minutes

// In-memory, best-effort login rate limiter keyed by IP. Serverless instances
// may differ, so this is a defence-in-depth measure, not a hard guarantee.
const loginAttempts = new Map();

export function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const derived = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password, storedHash) {
  if (!storedHash || typeof storedHash !== 'string' || !storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  try {
    const derived = crypto.scryptSync(String(password), salt, 64);
    const keyBuf = Buffer.from(keyHex, 'hex');
    if (derived.length !== keyBuf.length) return false;
    return crypto.timingSafeEqual(derived, keyBuf);
  } catch {
    return false;
  }
}

export function signAdminToken(phone, secret) {
  const payload = Buffer.from(
    JSON.stringify({
      phone: String(phone || ''),
      role: 'owner',
      exp: Date.now() + TOKEN_TTL_MS
    })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

export function signClientToken(phone, secret) {
  const payload = Buffer.from(
    JSON.stringify({
      phone: String(phone || ''),
      role: 'client',
      exp: Date.now() + TOKEN_TTL_MS
    })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

export function verifyAdminToken(token, secret) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const [payload, sig] = token.split('.');
  const expected = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  // Constant-time comparison of the signature.
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!parsed || parsed.exp < Date.now()) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function verifyClientToken(token, secret) {
  const payload = verifyAdminToken(token, secret);
  if (!payload || payload.role !== 'client') return null;
  return payload;
}

export function isRateLimited(ip) {
  const key = String(ip || 'unknown');
  const entry = loginAttempts.get(key);
  if (!entry) return false;
  if (Date.now() - entry.ts > LOGIN_WINDOW_MS) {
    loginAttempts.delete(key);
    return false;
  }
  return entry.count >= LOGIN_MAX_FAILURES;
}

export function recordLoginFailure(ip) {
  const key = String(ip || 'unknown');
  const entry = loginAttempts.get(key);
  if (!entry || Date.now() - entry.ts > LOGIN_WINDOW_MS) {
    loginAttempts.set(key, { count: 1, ts: Date.now() });
  } else {
    entry.count += 1;
    entry.ts = Date.now();
  }
}

export function clearLoginFailures(ip) {
  loginAttempts.delete(String(ip || 'unknown'));
}

// Extract a Bearer token from an Authorization header.
export function bearerToken(req) {
  const header = String(req.headers?.authorization || '');
  return header.startsWith('Bearer ') ? header.slice(7).trim() : '';
}
