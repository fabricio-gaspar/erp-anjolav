#!/usr/bin/env python3
"""Convert an extracted AnjoLav recovery snapshot into a provisioning manifest.

The input is either a recovery snapshot manifest from backup.py, or the copied
inventory array with id, bucket, name, version, sha256, bytes and local.
For the array, verified copies are staged under flat private names. No archive
extraction, remote access, DB restoration or object-store mutation is performed.

The PostgreSQL database must be a trusted, quiescent LOCAL restoration of the
very same verified database dump. This tool checks logical object inventory,
versions and sizes; it cannot prove that the restored database came from the
snapshot dump or authenticate the snapshot's origin. The caller must verify
that provenance independently before using the generated manifest.
"""

import argparse
import hashlib
import json
import os
import re
import secrets
import shutil
import stat
import subprocess
import sys
import tempfile

MAX_SNAPSHOT_BYTES = 32 * 1024 * 1024
MAX_OUTPUT_BYTES = 5 * 1024 * 1024
MAX_ENTRIES = 50000
MAX_TARGETS = 5000
MAX_FILE_BYTES = 8 * 1024 * 1024
UUID = r"[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}"
UUID_RE = re.compile(rf"{UUID}\Z")
PATHS = {
    "order-attachments": re.compile(rf"{UUID}/{UUID}/(?:recebimento|avaria|qualidade|documento|outro)/{UUID}\.(?:jpg|jpeg|png|webp|pdf)\Z"),
    "delivery-evidence": re.compile(rf"{UUID}/{UUID}/{UUID}/(?:photo|signature)/{UUID}\.(?:jpg|jpeg|png|webp)\Z"),
}
ENTRY = re.compile(r"objects/([0-9]{8})\Z")
HASH = re.compile(r"[0-9a-f]{64}\Z")
DB_IDENTIFIER = re.compile(r"[A-Za-z_][A-Za-z0-9_-]{0,62}\Z")


class ConversionError(Exception):
    pass


def require(condition, message):
    if not condition:
        raise ConversionError(message)


def unique_object(pairs):
    result = {}
    for key, value in pairs:
        require(key not in result, "Chave duplicada no JSON.")
        result[key] = value
    return result


def private_stat(st, directory=False):
    require(st.st_uid == os.getuid() and not (st.st_mode & 0o077), "Arquivo ou diretório sem propriedade/permissão privada.")
    if directory:
        require(stat.S_ISDIR(st.st_mode), "Diretório privado inválido.")
    else:
        require(stat.S_ISREG(st.st_mode) and st.st_nlink == 1, "Arquivo deve ser regular e sem múltiplos links.")


def absolute_no_symlinks(value):
    require(os.path.isabs(value) and "\0" not in value, "Caminho absoluto obrigatório.")
    normalized = os.path.normpath(value)
    require(os.path.realpath(normalized) == normalized, "Caminho com link simbólico é recusado.")
    return normalized


