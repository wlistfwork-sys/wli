import crypto from 'node:crypto';
import path from 'node:path';

export const ALLOWED_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
] as const;

export type AllowedMimeType = (typeof ALLOWED_MIME_TYPES)[number];

const MIME_TO_EXT: Record<AllowedMimeType, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'application/pdf': 'pdf',
};

export function getExtensionForMime(mime: AllowedMimeType): string {
  return MIME_TO_EXT[mime];
}

export function getMaxUploadBytes(): number {
  const mbRaw = Number.parseInt(process.env.MAX_UPLOAD_MB || '10', 10);
  const mb = Number.isFinite(mbRaw) && mbRaw >= 1 && mbRaw <= 50 ? mbRaw : 10;
  return mb * 1024 * 1024;
}

/**
 * Validates actual file magic bytes against the declared MIME type.
 * Never trusts filename extensions or browser-supplied MIME types alone.
 */
export function validateFileMagicBytes(
  buffer: Buffer,
  claimedMime: string
): { valid: boolean; detectedMime: AllowedMimeType | null } {
  if (!buffer || buffer.length < 12) {
    return { valid: false, detectedMime: null };
  }

  // JPEG: FF D8 FF
  const isJpeg = buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  if (isJpeg) {
    return {
      valid: claimedMime === 'image/jpeg',
      detectedMime: 'image/jpeg',
    };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  const isPng =
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a;
  if (isPng) {
    return {
      valid: claimedMime === 'image/png',
      detectedMime: 'image/png',
    };
  }

  // WebP: "RIFF" at 0..3 and "WEBP" at 8..11
  const isWebp =
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP';
  if (isWebp) {
    return {
      valid: claimedMime === 'image/webp',
      detectedMime: 'image/webp',
    };
  }

  // PDF: "%PDF-" (allow optional leading whitespace/BOM within first 16 bytes)
  const headAscii = buffer.subarray(0, 16).toString('ascii');
  if (headAscii.includes('%PDF-')) {
    return {
      valid: claimedMime === 'application/pdf',
      detectedMime: 'application/pdf',
    };
  }

  return { valid: false, detectedMime: null };
}

/**
 * Sanitizes an original display filename for safe metadata storage and headers.
 */
export function sanitizeDisplayName(originalName: string): string {
  const base = path.basename(originalName || 'document');
  const cleaned = base
    .replace(/[^\w.\- ()]/g, '_')
    .replace(/\.{2,}/g, '.')
    .trim();
  return (cleaned || 'document').slice(0, 140);
}

/**
 * Prevents CSV formula injection when exporting to Excel/CSV.
 */
export function csvEscape(value: string | number | null | undefined): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') {
    return false;
  }
  const [, salt, hexKey] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(hexKey, 'hex');
  if (derived.length !== storedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(derived, storedBuf);
}

const RUNTIME_SESSION_SECRET = crypto.randomBytes(32).toString('hex');

function getSigningSecret(): string {
  return process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16
    ? process.env.SESSION_SECRET
    : RUNTIME_SESSION_SECRET;
}

export interface SignedPayload {
  [key: string]: unknown;
  exp: number;
}

export function signHmacToken(payload: Record<string, unknown>, ttlSeconds: number): string {
  const fullPayload: SignedPayload = {
    ...payload,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const encoded = Buffer.from(JSON.stringify(fullPayload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyHmacToken<T extends SignedPayload>(token: string): T | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(encoded)
    .digest('base64url');

  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as T;
    if (!parsed || typeof parsed.exp !== 'number') return null;
    if (parsed.exp < Math.floor(Date.now() / 1000)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function normalizeEmployeeId(raw: string): string {
  return raw.trim().toUpperCase();
}

export function isValidEmployeeId(id: string): boolean {
  return /^[A-Z0-9_-]{2,24}$/.test(id);
}

export function normalizePassport(raw: string): string {
  return raw.trim().replace(/\s+/g, '').toUpperCase();
}

export function isValidPassport(passport: string): boolean {
  return /^[A-Z0-9-]{5,20}$/.test(passport);
}

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim());
}

export function isValidPhone(phone: string): boolean {
  const trimmed = phone.trim();
  if (!/^\+?[0-9\s\-()]{7,20}$/.test(trimmed)) return false;
  const digits = trimmed.replace(/\D/g, '');
  return digits.length >= 7 && digits.length <= 15;
}

export function isValidDateYmd(dateStr: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const [y, m, d] = dateStr.split('-').map((n) => Number.parseInt(n, 10));
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export function isStrongPassword(password: string): boolean {
  return (
    typeof password === 'string' &&
    password.length >= 8 &&
    password.length <= 128 &&
    /[A-Za-z]/.test(password) &&
    /[0-9]/.test(password)
  );
}

export function assertSafeLocalStoragePath(baseDir: string, relativeStoragePath: string): string {
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(resolvedBase, relativeStoragePath);
  if (!resolvedTarget.startsWith(resolvedBase + path.sep)) {
    throw new Error('Invalid storage path boundary');
  }
  return resolvedTarget;
}
