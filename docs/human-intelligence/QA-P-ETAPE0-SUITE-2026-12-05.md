# QA-P, étape 0 : lot de suite de la revue (plan, comparaisons sans CR, batterie), point d'arrêt (05.12.2026)

Lot ouvert par la revue du Lead de l'étape 0 (`QA-P-ETAPE0-REVUE-LEAD-2026-12-05.md`, `ea06e550`, section 6). Branche `hi-integration`, worktree du même nom, partie de `ea06e550` (poussé par le Lead). Rien n'est poussé ici, rien n'est lu ni écrit en production, rien sur `main`, aucun stash, commits par chemins. Aucun fichier de `src/`, d'`api/`, de `supabase/functions/` ni de `components/` n'est touché.

Skill de travail de la session : `samper-supabase-specialist`.

## 1. Commits

| SHA | Contenu |
| --- | --- |
| `843418ef` | Point 1 : plan B1-QA corrigé pour L-QAP0-3 (section 4.6, point 4 ; section 5.1, R-02 et R-03) |
| `f7d46295` | Point 2 : trois comparaisons de corps de fonction sans CR (L-QAP0-9) |
| `5c373bdd` | Attendus imprimés de R-02, R-03 et R-07 alignés sur l'intervention A en `avant-m6` ; relevés recalculés (section 3) |
| `55c4060f` | Cause du premier lancement rouge : lecture sans attente de la quantité dans les deux parcours PWA de l'inventaire validé (section 5.1) |
| commit de cette livraison | Ce document |

## 2. Point 1 : le plan (L-QAP0-3)

