#!/usr/bin/env node
/**
 * Connects to a TLS/HTTPS server, inspects its negotiated TLS protocol & cipher suite,
 * and computes the X.509 SubjectPublicKeyInfo (SPKI) SHA-256 Base64 pin for Mobile SSL Pinning.
 *
 * Example:
 *   node scripts/extract-spki-pin.mjs localhost 8443
 *   node scripts/extract-spki-pin.mjs api.securepark.example.com 443
 */
import { createHash, X509Certificate } from 'node:crypto';
import tls from 'node:tls';

const host = process.argv[2] || 'localhost';
const port = Number(process.argv[3] || 8443);

const socket = tls.connect(
  {
    host,
    port,
    servername: host,
    rejectUnauthorized: false, // Allows inspecting local self-signed / Caddy internal CAs
  },
  () => {
    const protocol = socket.getProtocol();
    const cipher = socket.getCipher();
    const peerCert = socket.getPeerCertificate(true);

    if (!peerCert || !peerCert.raw) {
      console.error('Khong lay duoc chung chi TLS tu may chu.');
      socket.destroy();
      process.exit(1);
    }

    const x509 = new X509Certificate(peerCert.raw);
    const spkiDer = x509.publicKey.export({ type: 'spki', format: 'der' });
    const spkiPin = createHash('sha256').update(spkiDer).digest('base64');

    console.log('=== SecurePark TLS & SPKI Pin Inspector ===');
    console.log(`Target       : https://${host}:${port}`);
    console.log(`TLS Protocol : ${protocol}`);
    console.log(`Cipher Suite : ${cipher?.name ?? 'unknown'}`);
    console.log(`Subject      : ${x509.subject}`);
    console.log(`Issuer       : ${x509.issuer}`);
    console.log(`Valid Until  : ${x509.validTo}`);
    console.log(`SPKI SHA-256 : ${spkiPin}`);
    console.log('');
    console.log('Android network_security_config.xml snippet:');
    console.log(`  <pin digest="SHA-256">${spkiPin}</pin>`);

    socket.end();
  },
);

socket.on('error', (err) => {
  console.error(`Khong ket noi duoc TLS toi ${host}:${port}: ${err.message}`);
  process.exit(1);
});
