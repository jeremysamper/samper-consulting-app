#!/usr/bin/env bash
# Essai d'une migration sur une base Postgres jetable, jamais sur la prod
# (décision du 02.12.2026 : aucun essai sur la base de production).
#
#   bash supabase/essais/jouer.sh <schema.sql> <essai.sql> <migration.sql> <inverse.sql>
#
# <schema.sql> : export du schéma de la prod (supabase db dump), gardé hors du
# dépôt. Le conteneur part de l'image Postgres de Supabase déjà présente sur le
# poste : --pull never refuse tout téléchargement. Il tourne sans réseau
# (--network none) : un net.http_post écrit en dur vers la prod ne peut sortir.
# Il est supprimé à la fin, réussite ou échec. Code de sortie : celui de psql
# (0 si tous les tests passent).
set -euo pipefail

IMAGE="${ESSAI_IMAGE:-public.ecr.aws/supabase/postgres:17.12.0.006}"
# Fichiers en plus (facultatifs, après les quatre) : copiés dans le conteneur
# et nommés :extra1, :extra2... dans l'essai (dossier de données, par exemple).
[ "$#" -ge 4 ] || { echo "usage : jouer.sh <schema.sql> <essai.sql> <migration.sql> <inverse.sql> [fichier en plus...]" >&2; exit 2; }
for f in "$@"; do [ -f "$f" ] || { echo "fichier absent : $f" >&2; exit 2; }; done

nom="essai-migration-$(date +%s)"
mdp="$(node -e "console.log(require('crypto').randomBytes(18).toString('hex'))")"
docker run -d --pull never --network none --name "$nom" -e POSTGRES_PASSWORD="$mdp" "$IMAGE" >/dev/null
trap 'docker rm -f "$nom" >/dev/null 2>&1 || true' EXIT

reseau="$(docker inspect -f '{{.HostConfig.NetworkMode}}' "$nom")"
[ "$reseau" = "none" ] || { echo "refus : le conteneur a un réseau ($reseau)" >&2; exit 2; }

# L'image redémarre Postgres après ses scripts d'initialisation : attendre
# trois réponses de suite.
ok=0
for _ in $(seq 1 90); do
  if docker exec "$nom" pg_isready -U supabase_admin -h localhost >/dev/null 2>&1; then ok=$((ok + 1)); else ok=0; fi
  [ "$ok" -ge 3 ] && break
  sleep 1
done
[ "$ok" -ge 3 ] || { echo "la base jetable ne répond pas" >&2; exit 2; }

docker cp "$1" "$nom:/tmp/essai-schema.sql"
docker cp "$2" "$nom:/tmp/essai-essai.sql"
docker cp "$3" "$nom:/tmp/essai-migration.sql"
docker cp "$4" "$nom:/tmp/essai-inverse.sql"
extras=()
i=0
for f in "${@:5}"; do
  i=$((i + 1))
  docker cp "$f" "$nom:/tmp/essai-extra$i.sql"
  extras+=(-v "extra$i=/tmp/essai-extra$i.sql")
done

# Git Bash réécrit les chemins /tmp/... : pas pour ces appels, ils visent le conteneur.
echo "chargement du schéma de la prod dans la base jetable ($IMAGE, sans réseau)"
MSYS_NO_PATHCONV=1 docker exec "$nom" psql -U supabase_admin -d postgres -X -q -v ON_ERROR_STOP=1 -f /tmp/essai-schema.sql >/dev/null
MSYS_NO_PATHCONV=1 docker exec "$nom" psql -U supabase_admin -d postgres -X -q -v ON_ERROR_STOP=1 \
  -v migration=/tmp/essai-migration.sql -v inverse=/tmp/essai-inverse.sql ${extras[@]+"${extras[@]}"} -f /tmp/essai-essai.sql
