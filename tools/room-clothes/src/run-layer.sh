#!/bin/zsh
# Uso: ./run-layer.sh <hoodie|cargo|boots|bolt> <folha, ex.: f_1> — gera <peça>_<folha>.png com o Codex.
v=$1; n=$2; s=${n%%_*}; out=${v}_${n}.png
[ -f $out ] && exit 0
task=$(tr '\n' ' ' < task_$v.txt)
sed -e "s/__OUT__/$out/" -e "s/__TPL__/l${n}_tpl.png/" -e "s/__REF__/${s}_ref_${v}.png/" prompt_layer.txt | TASK="$task" perl -pe 's/__TASK__/$ENV{TASK}/' |
  codex exec --skip-git-repo-check --sandbox workspace-write -c approval_policy='"never"' -i l${n}_tpl.png -i ${s}_ref_${v}.png - > ${v}_${n}.log 2>&1
