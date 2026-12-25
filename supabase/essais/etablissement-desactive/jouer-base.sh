#!/usr/bin/env bash
# Essai SQL d'un établissement désactivé (base.sql) sur une base jetable, jamais
# sur la production. Tout tourne dans une transaction annulée.
#
#   BANC_CONTENEUR=<copie jetable> bash supabase/essais/etablissement-desactive/jouer-base.sh
#
# La copie doit porter les politiques et les fonctions de la production à jour :
# la migration refuse un corps de fonction qu'elle ne connaît pas.
set -euo pipefail

CONTENEUR="${BANC_CONTENEUR:?nommer la copie jetable dans BANC_CONTENEUR}"
ici="$(cd "$(dirname "$0")" && pwd)"
migrations="$(cd "$ici/../../.." && pwd)/supabase/migrations"
docker inspect "$CONTENEUR" >/dev/null 2>&1 || { echo "conteneur absent : $CONTENEUR" >&2; exit 2; }

# Git Bash réécrit les chemins /tmp/... : pas pour ces appels, ils visent le conteneur.
export MSYS_NO_PATHCONV=1
docker exec "$CONTENEUR" mkdir -p /tmp/ferme
poser() { tr -d '\r' < "$1" | docker exec -i "$CONTENEUR" sh -c "cat > /tmp/ferme/$2.sql"; }
poser "$migrations/20261226_etablissement_desactive.sql" migration
poser "$migrations/20261226_etablissement_desactive.rollback.sql" inverse
poser "$ici/base.sql" base
docker exec "$CONTENEUR" psql -U supabase_admin -d postgres -X -q \
  -v migration=/tmp/ferme/migration.sql -v inverse=/tmp/ferme/inverse.sql -f /tmp/ferme/base.sql
