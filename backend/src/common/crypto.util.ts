import { createCipheriv, createDecipheriv, randomBytes } from 'crypto';

const IS_TEST_ENV = process.env.NODE_ENV === 'test' || Boolean(process.env.JEST_WORKER_ID);
const TEST_HEX_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

function getKeyBuffer(): Buffer {
  const configured = process.env.FIELD_ENCRYPTION_KEY?.trim();
  if (!configured) {
    if (IS_TEST_ENV) {
      return Buffer.from(TEST_HEX_KEY, 'hex');
    }
    throw new Error('FIELD_ENCRYPTION_KEY environment variable is required outside isolated test runs');
  }
  if (!/^[0-9a-fA-F]{64}$/.test(configured)) {
    throw new Error('FIELD_ENCRYPTION_KEY must be a 64-character hexadecimal string (256-bit AES key)');
  }
  return Buffer.from(configured, 'hex');
}

export function encryptSensitive(plainText: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', getKeyBuffer(), iv);
  const encrypted = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptSensitive(payload: string): string {
  const [ivHex, tagHex, dataHex] = payload.split(':');
  if (!ivHex || !tagHex || !dataHex) throw new Error('Invalid encrypted payload');
  const decipher = createDecipheriv('aes-256-gcm', getKeyBuffer(), Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  return Buffer.concat([decipher.update(Buffer.from(dataHex, 'hex')), decipher.final()]).toString('utf8');
}

export function maskAadhaar(aadhaar: string): string {
  const digits = aadhaar.replace(/\D/g, '');
  const last4 = digits.slice(-4).padStart(4, 'X');
  return `XXXX-XXXX-${last4}`;
}
