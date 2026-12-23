'use client';

export interface OfflineLoginVerifier {
  loginId: string;
  displayId: string;
  saltHex: string;
  hashHex: string;
  iterations: number;
  updatedAt: string;
}

export interface OfflineCounterMeta {
  businessId: string;
  businessName: string;
  defaultBranchId: string | null;
  branches: Array<{
    id: string;
    code: string;
    name: string;
    city: string;
    invoice_prefix: string;
    is_head_office: number;
    is_active: number;
  }>;
}

export const OFFLINE_VERIFIER_KEY = 'ph_offline_login_v1';
export const OFFLINE_UNLOCKED_KEY = 'ph_offline_unlocked_v1';
export const OFFLINE_META_KEY = 'ph_offline_counter_meta_v1';
export const OFFLINE_SESSION_KEY = 'ph_offline_session_cache_v1';

const PBKDF2_ITERATIONS = 100000;

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function hexToBytes(hex: string): Uint8Array<ArrayBuffer> {
  const clean = hex.trim();
  const buf = new ArrayBuffer(clean.length / 2);
  const out = new Uint8Array(buf);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function deriveHashHex(password: string, saltHex: string, iterations = PBKDF2_ITERATIONS): Promise<string> {
  const enc = new TextEncoder();
  const keyMaterial = await window.crypto.subtle.importKey(
    'raw',
    enc.encode(password),
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  );
  const bits = await window.crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: hexToBytes(saltHex),
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );
  return bytesToHex(new Uint8Array(bits));
}

export async function createOfflineVerifier(rawLoginId: string, password: string): Promise<OfflineLoginVerifier> {
  const displayId = rawLoginId.trim();
  const loginId = displayId.toLowerCase();
  const saltBytes = new Uint8Array(16);
  window.crypto.getRandomValues(saltBytes);
  const saltHex = bytesToHex(saltBytes);
  const hashHex = await deriveHashHex(password, saltHex, PBKDF2_ITERATIONS);
  return {
    loginId,
    displayId,
    saltHex,
    hashHex,
    iterations: PBKDF2_ITERATIONS,
    updatedAt: new Date().toISOString(),
  };
}

export async function verifyOfflineLogin(
  rawLoginId: string,
  password: string,
  verifier: OfflineLoginVerifier | null
): Promise<boolean> {
  if (!verifier || !rawLoginId || !password) return false;
  const candidateId = rawLoginId.trim().toLowerCase();
  if (candidateId !== verifier.loginId) return false;
  const derived = await deriveHashHex(password, verifier.saltHex, verifier.iterations || PBKDF2_ITERATIONS);
  return constantTimeEqual(derived, verifier.hashHex);
}

export function saveOfflineVerifierLocal(verifier: OfflineLoginVerifier | null) {
  if (typeof window === 'undefined') return;
  try {
    if (!verifier) {
      window.localStorage.removeItem(OFFLINE_VERIFIER_KEY);
      return;
    }
    window.localStorage.setItem(OFFLINE_VERIFIER_KEY, JSON.stringify(verifier));
  } catch {
    // ignore storage errors
  }
}

export function readOfflineVerifierLocal(): OfflineLoginVerifier | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(OFFLINE_VERIFIER_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw) as Partial<OfflineLoginVerifier>;
    if (!p?.loginId || !p?.saltHex || !p?.hashHex) return null;
    return {
      loginId: String(p.loginId),
      displayId: String(p.displayId || p.loginId),
      saltHex: String(p.saltHex),
      hashHex: String(p.hashHex),
      iterations: Number(p.iterations) || PBKDF2_ITERATIONS,
      updatedAt: String(p.updatedAt || ''),
    };
  } catch {
    return null;
  }
}

export function saveOfflineCounterMeta(meta: OfflineCounterMeta) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(OFFLINE_META_KEY, JSON.stringify(meta));
  } catch {
    // ignore
  }
}

export function readOfflineCounterMeta(): OfflineCounterMeta | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(OFFLINE_META_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw) as OfflineCounterMeta;
    return p?.businessId ? p : null;
  } catch {
    return null;
  }
}

export function saveOfflineUnlockedFlag(loginDisplayId: string) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      OFFLINE_UNLOCKED_KEY,
      JSON.stringify({ loginId: loginDisplayId, unlockedAt: new Date().toISOString() })
    );
  } catch {
    // ignore
  }
}

export function readOfflineUnlockedFlag(): { loginId: string; unlockedAt: string } | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(OFFLINE_UNLOCKED_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw);
    return p?.loginId ? p : null;
  } catch {
    return null;
  }
}

export function clearOfflineUnlockedFlag() {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(OFFLINE_UNLOCKED_KEY);
  } catch {
    // ignore
  }
}
