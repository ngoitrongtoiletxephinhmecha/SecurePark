import {
  assessTransportSecurity,
  assertProductionHttpsUrl,
  isValidSpkiSha256Pin,
} from './transportSecurity';

describe('transportSecurity', () => {
  describe('assertProductionHttpsUrl', () => {
    it('rejects plaintext http:// URLs in release builds (isDev = false)', () => {
      expect(() => assertProductionHttpsUrl('http://192.168.1.5:3000', false)).toThrow(
        /Release builds require an https:\/\/ API endpoint/,
      );
    });

    it('accepts https:// URLs in release builds and strips trailing slashes', () => {
      expect(assertProductionHttpsUrl('https://api.securepark.vn///', false)).toBe(
        'https://api.securepark.vn',
      );
    });

    it('allows local http:// URLs in development builds (isDev = true)', () => {
      expect(assertProductionHttpsUrl('http://192.168.1.5:3000/', true)).toBe(
        'http://192.168.1.5:3000',
      );
    });
  });

  describe('assessTransportSecurity', () => {
    it('reports LOW risk for HTTPS endpoints', () => {
      const result = assessTransportSecurity('https://localhost:8443/', false);
      expect(result.isHttps).toBe(true);
      expect(result.riskLevel).toBe('LOW');
      expect(result.apiOrigin).toBe('https://localhost:8443');
    });

    it('reports ELEVATED risk with dev label for HTTP endpoints in dev mode', () => {
      const result = assessTransportSecurity('http://192.168.1.5:3000', true);
      expect(result.isHttps).toBe(false);
      expect(result.riskLevel).toBe('ELEVATED');
      expect(result.label).toContain('Chế độ Dev');
    });

    it('reports ELEVATED risk with warning label for HTTP endpoints outside dev mode', () => {
      const result = assessTransportSecurity('http://192.168.1.5:3000', false);
      expect(result.isHttps).toBe(false);
      expect(result.riskLevel).toBe('ELEVATED');
      expect(result.label).toContain('Cảnh báo');
    });
  });

  describe('isValidSpkiSha256Pin', () => {
    it('accepts valid 44-character Base64 SHA-256 SPKI pins', () => {
      expect(isValidSpkiSha256Pin('AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=')).toBe(true);
      expect(isValidSpkiSha256Pin('47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU=')).toBe(true);
    });

    it('rejects malformed or wrong-length pins', () => {
      expect(isValidSpkiSha256Pin('')).toBe(false);
      expect(isValidSpkiSha256Pin('not-a-valid-pin')).toBe(false);
      expect(isValidSpkiSha256Pin('AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA')).toBe(false);
      expect(isValidSpkiSha256Pin('AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==')).toBe(false);
    });
  });
});
