# QA-P, étape 0, lot de suite : revue du Lead (05.12.2026)

Livraison relue : `QA-P-ETAPE0-SUITE-2026-12-05.md`, commits `843418ef`, `f7d46295`, `5c373bdd`, `55c4060f` et `f3746320` sur `hi-integration`.

## 1. Verdict

Le lot est accepté (L-QAPS-4). Je pousse `hi-integration` après cette revue et je vérifie qu'aucun déploiement n'est créé. La suite de l'étape 0 attend Jérémy : sauvegarde du jour (point 8) et accord pour les relevés de l'intervention A (point 9).

## 2. Ce que j'ai vérifié moi-même

- **Périmètre** : `git diff --stat ea06e550 HEAD` ne touche que neuf fichiers. Ce sont `devenv/` (deux scripts de relevés, trois fichiers de tests), le plan B1-QA, le document de livraison et les deux parcours PWA de l'inventaire validé. Rien dans `src/`, `api/`, `supabase/functions/`, `supabase/migrations/`, `components/`, `vite.config.js` ou `vercel.json`.
- **Comparaisons sans CR** (`f7d46295`) : les trois sites de QAP0-4 passent à `md5(replace(pg_get_functiondef(...), chr(13), ''))`, la forme des relevés et des gardes des migrations. Le reste de chaque expression est inchangé (déclencheurs, droits, définitions des déclencheurs).
- **Plan et textes imprimés** (`843418ef`, `5c373bdd`) : la section 4.6 point 4 et la section 5.1 se lisent en `avant-m6`.
  - `INTERVENTIONS.A` du script compare bien R-02 à R-07, R-13, R-15 et R-18 dans cet état.
  - Les sept fonctions attendues pour R-02 sont créées par trois migrations de M1 à M5 : `20261203_hotel_affectation_garde`, `20261203_documents_ecriture_droits` et `20261204_documents_fichiers_orphelins`.
  - Aucune fonction de M6 et au-delà n'est dans la liste attendue : `absence_motif_corriger` et `shifts_verif_affectation` restent hors de l'état.
  - Dans `releves-attendus.json`, seuls changent les trois textes et le champ `commit` : aucune empreinte ne bouge.
- **Bilan du second lancement** (`devenv/.batterie/2026-12-05_21-03-54/bilan.json`) : code 0, aucun échec, aucun verrou mortel, 28 commandes (14 par passage), options `--passages=2 --generations --enregistrer`.
  - Une seule note : la référence réenregistrée. `git status` est vide : la liste des tests n'a pas changé.
  - Journaux des deux passages : unit 1834 sur 1834, e2e 19, pwa 52.
  - `test:rls` donne les mêmes lignes de résumé qu'au troisième lancement de l'étape 0 (`17-41-23`) : 328 tests, 315 réussis, 13 todo, puis 102 sur 102. Le document les reprend sous la forme « 308 et 77 » utilisée depuis l'étape 0. Rien ne change entre les deux lancements.
- **État rendu** : verrou libre, arbre propre.

## 3. Décisions de la section 8

| N° | Décision |
| --- | --- |
| L-QAPS-1 | Accepté. Laisser « aucune ligne » imprimé au-dessus de R-02 aurait fait arrêter à tort, pendant l'intervention A, les migrations déjà en production qui créent ces sept fonctions. Corriger les textes imprimés avec le plan relève du même point 1. |
| L-QAPS-2 | Accepté. `REQUETE_INVENTAIRE` compare deux reconstructions depuis les mêmes fichiers dans la même copie de travail : les CR sont les mêmes des deux côtés. Elle se normalise le jour où un test recrée une fonction installée par un autre chemin. |
| L-QAPS-3 | Accepté. Un parcours qui admet deux issues doit les lire sans attendre, et `evaluateAll` le fait. Le premier lancement rouge est rapporté tel quel, et c'est le second qui compte. Une réserve, QAPS-1, sans effet sur le verdict : la quantité et le libellé « en cours » se lisent en deux appels. Si l'écran relit l'inventaire entre les deux, l'annotation du constat R3 décrit un état mêlé. Aucune assertion n'en dépend. P3, en B2 : lire les deux dans un seul `page.evaluate` si le constat sert un jour de preuve. |
| L-QAPS-4 | Accepté : le lot entier. |

## 4. Suite

- **Jérémy** : point 8, la sauvegarde du jour dans le tableau de bord Supabase. Point 9, l'accord écrit pour les relevés de l'intervention A, en lecture seule, comparés à `avant-m6` par `releves-attendus.mjs comparer A`.
- **P0-B1** : rien de nouveau avant le point 9. Après l'accord, l'intervention A suit la section 5.1 du plan.
- **Rappel DJ-QA-5** : la section « Commands » du CLAUDE.md, avant l'arrivée de la chaîne sur `main`.

## 5. La production a bougé

Relu à la vérification du push : le déploiement de production n'est plus celui de `6960e9b2`. Depuis le 05.12.2026 vers 21 h 47, c'est `dpl_2rBLbwLgjcVfEu2v8wjUvXp1zCRL`, commit `af8a0f36` sur `main` (« couleur du matin et du soir sur les horaires »), venu d'un autre chantier.

- **Contenu** : un seul commit après `6960e9b2`, son parent. Front seul : cinq fichiers de `src/modules/planning/`, dont un test. Aucune migration, aucune route, aucune fonction Edge.
- **Effet sur l'intervention A** : aucun. Elle ne relit que la base, et `af8a0f36` n'y écrit rien. Le point 9 n'est pas bloqué.
- **Effet sur la chaîne** : `hi-integration` ne contient pas ce commit. Mise en production telle quelle, elle retirerait les couleurs du planning. La chaîne touche trois des cinq fichiers (`MonPlanning.jsx`, `Planning.jsx`, `planningModeles.js`). `git merge-tree` sur `HEAD` et `af8a0f36` donne un arbre sans conflit, mais une fusion propre ne prouve pas que les deux changements cohabitent à l'écran.
- **Décision L-QAPS-5** : P0-B1 fusionne `af8a0f36` dans `hi-integration` (fusion, pas de rebasage), relit à l'écran que les couleurs du matin et du soir tiennent avec les changements de planning de la chaîne, puis lance une batterie en deux passages. Livraison avec point d'arrêt. Avant toute mise en production de la chaîne, la base de `hi-integration` se relit contre le déploiement de production du jour.

Fin de la revue du lot de suite de l'étape 0 de QA-P.
