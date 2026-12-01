import { constants } from "node:fs";
import { lstat, open, realpath, rename, unlink } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import path from "node:path";

// The directory and its parents must be controlled by the service account.
// Node does not provide openat/renameat, so this is not a boundary against a
// local attacker who can replace directory entries concurrently. Authentication,
// authorization, encryption, quotas and crash recovery belong to the integrator.
const DEFAULT_MAX_BYTES = 10 * 1024 * 1024;
const IDENTIFIER = /^[a-z0-9][a-z0-9_-]{0,127}$/;

function invalid(message) {
  const error = new Error(message);
  error.code = "OBJECT_STORE_INVALID";
  return error;
}

function objectPath(directory, id) {
  if (typeof id !== "string" || !IDENTIFIER.test(id)) {
    throw invalid("Invalid object identifier");
  }
  return path.join(directory, id);
}

function checkFile(stat, { opened = false } = {}) {
  // A file opened for reading may have been unlinked by an atomic replacement.
  if (!stat.isFile() || stat.nlink > 1 || (!opened && stat.nlink !== 1)) {
    throw invalid("Object must be a regular file without hard links");
  }
}

async function existingFile(file) {
  try {
    const stat = await lstat(file);
    checkFile(stat);
    return true;
  } catch (error) {
    if (error.code === "ENOENT") return false;
    throw error;
  }
}

/**
 * Creates a store in an existing private directory (0700 or stricter).
 * IDs are lowercase ASCII letters, digits, '_' and '-', without path syntax.
 * read returns a Buffer; write replaces atomically; delete returns a boolean.
 * Missing reads throw ENOENT. The maximum applies to both reads and writes.
 */
export async function createObjectStore({ directory, maxObjectBytes = DEFAULT_MAX_BYTES, requireStablePrivateFile = false } = {}) {
  if (typeof directory !== "string" || !path.isAbsolute(directory) || directory.includes("\0")) {
    throw invalid("An absolute directory is required");
  }
  if (!Number.isSafeInteger(maxObjectBytes) || maxObjectBytes < 0) throw invalid("Invalid maximum object size");
  if (typeof process.getuid !== "function" || !constants.O_NOFOLLOW || !constants.O_NONBLOCK) {
    throw invalid("This platform lacks required filesystem protections");
  }
  // Resolve lexical '.' and '..' only; never resolve a symlink as the root.
  const root = path.resolve(directory);
  const initial = await lstat(root);
  function checkRoot(stat) {
    if (!stat.isDirectory() || stat.isSymbolicLink() || stat.uid !== process.getuid() || (stat.mode & 0o077) !== 0) {
      throw invalid("Store directory must be private and owned by the service account");
    }
  }
  checkRoot(initial);
  if (await realpath(root) !== root) throw invalid("Store path must not contain symlinks");

  async function verifyRoot() {
    const current = await lstat(root);
    checkRoot(current);
    if (current.dev !== initial.dev || current.ino !== initial.ino) throw invalid("Store directory was replaced");
    if (await realpath(root) !== root) throw invalid("Store path must not contain symlinks");
  }

  return Object.freeze({
    async read(id) {
      const file = objectPath(root, id);
      await verifyRoot();
      // NONBLOCK prevents a malicious FIFO from blocking before fstat rejects it.
      const handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
      try {
        const stat = await handle.stat();
        checkFile(stat, { opened: true });
        if (requireStablePrivateFile && (stat.nlink !== 1 || stat.uid !== process.getuid() || (stat.mode & 0o077) !== 0)) {
          throw invalid("Object must be private and owned by the service account");
        }
        if (stat.size > maxObjectBytes) throw invalid("Object exceeds maximum size");
        // Bound allocation even if another writer grows the file after stat.
        const data = Buffer.alloc(stat.size + 1);
        let offset = 0;
        while (offset < data.length) {
          const { bytesRead } = await handle.read(data, offset, data.length - offset, offset);
          if (bytesRead === 0) break;
          offset += bytesRead;
        }
        if (offset !== stat.size) throw invalid("Object size changed during read");
        if (requireStablePrivateFile) {
          const after = await handle.stat();
          checkFile(after, { opened: true });
          if (after.nlink !== 1 || after.uid !== process.getuid() || (after.mode & 0o077) !== 0 ||
              after.dev !== stat.dev || after.ino !== stat.ino || after.size !== stat.size ||
              after.mtimeMs !== stat.mtimeMs || after.ctimeMs !== stat.ctimeMs) {
            throw invalid("Object changed during read");
          }
        }
        return data.subarray(0, offset);
      } finally {
        await handle.close();
      }
    },

    async write(id, data) {
      const file = objectPath(root, id);
      if (!(data instanceof Uint8Array)) throw invalid("Object data must be bytes");
      if (data.byteLength > maxObjectBytes) throw invalid("Object exceeds maximum size");
      await verifyRoot();
      await existingFile(file);
      const temporary = path.join(root, `.tmp-${randomBytes(24).toString("hex")}`);
      let handle;
      let created = false;
      try {
        handle = await open(temporary, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
        created = true;
        await handle.writeFile(data);
        await handle.sync();
        await handle.close();
        handle = undefined;
        await verifyRoot();
        await existingFile(file);
        await rename(temporary, file);
        created = false;
      } finally {
        if (handle) await handle.close();
        if (created) await unlink(temporary).catch((error) => { if (error.code !== "ENOENT") throw error; });
      }
    },

    async delete(id) {
      const file = objectPath(root, id);
      await verifyRoot();
      if (!await existingFile(file)) return false;
      try {
        await unlink(file);
        return true;
      } catch (error) {
        if (error.code === "ENOENT") return false;
        throw error;
      }
    },
  });
}

// The API receives no write/delete capability. The backing directory and its
// parents must still be controlled and the API mount should be read-only.
export async function createReadOnlyObjectStore(options = {}) {
  const store = await createObjectStore({ ...options, requireStablePrivateFile: true });
  return Object.freeze({ read: (id) => store.read(id) });
}
