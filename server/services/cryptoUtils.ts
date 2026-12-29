import crypto from 'node:crypto';

function deriveAesKey(): Buffer {
  const secret =
    process.env.TOKEN_ENCRYPTION_KEY?.trim() ||
    `${process.env.DATABASE_URL || 'sumesa-local-dev'}::sumesa-analytics-secret-v1`;
  return crypto.createHash('sha256').update(secret).digest();
}

export function encryptSecret(plaintext: string): string {
  const key = deriveAesKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptSecret(payload: string | null | undefined): string | null {
  if (!payload) return null;
  if (!payload.startsWith('v1:')) return payload;
  const parts = payload.split(':');
  if (parts.length !== 4) return null;
  try {
    const [, ivHex, tagHex, dataHex] = parts;
    const key = deriveAesKey();
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'));
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    const decrypted = Buffer.concat([decipher.update(Buffer.from(dataHex, 'hex')), decipher.final()]);
    return decrypted.toString('utf8');
  } catch {
    return null;
  }
}

export function sanitizeSecrets(input: string): string {
  return input
    .replace(/access_token=[^&\s"'\\]+/gi, 'access_token=[REDACTED]')
    .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [REDACTED]')
    .replace(/\bEAA[A-Za-z0-9]{15,}\b/g, '[REDACTED_META_TOKEN]')
    .replace(/("?(?:access_?token|cron_?secret|authorization)"?\s*:\s*")([^"]+)(")/gi, '$1[REDACTED]$3');
}

export function maskSecretHint(secret: string | null | undefined): string | null {
  const s = secret?.trim();
  if (!s) return null;
  return s.length >= 6 ? `••••••${s.slice(-6)}` : '••••••';
}
