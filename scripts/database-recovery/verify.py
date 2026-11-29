"""Ensaiar a recuperação de um snapshot em um Supabase local isolado."""
import hashlib
import json
import os
import re
import subprocess
import sys
import tarfile
import tempfile
import uuid
from pathlib import Path
from backup import COUNTS_SQL, object_path, request, restic

HML = "http://127.0.0.1:55321"
PG = ["docker", "exec", "-i", "supabase_db_anjolav-qa-1128"]
PSQL = PG + ["psql", "-U", "supabase_admin", "-XqAtw", "-v", "ON_ERROR_STOP=1"]


def check_archive(snapshot, folder):
    with subprocess.Popen(restic("dump", snapshot, "/anjolav.tar"), stdout=subprocess.PIPE) as src:
        chunks = 0
        digest = hashlib.sha256()
        blobs = {}
        manifest = None
        with tarfile.open(mode="r|", fileobj=src.stdout) as archive, (folder / "db.dump").open("xb") as db:
            for member in archive:
                if not member.isfile() or manifest is not None:
                    raise ValueError("Arquivo inesperado no snapshot.")
                stream = archive.extractfile(member)
                if member.name == f"database/{chunks:08d}":
                    data = stream.read()
                    digest.update(data)
                    db.write(data)
                    chunks += 1
                elif re.fullmatch(r"objects/[0-9]{8}", member.name) and member.name not in blobs:
                    target = folder / member.name.split("/")[1]
                    h = hashlib.sha256()
                    with target.open("xb") as f:
                        while block := stream.read(1024 * 1024):
                            f.write(block)
                            h.update(block)
                    blobs[member.name] = h.hexdigest()
                elif member.name == "manifest.json":
                    manifest = json.load(stream)
                else:
                    raise ValueError("Nome ou ordem de arquivo inválidos.")
        # Consumir o padding final do TAR antes de esperar pelo processo.
        while src.stdout.read(65536):
            pass
        if src.wait() or not manifest or manifest.get("format") != 1:
            raise ValueError("Snapshot incompleto.")
    if chunks != manifest["chunks"] or digest.hexdigest() != manifest["db_sha256"]:
        raise ValueError("O dump diverge do manifesto.")
    if blobs != {o["entry"]: o["sha256"] for o in manifest["objects"]}:
        raise ValueError("Conteúdo do Storage divergente.")
    return manifest


def sql(db, statement):
    return subprocess.check_output(PSQL + ["-d", db, "-c", statement], text=True).strip()


def verify(snapshot):
    if not re.fullmatch(r"[0-9a-f]{8,64}", snapshot):
        raise ValueError("Use o ID explícito do snapshot a verificar.")
    key = os.environ["ANJOLAV_HML_SERVICE_KEY"]
    run = uuid.uuid4().hex
    db = "restore_" + run
    uploaded = {}
    os.umask(0o077)
    with tempfile.TemporaryDirectory(prefix="anjolav-restore-") as tmp:
        folder = Path(tmp)
        manifest = check_archive(snapshot, folder)
        sql("postgres", "CREATE DATABASE " + db + " TEMPLATE template0")
        try:
            with (folder / "db.dump").open("rb") as f:
                subprocess.run(PG + ["pg_restore", "-U", "supabase_admin", "-d", db,
                                     "--single-transaction", "--exit-on-error"], stdin=f, check=True)
            if json.loads(sql(db, COUNTS_SQL)) != manifest["counts"]:
                raise ValueError("Contagens da base restaurada divergentes da origem.")
            buckets = {}
            for i, source in enumerate(manifest["buckets"]):
                bucket = f"restore-{run}-{i}"
                payload = json.dumps({"id": bucket, "name": bucket, "public": False}).encode()
                with request(HML, key, "bucket", "POST", payload, "application/json"):
                    pass
                buckets[source] = bucket
                uploaded[bucket] = []
            for obj in manifest["objects"]:
                name = obj["name"]
                bucket = buckets[obj["bucket"]]
                path = object_path(bucket, name)
                file = folder / obj["entry"].split("/")[1]
                with file.open("rb") as f, request(HML, key, "object/" + path, "POST", f, obj["mime"], file.stat().st_size):
                    pass
                uploaded[bucket].append(name)
                h = hashlib.sha256()
                with request(HML, key, "object/authenticated/" + path) as restored:
                    while block := restored.read(1024 * 1024):
                        h.update(block)
                if h.hexdigest() != obj["sha256"]:
                    raise ValueError("O arquivo recuperado pelo Storage diverge da origem.")
        finally:
            try:
                for bucket, names in uploaded.items():
                    for offset in range(0, len(names), 100):
                        body = json.dumps({"prefixes": names[offset:offset + 100]}).encode()
                        with request(HML, key, "object/" + bucket, "DELETE", body, "application/json"):
                            pass
                    with request(HML, key, "bucket/" + bucket, "DELETE"):
                        pass
            finally:
                sql("postgres", "DROP DATABASE " + db)
        print(json.dumps({"snapshot": snapshot, "origem": manifest["source"], "contagens": manifest["counts"],
                          "buckets_verificados": len(buckets), "arquivos_sha256": len(manifest["objects"])}))


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("Uso: verify.py ID_DO_SNAPSHOT")
    verify(sys.argv[1])
