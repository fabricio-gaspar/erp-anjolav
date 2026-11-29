"""Backup consistente do PostgreSQL e do conteúdo do Supabase Storage com restic."""
import contextlib
import hashlib
import io
import json
import os
import shutil
import subprocess
import sys
import tarfile
import urllib.parse
import urllib.request
from pathlib import Path

PROJECT = "uomhckyqghkcnctbdwvp"
COUNTS = {
    "usuarios": "auth.users", "clientes": "public.clientes", "rols": "public.ordens_servico",
    "itens": "public.itens_ordem_servico", "faturas": "public.faturas",
    "recebimentos": "public.fatura_pagamentos", "objetos": "storage.objects",
}
INVENTORY = """select coalesce(jsonb_agg(jsonb_build_array(bucket_id,name,version,metadata->>'size',metadata->>'eTag')
               order by bucket_id,name),'[]'::jsonb) from storage.objects"""
COUNTS_SQL = "select jsonb_build_object(" + ",".join(
    f"'{name}',(select count(*) from {table})" for name, table in COUNTS.items()
) + ")"


def source_url():
    url = os.environ["ANJOLAV_STORAGE_URL"].rstrip("/")
    if url != f"https://{PROJECT}.supabase.co" and url != "http://127.0.0.1:55321":
        raise ValueError("Origem de Storage desconhecida.")
    return url


def pg(executable, *args):
    # Passar somente os nomes no argv. O Docker recebe os valores do ambiente.
    keys = ("PGHOST", "PGPORT", "PGDATABASE", "PGUSER", "PGPASSWORD", "PGSSLMODE", "PGCONNECT_TIMEOUT")
    env_args = [arg for k in keys if k in os.environ for arg in ("-e", k)]
    container = os.environ.get("ANJOLAV_TEST_DB_CONTAINER")
    if container:
        if source_url() != "http://127.0.0.1:55321" or container != "supabase_db_anjolav-qa-1128":
            raise ValueError("O contêiner de teste exige a origem local de homologação.")
        return ["docker", "exec", "-i", *env_args, container, executable, *args]
    if not os.environ.get("PGHOST") or not os.environ.get("PGDATABASE"):
        raise ValueError("Configure a conexão PostgreSQL de backup.")
    if os.environ.get("PGSSLMODE") not in {"require", "verify-ca", "verify-full"}:
        raise ValueError("A conexão de produção requer TLS.")
    if shutil.which(executable):
        return [executable, *args]
    return ["docker", "run", "--rm", "-i", "--read-only", *env_args, "--entrypoint", executable,
            "public.ecr.aws/supabase/postgres:17.12.0.002", *args]


def psql(*args):
    return pg("psql", "-XqAtw", "-v", "ON_ERROR_STOP=1", *args)


def scalar(session, sql):
    session.stdin.write(sql + ";\n")
    session.stdin.flush()
    answer = session.stdout.readline()
    if not answer:
        raise RuntimeError("Falha na transação PostgreSQL de origem.")
    return answer.strip()


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        raise RuntimeError("Redirecionamento de Storage recusado.")


def request(url, key, path, method="GET", data=None, mime=None, size=None):
    headers = {"apikey": key}
    if not key.startswith("sb_secret_"):
        headers["Authorization"] = "Bearer " + key
    if size is not None:
        headers["Content-Length"] = str(size)
    if mime:
        headers["Content-Type"] = mime
    req = urllib.request.Request(url + "/storage/v1/" + path, method=method, data=data, headers=headers)
    return urllib.request.build_opener(NoRedirect()).open(req, timeout=120)


def object_path(bucket, name):
    if any(part in {".", ".."} for part in [bucket, *name.split("/")]):
        raise ValueError("Caminho de Storage inválido.")
    return "/".join(urllib.parse.quote(part, safe="") for part in [bucket, *name.split("/")])


def add(archive, name, data):
    info = tarfile.TarInfo(name)
    info.size = len(data)
    info.mode = 0o600
    archive.addfile(info, io.BytesIO(data))


class HashStream:
    def __init__(self, stream):
        self.stream = stream
        self.digest = hashlib.sha256()

    def read(self, size=-1):
        data = self.stream.read(size)
        self.digest.update(data)
        return data


