import crypto from "node:crypto";
import { promisify } from "node:util";
import bcrypt from "bcryptjs";
import { isSupportedLegacyBcrypt } from "./legacy-bcrypt-policy.mjs";

const scrypt = promisify(crypto.scrypt);
const SCRYPT_PARAMETERS = Object.freeze({ N: 16_384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
let bcryptOperations = 0;

function base64UrlJson(value) {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

function parseBase64UrlJson(value, label) {
  try {
    const parsed = JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("invalid");
    return parsed;
  } catch {
    throw new Error(`${label} inválido.`);
  }
}

function secureEqual(left, right) {
  const leftBuffer = Buffer.isBuffer(left) ? left : Buffer.from(left);
  const rightBuffer = Buffer.isBuffer(right) ? right : Buffer.from(right);
  return leftBuffer.length === rightBuffer.length && crypto.timingSafeEqual(leftBuffer, rightBuffer);
}

export function sha256(value) {
  return crypto.createHash("sha256").update(value).digest("hex");
}

export function opaqueToken(bytes = 48) {
  return crypto.randomBytes(bytes).toString("base64url");
}

export function tokenHash(token, pepper) {
  return sha256(`${pepper}:${token}`);
}

export async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const derived = await scrypt(password, salt, 32, SCRYPT_PARAMETERS);
  return ["scrypt", SCRYPT_PARAMETERS.N, SCRYPT_PARAMETERS.r, SCRYPT_PARAMETERS.p, salt.toString("base64url"), Buffer.from(derived).toString("base64url")].join("$");
}

export async function verifyPassword(password, encoded) {
  if (isSupportedLegacyBcrypt(encoded)) {
    // An input of 72 bytes can be the accepted prefix of a longer original.
    if (typeof password !== "string" || password.includes("\0") || Buffer.byteLength(password, "utf8") >= 72) return false;
    // bcryptjs runs on the event loop; bound expensive work per process.
    if (bcryptOperations >= 2) {
      const error = new Error("Autenticação temporariamente ocupada.");
      error.code = "legacy_auth_busy";
      throw error;
    }
    bcryptOperations++;
    try { return await bcrypt.compare(password, encoded); }
    catch { return false; }
    finally { bcryptOperations--; }
  }
  const [algorithm, n, r, p, salt, digest, ...rest] = String(encoded || "").split("$");
  if (algorithm !== "scrypt" || rest.length !== 0 || !salt || !digest) return false;
  const N = Number.parseInt(n, 10);
  const R = Number.parseInt(r, 10);
  const P = Number.parseInt(p, 10);
  if (![N, R, P].every(Number.isInteger) || N < 16_384 || R < 8 || P < 1) return false;

  try {
    const derived = await scrypt(password, Buffer.from(salt, "base64url"), 32, { N, r: R, p: P, maxmem: 64 * 1024 * 1024 });
    return secureEqual(derived, Buffer.from(digest, "base64url"));
  } catch {
    return false;
  }
}

export function createJwt(payload, secret) {
  const header = base64UrlJson({ alg: "HS256", typ: "JWT" });
  const body = base64UrlJson(payload);
  const signed = `${header}.${body}`;
  const signature = crypto.createHmac("sha256", secret).update(signed).digest("base64url");
  return `${signed}.${signature}`;
}

export function verifyJwt(token, secret, { audience, type, now = Math.floor(Date.now() / 1000) } = {}) {
  const [rawHeader, rawPayload, rawSignature, ...rest] = String(token || "").split(".");
  if (!rawHeader || !rawPayload || !rawSignature || rest.length !== 0) throw new Error("Token inválido.");
  const header = parseBase64UrlJson(rawHeader, "Cabeçalho do token");
  const payload = parseBase64UrlJson(rawPayload, "Conteúdo do token");
  if (header.alg !== "HS256" || header.typ !== "JWT") throw new Error("Algoritmo de token inválido.");
  const expected = crypto.createHmac("sha256", secret).update(`${rawHeader}.${rawPayload}`).digest("base64url");
  if (!secureEqual(rawSignature, expected)) throw new Error("Assinatura de token inválida.");
  if (typeof payload.exp !== "number" || payload.exp <= now) throw new Error("Token expirado.");
  if (audience && payload.aud !== audience) throw new Error("Destinatário de token inválido.");
  if (type && payload.typ !== type) throw new Error("Tipo de token inválido.");
  return payload;
}

export function encryptSecret(value, key) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  return {
    ciphertext: Buffer.concat([cipher.update(value, "utf8"), cipher.final()]),
    iv,
    tag: cipher.getAuthTag(),
  };
}

export function decryptSecret({ ciphertext, iv, tag }, key) {
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
}

export function createTotpSecret(bytes = 20) {
  const source = crypto.randomBytes(bytes);
  let bits = 0;
  let value = 0;
  let output = "";
  for (const byte of source) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  return output;
}

function decodeBase32(value) {
  const normalized = String(value || "").replace(/[\s=-]/g, "").toUpperCase();
  if (!normalized || /[^A-Z2-7]/.test(normalized)) throw new Error("Segredo TOTP inválido.");
  let bits = 0;
  let buffer = 0;
  const output = [];
  for (const character of normalized) {
    buffer = (buffer << 5) | BASE32_ALPHABET.indexOf(character);
    bits += 5;
    if (bits >= 8) {
      output.push((buffer >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(output);
}

function hotp(secret, counter, digits = 6) {
  const counterBuffer = Buffer.alloc(8);
  counterBuffer.writeBigUInt64BE(BigInt(counter));
  const digest = crypto.createHmac("sha1", decodeBase32(secret)).update(counterBuffer).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const value = ((digest[offset] & 0x7f) << 24) | (digest[offset + 1] << 16) | (digest[offset + 2] << 8) | digest[offset + 3];
  return String(value % (10 ** digits)).padStart(digits, "0");
}

export function generateTotp(secret, { period = 30, now = Date.now() } = {}) {
  return hotp(secret, Math.floor(now / 1_000 / period));
}

export function verifyTotp(secret, code, { period = 30, window = 1, now = Date.now() } = {}) {
  const normalized = String(code || "").replace(/\D/g, "");
  if (!/^\d{6}$/.test(normalized)) return null;
  const counter = Math.floor(now / 1000 / period);
  for (let offset = -window; offset <= window; offset += 1) {
    const candidate = counter + offset;
    if (candidate >= 0 && secureEqual(hotp(secret, candidate), normalized)) return candidate;
  }
  return null;
}
