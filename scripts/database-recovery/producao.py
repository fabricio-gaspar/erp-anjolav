"""Captura diária em repositório restic local ou montado no Mac."""
import datetime
import getpass
import json
import os
import plistlib
import re
import shutil
import subprocess
import sys
from pathlib import Path

from backup import PROJECT, restic, save

BASE = Path.home() / "Library/Application Support/AnjoLav Backup"
PROFILE = BASE / "credenciais.json"
LABEL = "br.anjolav.backup"
JOB = Path.home() / "Library/LaunchAgents" / (LABEL + ".plist")
SRC = Path(__file__).resolve().parent


def secret(label):
    answer = getpass.getpass(label + ": ")
    if not answer:
        raise ValueError("Campo obrigatório.")
    return answer


def configure():
    if PROFILE.exists():
        print("Reutilizando o perfil privado existente.")
        return
    print("Use um volume privado montado ou uma pasta local e guarde a senha do repositório no seu cofre.")
    path = Path(input("Caminho absoluto do repositório restic: ").strip()).expanduser()
    if not path.is_absolute() or not path.parent.is_dir() or path.is_symlink():
        raise ValueError("Escolha um caminho absoluto em uma pasta existente.")
    host = input("Host PostgreSQL direto ou do pooler de sessão do projeto: ").strip()
    user = input("Usuário PostgreSQL: ").strip()
    if not (host == f"db.{PROJECT}.supabase.co" or
            (re.fullmatch(r"[a-z0-9-]+\.pooler\.supabase\.com", host) and user.endswith("." + PROJECT))):
        raise ValueError("A conexão deve pertencer ao projeto de produção do AnjoLav.")
    binary = shutil.which("restic") or str(SRC / "restic")
    if not Path(binary).is_file():
        sys.exit("Instale o restic ou coloque o executável oficial ao lado deste configurador.")
    password = secret("Senha de criptografia do repositório")
    if secret("Confirme a senha de criptografia") != password:
        raise ValueError("As senhas divergem.")
    env = {"PGHOST": host, "PGPORT": "5432", "PGUSER": user, "PGDATABASE": "postgres",
           "PGSSLMODE": "require", "PGCONNECT_TIMEOUT": "15", "PGPASSWORD": secret("Senha PostgreSQL"),
           "ANJOLAV_STORAGE_URL": f"https://{PROJECT}.supabase.co",
           "ANJOLAV_STORAGE_BACKUP_KEY": secret("Credencial autorizada para ler todo o Storage"),
           "RESTIC_REPOSITORY": str(path), "RESTIC_PASSWORD": password,
           "ANJOLAV_RESTIC": binary}
    BASE.mkdir(mode=0o700, parents=True, exist_ok=True)
    os.chmod(BASE, 0o700)
    if Path(binary).parent == SRC:
        if SRC != BASE:
            shutil.copy2(binary, BASE / "restic")
        env["ANJOLAV_RESTIC"] = str(BASE / "restic")
    for name in ("backup.py", "verify.py", "producao.py"):
        if SRC != BASE:
            shutil.copy2(SRC / name, BASE / name)
    with PROFILE.open("x") as f:
        json.dump(env, f)
    print("Perfil privado salvo. A primeira captura vai validar o acesso ao banco e aos arquivos.")


def run():
    if not PROFILE.is_file() or PROFILE.is_symlink() or PROFILE.stat().st_mode & 0o077:
        raise ValueError("Configure o perfil de produção com permissão 0600.")
    os.environ.update(json.loads(PROFILE.read_text()))
    os.environ.pop("ANJOLAV_TEST_DB_CONTAINER", None)
    repo = Path(os.environ["RESTIC_REPOSITORY"])
    if not repo.parent.is_dir():
        raise ValueError("O destino do backup não está montado.")
    if not (repo / "config").is_file():
        if repo.exists() and any(repo.iterdir()):
            raise ValueError("O destino contém arquivos e não é um repositório restic.")
        # Só a inicialização interativa pode criar um novo repositório.
        if len(sys.argv) < 2 or sys.argv[1] != "configurar":
            raise ValueError("Repositório indisponível. Confira a montagem do volume.")
        subprocess.run(restic("init"), check=True)
    save()
    subprocess.run(restic("check"), check=True)
    (BASE / "ultima-copia.txt").write_text(datetime.datetime.now().astimezone().isoformat() + "\n")


def schedule():
    if not (BASE / "ultima-copia.txt").is_file():
        raise ValueError("A primeira captura completa precisa passar antes de ativar a agenda.")
    if JOB.exists():
        raise ValueError("Já existe uma agenda com esse nome. Consulte o launchctl.")
    JOB.parent.mkdir(parents=True, exist_ok=True)
    cfg = {"Label": LABEL, "ProgramArguments": [sys.executable, str(BASE / "producao.py"), "executar"],
           "StartCalendarInterval": {"Hour": 2, "Minute": 0}, "Umask": 0o077,
           "EnvironmentVariables": {"PATH": "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin"},
           "StandardOutPath": str(BASE / "execucoes.log"), "StandardErrorPath": str(BASE / "erros.log")}
    with JOB.open("xb") as f:
        plistlib.dump(cfg, f)
    try:
        subprocess.run(["launchctl", "bootstrap", f"gui/{os.getuid()}", str(JOB)], check=True)
    except Exception:
        JOB.unlink()
        raise
    print("Cópia diária agendada para 02h, no fuso horário do Mac.")


if __name__ == "__main__":
    os.umask(0o077)
    if sys.argv[1:] == ["configurar"]:
        configure()
        run()
    elif sys.argv[1:] == ["executar"]:
        run()
    elif sys.argv[1:] == ["agendar"]:
        schedule()
    else:
        sys.exit("Uso: producao.py configurar | executar | agendar")
