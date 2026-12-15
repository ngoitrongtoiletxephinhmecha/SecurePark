/**
 * Enforces strong password complexity across Registration, Staff Creation,
 * Self Password Change, and Admin Password Reset:
 * - Length 8..128 characters
 * - At least 1 lowercase letter [a-z]
 * - At least 1 uppercase letter [A-Z]
 * - At least 1 digit [0-9]
 * - At least 1 special symbol [^A-Za-z0-9]
 */
export const STRONG_PASSWORD_REGEX = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,128}$/;

export const STRONG_PASSWORD_MESSAGE =
  'Mật khẩu phải từ 8–128 ký tự và bao gồm chữ hoa, chữ thường, chữ số và ký tự đặc biệt.';

export function isStrongPassword(candidate: string): boolean {
  return STRONG_PASSWORD_REGEX.test(candidate);
}
