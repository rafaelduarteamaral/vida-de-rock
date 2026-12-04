# Pede ao Codex os quadros dos gestos (acenar, abraçar, dançar) para os dois sexos, a partir da
# arte original (moldes {m,f}_tpl.png). No Windows: powershell -File tools/art-src/character_gestures/run.ps1
param([string[]]$Sexes = @('m', 'f'), [string[]]$Gestures = @('acenar', 'abracar', 'dancar'))
Set-Location $PSScriptRoot
foreach ($s in $Sexes) { foreach ($g in $Gestures) {
  $n = "${s}_${g}"
  Write-Host "Codex: $n"
  Get-Content -Raw "${n}_prompt.txt" | codex exec --skip-git-repo-check --sandbox workspace-write -c 'approval_policy="never"' -i "${s}_tpl.png" - *> "$n.log"
} }
