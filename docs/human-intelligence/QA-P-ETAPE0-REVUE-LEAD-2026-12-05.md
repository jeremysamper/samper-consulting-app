# QA-P, étape 0 (points 2 à 6) : revue du Lead (05.12.2026)

Livraison relue : `QA-P-ETAPE0-2026-12-05.md`, commits `0e426984`, `94e106df`, `edadd39c`, `39fd0a73`, `ccacaa09`, `e8bf6fa7`, `e7428821`, `356b1623` et `364b675a` sur `hi-integration`.

## 1. Verdict

Les points 2 à 6 de l'étape 0 sont acceptés. Je pousse `hi-integration` après cette revue (L-QAP0-8). Les points 8 et 9 attendent Jérémy (section 4).

## 2. Ce que j'ai vérifié moi-même

- **Fusion** : `0e426984` a pour parents `6960e9b2` (premier) et `d7e6d3a7`. Aucun rebasage.
- **Garde Vercel** : le `vercel.json` de `HEAD` porte `git.deploymentEnabled` avec `hi-b1qa`, `hi-*`, `hi/**` et `feat/hi-*` à `false`. `hi-integration` répond à `hi-*`.
- **Fichiers intouchables** : `git diff 6960e9b2 HEAD` est vide sur `api/`, `supabase/functions/` et `components/`, et vide sur les cinq fichiers de D12. `vite.config.js` garde `registerType: 'prompt'` et les mêmes `globPatterns`.
- **Bilan du troisième lancement** (`devenv/.batterie/2026-12-05_17-41-23/bilan.json`) : code 0, aucun échec, aucun verrou mortel, 28 commandes. Aux deux passages : 1834 sur 1834 (190 fichiers), 308 sur 308 et 77 sur 77, 19 sur 19, 52 sur 52. Les notes ne sont que des changements de liste : 20 fichiers unitaires d'`origin/main` entrent, 7 changent de nombre, 2 fichiers de la chaîne gagnent un test. Rien ne sort de la référence.
- **Copie de travail** : `core.autocrlf=true` dans ce worktree. La cause CRLF des trois empreintes est vraisemblable et prouvée par la livraison (conversion en LF puis retour, arbre propre).
- **État rendu** : verrou libre, arbre propre. La base locale est dans l'état intégré, pas en G1G2 : c'est attendu à cette étape.

## 3. Décisions de la section 11

| N° | Décision |
| --- | --- |
| L-QAP0-1 | Accepté : `ecrituresRevues`, une écriture littérale nommée à l'espace près, avec sa raison, une seule fois. QAP0-3 est noté : H11a et H13 ont mêlé données et DDL avant leur mise en production. Le contrôle de devenv l'aurait vu plus tôt si ces lots étaient passés par lui. |
| L-QAP0-2 | Accepté : ordre du manifeste aligné sur celui de la production, copies renumérotées. |
| L-QAP0-3 | Accepté : l'intervention A se compare à `avant-m6`. Le plan (section 4.6, point 4) est corrigé dans le prochain lot. |
| L-QAP0-4 | Accepté : neuf entrées en `documentee`. R-01 de l'intervention A donne les versions des lots H, confirme `20261205090452` pour RH-R1, et dit comment les bons cadeaux sont inscrits (posés sans ligne d'historique). |
| L-QAP0-5 | Accepté : QALE-2 tel que livré. Ordre des retours : `20261205e`, `20261205c`, P0-B-23, P0-B-11. |
| L-QAP0-6 | Accepté : deux règles distinctes dans la démo, sans fusion. Une fusion éventuelle se fera dans un lot séparé. |
| L-QAP0-7 | Accepté : les effets attribués à la main sont acceptés comme constatés. L'outillage de QAP0-1 va en B2. |
| L-QAP0-9 | Accepté : normalisation des CR dans les tests, pas de `.gitattributes`. Un `.gitattributes` partagé ferait apparaître comme modifiés les fichiers SQL des autres worktrees, chantiers parallèles compris. Le prochain lot normalise aussi les trois comparaisons fragiles de QAP0-4 (`devenv/tests/outils.mjs:136`, `planning-garde-chevauchement.test.mjs:661`, `planning-sans-b02a.test.mjs:44`), comme les gardes des migrations le font déjà. |
| L-QAP0-10 | Accepté : attendus alignés sur la production (trois clés RESTRICT de RH-R1, bucket privé `controles-photos` de H13). |
| L-QAP0-11 | Accepté : l'écart écrit à la livraison de P0-B-22 est clos par le `defaultRoles` d'`origin/main` du 27.11.2026. L'écran de la gouvernante suit la base. |
| L-QAP0-12 | Pris acte. Le troisième lancement est un lancement complet après correction, et c'est lui qui compte. QAP0-5 rejoint QA-B11 : si un échec du premier passage revient, la batterie ajoute un échauffement du serveur de développement avant `test:e2e`. |
| L-QAP0-8 | Accepté. Je pousse `hi-integration` et je vérifie qu'aucun déploiement n'est créé : c'est la relecture de la protection (point 7). |

## 4. Points 7 à 9

- **Point 7 (protection des previews)** : relu par le push de cette revue, section 5.
- **Point 8 (sauvegarde du jour)** : Jérémy la vérifie dans le tableau de bord Supabase, rubrique des sauvegardes du projet.
- **Point 9 (relevés de l'intervention A)** : lectures seules en production, sur l'accord écrit de Jérémy, comparées à `avant-m6`.
- **Rappel DJ-QA-5** : sur `hi-integration`, `npm run dev` lance la base locale. La section « Commands » du CLAUDE.md devra le dire avant que la chaîne n'arrive sur `main`.

## 5. Relecture de la protection

Le push de cette revue sert de relecture : le SHA poussé ne doit créer aucun déploiement Vercel. Je le vérifie juste après le push, et le résultat figure dans la revue suivante.

## 6. Suite pour P0-B1

Un petit lot sur `hi-integration`, sans attendre l'intervention A :
1. correction du plan pour L-QAP0-3 ;
2. normalisation des trois comparaisons de QAP0-4 (L-QAP0-9) ;
3. batterie en deux passages, `--enregistrer` si la liste change, livraison avec point d'arrêt.

Fin de la revue de l'étape 0 de QA-P.
