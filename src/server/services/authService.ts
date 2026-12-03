import crypto from 'node:crypto';
import { env } from '../config/env.ts';
import { executeSql, queryOne } from '../database/db.ts';
import type { UserRole } from '../../types/portal.ts';

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  if (typeof password !== 'string' || typeof storedHash !== 'string' || !password) {
    return false;
  }
  const cleanHash = storedHash.trim();
  const parts = cleanHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex || keyHex.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(keyHex)) {
    return false;
  }
  try {
    const keyBuf = Buffer.from(keyHex, 'hex');
    if (keyBuf.length < 16 || keyBuf.length > 128) {
      return false;
    }
    const derivedBuf = crypto.scryptSync(password, salt, keyBuf.length);
    if (keyBuf.length !== derivedBuf.length) return false;
    return crypto.timingSafeEqual(keyBuf, derivedBuf);
  } catch {
    return false;
  }
}

export interface SessionTokenPayload {
  uid: number;
  role: UserRole;
  exp: number;
  iat?: number;
}

export function signSessionToken(userId: number, role: UserRole, ttlHours = 12): string {
  const now = Date.now();
  const payload: SessionTokenPayload = {
    uid: userId,
    role,
    exp: now + ttlHours * 60 * 60 * 1000,
    iat: now,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', env.sessionSecret).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string): SessionTokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, providedSig] = parts;
  if (!encoded || !providedSig) return null;

  const expectedSig = crypto.createHmac('sha256', env.sessionSecret).update(encoded).digest('base64url');
  const a = Buffer.from(providedSig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }

  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionTokenPayload;
    if (!payload || typeof payload.uid !== 'number' || typeof payload.exp !== 'number') {
      return null;
    }
    if (Date.now() > payload.exp) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

const MIN_TOKEN_IAT_KEY = 'min_token_iat';
const DEMO_RESET_AWAITING_KEY = 'demo_reset_awaiting_setup';
let cachedMinTokenIat: number | null = null;

async function upsertAuthStateValue(keyName: string, valueNum: number): Promise<void> {
  const existing = await queryOne<{ key_name: string }>(
    `SELECT key_name FROM auth_session_state WHERE key_name = ?`,
    [keyName],
  );
  if (existing) {
    await executeSql(
      `UPDATE auth_session_state SET value_num = ?, updated_at = CURRENT_TIMESTAMP WHERE key_name = ?`,
      [valueNum, keyName],
    );
  } else {
    await executeSql(
      `INSERT INTO auth_session_state (key_name, value_num) VALUES (?, ?)`,
      [keyName, valueNum],
    );
  }
}

export async function getMinTokenIat(): Promise<number> {
  if (cachedMinTokenIat !== null) {
    return cachedMinTokenIat;
  }
  const row = await queryOne<{ value_num: number }>(
    `SELECT value_num FROM auth_session_state WHERE key_name = ?`,
    [MIN_TOKEN_IAT_KEY],
  );
  cachedMinTokenIat = Number(row?.value_num || 0);
  return cachedMinTokenIat;
}

export async function setMinTokenIat(timestampMs: number): Promise<void> {
  await upsertAuthStateValue(MIN_TOKEN_IAT_KEY, timestampMs);
  cachedMinTokenIat = timestampMs;
}

export async function isDemoResetAwaitingSetup(): Promise<boolean> {
  const row = await queryOne<{ value_num: number }>(
    `SELECT value_num FROM auth_session_state WHERE key_name = ?`,
    [DEMO_RESET_AWAITING_KEY],
  );
  return Number(row?.value_num || 0) === 1;
}

export async function setDemoResetAwaitingSetup(awaiting: boolean): Promise<void> {
  await upsertAuthStateValue(DEMO_RESET_AWAITING_KEY, awaiting ? 1 : 0);
}

const DEMO_RESET_WINDOW_MS = 15 * 60 * 1000;
const DEMO_RESET_MAX_FAILURES = 5;
const demoResetFailureBuckets = new Map<string, number[]>();

export function checkDemoResetRateLimit(clientKey: string): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const recent = (demoResetFailureBuckets.get(clientKey) || []).filter(
    (ts) => now - ts < DEMO_RESET_WINDOW_MS,
  );
  if (recent.length > 0) {
    demoResetFailureBuckets.set(clientKey, recent);
  } else {
    demoResetFailureBuckets.delete(clientKey);
  }

  if (recent.length >= DEMO_RESET_MAX_FAILURES) {
    const oldest = recent[0] ?? now;
    const retryAfterSec = Math.max(1, Math.ceil((DEMO_RESET_WINDOW_MS - (now - oldest)) / 1000));
    return { allowed: false, retryAfterSec };
  }
  return { allowed: true, retryAfterSec: 0 };
}

export function recordDemoResetFailure(clientKey: string): void {
  const now = Date.now();
  const recent = (demoResetFailureBuckets.get(clientKey) || []).filter(
    (ts) => now - ts < DEMO_RESET_WINDOW_MS,
  );
  recent.push(now);
  demoResetFailureBuckets.set(clientKey, recent);
}

export function clearDemoResetRateLimit(clientKey: string): void {
  demoResetFailureBuckets.delete(clientKey);
}

export function verifyDemoResetPasscode(inputCode: string): boolean {
  if (!env.demoResetEnabled || !env.demoResetCode) {
    return false;
  }
  const cleanInput = inputCode.trim();
  if (!cleanInput) {
    return false;
  }
  const expectedDigest = crypto.createHash('sha256').update(env.demoResetCode, 'utf8').digest();
  const providedDigest = crypto.createHash('sha256').update(cleanInput, 'utf8').digest();
  return crypto.timingSafeEqual(expectedDigest, providedDigest);
}

const CONFIRM_TOKEN_TTL_MS = 2 * 60 * 1000;
const pendingResetNonces = new Map<string, number>();

function pruneExpiredResetNonces(now: number): void {
  for (const [nonce, expiresAt] of pendingResetNonces.entries()) {
    if (expiresAt <= now) {
      pendingResetNonces.delete(nonce);
    }
  }
}

export function issueDemoResetConfirmationToken(): { token: string; expiresInSeconds: number } {
  const now = Date.now();
  pruneExpiredResetNonces(now);

  const nonce = crypto.randomBytes(24).toString('hex');
  const exp = now + CONFIRM_TOKEN_TTL_MS;
  pendingResetNonces.set(nonce, exp);

  const encoded = Buffer.from(JSON.stringify({ nonce, exp, purpose: 'demo_reset' }), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', env.sessionSecret).update(encoded).digest('base64url');
  return {
    token: `${encoded}.${sig}`,
    expiresInSeconds: Math.floor(CONFIRM_TOKEN_TTL_MS / 1000),
  };
}

export function consumeDemoResetConfirmationToken(token: string): boolean {
  const now = Date.now();
  pruneExpiredResetNonces(now);

  const parts = (token || '').split('.');
  if (parts.length !== 2) return false;
  const [encoded, providedSig] = parts;
  if (!encoded || !providedSig) return false;

  const expectedSig = crypto.createHmac('sha256', env.sessionSecret).update(encoded).digest('base64url');
  const a = Buffer.from(providedSig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return false;
  }

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as {
      nonce?: string;
      exp?: number;
      purpose?: string;
    };
    if (
      !parsed ||
      parsed.purpose !== 'demo_reset' ||
      typeof parsed.nonce !== 'string' ||
      typeof parsed.exp !== 'number' ||
      parsed.exp <= now
    ) {
      return false;
    }

    const storedExp = pendingResetNonces.get(parsed.nonce);
    if (!storedExp || storedExp <= now) {
      pendingResetNonces.delete(parsed.nonce);
      return false;
    }

    pendingResetNonces.delete(parsed.nonce);
    return true;
  } catch {
    return false;
  }
}
