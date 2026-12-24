#!/usr/bin/env bash
# Essai SQL du code PIN unique (base.sql) sur la base locale du banc,
# jamais sur la production : conteneur supabase_db_samper-hi-local de
# l'environnement local des branches hi-* (devenv), ou une copie nommée par
# BANC_CONTENEUR. Tout tourne dans une transaction annulée : la base locale
# finit comme elle a commencé.
#
#   bash supabase/essais/code-pin-unique/jouer-base.sh
set -euo pipefail

CONTENEUR="${BANC_CONTENEUR:-supabase_db_samper-hi-local}"
ici="$(cd "$(dirname "$0")" && pwd)"
migrations="$(cd "$ici/../../.." && pwd)/supabase/migrations"
declare -A fichiers=(
  [mode-pin]="$migrations/20261210b_mode_pin.sql"
  [acces]="$migrations/20261224_etablissement_acces.sql"
  [migration]="$migrations/20261224_code_pin_unique.sql"
  [inverse]="$migrations/20261224_code_pin_unique.rollback.sql"
  [base]="$ici/base.sql"
)
docker inspect "$CONTENEUR" >/dev/null 2>&1 || { echo "conteneur absent : $CONTENEUR (démarrer la base locale du banc)" >&2; exit 2; }

# Git Bash réécrit les chemins /tmp/... : pas pour ces appels, ils visent le conteneur.
export MSYS_NO_PATHCONV=1
docker exec "$CONTENEUR" mkdir -p /tmp/code-pin
for nom in "${!fichiers[@]}"; do
  [ -f "${fichiers[$nom]}" ] || { echo "fichier absent : ${fichiers[$nom]}" >&2; exit 2; }
  # Sans les retours chariot d'une extraction Windows : le corps des fonctions
  # se compare octet à octet après le retour arrière.
  tr -d '\r' < "${fichiers[$nom]}" | docker exec -i "$CONTENEUR" sh -c "cat > /tmp/code-pin/$nom.sql"
done
docker exec "$CONTENEUR" psql -U postgres -d postgres -X -q -v ON_ERROR_STOP=1 \
  -v pin=/tmp/code-pin/mode-pin.sql -v acces=/tmp/code-pin/acces.sql -v migration=/tmp/code-pin/migration.sql \
  -v inverse=/tmp/code-pin/inverse.sql -f /tmp/code-pin/base.sql
