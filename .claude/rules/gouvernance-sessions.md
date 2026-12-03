# Gouvernance des sessions

Règles communes à toute session qui travaille sur ce dépôt (session principale, sous-session, agent), décidées les 02.12.2026 et 03.12.2026 (Samper Human Intelligence, lots P0-A et P0-A.1). La décision la plus récente l'emporte sur un brief, un plan ou un résumé plus ancien : avant tout geste qui touche la production, relire l'index de mémoire du projet. Détail et raisons : `docs/human-intelligence/P0-A.1-LIVRAISON-2026-12-03.md`.

## Production
- Aucun essai en production, même en transaction annulée : ni `begin ... rollback`, ni bloc `do` qui finit par `raise exception`, ni test de droits par `request.jwt.claims`, ni compte ou donnée d'essai.
- Permis : les audits en lecture seule (`select`, `pg_policies`, `pg_get_functiondef`, relevés de configuration), le diagnostic d'un incident réel, la maintenance réelle relue et décidée par Jérémy.
- Essais, migrations à blanc et tests de droits se font sur la base locale (`devenv/README.md` : `npm run db:local`, `npm run db:reset:tests`). Un essai impossible en local attend : s'arrêter et demander.
- Aucun service payant, aucune donnée réelle hors de la production, aucun envoi réel (mail, SMS, notification) depuis un essai : le simulacre local répond (`npm run simulacre:demarrer`).

## Branches et travail parallèle
- Chaque session travaille dans sa branche ou son worktree. Dans un dossier partagé : pas de changement de branche, pas de `git stash` nu, pas de `reset --hard` ni de `checkout --` sur un fichier qu'on n'a pas écrit.
- Fichier partagé (`package.json`, `vercel.json`, `moduleConfig.js`, `app.css`, glossaires, `CLAUDE.md`, règles) : ajouter par chemin ou par morceaux, jamais `git add -A` dans un dossier partagé. Un conflit avec une autre session se signale, il ne s'écrase pas.
- `components/` (application historique) ne se modifie pas.
- Pousser et fusionner suivent la consigne du lot ; sans consigne, une sous-session commite en local et rend la main. Base, authentification, droits, caisse et KDS : jamais sans l'accord de Jérémy.
- Les branches du chantier Human Intelligence (`hi-*`, `feat/hi-*`) ne se poussent pas tant que la protection des previews Vercel n'est pas en place : une preview tourne sur la base de production.

## Migrations
- Additives d'abord (expand puis contract), compatibles avec le front en ligne, appliquées avant le front qui les lit. Jamais de `drop` ni de `rename` d'un objet encore lu.
- Essai en local : appliquer, rejouer (idempotence), revenir en arrière, `npm run db:comparer-schema`. Un en-tête de migration n'écrit jamais « à jouer à blanc » sur la production.
- Application en production : par Jérémy ou sur son feu vert écrit, hors service pour toute migration risquée.

## Secrets
- Aucun secret versionné : clés, mots de passe et jetons restent dans des `.env*` non suivis ou dans les réglages du service. Une clé de service locale se lit en mémoire, jamais dans un fichier.
- Journaux, rapports et captures masquent secrets et numéros de téléphone.

## Tests avant de rendre un lot
- `npm run lint`, `npm run test:unit`, `npm run build` ; et dès qu'on touche la base ou les droits : `npm run db:reset:tests`, `npm run test:rls`, `npm run test:e2e`.
- Un test ignoré n'est pas une réussite. Un test non lancé est écrit comme tel au rapport, avec sa raison.

## Avant un déploiement
- « Deployment safety » du CLAUDE.md, point par point. Les routes `api/` se vérifient à part (esbuild), le build ne les voit pas.

## Incidents
- Un geste interdit parti par erreur : s'arrêter, vérifier en lecture seule qu'il n'est rien resté (lignes, transactions ouvertes, verrous), prévenir Jérémy dans le chat, écrire l'incident dans `docs/human-intelligence/` (modèle : `INCIDENT-2026-12-02-ESSAI-SQL-CARTE-QR.md`). Ne rien rejouer pour vérifier.
- Production cassée : Instant Rollback d'abord, diagnostic ensuite.

## Fusion et relecture
- Une fusion dans `main` suit la relecture du diff complet et les tests ci-dessus verts.
- Une décision qui change la méthode est poussée le jour même, par message, aux sessions ouvertes : elles ne relisent pas les règles en cours de route.
