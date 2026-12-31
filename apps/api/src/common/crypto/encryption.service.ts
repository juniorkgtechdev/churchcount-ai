import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as crypto from 'crypto';

@Injectable()
export class EncryptionService {
  private readonly key: Buffer;
  private readonly hmacSecret: string;

  constructor(private readonly config: ConfigService) {
    const keyHex = this.config.get<string>('DATA_ENCRYPTION_KEY') || '';
    if (keyHex.length !== 64) {
      // Deterministic fallback only if explicitly missing in test env
      if (this.config.get<string>('NODE_ENV') === 'production') {
        throw new Error('DATA_ENCRYPTION_KEY must be a 64-character hex string (32 bytes)');
      }
      this.key = crypto.createHash('sha256').update(keyHex || 'dev-key').digest();
    } else {
      this.key = Buffer.from(keyHex, 'hex');
    }
    this.hmacSecret = this.config.get<string>('AI_ENGINE_HMAC_SECRET') || 'dev_ai_engine_hmac_secret';
  }

  /**
   * AES-256-GCM encryption for RTSP credentials and LGPD biometric templates.
   * Output format: iv_hex:auth_tag_hex:ciphertext_hex
   */
  encrypt(plaintext: string): string {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', this.key, iv);
    const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    const authTag = cipher.getAuthTag();
    return `${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
  }

  decrypt(payload: string): string {
    const [ivHex, tagHex, dataHex] = payload.split(':');
    if (!ivHex || !tagHex || !dataHex) {
      throw new Error('Invalid encrypted payload format');
    }
    const decipher = crypto.createDecipheriv('aes-256-gcm', this.key, Buffer.from(ivHex, 'hex'));
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    const decrypted = Buffer.concat([decipher.update(Buffer.from(dataHex, 'hex')), decipher.final()]);
    return decrypted.toString('utf8');
  }

  sha256(value: string): string {
    return crypto.createHash('sha256').update(value).digest('hex');
  }

  signAiPayload(rawBody: string, timestamp: string): string {
    return crypto
      .createHmac('sha256', this.hmacSecret)
      .update(`${timestamp}.${rawBody}`)
      .digest('hex');
  }

  verifyAiSignature(rawBody: string, timestamp: string, signature: string): boolean {
    const ts = Number(timestamp);
    if (!Number.isFinite(ts)) return false;
    // Reject signatures older than 5 minutes to prevent replay attacks
    if (Math.abs(Date.now() - ts) > 5 * 60_000) return false;
    const expected = this.signAiPayload(rawBody, timestamp);
    const sigBuf = Buffer.from(signature, 'utf8');
    const expBuf = Buffer.from(expected, 'utf8');
    if (sigBuf.length !== expBuf.length) return false;
    return crypto.timingSafeEqual(sigBuf, expBuf);
  }
}
