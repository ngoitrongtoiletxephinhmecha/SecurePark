export const STRONG_PASSWORD_REGEX = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,128}$/;

export const STRONG_PASSWORD_MESSAGE =
  'Mật khẩu cần 8–128 ký tự, gồm chữ hoa, chữ thường, chữ số và ký tự đặc biệt.';

export interface PasswordRuleStatus {
  key: string;
  label: string;
  passed: boolean;
}

export function evaluatePasswordRules(password: string): PasswordRuleStatus[] {
  return [
    {
      key: 'length',
      label: 'Tối thiểu 8 ký tự',
      passed: password.length >= 8 && password.length <= 128,
    },
    {
      key: 'case',
      label: 'Có cả chữ hoa (A–Z) và chữ thường (a–z)',
      passed: /[A-Z]/.test(password) && /[a-z]/.test(password),
    },
    {
      key: 'digit',
      label: 'Có ít nhất 1 chữ số (0–9)',
      passed: /\d/.test(password),
    },
    {
      key: 'special',
      label: 'Có ít nhất 1 ký tự đặc biệt (!@#$%...)',
      passed: /[^A-Za-z0-9]/.test(password),
    },
  ];
}
