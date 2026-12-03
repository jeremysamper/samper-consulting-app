# Base locale isolée (lots P0-A et P0-A.1)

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
npm.cmd run dev:localdb
```

L'application s'ouvre sur http://127.0.0.1:5175/vite-index.html. Le studio de la base locale est sur http://127.0.0.1:54323 et les courriels de test arrivent sur http://127.0.0.1:54324.

5. En fin de journée :

```powershell
npm.cmd run db:stop
```

`npm.cmd run dev` et `npm.cmd run dev:vite` restent l'ancien mode : ils travaillent sur la base de production. Pour travailler en local, il faut toujours `dev:localdb`. La protection de ces commandes est proposée, pas appliquée : `docs/human-intelligence/P0-A.1-04-PROTECTIONS-2026-12-03.md`.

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
| `npm.cmd run test:rls` | Les gardes, les droits d'accès avec de vrais comptes, la migration avec retour arrière, les règles des fichiers stockés, le simulacre, les protections réseau, la garde des previews. |
| `npm.cmd run test:e2e` | Les parcours dans le navigateur, sans aucune requête hors de la machine, et la garde du mode localdb. |
| `npm.cmd run db:comparer-schema` | La base locale a exactement la structure de référence, buckets et règles des fichiers stockés compris. |
| `npm.cmd run db:reproductibilite` | Deux remises à zéro avec les paramètres des tests donnent la même base (structure, données, stockage, paramètres inscrits). |

`test:rls` et `test:e2e` finissent par un bilan : réussis, échoués, ignorés, todo. Un test ignoré fait échouer la commande. Deux tests sont marqués « todo » (préfixe « P0-B : ») : ce sont deux défauts connus de la production, gardés visibles pour le lot P0-B ; tout autre todo fait échouer la commande. Les parcours qui dépendent du jour (pointage, absences en cours) posent leur propre ligne, datée par le serveur, et la retirent à la fin.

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
- `vite-garde-localdb.mjs` : en mode `localdb`, Vite refuse une base distante et refuse de construire ; dans les autres modes, il ne fait rien.
- `e2e/garde-reseau.mjs` : le navigateur des parcours coupe toute requête hors de la machine et fait échouer le test.
- `supabase/migrations/20261203000001_pg_net_liste_blanche.sql` : `pg_net` ne part que vers le simulacre ; toute autre adresse lève une exception avant d'entrer dans la file.
- `vite-garde-localdb.mjs` en mode `localdb` : les adresses de production de `src/` sont réécrites vers la machine, la politique de contenu n'autorise que la base locale, et toute navigation vers un hôte non local est annulée.

## Limites connues

- Les fonctions Edge ne tournent pas en local : l'IA et les envois par mail ne répondent pas ; les notifications et les SMS appelés par la base arrivent au simulacre.
- Les trois tâches planifiées de la production ne sont pas reproduites. Les règles des fichiers stockés le sont (`supabase/migrations/20261203000000_stockage_politiques.sql`).
- L'ancienne application (`/index.html`) charge ses bibliothèques depuis des CDN publics : sous la garde, elle ne démarre pas entièrement.
- Les conteneurs Docker gardent une sortie réseau (mesurée le 03.12.2026 vers un écouteur factice du poste). `pg_net` est filtré par la base et aucune fonction ni valeur par défaut du schéma ne vise un hôte externe (test `base.test.mjs`), mais ce n'est pas un blocage réseau.
- `vite.config.js` importe `devenv/vite-garde-localdb.mjs` : le dossier `devenv/` doit rester envoyé à Vercel (ne pas l'ajouter à `.vercelignore`).
