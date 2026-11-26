/**
 * Normalizes email addresses consistently across auth, users, and seeding.
 */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/**
 * Normalizes vehicle license plates by uppercasing and removing spaces, hyphens, and dots.
 * Example: "59A1 - 123.45" -> "59A112345"
 */
export function normalizeLicensePlate(plate: string): string {
  return plate
    .trim()
    .toUpperCase()
    .replace(/[\s.-]+/g, '');
}
