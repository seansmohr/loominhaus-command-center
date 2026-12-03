import { scryptSync, timingSafeEqual } from "crypto";
import bcrypt from "bcryptjs";

const SALT = "loominhaus-owner-password";

/** Hashed compare. Bcrypt hashes in OWNER_PASSWORD are compared directly; other values are scrypt-hashed first. */
export async function verifyOwnerPassword(
  input: string,
  expected: string | undefined,
): Promise<boolean> {
  if (!input || !expected) return false;
  if (/^\$2[aby]\$/.test(expected)) {
    return bcrypt.compare(input, expected);
  }
  const left = scryptSync(input, SALT, 64);
  const right = scryptSync(expected, SALT, 64);
  return timingSafeEqual(left, right);
}
