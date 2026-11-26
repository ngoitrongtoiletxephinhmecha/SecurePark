# SecurePark Mobile Device Hardening, Certificate Pinning & Integrity Research

## 1. Transport Security & Certificate Pinning (Development vs. Release)

### Baseline Mandatory Configuration
- **Production / Release Builds**: Always require **HTTPS / TLS 1.2+** with standard system CA chain verification and strict hostname verification (`EXPO_PUBLIC_API_URL=https://...`). Android Network Security Config in release builds must never allow `usesCleartextTraffic` for production domains.
- **Local Development / LAN Demo**: Local HTTP (`http://10.0.2.2:3000` or `http://<LAN_IP>:3000`) is scoped strictly to development builds (`__DEV__ = true`) for local NestJS + PostgreSQL demonstration.

### Certificate Pinning Design & Operational Requirements
In a React Native / Expo Managed workflow, `fetch`/`Axios` uses the OS networking stack (`OkHttp` on Android, `NSURLSession` on iOS). Implementing **SPKI (SubjectPublicKeyInfo) SHA-256 pinning** requires a **Development Build / Prebuild** (not Expo Go) via Android `network_security_config.xml` (`<pin-set>`) and iOS `TrustKit` / `NSPinnedDomains` in `Info.plist`:
1. **Always Include at Least One Backup Pin**: Never ship a single leaf or intermediate pin. Include:
   - Primary SPKI SHA-256 hash of the active leaf or intermediate CA key.
   - Backup SPKI SHA-256 hash of an offline/standby CSR keypair (or secondary CA).
2. **Pin Expiration & Rotation Procedure**:
   - Set `<pin-set expiration="YYYY-MM-DD">` (Android) so expired apps fail open to standard TLS CA checks rather than permanently bricking users.
   - Generate new keypair -> add new SPKI pin to mobile app release **at least 30–60 days before** rotating the server certificate -> deploy server certificate only after sufficient client adoption -> remove retired pin in subsequent release.
3. **Verification Procedure (MITM Proxy Check)**:
   - On a Development/Release build with pinning enabled, route device traffic through a proxy with a user-installed CA (e.g., mitmproxy/Charles). Verify that pinned domains reject the proxy certificate and abort the TLS handshake, while unpinned/standard TLS rejects untrusted CAs without a user-installed proxy cert.

---

## 2. Android Release R8 / Minification & Mapping File Hygiene

Configured in [app.json](file:///d:/Workspace/project/ATBM/mobile/app.json) via `expo-build-properties`:
- `"enableMinifyInReleaseBuilds": true` (enables R8 shrinking & obfuscation for Java/Kotlin native wrappers).
- `"enableShrinkResourcesInReleaseBuilds": true` (removes unused Android resources).
- `"android.allowBackup": false` (disables Android Auto Backup of app sandbox files).
- **Mapping File Handling**: When running `npx expo prebuild --platform android` and `./gradlew assembleRelease` (or `eas build --platform android --profile production`), R8 outputs `android/app/build/outputs/mapping/release/mapping.txt`. This mapping file is **never bundled inside the APK/AAB**; it is archived separately (e.g., uploaded to Play Console / crash reporting) to symbolicate stack traces.

---

## 3. Device Integrity Verification (Play Integrity API & Apple App Attest)

### Recommended Backend-Verified Architecture
1. **Challenge Issuance**: Backend generates a single-use CSPRNG nonce bound to the user/session (`POST /integrity/challenge`).
2. **Client Attestation**:
   - **Android**: Play Integrity API generates an encrypted/signed integrity verdict token containing `requestHash` (nonce), `appRecognitionVerdict` (`PLAY_RECOGNIZED`), `deviceRecognitionVerdict` (`MEETS_DEVICE_INTEGRITY`), and `appLicensingVerdict`.
   - **iOS**: `DCAppAttestService` signs assertions using the Secure Enclave hardware key attested by Apple.
3. **Server Verification & Risk Policy**:
   - Backend decrypts/verifies the token against Google Play Integrity servers (or verifies Apple CBOR attestation + assertion signature), checks nonce freshness, and records risk signals into `security_logs` / session policy.

### Environment Dependencies & Current Verification Status
- **External Dependencies**: Google Play Integrity requires a Google Cloud Project linked to Google Play Console and a signed Play-distributed APK/AAB; Apple App Attest requires an Apple Developer Program account, physical iOS device, and App Attest entitlement.
- **Current Repo Implementation**:
  - Client-side posture check implemented in [deviceSecurity.ts](file:///d:/Workspace/project/ATBM/mobile/src/security/deviceSecurity.ts) (`assessDeviceIntegrity()`), surfacing dev-build and emulator/test-keys signals as advisory risk indicators while keeping all authorization, session validity, and QR verification strictly server-enforced.
  - Full Play Integrity / App Attest backend verification is documented as a release-pipeline integration requiring store-linked signing credentials (not runnable in a local Windows environment without Google Play / Apple Developer credentials).

---

## 4. Platform Verification Matrix

| Security Control / Feature | Android (Local / Emulator) | Android (Physical Dev/Release Build) | iOS (Physical Device) | Notes |
| --- | --- | --- | --- | --- |
| TypeScript & Metro/Hermes JS Bundle | **Verified** (`tsc --noEmit`, `expo export --platform android`) | Ready for EAS / Gradle build | Ready for Xcode / EAS build | Verified in Stage 5 & 6 |
| PBKDF2-HMAC-SHA256 PIN & 30s Cooldown | **Verified** (Jest RFC 6070 + state tests) | Runs on Hermes | Runs on Hermes | [pinCrypto.spec.ts](file:///d:/Workspace/project/ATBM/mobile/src/security/pinCrypto.spec.ts) |
| Axios Single-Flight Refresh Queue | **Verified** (Jest concurrency tests) | Runs on Hermes | Runs on Hermes | [apiClient.spec.ts](file:///d:/Workspace/project/ATBM/mobile/src/services/apiClient.spec.ts) |
| `expo-secure-store` Keychain/Keystore | Code integrated | **Requires physical device / Dev build** | **Requires physical device** | Web/Node uses in-memory fallback in tests |
| `expo-screen-capture` (FLAG_SECURE) | Code integrated | **Requires physical Android device** | **Requires physical iOS device** | Android blocks screenshots (`FLAG_SECURE`); iOS blurs/notifies per OS API |
| `expo-local-authentication` (Biometrics) | Code integrated | **Requires physical Android device** | **Requires physical iOS device** | PIN fallback verified in code |
| `expo-camera` QR Scanner | Code integrated + permission-denied fallback | **Requires physical camera device** | **Requires physical camera device** | Manual fallback included for emulator |
| R8 Minification (`expo-build-properties`) | Configured in `app.json` | **Requires Gradle release build** | N/A (Android only) | `mapping.txt` generated outside bundle |
| Play Integrity / App Attest & Cert Pinning | Documented architecture | **Blocked without Play Console + TLS domain** | **Blocked without Apple Dev account** | Requires store signing & prod domain |
