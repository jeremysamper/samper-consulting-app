# QA-P, L-QAPS-5 : revue du Lead (05.12.2026)

Livraison relue : `QA-P-L-QAPS-5-2026-12-05.md`, commits `dab09845`, `b5490cb9` et `c2bf41d0` sur `hi-integration`.

## 1. Verdict

Le lot est accepté (L-QAPS-9). `hi-integration` contient maintenant le front en production (`af8a0f36`) et la chaîne. Je pousse après cette revue et je vérifie qu'aucun déploiement n'est créé.

## 2. Ce que j'ai vérifié moi-même

- **Fusion** : `dab09845` a pour parents `935488de` (premier) et `af8a0f36`. Aucun rebasage.
- **Les deux côtés gardés** :
  - `git diff --stat 935488de dab09845` est identique à `git diff --stat 6960e9b2 af8a0f36` : cinq fichiers, 56 lignes ajoutées et 8 retirées.
  - Sur `src/modules/planning/`, `git diff --stat af8a0f36 dab09845` est identique à `git diff --stat 6960e9b2 935488de` : 28 fichiers, 1003 lignes ajoutées et 143 retirées.
  - La fusion n'ajoute ni ne retire rien au-delà des deux côtés.
- **Contenu d'`af8a0f36`** : `momentHoraire` et `fondMoment` sont des fonctions pures (bascule à 15 h, jetons `--svc-midi-bg` et `--svc-soir-bg`). Aucun appel à la base, aucune route.
- **Périmètre du lot** : en plus de la fusion, une ligne dans `devenv/tests/attendus-batterie.json` et le document. Aucune migration. Rien dans `api/`, `supabase/functions/`, `components/`, `vite.config.js` ou `vercel.json`. La sonde du constat n'est pas commitée.
- **Bilan** (`devenv/.batterie/2026-12-05_21-51-51/bilan.json`) : code 0, aucun échec, aucun verrou mortel, 28 commandes, toutes à code 0.
  - Deux notes : `momentHoraire.test.mjs` absent de la référence, puis la référence réenregistrée. Le diff de `b5490cb9` tient en une ligne.
  - Journaux des deux passages : unit 1839 sur 1839 ; `test:rls` 328 tests, 315 réussis, 13 todo, puis 102 sur 102 ; e2e 19 ; pwa 52.
- **État rendu** : verrou libre, arbre propre.

## 3. Décisions de la section 7

| N° | Décision |
| --- | --- |
| L-QAPS-6 | Accepté : une fusion sans retouche, qui laisse `af8a0f36` lisible tel quel dans l'histoire de la branche. |
| L-QAPS-7 | Accepté, limites comprises. Les cases « en poste », la sélection et la bascule à 15:00 pile ne changent pas avec la fusion ; le test unitaire couvre la bascule. Le premier lancement rouge de la sonde venait de la sonde elle-même, pas de l'écran (observation 0561). |
| L-QAPS-8 | Accepté : un seul lancement vert, et la référence ne change que pour `momentHoraire.test.mjs`. |
| L-QAPS-9 | Accepté : le lot entier. |
| L-QAPS-10 | Décision du Lead. VL, la génération qui joue le front en ligne dans les essais de compatibilité, est encore rebâtie depuis `6960e9b2`, alors que la production sert `af8a0f36`. Pour la base, les deux fronts sont équivalents : `af8a0f36` n'ajoute que des fonctions pures. Je l'accepte pour ce lot. Le prochain rebâtissage de VL part du commit que sert la production ce jour-là, relu sur Vercel le jour même, comme la base de `hi-integration` avant toute mise en production (section 5 de la revue précédente). |

## 4. Suite

- **Jérémy** : point 8, la sauvegarde du jour. Point 9, l'accord écrit pour les relevés de l'intervention A, en lecture seule, comparés à `avant-m6`. `af8a0f36` n'écrit rien en base : l'intervention A n'en dépend pas.
- **P0-B1** : rien de nouveau avant le point 9.
- **Rappel DJ-QA-5** : la section « Commands » du CLAUDE.md, avant l'arrivée de la chaîne sur `main`.

Fin de la revue de L-QAPS-5.
