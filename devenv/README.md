# Base locale isolée (lots P0-A, P0-A.1 et P0-B1-E1)

Ce dossier fait tourner l'application sur une copie vide de la base, sur cette machine seulement. La structure vient de la production. Les données sont inventées : aucune personne réelle, aucune adresse réelle.

Rien ici ne lit ni n'écrit la base de production. Les scripts refusent de démarrer s'ils voient une adresse distante, un projet lié ou une clé de production.

## Ce qu'il faut avoir

- Docker Desktop, ouvert (l'icône de la baleine est fixe).
- Node 22.
- Les dépendances installées : `npm.cmd install`.

## Démarrer la journée

1. Ouvrir Docker Desktop et attendre qu'il soit prêt.
2. Démarrer la base locale :

```powershell
npm.cmd run db:local
```

3. La première fois, ou pour repartir de données neuves :

```powershell
npm.cmd run db:reset:local
```

`db:reset:local` cale les données sur la semaine en cours : c'est le jeu de démonstration. Pour les tests automatiques, `npm.cmd run db:reset:tests` utilise des paramètres figés (`scripts/parametres-tests.mjs` : référence 2026-12-07, graine 20261202, taille 8), donc les mêmes données quel que soit le jour. Les paramètres du dernier semis sont inscrits dans la table `devenv.identite`.

4. Lancer l'application sur la base locale :

```powershell
npm.cmd run dev
```

`npm.cmd run dev` et `npm.cmd run dev:localdb` font la même chose. L'application s'ouvre sur http://127.0.0.1:5175/vite-index.html. Le studio de la base locale est sur http://127.0.0.1:54323 et les courriels de test arrivent sur http://127.0.0.1:54324.

5. En fin de journée :

```powershell
npm.cmd run db:stop
```

## Les commandes de développement (lot P0-B1-E1)

Aucune commande locale ne vise la production. Il n'existe pas de `dev:prod`.

| Commande | Cible | Adresse |
|---|---|---|
| `npm.cmd run dev` | base locale (même chose que `dev:localdb`) | http://127.0.0.1:5175/vite-index.html |
| `npm.cmd run dev:localdb` | base locale | http://127.0.0.1:5175/vite-index.html |
| `npm.cmd run dev:demo` | démo isolée, sans base | http://127.0.0.1:5176/demo.html |
| `npm.cmd run dev:vite` | démo isolée, sans ouvrir de page | http://127.0.0.1:5176/demo.html |
| `npm.cmd run preview` | build de démo isolé (`dist-demo/`), puis son aperçu | http://127.0.0.1:4176/demo.html |
| `npm.cmd run build` | build de production (Vercel), inchangé | `dist-vite/` |

La garde de cible (`vite-garde-cible.mjs`, branchée dans `vite.config.js`) arrête Vite avec un message dans tous les autres cas, même lancé directement (`npx vite`, `node node_modules/vite/bin/vite.js`, anciennes entrées de `.claude/launch.json`) : sans mode, en mode `production` ou `development`, `vite preview` du build de production. Une seule session à la fois utilise la base locale (port 5175 et verrou, voir plus bas) ; les autres travaillent sur la démo, dont le port n'est pas fixe (5176 ou le suivant libre).

En mode démo, sur toutes les routes :
- `/`, `/index.html`, `/vite-index.html` et toute adresse inconnue (que Vite servirait par `index.html`) renvoient vers `/demo.html` ; les pages publiques (`/carte/`, `/commande/`, `/chambre/`, `/reserver/`, `/table/`) restent servies, sans rien joindre ;
- le code de `src/`, l'ancienne application (`components/`) et les fichiers de `public/` sont servis avec leurs adresses de production remplacées par une adresse morte (`http://127.0.0.1:9`) ; les fichiers sur le disque ne changent pas ;
- une politique de contenu ferme les connexions hors de la page, un script coupe les navigations vers un hôte non local (liens, OAuth, `window.open`), et `/sw.js` est remplacé par un service worker qui vide ses caches et se retire ;
- une variable `VITE_` du terminal ou d'un fichier `.env` qui désigne un projet Supabase distant, ou qui porte une clé secrète, arrête Vite : la démo n'en lit aucune.

L'aperçu (`vite preview`) ne sert que `dist-demo/`, et seulement si le build porte le marqueur `.samper-cible.json` et ne contient aucune adresse de production. `dist-vite/` ne se sert jamais en local.

Le diagnostic d'un incident de production ne passe par aucun serveur local : lecture seule de la base et des journaux, l'app en ligne avec Jérémy, puis reproduction sur la base locale ou la démo (`docs/human-intelligence/P0-B1-PLAN-2026-12-03.md`, section 6.2).

Les tests hors ligne du service worker de l'application réelle n'ont plus de commande locale : `npm.cmd run preview` sert la démo. Voir `docs/human-intelligence/P0-B1-E1-LIVRAISON-2026-12-03.md`.

## Le verrou de la base locale

Une seule pile locale sert tous les dossiers de travail du poste. Le verrou empêche une session de remettre la base à zéro pendant qu'une autre s'en sert. Il est écrit hors des dossiers de travail (`~/.samper-hi-local/`), commun à tous les worktrees, et le propriétaire est le dossier de travail.

```powershell
npm.cmd run db:verrou
npm.cmd run db:reserver -- --motif="tests du lot" --heures=4
npm.cmd run db:liberer
```

- `db:reset:tests`, `db:reset:local`, `db:stop` et `db:reproductibilite` prennent le verrou le temps de la commande, et refusent de partir quand un autre dossier le tient.
- `test:rls`, `test:e2e` et `dev:localdb` refusent de partir quand un autre dossier le tient, sans le prendre : une session qui travaille longtemps sur la base le réserve, puis le libère.
- Un verrou expiré se reprend seul. `npm.cmd run db:liberer -- --forcer` retire le verrou d'un autre dossier : seulement sur décision de Jérémy.

C'est une coordination entre sessions, pas une barrière de sécurité.

## Simulacre des notifications et des SMS

Les fonctions de la base qui appelaient l'Edge Function `notifications` ou une passerelle SMS visent en local `http://host.docker.internal:54399`. Le simulacre y répond comme le service, sans rien retransmettre, et écrit chaque appel dans `devenv/.simulacre/journal.jsonl` (secrets et numéros masqués, non versionné).

```powershell
npm.cmd run simulacre:demarrer
npm.cmd run simulacre:etat
npm.cmd run simulacre:nettoyer
npm.cmd run simulacre:arreter
```

Il n'écoute que sur 127.0.0.1 ; Docker Desktop lui transmet les appels des conteneurs. Toute autre destination de `pg_net` est refusée par la base (voir Les gardes).

## Comptes de test

Mot de passe de tous les comptes : `local-test-2026`. Il n'existe que dans la base locale.

| Compte | Rôle | Maison |
|---|---|---|
| consultant@samper.test | consultant | Alpha et Bêta |
| patron.multi@samper.test | patron | Alpha et Bêta |
| patron@alpha.test | patron | Alpha |
| resp.cuisine@alpha.test | resp_cuisine | Alpha |
| cuisinier@alpha.test | cuisinier | Alpha |
| cuisiniere.b@alpha.test | cuisinier (en vacances la semaine de référence) | Alpha |
| serveur@alpha.test | serveur | Alpha |
| hote@alpha.test | hote | Alpha |
| praticien.spa@alpha.test | praticien_spa | Alpha |
| desactive@alpha.test | cuisinier, compte désactivé | Alpha |
| patron@beta.test | patron | Bêta |
| resp.cuisine@beta.test | resp_cuisine | Bêta |
| cuisinier@beta.test | cuisinier | Bêta |
| receptionniste@beta.test | receptionniste | Bêta |
| gouvernante@beta.test | gouvernante | Bêta |
| femme.chambre@beta.test | femme_de_chambre | Bêta |
| technicien@beta.test | technicien | Bêta |
| sans.etablissement@samper.test | cuisinier, sans maison | aucune |
| sans.profil@samper.test | compte sans profil | aucune |

Maison Alpha est un restaurant, Maison Bêta un hôtel. Les horaires couvrent quatre semaines autour de la semaine de référence (deux avant, une après), avec les contrats et quelques absences. Aux tailles supérieures à 8, chaque maison est complétée par une équipe sans compte de connexion.

Pour une équipe plus grande (8, 20, 40, 80 ou 150 personnes par maison) :

```powershell
node devenv/scripts/supabase-local.mjs reinitialiser --taille=40
```

## Vérifier

| Commande | Ce qu'elle vérifie |
|---|---|
| `npm.cmd run garde:local` | La configuration est locale, rien n'est lié à un projet distant. |
| `npm.cmd run db:reset:tests` | Remet la base à zéro avec les paramètres figés des tests. À lancer avant `test:rls` et `test:e2e`. |
| `npm.cmd run test:rls` | Les gardes, les droits d'accès avec de vrais comptes, la migration avec retour arrière, les règles des fichiers stockés, le simulacre, les protections réseau, la garde des builds Vercel, la garde de cible de Vite, le verrou. |
| `npm.cmd run test:e2e` | Les parcours dans le navigateur, sans aucune requête hors de la machine, et la garde du mode localdb. |
| `npm.cmd run db:comparer-schema` | La base locale a exactement la structure de référence, buckets et règles des fichiers stockés compris. |
| `npm.cmd run db:reproductibilite` | Deux remises à zéro avec les paramètres des tests donnent la même base (structure, données, stockage, paramètres inscrits). |

`test:rls` et `test:e2e` finissent par un bilan : réussis, échoués, ignorés, todo. Un test ignoré fait échouer la commande. Les tests marqués « todo » (préfixe « P0-B : ») sont des défauts connus, gardés visibles pour le lot P0-B jusqu'à leur correctif réel ; tout autre todo fait échouer la commande. Les parcours qui dépendent du jour (pointage, absences en cours) posent leur propre ligne, datée par le serveur, et la retirent à la fin.

## Mettre à jour la structure de référence

L'export de la structure se fait hors du dépôt, dans un dossier daté, par Jérémy (jamais par une session) :

- Méthode recommandée : depuis son propre terminal, `pg_dump --schema-only` (ou `supabase db dump --db-url`) avec la chaîne de connexion du tableau de bord, mot de passe tapé par lui, jamais écrit dans un fichier. Lecture seule, aucun rôle créé.
- Méthode tolérée : le CLI lié au projet (`supabase db dump --linked`). Il crée ou réactive en production le rôle `cli_login_postgres` (connexion permise, membre de `postgres`, sans superutilisateur ni contournement des règles d'accès) et lui donne un mot de passe temporaire. Le rôle reste entre deux exports, sans connexion possible une fois le mot de passe expiré. Relevé du 03.12.2026 : expiré depuis le 02.12.2026 à 21 h 54 UTC. Ne pas le supprimer ni toucher ses droits (écriture en production, décision de Jérémy) ; sa vérification est au backlog P0-B.

Les règles des fichiers stockés ne sont pas dans cet export : relevé à part, en lecture seule, dans `supabase/stockage-production-<date>.json`, comparé par `db:comparer-schema`.

Puis :

```powershell
npm.cmd run db:nettoyer-schema -- "C:\chemin\vers\le\dossier\daté"
npm.cmd run db:reset:tests
npm.cmd run db:comparer-schema
```

Le nettoyage remplace les adresses de production par des adresses locales et refuse le fichier s'il reste une adresse externe, une clé ou un mot de passe.

## Les gardes

- `scripts/garde-local.mjs` : refuse une adresse distante, les options `--linked`, `--remote`, `--db-url`, `--project-ref`, les commandes `link`, `push`, `deploy`, une configuration liée, un secret dans les fichiers semés. Avant toute remise à zéro, elle lit le marqueur de la base pour vérifier qu'il s'agit bien de la base locale.
- `scripts/reseau-local.mjs` : les tests Node ne peuvent joindre que la machine.
- `vite-garde-cible.mjs` : tout serveur Vite exige le mode `localdb` ou `demo` ; l'aperçu, le mode `demo` seul ; le mode `demo` est isolé sur toutes les routes ; le build de production n'est pas touché (voir Les commandes de développement).
- `vite-garde-localdb.mjs` : en mode `localdb`, Vite refuse une base distante et refuse de construire ; dans les autres modes, il ne fait rien.
- `scripts/verrou.mjs` : le verrou de la base locale (voir plus haut).
- `../scripts/garde-preview.mjs` : garde des builds Vercel, proposée et non branchée (refus de toute preview, production depuis main avec des variables cohérentes).
- `e2e/garde-reseau.mjs` : le navigateur des parcours coupe toute requête hors de la machine et fait échouer le test.
- `supabase/migrations/20261203000001_pg_net_liste_blanche.sql` : `pg_net` ne part que vers le simulacre ; toute autre adresse lève une exception avant d'entrer dans la file.
- `vite-garde-localdb.mjs` en mode `localdb` : les adresses de production de `src/` sont réécrites vers la machine, la politique de contenu n'autorise que la base locale, et toute navigation vers un hôte non local est annulée.

## Limites connues

- Les fonctions Edge ne tournent pas en local : l'IA et les envois par mail ne répondent pas ; les notifications et les SMS appelés par la base arrivent au simulacre.
- Les trois tâches planifiées de la production ne sont pas reproduites. Les règles des fichiers stockés le sont (`supabase/migrations/20261203000000_stockage_politiques.sql`).
- L'ancienne application (`/index.html`) charge ses bibliothèques depuis des CDN publics : sous la garde, elle ne démarre pas entièrement.
- Les conteneurs Docker gardent une sortie réseau (mesurée le 03.12.2026 vers un écouteur factice du poste). `pg_net` est filtré par la base et aucune fonction ni valeur par défaut du schéma ne vise un hôte externe (test `base.test.mjs`), mais ce n'est pas un blocage réseau.
- `vite.config.js` importe `devenv/vite-garde-localdb.mjs` et `devenv/vite-garde-cible.mjs` : le dossier `devenv/` doit rester envoyé à Vercel (ne pas l'ajouter à `.vercelignore`).
- Un ancien service worker enregistré sur l'origine choisie (par exemple un ancien `vite preview` du build de production sur le port 4173) peut servir une première page depuis son cache avant d'être remplacé par celui qui se retire. Les ports de la démo (5176, 4176) n'ont jamais servi le build de production ; en cas de doute, vider les données du site dans le navigateur.
- Plusieurs sessions sur des bases locales séparées (ports réglables, piles Docker distinctes, profils de données) : décrit, pas construit (`docs/human-intelligence/P0-B1-E1-LIVRAISON-2026-12-03.md`).
