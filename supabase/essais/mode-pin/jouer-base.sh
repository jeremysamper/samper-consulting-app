#!/usr/bin/env bash
# Essai SQL du mode PIN (base.sql) sur la base locale du banc, jamais sur la
# production : conteneur supabase_db_samper-hi-local de l'environnement local
# des branches hi-* (devenv). Tout tourne dans une transaction annulée : la
# base locale finit comme elle a commencé. psql tourne sous postgres, le rôle
# qui applique les migrations en production.
#
#   bash supabase/essais/mode-pin/jouer-base.sh
set -euo pipefail

CONTENEUR="${BANC_CONTENEUR:-supabase_db_samper-hi-local}"
ici="$(cd "$(dirname "$0")" && pwd)"
racine="$(cd "$ici/../../.." && pwd)"
mig="$racine/supabase/migrations/20261210b_mode_pin.sql"
inv="$racine/supabase/migrations/20261210b_mode_pin.rollback.sql"
for f in "$mig" "$inv" "$ici/base.sql"; do [ -f "$f" ] || { echo "fichier absent : $f" >&2; exit 2; }; done
docker inspect "$CONTENEUR" >/dev/null 2>&1 || { echo "conteneur absent : $CONTENEUR (démarrer la base locale du banc)" >&2; exit 2; }

# Git Bash réécrit les chemins /tmp/... : pas pour ces appels, ils visent le conteneur.
MSYS_NO_PATHCONV=1 docker exec "$CONTENEUR" mkdir -p /tmp/mode-pin
docker cp "$mig" "$CONTENEUR:/tmp/mode-pin/migration.sql"
docker cp "$inv" "$CONTENEUR:/tmp/mode-pin/inverse.sql"
docker cp "$ici/base.sql" "$CONTENEUR:/tmp/mode-pin/base.sql"
MSYS_NO_PATHCONV=1 docker exec "$CONTENEUR" psql -U postgres -d postgres -X -q -v ON_ERROR_STOP=1 \
  -v migration=/tmp/mode-pin/migration.sql -v inverse=/tmp/mode-pin/inverse.sql -f /tmp/mode-pin/base.sql
