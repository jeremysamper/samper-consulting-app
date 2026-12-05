# P0-A.1 « Sandbox Hardening » : rapport de livraison (03.12.2026)

Branche locale `hi-p0a1-sandbox`, partie de `feat/hi-p0a-environnement-local`. Rien n'est poussé. Aucune écriture en production, aucun essai SQL en production, aucun service payant, aucune donnée réelle, aucun secret versionné. Deux relevés en lecture seule de la production ont été faits (section 6).

## 1. Résultat des cinq tickets

| Ticket | Résultat |
| --- | --- |
| P0-A.1-01 Storage | **Fait.** 5 buckets et 14 policies de `storage.objects` reconstitués dans `devenv/supabase/migrations/20261203000000_stockage_politiques.sql`, identiques à la production (comparaison automatique : 19 éléments, 0 écart). 14 tests avec de vrais comptes. Deux défauts documentés pour P0-B, non corrigés. |
| P0-A.1-02 Simulacre | **Fait.** Serveur Node sur `127.0.0.1:54399`, joint par les conteneurs via `host.docker.internal`, sans retransmission, journal JSON masqué, commandes démarrer, arrêter, nettoyer, état. Notification réelle (`push_nouvelle_resa`, déclenchée par une réservation en ligne) et SMS reçus et journalisés. |
| P0-A.1-03 Gouvernance | **Fait.** `.claude/rules/gouvernance-sessions.md` (règles communes) et `INCIDENT-2026-12-02-ESSAI-SQL-CARTE-QR.md` (incident documenté, non reproduit). |
| P0-A.1-04 Protections | **Appliqué** dans `devenv/` et le mode `localdb` : liste blanche `pg_net`, réécriture des adresses de `src/`, politique de contenu fermée, navigations externes bloquées. **Proposé avec diff et conséquences, non appliqué** : previews Vercel, `npm run dev`, replis de `src/`, OAuth dans l'app, sortie réseau Docker (`P0-A.1-04-PROTECTIONS-2026-12-03.md`). |
| P0-A.1-05 Fiabilité des tests | **Fait.** Paramètres figés pour les tests, données vivantes pour la démo, fixtures datées par le serveur pour le pointage et les absences, plus aucun `test.skip`, bilan réussis, échoués, ignorés, todo, un test ignoré fait échouer la commande. Parcours verts même sur un jeu sans aucune donnée du jour. |

### Détail du ticket 01 (Storage)
- Sources, dans l'ordre d'application : `20261113_messages_vocaux.sql`, brouillon `drafts/6_recette_photos_bucket_UP.sql` (seule source des trois policies de `recette-photos`), `20261122_lot5_bureau.sql` ; la policy `documents_storage_insert` n'existe dans aucun fichier du dépôt (texte relevé en production) ; le bucket `site-medias` et ses quatre policies viennent du dépôt du site (`supabase/migrations/20261008_site_back_office.sql`), qui partage la base.
- Plafonds et types de fichiers de chaque bucket repris de la production dans `devenv/supabase/config.jsonc`. Relevé de référence versionné : `devenv/supabase/stockage-production-2026-12-03.json` ; `db:comparer-schema` le compare au local et échoue au moindre écart.
- Tests (`devenv/tests/stockage.test.mjs`) : lecture, liste, téléchargement, dépôt, remplacement, suppression ; autre maison, anonyme, compte désactivé, compte sans maison ; dossier réservé à la direction ; lien signé valable puis refusé une fois expiré ou modifié ; sept chemins manipulés ; type de fichier hors liste ; messages vocaux (dossier personnel, participants, auteur) ; photos de recettes et HACCP ; médias du site. Un essai de mutation (policy élargie) a été détecté par les tests.
- Défauts pour P0-B : tout rôle d'une maison remplace ou supprime un document qu'il voit ; `..%2f` dans un chemin donne une erreur 500 (aucun fichier ne sort pour autant du dossier de la maison).

### Détail du ticket 02 (simulacre)
- `devenv/simulacre/simulacre.mjs`, scripts `simulacre:demarrer`, `simulacre:arreter`, `simulacre:nettoyer`, `simulacre:etat`. Journal `devenv/.simulacre/journal.jsonl`, non versionné.
- Écoute refusée ailleurs que sur 127.0.0.1 ; origine non locale refusée (403) ; chemin inconnu (404) et corps de plus de 64 Kio (413) journalisés ; le code n'importe aucun client HTTP (vérifié par un test) ; secrets, en-têtes d'identité et numéros masqués à l'écriture.
- Essai de bout en bout : réservation en ligne insérée en base locale, déclencheur réel `push_nouvelle_resa`, appel `pg_net`, réponse du simulacre relue dans `net._http_response`. SMS : passerelle définie en base, appel `pg_net` avec authentification, numéro masqué au journal.

