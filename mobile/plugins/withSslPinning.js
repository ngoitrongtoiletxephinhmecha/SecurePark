const fs = require('node:fs');
const path = require('node:path');
const { withAndroidManifest, withDangerousMod, withInfoPlist } = require('@expo/config-plugins');

/**
 * Expo Config Plugin for Production SSL Public Key Pinning (SPKI SHA-256):
 * - Android: installs `mobile/security/network_security_config.xml` into `res/xml/`
 *   and sets `android:networkSecurityConfig="@xml/network_security_config"` + `usesCleartextTraffic="false"`.
 * - iOS: configures `NSAppTransportSecurity.NSPinnedDomains` with primary & backup SPKI SHA-256 pins.
 *
 * Usage in `mobile/app.json` plugins for production prebuild / EAS release builds:
 *   ["./plugins/withSslPinning", {
 *     "domain": "api.securepark.example.com",
 *     "pins": ["<PRIMARY_SPKI_SHA256_BASE64>", "<BACKUP_SPKI_SHA256_BASE64>"]
 *   }]
 */
function withSslPinning(config, options = {}) {
  const domain = options.domain || 'api.securepark.example.com';
  const pins = Array.isArray(options.pins) && options.pins.length >= 2 ? options.pins : null;

  config = withDangerousMod(config, [
    'android',
    async (modConfig) => {
      const src = path.join(modConfig.modRequest.projectRoot, 'security', 'network_security_config.xml');
      const destDir = path.join(
        modConfig.modRequest.platformProjectRoot,
        'app',
        'src',
        'main',
        'res',
        'xml',
      );
      fs.mkdirSync(destDir, { recursive: true });
      fs.copyFileSync(src, path.join(destDir, 'network_security_config.xml'));
      return modConfig;
    },
  ]);

  config = withAndroidManifest(config, (modConfig) => {
    const app = modConfig.modResults.manifest.application?.[0];
    if (app && app.$) {
      app.$['android:networkSecurityConfig'] = '@xml/network_security_config';
      app.$['android:usesCleartextTraffic'] = 'false';
    }
    return modConfig;
  });

  if (pins) {
    config = withInfoPlist(config, (modConfig) => {
      modConfig.modResults.NSAppTransportSecurity = {
        NSAllowsArbitraryLoads: false,
        NSPinnedDomains: {
          [domain]: {
            NSIncludesSubdomains: false,
            NSPinnedLeafIdentities: pins.map((pin) => ({
              'SPKI-SHA256-BASE64': pin,
            })),
          },
        },
      };
      return modConfig;
    });
  }

  return config;
}

module.exports = withSslPinning;
