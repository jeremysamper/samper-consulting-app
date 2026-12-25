#!/usr/bin/env bash
# Essai SQL des personnes masquées à la connexion (base.sql) sur la base locale
# du banc, jamais sur la production. Tout tourne dans une transaction annulée.
#
#   BANC_CONTENEUR=<copie jetable> bash supabase/essais/connexion-masques-planning/jouer-base.sh
set -euo pipefail

CONTENEUR="${BANC_CONTENEUR:-supabase_db_samper-hi-local}"
ici="$(cd "$(dirname "$0")" && pwd)"
migrations="$(cd "$ici/../../.." && pwd)/supabase/migrations"
declare -A fichiers=(
  [mode-pin]="$migrations/20261210b_mode_pin.sql"
  [acces]="$migrations/20261224_etablissement_acces.sql"
  [code-pin]="$migrations/20261224_code_pin_unique.sql"
  [migration]="$migrations/20261225_connexion_masques_planning.sql"
  [inverse]="$migrations/20261225_connexion_masques_planning.rollback.sql"
  [base]="$ici/base.sql"
)
docker inspect "$CONTENEUR" >/dev/null 2>&1 || { echo "conteneur absent : $CONTENEUR (démarrer la base locale du banc)" >&2; exit 2; }

# Git Bash réécrit les chemins /tmp/... : pas pour ces appels, ils visent le conteneur.
export MSYS_NO_PATHCONV=1
docker exec "$CONTENEUR" mkdir -p /tmp/masques
for nom in "${!fichiers[@]}"; do
  [ -f "${fichiers[$nom]}" ] || { echo "fichier absent : ${fichiers[$nom]}" >&2; exit 2; }
  tr -d '\r' < "${fichiers[$nom]}" | docker exec -i "$CONTENEUR" sh -c "cat > /tmp/masques/$nom.sql"
done
docker exec "$CONTENEUR" psql -U postgres -d postgres -X -q -v ON_ERROR_STOP=1 \
  -v pin=/tmp/masques/mode-pin.sql -v acces=/tmp/masques/acces.sql -v code=/tmp/masques/code-pin.sql \
  -v migration=/tmp/masques/migration.sql -v inverse=/tmp/masques/inverse.sql -f /tmp/masques/base.sql
