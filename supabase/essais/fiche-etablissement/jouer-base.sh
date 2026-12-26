#!/usr/bin/env bash
# Essai SQL de la fiche d'un établissement (base.sql) sur une base jetable, jamais
# sur la production. Tout tourne dans une transaction annulée.
#
#   BANC_CONTENEUR=<copie jetable> bash supabase/essais/fiche-etablissement/jouer-base.sh
#
# La copie porte les politiques et les fonctions de la production à jour, sans
# 20261226b_fiche_etablissement : l'essai la pose lui-même.
set -euo pipefail

CONTENEUR="${BANC_CONTENEUR:?nommer la copie jetable dans BANC_CONTENEUR}"
ici="$(cd "$(dirname "$0")" && pwd)"
migrations="$(cd "$ici/../../.." && pwd)/supabase/migrations"
docker inspect "$CONTENEUR" >/dev/null 2>&1 || { echo "conteneur absent : $CONTENEUR" >&2; exit 2; }

# Git Bash réécrit les chemins /tmp/... : pas pour ces appels, ils visent le conteneur.
export MSYS_NO_PATHCONV=1
docker exec "$CONTENEUR" mkdir -p /tmp/fiche
poser() { tr -d '\r' < "$1" | docker exec -i "$CONTENEUR" sh -c "cat > /tmp/fiche/$2.sql"; }
poser "$migrations/20261226b_fiche_etablissement.sql" migration
poser "$migrations/20261226b_fiche_etablissement.rollback.sql" inverse
poser "$ici/base.sql" base
docker exec "$CONTENEUR" psql -U supabase_admin -d postgres -X -q \
  -v migration=/tmp/fiche/migration.sql -v inverse=/tmp/fiche/inverse.sql -f /tmp/fiche/base.sql
