import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

export class DecryptionError extends Error {
  constructor(
    message: string,
    public readonly reason:
      'INVALID_FORMAT' | 'UNKNOWN_KEY_ID' | 'INVALID_NONCE_OR_TAG' | 'AUTH_TAG_MISMATCH',
  ) {
    super(message);
    this.name = 'DecryptionError';
  }
}

/**
 * Provides authenticated AES-256-GCM field encryption with key-ring rotation
 * and Additional Authenticated Data (AAD) context binding.
 *
 * Envelope format: `v1:<keyId>:<nonceB64>:<tagB64>:<ciphertextB64>`
 */
@Injectable()
export class EncryptionService {
  private readonly activeKeyId: string;
  private readonly keyRing: Map<string, Buffer>;

  constructor(configService: ConfigService) {
    this.activeKeyId = configService.getOrThrow<string>('AES_ACTIVE_KEY_ID');
    const keysJson = configService.getOrThrow<string>('AES_KEYS_JSON');
    const parsed = JSON.parse(keysJson) as Record<string, string>;

    this.keyRing = new Map<string, Buffer>();
    for (const [keyId, b64] of Object.entries(parsed)) {
      const keyBuf = Buffer.from(b64, 'base64');
      if (keyBuf.length !== 32) {
        throw new Error(`Invalid AES key length for keyId "${keyId}". Expected 32 bytes.`);
      }
      this.keyRing.set(keyId, keyBuf);
    }

    if (!this.keyRing.has(this.activeKeyId)) {
      throw new Error(`Active AES key "${this.activeKeyId}" is not present in AES_KEYS_JSON.`);
    }
  }

  getActiveKeyId(): string {
    return this.activeKeyId;
  }

  /**
   * Encrypts plaintext using the currently active AES-256-GCM key and a fresh 96-bit nonce.
   */
  encrypt(plaintext: string, aadContext: string): string {
    const key = this.keyRing.get(this.activeKeyId);
    if (!key) {
      throw new Error(`Active AES key "${this.activeKeyId}" is unavailable.`);
    }

    const nonce = randomBytes(12); // 96-bit nonce
    const cipher = createCipheriv('aes-256-gcm', key, nonce, { authTagLength: 16 });
    cipher.setAAD(Buffer.from(aadContext, 'utf8'));

    const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag(); // 128-bit tag

    return `v1:${this.activeKeyId}:${nonce.toString('base64')}:${tag.toString('base64')}:${ciphertext.toString('base64')}`;
  }

  /**
   * Decrypts and authenticates an AES-256-GCM payload using any keyId present in the keyring.
   * Supports reading records encrypted with older rotated keys while writing with the active key.
   */
  decrypt(payload: string, aadContext: string): string {
    const parts = payload.split(':');
    if (parts.length !== 5 || parts[0] !== 'v1') {
      throw new DecryptionError('Encrypted payload format is invalid.', 'INVALID_FORMAT');
    }

    const [, keyId, nonceB64, tagB64, ciphertextB64] = parts;
    const key = this.keyRing.get(keyId);
    if (!key) {
      throw new DecryptionError(
        `AES key "${keyId}" is not available in keyring.`,
        'UNKNOWN_KEY_ID',
      );
    }

    const nonce = Buffer.from(nonceB64, 'base64');
    const tag = Buffer.from(tagB64, 'base64');
    const ciphertext = Buffer.from(ciphertextB64, 'base64');

    if (nonce.length !== 12 || tag.length !== 16) {
      throw new DecryptionError(
        'Nonce or authentication tag length is invalid.',
        'INVALID_NONCE_OR_TAG',
      );
    }

    try {
      const decipher = createDecipheriv('aes-256-gcm', key, nonce, { authTagLength: 16 });
      decipher.setAAD(Buffer.from(aadContext, 'utf8'));
      decipher.setAuthTag(tag);
      const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
      return plaintext.toString('utf8');
    } catch {
      throw new DecryptionError(
        'Ciphertext authentication failed during AES-GCM decryption.',
        'AUTH_TAG_MISMATCH',
      );
    }
  }
}