`B1-QA-PLAN-2026-12-05.md` :
- Section 4.6, point 4 : la parité de l'intervention A se lit dans l'état local `avant-m6` (M1 à M5 et RH-R1 posées, avec les migrations d'`origin/main` du manifeste, rien de M6 à M15). `avant-chaine` reste la référence de l'intervention B. Les relevés nommés sont ceux que `releves-attendus.mjs` compare pour A : R-02 à R-07, R-13, R-15, R-18 (et non plus « R-03 à R-06 »).
- Section 5.1 : l'état de référence est écrit en tête. R-02 attendait « aucune ligne » : en `avant-m6`, ce sont les sept fonctions posées par M1 à M5 (`document_fichier_lisible`, `documents_garde_etablissement`, `documents_garde_fichier`, `documents_noter_retrait`, `documents_stockage_ecriture`, `hotel_verif_affectation`, `user_peut_ouvrir`), chacune à l'empreinte de l'état ; la règle de décision suit. R-03 se compare à `avant-m6`.

## 3. Les textes imprimés pour l'intervention A

En relisant la section 5.1, le même écart est apparu dans `devenv/scripts/releves-attendus.mjs` : `sql A` imprime, au-dessus de chaque requête, le texte de `ATTENDUS`. Pour R-02, il disait « aucune ligne avant la chaîne », alors que la comparaison (`comparer A`) attend déjà les sept fonctions de l'état `avant-m6`. Lu tel quel à l'intervention A, il aurait fait arrêter une migration à tort. Les textes de R-02, R-03 et R-07 disent maintenant ce qu'attend l'intervention A ; ceux de l'intervention B restent écrits.

`node devenv/scripts/releves-attendus.mjs calculer` : code 0, contrôles tous ok, journaux `devenv/.batterie/releves-2026-12-05T20-25-06/`. Dans `releves-attendus.json`, seuls changent ces trois textes et le champ `commit` (`f7d46295`, le script modifié n'était pas encore commité au moment du calcul) : aucune empreinte ne bouge. C'est une extension du point 1 que la revue ne nommait pas : décision L-QAPS-1.

## 4. Point 2 : trois comparaisons sans CR (L-QAP0-9)

`md5(pg_get_functiondef(...))` devient `md5(replace(pg_get_functiondef(...), chr(13), ''))` :
- `devenv/tests/outils.mjs`, `gardeChevauchement.etat` (ligne 136 avant le lot, 138 après) ;
- `devenv/tests/planning-garde-chevauchement.test.mjs`, `ETAT_GARDE_EXPR` (661, 663 après) ;
- `devenv/tests/planning-sans-b02a.test.mjs`, `ETAT_B02A` (44, 46 après).

Une recherche de `md5(` sur `pg_get_functiondef` ou `prosrc` dans `devenv/` ne laisse qu'une empreinte sans normalisation : `REQUETE_INVENTAIRE` de `outils.mjs` (ligne 54, `md5(p.prosrc)`). Elle n'est pas dans la liste de la revue et sert aussi à `db:reproductibilite`, qui compare deux reconstructions depuis les mêmes fichiers « octet pour octet ». Dans ses comparaisons de tests (`base.test.mjs`, `planning-garde-chevauchement.test.mjs`), aucune fonction déjà installée n'est recréée depuis un autre chemin entre les deux relevés : une table ou une garde d'essai est posée puis retirée. Non modifiée : décision L-QAPS-2.

## 5. Point 3 : batterie, deux passages

Commande : `node devenv/scripts/batterie.mjs --passages=2 --generations --enregistrer`. Deux lancements : le premier est rouge, sa cause est corrigée dans `55c4060f`, le second est un nouveau lancement complet, pas une relance.

### 5.1 Premier lancement : rouge (`devenv/.batterie/2026-12-05_20-26-33/`)

Code 1. Tout est vert au passage 1 (unit 1834, `test:rls` 308 et 77, e2e 19, pwa 52) et au passage 2 jusqu'à `test:e2e` (19 sur 19). `test:pwa` du passage 2 : 50 réussis, 1 échec, 1 ignoré ; la batterie relève aussi un nombre de tests différent entre les deux passages pour `achats-inventaire-correctif.pwa.mjs` (5 puis 4).

L'échec : « V1, comptage hors ligne à l'écran par la cuisine, validation par le bureau, retour du réseau » (`achats-inventaire-correctif.pwa.mjs:192`), `Test timeout of 180000ms exceeded` sur `locator.inputValue`. Le parcours admet deux issues de l'écran au retour du réseau, selon le moment où l'événement en direct de la validation arrive. Il les lisait par `(await champ.count()) ? await champ.inputValue() : null`. L'écran a relu l'inventaire validé entre les deux appels : le champ a disparu, et `inputValue()`, sans délai propre, a attendu jusqu'au délai du test (la capture prise juste avant date de 3 minutes avant l'échec). Le parcours suivant, en série, n'a pas tourné : c'est le test ignoré. Rien dans ce lot ne touche l'écran ni ce parcours : c'est une course du test, vue pour la première fois.

Correction (`55c4060f`) : `champ.evaluateAll(...)` lit l'état présent sans attendre. Le même motif était dans la variante V0 (`achats-inventaire-correctif-v0.pwa.mjs:241`), corrigé de la même façon ; une recherche du motif dans `e2e/` ne trouve aucun autre site. Observation 0559.

### 5.2 Second lancement, après `55c4060f` : vert (`devenv/.batterie/2026-12-05_21-03-54/`)

Code 0, aucun échec, deux passages sans relance, générations construites au départ (`generations-pwa`, code 0).

| Commande | Passage 1 | Passage 2 |
| --- | --- | --- |
| `lint` | code 0 | code 0 |
| `test:unit` | 1834 sur 1834 | identique |
| `build`, `build:demo`, `build:localpwa` | code 0 | code 0 |
| `db:synchroniser:plan`, `db:synchroniser`, `db:comparer-schema` | code 0 | code 0 |
| `db:reproductibilite`, `db:inventaire-securite`, `db:reset:tests` | code 0 | code 0 |
| `test:rls`, comportement | 308 sur 308, 13 todo | identique |
| `test:rls`, schéma | 77 sur 77 | identique |
| `test:e2e` | 19 sur 19 | identique |
| `test:pwa` | 52 sur 52 | identique |

La liste des tests ne change pas : `--enregistrer` réécrit `devenv/tests/attendus-batterie.json` à l'identique (aucun écart pour git), rien à commiter. Les trois comparaisons normalisées (section 4) passent aux deux passages dans cette copie en CRLF.

## 6. État rendu

- Base locale : dans l'état de fin de batterie (séquence intégrée de `hi-integration`). `db:comparer-schema` relancé après la batterie : code 0, non attribués 0, effets déclarés sans trace 0 ; stockage 19 éléments, non attribués 0.
- Générations : V0 et V1 retirées par la batterie ; VL rebâtie depuis `6960e9b2` (484 fichiers, entrée `/assets/app-CcgO2_qZ.js`) et inscrite. Le dossier `VP`, étranger au lot, n'est pas touché.
- Verrou de la base locale : réservé pour le lot, libéré à la fin (`npm run db:liberer`).
- Arbre de travail propre après le commit de ce document. Rien n'est poussé.
- Observation écrite : 0559 (section 5.1).

## 7. Ce qui n'est pas fait ici

- Points 8 et 9 de l'étape 0 : sauvegarde du jour et relevés de l'intervention A en production, chez Jérémy et le Lead.
- Aucun push.
- La ligne « Commands » du CLAUDE.md (DJ-QA-5) n'est pas touchée.

## 8. Décisions attendues du Lead

| N° | Décision | Proposition |
| --- | --- | --- |
| L-QAPS-1 | Textes imprimés de R-02, R-03 et R-07 alignés sur l'intervention A, relevés recalculés sans changement d'empreinte (section 3) | accepter |
| L-QAPS-2 | `REQUETE_INVENTAIRE` (`outils.mjs:54`) laissée en `md5(p.prosrc)` : elle sert aussi la vérification de reproductibilité octet pour octet, et aucun de ses tests ne recrée une fonction installée par un autre chemin | accepter ; la normaliser si un test vient à le faire |
| L-QAPS-3 | Course du parcours PWA de l'inventaire validé corrigée par une lecture sans attente, dans le parcours et sa variante V0 (section 5.1) ; le premier lancement rouge rapporté tel quel, le second compte | accepter |
| L-QAPS-4 | Lot de suite accepté | à décider après revue |

## 9. Décisions réservées à Jérémy

- Points 8 et 9 de l'étape 0 (sauvegarde du jour, relevés de l'intervention A en production sur son accord écrit).
- Rappel DJ-QA-5 : la section « Commands » du CLAUDE.md, avant l'arrivée de la chaîne sur `main`.

## Note samper-web-builder

Aucun fichier de `src/` ne change dans ce lot. Deux parcours PWA (`e2e/pwa/achats-inventaire-correctif*.pwa.mjs`) changent la façon de lire l'écran, pas ce qu'ils en attendent : le constat R3 de l'étape 4 (V1 se tait au retour du réseau) reste tel quel. Rien à reprendre côté écran.

## Point d'arrêt

Lot de suite de l'étape 0 de QA-P livré pour la revue du Lead. Rien n'est poussé.
