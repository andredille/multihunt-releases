#!/usr/bin/env bash
# Envia uma versão de teste apenas para andredille/multihunt-beta.
# Antes: aumente src/version.json (e o package.json se mudou o programa base), rode
#   npm run dist && npm run bundle
# Uso: scripts/publicar.sh "Novidades desta versão"
set -euo pipefail
cd "$(dirname "$0")/.."
VER=$(node -p "require('./src/version.json').version")
SHELL_VER=$(node -p "require('./package.json').version")
WORK=$(mktemp -d)
git clone -q --depth 1 https://github.com/andredille/multihunt-beta "$WORK"
cd "$WORK"
git checkout -q --orphan upload-beta-windows && git rm -rq --cached . && find . -mindepth 1 -maxdepth 1 ! -name .git -exec rm -rf {} +
mkdir -p files .github/workflows
cp "$OLDPWD/dist/MultiHunt-BETA.exe" "$OLDPWD/dist/MultiHunt-$VER.bundle.json" files/
cp "$OLDPWD/scripts/publicar-beta.yml" .github/workflows/publicar-beta.yml
echo "$VER" > VERSION; echo "$SHELL_VER" > SHELL_VERSION; echo "${MIN_SHELL:-1.1.0}" > MIN_SHELL
printf '%s\n' "${1:-Melhorias e correções.}" > NOTES.md
git add -A && git commit -qm "Envio BETA Windows $VER" && git push -q -u origin upload-beta-windows
echo "Enviado ao beta. Acompanhe em https://github.com/andredille/multihunt-beta/actions"
