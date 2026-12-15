#!/usr/bin/env node
/**
 * Generates a cryptographically strong 256-bit (32-byte) AES-GCM key using Node.js CSPRNG
 * and prints a zero-downtime key-rotation snippet for `backend/.env`.
 *
 * Usage:
 *   node scripts/generate-aes-key.mjs [keyId]
 *   node scripts/generate-aes-key.mjs k2
 */
import { randomBytes } from 'node:crypto';

const keyId = process.argv[2]?.trim() || 'k2';
const keyBase64 = randomBytes(32).toString('base64');

console.log('=== SecurePark CSPRNG AES-256-GCM Key Generator ===');
console.log(`New Key ID    : ${keyId}`);
console.log(`Key (Base64)  : ${keyBase64}`);
console.log('');
console.log('Zero-downtime rotation steps:');
console.log('1. Keep existing key(s) in AES_KEYS_JSON (for decrypting old rows) and add the new key:');
console.log(`   AES_ACTIVE_KEY_ID=${keyId}`);
console.log(
  `   AES_KEYS_JSON={"k1":"<existing-k1-base64>","${keyId}":"${keyBase64}"}`,
);
console.log('2. Restart backend and call ADMIN endpoint: POST /security/rotate-encryption-key');
console.log('3. Verify GET /security/posture reports isProductionSafe: true after retiring weak keys.');
