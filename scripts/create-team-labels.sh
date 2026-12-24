#!/usr/bin/env bash
# Creates or updates the labels that .github/workflows/team-gate.yml reads.
# Needs the GitHub CLI, signed in. Run it inside the repository.
set -euo pipefail

label() { gh label create "$1" --color "$2" --description "$3" --force; }

label qa-ok 0e8a16 "QA aprovou esta versão do código"
label sec-ok 0e8a16 "Segurança aprovou esta versão do código"
label cto-ok 0e8a16 "CTO aprovou esta versão do código"
label sec-required fbca04 "A spec exige revisão de segurança"
label precisa-dono d93f0b "Depende de uma decisão do dono"
label dono-ok 0e8a16 "O dono autorizou"