### Détail du ticket 05 (fiabilité)
- `devenv/scripts/parametres-tests.mjs` : référence 2026-12-07, graine 20261202, taille 8. `npm run db:reset:tests` les applique ; `npm run db:reset:local` reste calé sur la semaine en cours (démo), avec `--reference`, `--graine`, `--taille` pour le fixer. Les paramètres du semis sont inscrits dans `devenv.identite`.
- Test RLS « appel direct de fonctions » : ne dépend plus du jour (`pointer_arrivee` ne regarde pas la date) et vérifie en plus que le shift du collègue reste intact.
- Parcours pointage et absences : fixture posée et retirée par le test, datée par l'horloge du serveur (Europe/Zurich) ; services générés du jour mis de côté puis restaurés. Contrôle après coup : aucun reste.
- Rapporteurs `devenv/tests/bilan-rapporteur.mjs` (node:test) et `e2e/bilan-rapporteur.mjs` (Playwright), branchés dans `test:rls` et `test:e2e`. Vérifiés sur des tests de démonstration : un test ignoré ou un todo hors « P0-B : » donne le code 1.
- Indépendance du jour démontrée : base remise à zéro avec la référence 2025-01-06 (0 shift et 0 absence en cours aujourd'hui), parcours 9 sur 9 et RLS 49 sur 49 verts.
- `test:unit` n'est pas modifié (1536 tests, aucun ne lit la base). `test:all` lance désormais `db:reset:tests` avant `test:rls` et `test:e2e`.

## 2. Fichiers modifiés ou créés

Créés :
- `.claude/rules/gouvernance-sessions.md`
- `devenv/scripts/parametres-tests.mjs`
- `devenv/simulacre/simulacre.mjs`
- `devenv/supabase/migrations/20261203000000_stockage_politiques.sql`, `20261203000001_pg_net_liste_blanche.sql`
- `devenv/supabase/stockage-production-2026-12-03.json`
- `devenv/tests/bilan-rapporteur.mjs`, `preview.test.mjs`, `reseau.test.mjs`, `simulacre.test.mjs`, `stockage.test.mjs`
- `e2e/bilan-rapporteur.mjs`
- `scripts/garde-preview.mjs` (proposition, branché nulle part)
- `docs/human-intelligence/INCIDENT-2026-12-02-ESSAI-SQL-CARTE-QR.md`, `P0-A.1-04-PROTECTIONS-2026-12-03.md`, `P0-B-BACKLOG-2026-12-03.md`, ce rapport

Modifiés :
- `.gitignore` (journal du simulacre)
- `package.json` (scripts `db:reset:tests`, `simulacre:*`, rapporteur de `test:rls`, `test:all`) : seuls des scripts, aucune dépendance
- `devenv/README.md`, `devenv/supabase/config.jsonc`, `devenv/vite-garde-localdb.mjs`, `devenv/scripts/comparer-schema.mjs`, `generer-donnees.mjs`, `supabase-local.mjs`, `verifier-reproductibilite.mjs`, `devenv/tests/outils.mjs`, `rls.test.mjs`
- `e2e/parcours.e2e.mjs`, `e2e/playwright.config.mjs`

Non touchés : `src/`, `components/`, `vercel.json`, `vite.config.js`, `supabase/` (migrations de production), `CLAUDE.md`.

## 3. Tests lancés et résultats

Lancés le 03.12.2026 sur ce poste, dans cet ordre, après les dernières modifications du code testé.

| Commande | Résultat |
| --- | --- |
| `npm run lint` | vert (eslint, bordures, glossaires, captures, couleurs, couverture de la démo) |
| `npm run test:unit` | 1536 réussis, 0 échoué, 0 ignoré |
| `npm run build` | vert (avertissement habituel de taille de morceau, inchangé) |
| `npm run db:reproductibilite` | vert : deux remises à zéro avec graine 20261202, référence 2026-12-07, taille 8 donnent la même structure, les mêmes données, le même stockage et les mêmes paramètres inscrits |
| `npm run db:comparer-schema` | vert : 21513 lignes, 0 écart ; stockage 19 éléments, 0 écart. Premier passage en échec (9 lignes) : le filtre du schéma `devenv` coupait le corps de la fonction de liste blanche à son premier point-virgule ; filtre corrigé (corps entre dollars écarté jusqu'à sa fermeture), relancé vert, aucune ligne de référence écartée |
| `npm run test:rls` | 53 réussis, 0 échoué, 0 ignoré, 2 todo « P0-B : » (les deux défauts connus) ; dont stockage 14, simulacre 7, réseau 8, previews 4 |
| `npm run test:e2e` | 9 réussis, 0 échoué, 0 ignoré |
| Indépendance du jour (référence 2025-01-06) | parcours 9 sur 9, RLS 49 sur 49 (avant l'ajout des 4 tests de preview) |
| Rapporteurs | un test ignoré ou un todo hors « P0-B : » donne le code 1 (node:test et Playwright) |
| Sortie réseau des conteneurs | écouteur factice atteint depuis `supabase_db`, `supabase_auth`, `supabase_storage` (constat, section 7) |

## 4. Tests non lancés
- Aucune preview Vercel : impossible sans push, et interdit tant que la protection n'est pas validée. La garde est simulée en local (`preview.test.mjs`).
- Aucun essai vers une destination réelle depuis les conteneurs : seulement un écouteur factice du poste.
- `..%2f` en production : impossible sans écrire, donc non testé.
- Le comportement des parcours sur iPad et téléphone n'est pas couvert par ce lot.

## 5. Protections démontrées
- `pg_net` local : 12 destinations factices et leurs variantes refusées avant la file (`http_post` et `http_get`), adresse mal formée refusée, exception rattrapable, simulacre permis.
- Mode `localdb` : 12 fichiers de `src/` réécrits sans identifiant de production ; en-tête de politique de contenu fermé servi par Vite ; navigation vers `destination-factice.invalid` annulée par lien et par `window.open` (parcours e2e).
- Scripts Node : `fetch` vers `.invalid` et `192.0.2.10` bloqués et consignés.
- Garde des previews (proposée) : branches du chantier et branche inconnue refusées, autres branches, production et poste local inchangés ; motifs `git.deploymentEnabled` validés avec minimatch.
- Stockage : cloisonnement par maison, anonyme, compte désactivé, liens signés, chemins manipulés.
- Simulacre : écoute locale seulement, aucune retransmission possible, masquage.

## 6. Relevés en lecture seule de la production (permis)
1. Buckets et policies du stockage (`storage.buckets`, `pg_policies`), pour le ticket 01. Un seul `select`.
2. Rôle `cli_login_postgres` et droits du schéma `net`, pour le backlog P0-B. Un seul `select` : rôle inchangé (connexion permise, membre de `postgres`, sans superutilisateur ni contournement des règles d'accès, mot de passe expiré depuis le 02.12.2026 à 21 h 54 UTC) ; `net.http_post` et `net.http_get` exécutables par `anon` et `authenticated`.

### Cycle de vie de `cli_login_postgres` et méthode d'export
- Le CLI Supabase, lié au projet, crée ce rôle à son premier accès distant (« Initialising login role »), puis le réactive à chaque commande distante avec un mot de passe temporaire. Entre deux usages, le rôle reste, sans connexion possible une fois le mot de passe expiré. Membre de `postgres`, il en a les droits pendant sa validité.
- Le supprimer ou retirer sa connexion est une écriture en production : décision de Jérémy, hors service. Rien n'a été modifié.
- Méthode recommandée pour les prochains exports : Jérémy, depuis son terminal, `pg_dump --schema-only` (ou `supabase db dump --db-url`) avec la chaîne de connexion du tableau de bord, mot de passe tapé, jamais écrit. Aucun rôle créé. Méthode tolérée : le CLI lié, en sachant qu'il réactive ce rôle. Écrit dans `devenv/README.md`.

## 7. Risques résiduels
1. `npm run dev` et `npm run dev:vite` servent toujours la production (protection proposée, non appliquée).
2. Une preview d'une branche du chantier tournerait sur la production (protection proposée, non appliquée) : **ne pas pousser** `hi-p0a1-sandbox` ni `feat/hi-p0a-environnement-local` avant.
3. Les conteneurs locaux gardent une sortie réseau ; seul `pg_net` est filtré.
4. En production, `net.http_post` est exécutable par `anon` et `authenticated` (P0-B-13).
5. La checklist du skill samper-supabase-specialist prescrit encore l'essai à blanc en production (correction par la revue task-observer, observation 0470).
6. Les règles de gouvernance n'atteignent une session que si son dossier contient le fichier (section 9).
7. Les droits par défaut de Supabase local restent plus larges que ceux de la production : un test vert en local ne prouve pas l'état de la production, d'où les relevés de comparaison.

## 8. Décisions à valider par Jérémy
1. Diff A de `vercel.json` (`git.deploymentEnabled`), et le diff B (garde de build) en seconde barrière.
2. Relevé, en lecture seule dans le tableau de bord Vercel, des variables `VITE_SUPABASE_*` par portée.
3. `npm run dev` vers la base locale par défaut et `dev:prod` explicite, avec mise à jour du CLAUDE.md.
4. Retrait du repli de production en développement dans `src/` (lot à part, code partagé).
5. Sort du rôle `cli_login_postgres` et méthode d'export retenue.
6. Barrière contre les essais en production (contrôle au lint ou hook samper-mods), proposée par l'observation 0470.
7. Diffusion des règles aux sessions ouvertes (section 9).

## 9. Comment les sessions reçoivent les règles
- `.claude/rules/gouvernance-sessions.md` n'a pas de filtre de chemin : Claude Code le charge au démarrage de toute session ouverte sur un dossier qui contient le fichier.
- Aujourd'hui, seul ce worktree le contient. Il atteindra le dossier principal et les nouveaux worktrees à la fusion dans `main`. Un worktree créé avant la fusion ne l'a pas tant qu'il ne fusionne pas `main`.
- Une session déjà ouverte ne relit pas les règles en cours de route : elle les reçoit par un message (SendMessage, ou Jérémy dans le chat) ou à son redémarrage.
- La règle centrale (« Aucun essai en prod ») est déjà dans l'index de mémoire du projet, chargé par toute session du projet, worktrees compris. La copie dans `.claude/rules/` la rend visible aussi aux sessions qui n'ont pas cette mémoire.
- Proposition : à la fusion, Jérémy envoie une ligne aux sessions ouvertes (dont la session Carte QR du dossier principal) pour qu'elles lisent le fichier.

## 10. État de sécurité des previews
Aucune protection n'est active. `vercel.json` n'a pas de section `git`, aucune garde de build n'est branchée, les variables Preview n'ont pas été relevées. La branche n'a jamais été poussée : aucune preview n'existe. Ordre corrigé avant tout push : `P0-A.1-04-PROTECTIONS-2026-12-03.md`, section 1.

## 11. Backlog P0-B proposé
`P0-B-BACKLOG-2026-12-03.md` : les dix tickets demandés (historiques à la suppression d'un compte, affectations entre maisons, motifs d'absence, `SECURITY DEFINER` pour `anon` puis pour les comptes connectés, SOP, RH et documents sensibles, organisations et adhésions, consultant et support, audit final) et six constats de P0-A.1 (P0-B-11 à P0-B-16). Aucune révocation en masse : chaque fonction est examinée selon son usage.

## 12. Diff

Commit local unique sur `hi-p0a1-sandbox` (ce rapport en plus) :

```
.claude/rules/gouvernance-sessions.md              |  40 ++++
.gitignore                                         |   1 +
devenv/README.md                                   |  55 +++--
devenv/scripts/comparer-schema.mjs                 |  48 +++-
devenv/scripts/generer-donnees.mjs                 |   2 +
devenv/scripts/parametres-tests.mjs                |  20 ++
devenv/scripts/supabase-local.mjs                  |  40 ++--
devenv/scripts/verifier-reproductibilite.mjs       |  40 +++-
devenv/simulacre/simulacre.mjs                     | 198 +++++++++++++++
devenv/supabase/config.jsonc                       |  13 +-
.../20261203000000_stockage_politiques.sql         | 130 ++++++++++
.../20261203000001_pg_net_liste_blanche.sql        |  48 ++++
.../supabase/stockage-production-2026-12-03.json   |  26 ++
devenv/tests/bilan-rapporteur.mjs                  |  35 +++
devenv/tests/outils.mjs                            |  20 ++
devenv/tests/preview.test.mjs                      |  49 ++++
devenv/tests/reseau.test.mjs                       | 104 ++++++++
devenv/tests/rls.test.mjs                          |  11 +-
devenv/tests/simulacre.test.mjs                    | 127 ++++++++++
devenv/tests/stockage.test.mjs                     | 265 +++++++++++++++++++++
devenv/vite-garde-localdb.mjs                      | 106 ++++++++-
.../INCIDENT-2026-12-02-ESSAI-SQL-CARTE-QR.md      |  42 ++++
.../P0-A.1-04-PROTECTIONS-2026-12-03.md            | 132 ++++++++++
docs/human-intelligence/P0-B-BACKLOG-2026-12-03.md |  33 +++
e2e/bilan-rapporteur.mjs                           |  37 +++
e2e/parcours.e2e.mjs                               |  78 ++++--
e2e/playwright.config.mjs                          |   3 +-
package.json                                       |   9 +-
scripts/garde-preview.mjs                          |  35 +++
29 files changed, 1660 insertions(+), 87 deletions(-)
```

## 13. GO ou NO-GO pour clore P0-A

**GO pour clore P0-A**, aux conditions suivantes :
1. Validation du fondateur et de l'architecte produit sur ce rapport.
2. Aucune branche du chantier n'est poussée avant la décision 1 de la section 8 et l'ordre corrigé des previews.
3. La protection de `npm run dev` (décision 3) est décidée avant P0-B, ou explicitement reportée avec ce risque accepté.
4. Les règles de gouvernance sont diffusées aux sessions ouvertes à la fusion (section 9).

Tout ce que P0-A.1 demandait en local est fait et vérifié. Ce qui reste touche Vercel, le code partagé ou la production : ce sont des décisions, pas du travail en retard.
