#!/bin/sh
# Pede ao Codex os quadros dos gestos (acenar, abraçar, dançar) para os dois sexos, a partir da
# arte original (moldes {m,f}_tpl.png). Rodar dentro desta pasta: sh run.sh  (ou: sh run.sh m acenar)
cd "$(dirname "$0")"
for s in ${1:-m f}; do for g in ${2:-acenar abracar dancar}; do
  n=${s}_${g}
  echo "Codex: $n"
  codex exec --skip-git-repo-check --sandbox workspace-write -c approval_policy='"never"' -i ${s}_tpl.png - < ${n}_prompt.txt > $n.log 2>&1
done; done