def stream():
    if sys.stdout.isatty() or os.environ.get("ANJOLAV_RESTIC_CHILD") != "1":
        raise RuntimeError("Execute a ação save para enviar diretamente ao repositório criptografado.")
    url, key = source_url(), os.environ["ANJOLAV_STORAGE_BACKUP_KEY"]
    with subprocess.Popen(psql(), stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True) as session:
        try:
            snap = scalar(session, "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY; SELECT pg_export_snapshot()")
            counts = json.loads(scalar(session, COUNTS_SQL))
            inventory = json.loads(scalar(session, INVENTORY))
            buckets = json.loads(scalar(session, "select coalesce(jsonb_agg(id order by id),'[]') from storage.buckets"))
            with tarfile.open(mode="w|", fileobj=sys.stdout.buffer) as archive:
                chunks = 0
                db_hash = hashlib.sha256()
                with subprocess.Popen(pg("pg_dump", "-wFc", "--snapshot=" + snap), stdout=subprocess.PIPE) as dump:
                    while True:
                        block = dump.stdout.read(4 * 1024 * 1024)
                        if not block:
                            break
                        add(archive, f"database/{chunks:08d}", block)
                        db_hash.update(block)
                        chunks += 1
                    if dump.wait() or chunks == 0:
                        raise RuntimeError("pg_dump falhou.")
                objects = []
                for i, (bucket, name, version, size, etag) in enumerate(inventory):
                    with request(url, key, "object/authenticated/" + object_path(bucket, name)) as response:
                        nbytes = int(size) if size is not None else int(response.headers["Content-Length"])
                        length = response.headers.get("Content-Length")
                        actual_tag = response.headers.get("etag")
                        if length and int(length) != nbytes:
                            raise RuntimeError("Tamanho do objeto mudou durante a cópia.")
                        if etag and actual_tag and etag.strip('"') != actual_tag.strip('"'):
                            raise RuntimeError("Versão do objeto mudou durante a cópia.")
                        reader = HashStream(response)
                        entry = f"objects/{i:08d}"
                        info = tarfile.TarInfo(entry)
                        info.size, info.mode = nbytes, 0o600
                        archive.addfile(info, reader)
                        if reader.read(1):
                            raise RuntimeError("Objeto maior que os metadados.")
                        objects.append({"entry": entry, "bucket": bucket, "name": name, "version": version,
                                        "bytes": nbytes, "mime": response.headers.get_content_type(),
                                        "sha256": reader.digest.hexdigest()})
                latest = json.loads(subprocess.check_output(psql("-c", INVENTORY), text=True))
                if inventory != latest:
                    raise RuntimeError("Storage mudou durante a captura. Tente novamente.")
                manifest = {"format": 1, "source": url, "counts": counts, "buckets": buckets, "objects": objects,
                            "chunks": chunks, "db_sha256": db_hash.hexdigest()}
                add(archive, "manifest.json", json.dumps(manifest).encode())
        finally:
            if session.poll() is None:
                with contextlib.suppress(BrokenPipeError):
                    session.stdin.write("\\q\n")
                    session.stdin.flush()


def restic(*args):
    return [os.environ.get("ANJOLAV_RESTIC", "restic"), *args]


def save():
    source_url()
    if not os.environ.get("RESTIC_REPOSITORY") or not os.environ.get("ANJOLAV_STORAGE_BACKUP_KEY"):
        raise RuntimeError("Informe o repositório criptografado e a credencial de leitura do Storage.")
    tag = "anjolav-producao" if source_url().startswith("https://") else "anjolav-homologacao"
    subprocess.run(restic("backup", "--tag", tag, "--stdin-filename", "anjolav.tar", "--stdin-from-command",
                          "--", sys.executable, str(Path(__file__).resolve()), "stream"),
                   env={**os.environ, "ANJOLAV_RESTIC_CHILD": "1"}, check=True)


if __name__ == "__main__":
    if sys.argv[1:] == ["save"]:
        save()
    elif sys.argv[1:] == ["stream"]:
        stream()
    else:
        sys.exit("Uso: backup.py save")
