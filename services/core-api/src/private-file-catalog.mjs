import { constants } from "node:fs";
import { open, realpath } from "node:fs/promises";
import path from "node:path";
import { isPrivateStorageReference } from "./storage-authorization.mjs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const HASH = /^[0-9a-f]{64}$/;
const SOURCE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/;
const MAX_MANIFEST = 5 * 1024 * 1024;
const MAX_OBJECT = 8 * 1024 * 1024;
const ownKeys = (value, keys) => value && typeof value === "object" && !Array.isArray(value) &&
  Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));
const keyOf = ({ objectId, tenantId, bucket, path: name }) => JSON.stringify([objectId, tenantId, bucket, name]);
function invalid() {
  const error = new Error("Catálogo privado inválido ou indisponível.");
  error.code = "private_catalog_invalid";
  return error;
}
function checkStat(stat) {
  if (!stat.isFile() || stat.nlink !== 1 || stat.uid !== process.getuid() || (stat.mode & 0o077) !== 0 || stat.size > MAX_MANIFEST) throw invalid();
}

// The manifest must be a trusted version-2 output of the provisioning workflow,
// mounted read-only. A SHA-256 in an untrusted manifest is not an authenticity proof.
export async function loadPrivateFileCatalog({ manifestPath } = {}) {
  if (typeof process.getuid !== "function" || !constants.O_NOFOLLOW || !constants.O_NONBLOCK ||
      typeof manifestPath !== "string" || !path.isAbsolute(manifestPath) || manifestPath.includes("\0")) throw invalid();
  const absolute = path.resolve(manifestPath);
  if (await realpath(absolute) !== absolute) throw invalid();
  const file = await open(absolute, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  let raw;
  try {
    const before = await file.stat();
    checkStat(before);
    raw = Buffer.alloc(before.size + 1);
    let offset = 0;
    while (offset < raw.length) {
      const { bytesRead } = await file.read(raw, offset, raw.length - offset, offset);
      if (!bytesRead) break;
      offset += bytesRead;
    }
    const after = await file.stat();
    checkStat(after);
    if (offset !== before.size || before.dev !== after.dev || before.ino !== after.ino || before.size !== after.size ||
        before.mtimeMs !== after.mtimeMs || before.ctimeMs !== after.ctimeMs) throw invalid();
    raw = raw.subarray(0, offset);
  } finally { await file.close(); }
  let manifest;
  try { manifest = JSON.parse(raw.toString("utf8")); } catch { throw invalid(); }
  if (!ownKeys(manifest, ["version", "objects"]) || manifest.version !== 2 ||
      !Array.isArray(manifest.objects) || manifest.objects.length < 1 || manifest.objects.length > 5000) throw invalid();
  const records = new Map(), ids = new Set(), refs = new Set(), sources = new Set();
  for (const entry of manifest.objects) {
    if (!ownKeys(entry, ["objectId", "tenantId", "bucket", "path", "sha256", "sizeBytes", "source", "objectVersion"]) ||
        typeof entry.objectId !== "string" || !UUID.test(entry.objectId) || typeof entry.tenantId !== "string" || !UUID.test(entry.tenantId) ||
        !isPrivateStorageReference(entry.bucket, entry.path) || entry.path.split("/", 1)[0] !== entry.tenantId ||
        typeof entry.sha256 !== "string" || !HASH.test(entry.sha256) || !Number.isSafeInteger(entry.sizeBytes) ||
        entry.sizeBytes < 1 || entry.sizeBytes > MAX_OBJECT || typeof entry.source !== "string" || !SOURCE.test(entry.source) ||
        (entry.objectVersion !== null && (typeof entry.objectVersion !== "string" || Buffer.byteLength(entry.objectVersion, "utf8") > 256))) throw invalid();
    const key = keyOf(entry), ref = JSON.stringify([entry.bucket, entry.path]);
    if (records.has(key) || ids.has(entry.objectId) || refs.has(ref) || sources.has(entry.source)) throw invalid();
    ids.add(entry.objectId); refs.add(ref); sources.add(entry.source);
    records.set(key, Object.freeze({ objectVersion: entry.objectVersion, sizeBytes: entry.sizeBytes, sha256: entry.sha256 }));
  }
  return Object.freeze({ lookup: (binding) => records.get(keyOf(binding)) || null });
}
