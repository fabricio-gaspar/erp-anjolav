// Shared with the importer's PostgreSQL regex; only bounded $2a$ hashes.
export const LEGACY_BCRYPT_PATTERN = "^[$]2a[$](0[4-9]|1[0-4])[$][./A-Za-z0-9]{53}$";
const supported = new RegExp(LEGACY_BCRYPT_PATTERN);
export function isSupportedLegacyBcrypt(value) {
  return typeof value === "string" && supported.test(value);
}
