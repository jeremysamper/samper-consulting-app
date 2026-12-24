#!/usr/bin/env bash
# Essai SQL du compte d'un établissement (base.sql) sur la base locale du banc,
# jamais sur la production : conteneur supabase_db_samper-hi-local de
# l'environnement local des branches hi-* (devenv). Tout tourne dans une
# transaction annulée : la base locale finit comme elle a commencé.
#
#   bash supabase/essais/etablissement-acces/jouer-base.sh
set -euo pipefail

CONTENEUR="${BANC_CONTENEUR:-supabase_db_samper-hi-local}"
ici="$(cd "$(dirname "$0")" && pwd)"
migrations="$(cd "$ici/../../.." && pwd)/supabase/migrations"
declare -A fichiers=(
  [mode-pin]="$migrations/20261210b_mode_pin.sql"
  [migration]="$migrations/20261224_etablissement_acces.sql"
  [inverse]="$migrations/20261224_etablissement_acces.rollback.sql"
  [base]="$ici/base.sql"
)
docker inspect "$CONTENEUR" >/dev/null 2>&1 || { echo "conteneur absent : $CONTENEUR (démarrer la base locale du banc)" >&2; exit 2; }

# Git Bash réécrit les chemins /tmp/... : pas pour ces appels, ils visent le conteneur.
MSYS_NO_PATHCONV=1 docker exec "$CONTENEUR" mkdir -p /tmp/etab-acces
for nom in "${!fichiers[@]}"; do
  [ -f "${fichiers[$nom]}" ] || { echo "fichier absent : ${fichiers[$nom]}" >&2; exit 2; }
  docker cp "${fichiers[$nom]}" "$CONTENEUR:/tmp/etab-acces/$nom.sql" >/dev/null
done
MSYS_NO_PATHCONV=1 docker exec "$CONTENEUR" psql -U postgres -d postgres -X -q -v ON_ERROR_STOP=1 \
  -v pin=/tmp/etab-acces/mode-pin.sql -v migration=/tmp/etab-acces/migration.sql \
  -v inverse=/tmp/etab-acces/inverse.sql -f /tmp/etab-acces/base.sql