def directory(value):
    value = absolute_no_symlinks(value)
    private_stat(os.lstat(value), directory=True)
    fd = os.open(value, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    private_stat(os.fstat(fd), directory=True)
    return value, fd


def stable(st1, st2):
    return (st1.st_dev, st1.st_ino, st1.st_size, st1.st_mtime_ns, st1.st_ctime_ns) == (
        st2.st_dev, st2.st_ino, st2.st_size, st2.st_mtime_ns, st2.st_ctime_ns)


def read_private_file(value, limit):
    value = absolute_no_symlinks(value)
    flags = os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK
    fd = os.open(value, flags)
    try:
        before = os.fstat(fd)
        private_stat(before)
        require(before.st_size <= limit, "Arquivo de entrada excede o limite.")
        with os.fdopen(fd, "rb", closefd=False) as source:
            data = source.read(limit + 1)
        after = os.fstat(fd)
        private_stat(after)
        require(len(data) == before.st_size and stable(before, after), "Arquivo mudou durante a leitura.")
        return data
    finally:
        os.close(fd)


def source_parts(value, original_root):
    require(isinstance(value, str) and 0 < len(value) <= 4096 and "\0" not in value and "\\" not in value,
            "Caminho local inválido.")
    raw = value.split("/")
    require(all(part not in (".", "..") for part in raw), "Caminho local fora da origem.")
    if value.startswith("/"):
        require(isinstance(original_root, str) and original_root.startswith("/") and
                "\0" not in original_root and "\\" not in original_root,
                "Informe --original-root para caminhos absolutos.")
        require(all(part not in (".", "..") for part in original_root.split("/")), "Raiz original inválida.")
        root = os.path.normpath(original_root)
        require(root != "/" and os.path.commonpath([root, os.path.normpath(value)]) == root,
                "Caminho absoluto fora da raiz original.")
        value = os.path.relpath(os.path.normpath(value), root)
    parts = value.split("/")
    require(all(part and part not in (".", "..") and len(os.fsencode(part)) <= 255 for part in parts),
            "Caminho local inválido.")
    return parts


def open_source(dir_fd, parts):
    current = os.dup(dir_fd)
    try:
        for part in parts[:-1]:
            next_fd = os.open(part, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=current)
            try:
                private_stat(os.fstat(next_fd), directory=True)
            except Exception:
                os.close(next_fd)
                raise
            os.close(current)
            current = next_fd
        return os.open(parts[-1], os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=current)
    finally:
        os.close(current)


def verified_copy(dir_fd, parts, expected_size, expected_hash, return_bytes=False):
    fd = open_source(dir_fd, parts)
    try:
        before = os.fstat(fd)
        private_stat(before)
        require(before.st_size == expected_size, "Tamanho da cópia diverge do inventário.")
        digest, total, blocks = hashlib.sha256(), 0, []
        while True:
            block = os.read(fd, 1024 * 1024)
            if not block:
                break
            total += len(block)
            require(total <= expected_size, "Cópia cresceu durante a leitura.")
            digest.update(block)
            if return_bytes:
                blocks.append(block)
        after = os.fstat(fd)
        private_stat(after)
        require(stable(before, after) and total == expected_size, "Cópia mudou durante a leitura.")
        require(digest.hexdigest() == expected_hash, "Hash da cópia diverge do inventário.")
        return b"".join(blocks) if return_bytes else None
    finally:
        os.close(fd)


def is_int(value):
    return type(value) is int


def load_snapshot(file, original_root):
    data = read_private_file(file, MAX_SNAPSHOT_BYTES)
    try:
        snapshot = json.loads(data.decode("utf-8"), object_pairs_hook=unique_object)
    except (UnicodeError, json.JSONDecodeError) as error:
        raise ConversionError("JSON do snapshot inválido.") from error
    if isinstance(snapshot, list):
        return load_copied_inventory(snapshot, original_root)
    require(isinstance(snapshot, dict) and snapshot.get("format") == 1 and type(snapshot.get("format")) is int,
            "Formato de snapshot não suportado.")
    require(isinstance(snapshot.get("source"), str) and bool(snapshot["source"]) and
            is_int(snapshot.get("chunks")) and snapshot["chunks"] > 0 and
            isinstance(snapshot.get("db_sha256"), str) and HASH.fullmatch(snapshot["db_sha256"]),
            "Metadados do snapshot incompletos.")
    counts, buckets, objects = snapshot.get("counts"), snapshot.get("buckets"), snapshot.get("objects")
    require(isinstance(counts, dict) and is_int(counts.get("objetos")) and
            isinstance(buckets, list) and all(isinstance(v, str) and v for v in buckets) and
            len(set(buckets)) == len(buckets) and isinstance(objects, list) and
            len(objects) == counts["objetos"] and len(objects) <= MAX_ENTRIES,
            "Inventário do snapshot incompleto ou inválido.")
    selected, seen_refs, seen_entries = [], set(), set()
    skipped = 0
    required_keys = {"entry", "bucket", "name", "version", "bytes", "mime", "sha256"}
    for item in objects:
        require(isinstance(item, dict) and set(item) == required_keys, "Entrada de snapshot inválida.")
        entry, bucket, name = item["entry"], item["bucket"], item["name"]
        require(isinstance(entry, str) and ENTRY.fullmatch(entry) and isinstance(bucket, str) and bucket in buckets and
                isinstance(name, str) and 0 < len(name) <= 1024 and "\0" not in name and
                (item["version"] is None or isinstance(item["version"], str) and len(item["version"]) <= 256) and
                is_int(item["bytes"]) and item["bytes"] >= 0 and
                isinstance(item["mime"], str) and isinstance(item["sha256"], str) and HASH.fullmatch(item["sha256"]),
                "Metadados de objeto inválidos.")
        ref = (bucket, name)
        require(ref not in seen_refs and entry not in seen_entries, "Referência ou arquivo duplicado no snapshot.")
        seen_refs.add(ref)
        seen_entries.add(entry)
        if bucket not in PATHS:
            skipped += 1
            continue
        require(PATHS[bucket].fullmatch(name) and 1 <= item["bytes"] <= MAX_FILE_BYTES,
                "Caminho ou tamanho não aceito pelo provisionador.")
        selected.append(item)
    require(1 <= len(selected) <= MAX_TARGETS, "Quantidade de objetos privados não suportada.")
    for item in selected:
        item["_parts"] = [ENTRY.fullmatch(item["entry"]).group(1)]
    return selected, skipped, "snapshot"


def load_copied_inventory(objects, original_root):
    require(0 < len(objects) <= MAX_ENTRIES, "Inventário copiado vazio ou excessivo.")
    selected, skipped, refs, ids, copies = [], 0, set(), set(), set()
    required_keys = {"id", "bucket", "name", "version", "sha256", "bytes", "local"}
    for item in objects:
        require(isinstance(item, dict) and set(item) == required_keys, "Entrada do inventário copiado inválida.")
        object_id, bucket, name = item["id"], item["bucket"], item["name"]
        require(isinstance(object_id, str) and UUID_RE.fullmatch(object_id) and
                isinstance(bucket, str) and 0 < len(bucket) <= 128 and
                isinstance(name, str) and 0 < len(name) <= 1024 and "\0" not in name and
                (item["version"] is None or isinstance(item["version"], str) and len(item["version"]) <= 256) and
                isinstance(item["sha256"], str) and HASH.fullmatch(item["sha256"]) and
                is_int(item["bytes"]) and item["bytes"] >= 0, "Metadados do inventário copiado inválidos.")
        parts = source_parts(item["local"], original_root)
        ref, copy = (bucket, name), tuple(parts)
        require(ref not in refs and object_id not in ids and copy not in copies,
                "Referência, ID ou cópia duplicada no inventário.")
        refs.add(ref); ids.add(object_id); copies.add(copy)
        if bucket not in PATHS:
            skipped += 1
            continue
        require(PATHS[bucket].fullmatch(name) and 1 <= item["bytes"] <= MAX_FILE_BYTES,
                "Caminho ou tamanho não aceito pelo provisionador.")
        item["_parts"] = parts
        selected.append(item)
    require(1 <= len(selected) <= MAX_TARGETS, "Quantidade de objetos privados não suportada.")
    return selected, skipped, "copied_inventory"


# Static SQL only: no manifest values are interpolated into SQL. The extra row
# detects a truncated inventory. Text fields are bounded before JSON output.
SQL = """BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout = '10s';
-- A filtered RLS view cannot prove that the inventory is complete. This
-- causes PostgreSQL to reject the query if the role is subject to RLS.
SET LOCAL row_security = off;
SELECT json_build_object(
  'unix_socket', inet_server_addr() IS NULL,
  'read_only', current_setting('transaction_read_only') = 'on',
  'objects', COALESCE((SELECT json_agg(row_to_json(t)) FROM (
    SELECT o.id::text AS id, o.bucket_id AS bucket,
      CASE WHEN octet_length(o.name) <= 1024 THEN o.name END AS name,
      (octet_length(o.name) <= 1024) AS name_valid,
      CASE WHEN octet_length(o.metadata->>'size') <= 32 THEN o.metadata->>'size' END AS size,
      CASE WHEN octet_length(o.version::text) <= 256 THEN o.version::text END AS version,
      (o.version IS NULL OR octet_length(o.version::text) <= 256) AS version_valid
    FROM storage.objects o
    WHERE o.bucket_id IN ('order-attachments', 'delivery-evidence')
    ORDER BY o.bucket_id, o.name
    LIMIT 5001
  ) t), '[]'::json));
COMMIT;
"""


def read_database(args):
    socket = absolute_no_symlinks(args.socket)
    require(stat.S_ISDIR(os.lstat(socket).st_mode), "Diretório de socket inválido.")
    require(DB_IDENTIFIER.fullmatch(args.database) and DB_IDENTIFIER.fullmatch(args.user) and
            1 <= args.port <= 65535, "Parâmetros de banco inválidos.")
    executable = shutil.which("psql")
    require(executable is not None, "psql não encontrado.")
    env = {"PATH": os.defpath, "LANG": "C", "PGCONNECT_TIMEOUT": "5", "PGSSLMODE": "disable",
           "PGAPPNAME": "anjolav-snapshot-conversion"}
    if "ANJOLAV_LOCAL_PG_PASSWORD" in os.environ:
        env["PGPASSWORD"] = os.environ["ANJOLAV_LOCAL_PG_PASSWORD"]
    command = [executable, "-X", "-q", "-A", "-t", "-w", "-v", "ON_ERROR_STOP=1", "-h", socket,
               "-p", str(args.port), "-U", args.user, "-d", args.database]
    # stderr can contain connection details; never print it or credentials.
    try:
        result = subprocess.run(command, input=SQL.encode(), stdout=subprocess.PIPE,
                                stderr=subprocess.DEVNULL, env=env, timeout=20, check=False)
    except subprocess.TimeoutExpired as error:
        raise ConversionError("Consulta local expirou.") from error
    require(result.returncode == 0 and len(result.stdout) <= 16 * 1024 * 1024,
            "Consulta local indisponível ou excessiva.")
    try:
        data = json.loads(result.stdout, object_pairs_hook=unique_object)
    except (UnicodeError, json.JSONDecodeError) as error:
        raise ConversionError("Resposta do banco inválida.") from error
    require(isinstance(data, dict) and data.get("unix_socket") is True and data.get("read_only") is True and
            isinstance(data.get("objects"), list) and len(data["objects"]) <= MAX_TARGETS,
            "Banco não local, não somente leitura ou inventário excede o limite.")
    return data["objects"]


def bind_items(selected, database_rows, source_fd, kind):
    expected = {(item["bucket"], item["name"]): item for item in selected}
    rows, object_ids = {}, set()
    for row in database_rows:
        require(isinstance(row, dict) and isinstance(row.get("bucket"), str) and
                isinstance(row.get("name"), str) and row.get("name_valid") is True, "Linha de banco inválida.")
        ref = (row["bucket"], row["name"])
        require(ref in expected and ref not in rows, "Inventário local diverge do snapshot.")
        require(isinstance(row.get("id"), str) and UUID_RE.fullmatch(row["id"]) and
                row["id"] not in object_ids and row.get("version_valid") is True,
                "Identidade ou versão de objeto inválida.")
        object_ids.add(row["id"])
        rows[ref] = row
    require(rows.keys() == expected.keys(), "Inventário local diverge do snapshot.")
    output = []
    for item in selected:
        ref = (item["bucket"], item["name"])
        row = rows[ref]
        require(row.get("size") == str(item["bytes"]) and row.get("version") == item["version"],
                "Tamanho ou versão no banco diverge do snapshot.")
        if kind == "copied_inventory":
            require(row["id"] == item["id"], "ID do banco diverge do inventário copiado.")
        filename = item["id"] if kind == "copied_inventory" else item["_parts"][0]
        verified_copy(source_fd, item["_parts"], item["bytes"], item["sha256"])
        output.append({"objectId": row["id"], "tenantId": item["name"].split("/", 1)[0],
                       "bucket": item["bucket"], "path": item["name"], "sha256": item["sha256"],
                       "sizeBytes": item["bytes"], "source": filename, "objectVersion": item["version"]})
    return {"version": 2, "objects": output}


def absent(dir_fd, name):
    try:
        os.stat(name, dir_fd=dir_fd, follow_symlinks=False)
    except FileNotFoundError:
        return
    raise ConversionError("Destino já existe; substituição recusada.")


def preflight_output(output_path, source_path, stage_path, selected):
    require(os.path.isabs(output_path) and "\0" not in output_path, "Saída deve ter caminho absoluto.")
    output_path = os.path.normpath(output_path)
    parent, fd = directory(os.path.dirname(output_path))
    try:
        require(os.path.commonpath([source_path, parent]) != source_path,
                "Manifesto de saída não pode ficar na origem.")
        if stage_path == parent:
            require(os.path.basename(output_path) not in {item["id"] for item in selected},
                    "Nome de saída conflita com cópia preparada.")
        absent(fd, os.path.basename(output_path))
    finally:
        os.close(fd)


def stage_copies(selected, source_fd, stage_fd):
    # Preflight every destination before writing any. Atomic link below remains
    # the final no-overwrite enforcement against concurrent creators.
    for item in selected:
        absent(stage_fd, item["id"])
    for item in selected:
        data = verified_copy(source_fd, item["_parts"], item["bytes"], item["sha256"], return_bytes=True)
        temporary = ".anjolav-" + secrets.token_hex(24)
        created = False
        try:
            fd = os.open(temporary, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600, dir_fd=stage_fd)
            created = True
            try:
                with os.fdopen(fd, "wb", closefd=False) as handle:
                    handle.write(data)
                    handle.flush()
                os.fsync(fd)
            finally:
                os.close(fd)
            os.link(temporary, item["id"], src_dir_fd=stage_fd, dst_dir_fd=stage_fd, follow_symlinks=False)
        finally:
            if created:
                os.unlink(temporary, dir_fd=stage_fd)


def write_new(output_path, value):
    output_path = os.path.normpath(output_path)
    require(os.path.isabs(output_path) and "\0" not in output_path, "Saída deve ter caminho absoluto.")
    name = os.path.basename(output_path)
    require(name not in ("", ".", ".."), "Nome de saída inválido.")
    raw = (json.dumps(value, ensure_ascii=True, separators=(",", ":")) + "\n").encode("utf-8")
    require(len(raw) <= MAX_OUTPUT_BYTES, "Manifesto resultante excede o limite do provisionador.")
    parent, parent_fd = directory(os.path.dirname(output_path))
    temporary = None
    try:
        with tempfile.NamedTemporaryFile(mode="wb", dir=parent, prefix=".anjolav-", delete=False) as handle:
            temporary = handle.name
            os.fchmod(handle.fileno(), 0o600)
            handle.write(raw)
            handle.flush()
            os.fsync(handle.fileno())
        require(os.path.realpath(parent) == parent and os.stat(parent).st_ino == os.fstat(parent_fd).st_ino and
                os.stat(parent).st_dev == os.fstat(parent_fd).st_dev, "Diretório de saída foi substituído.")
        # Same filesystem: an existing output (including a symlink) is never replaced.
        os.link(os.path.basename(temporary), name, src_dir_fd=parent_fd, dst_dir_fd=parent_fd, follow_symlinks=False)
    finally:
        if temporary:
            try:
                os.unlink(os.path.basename(temporary), dir_fd=parent_fd)
            except FileNotFoundError:
                pass
        os.close(parent_fd)


def main():
    parser = argparse.ArgumentParser(description="Converte snapshot extraído para manifesto privado local.")
    for flag in ("snapshot-manifest", "source-dir", "output", "socket", "database", "user"):
        parser.add_argument("--" + flag, required=True)
    parser.add_argument("--port", type=int, required=True)
    parser.add_argument("--original-root", help="Raiz lexical original dos caminhos absolutos no inventário")
    parser.add_argument("--staging-dir", help="Diretório privado novo para cópias planas do inventário")
    args = parser.parse_args()
    require(hasattr(os, "O_NOFOLLOW") and hasattr(os, "O_NONBLOCK") and hasattr(os, "O_DIRECTORY"),
            "Proteções locais necessárias indisponíveis.")
    selected, skipped, kind = load_snapshot(args.snapshot_manifest, args.original_root)
    source_path, source_fd = directory(args.source_dir)
    stage_fd = None
    try:
        if kind == "copied_inventory":
            require(bool(args.staging_dir), "Inventário copiado requer --staging-dir.")
            stage_path, stage_fd = directory(args.staging_dir)
            common = os.path.commonpath([source_path, stage_path])
            require(common not in (source_path, stage_path), "Origem e staging devem ser separados.")
        else:
            require(not args.staging_dir, "Snapshot plano não usa --staging-dir.")
        rows = read_database(args)
        result = bind_items(selected, rows, source_fd, kind)
        if kind == "copied_inventory":
            preflight_output(args.output, source_path, stage_path, selected)
            stage_copies(selected, source_fd, stage_fd)
        write_new(args.output, result)
    finally:
        if stage_fd is not None:
            os.close(stage_fd)
        os.close(source_fd)
    print(json.dumps({"format": kind, "objects": len(result["objects"]), "other_bucket_objects_skipped": skipped}))


if __name__ == "__main__":
    try:
        main()
    except ConversionError as error:
        print(f"Conversão interrompida: {error}", file=sys.stderr)
        sys.exit(1)
    except (OSError, ValueError):
        # Do not print private file paths, database details or raw JSON.
        print("Conversão interrompida: falha local de leitura ou gravação.", file=sys.stderr)
        sys.exit(1)
