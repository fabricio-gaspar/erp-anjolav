#!/bin/zsh
set -eu
cd -- "${0:A:h}"
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:$PATH"
python3 producao.py configurar
read 'answer?Agendar a cópia diária às 02h neste Mac? (s/n) '
if [[ "$answer" == [sSyY] ]]; then
  python3 producao.py agendar
fi
