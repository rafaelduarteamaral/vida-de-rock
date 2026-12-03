#!/bin/zsh
# Uso: ./run.sh <tee|tank> <folha, ex.: f_1>   — gera <variante>_<folha>.png com o Codex.
v=$1; n=$2; s=${n%%_*}; out=${v}_${n}.png
[ -f $out ] && exit 0
sed -e "s/__OUT__/$out/" -e "s/__TPL__/${n}_tpl.png/" -e "s/__REF__/${s}_ref.png/" prompt_$v.txt |
  codex exec --skip-git-repo-check --sandbox workspace-write -c approval_policy='"never"' -i ${n}_tpl.png -i ${s}_ref.png - > ${v}_${n}.log 2>&1
