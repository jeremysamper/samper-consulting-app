# QA-L-d : revue du Lead (05.12.2026)

Livraison relue : `QA-L-d-2026-12-05.md`, commits `e419ff05`, `0363445e` et `590ec1d5` sur `hi-b1qa`, et les constats QALD-1 à QALD-3, QALB-7 et QALB-8 du backlog P0-B.

## 1. Verdict

QA-L-d est accepté. QA-L est accepté dans son ensemble, avec une réserve : QALD-2 doit être écrit avant l'étape 4 (section 3, L-D-2). L'étape 0 de QA-P ne s'ouvre pas encore : le lot P0-B-23 passe d'abord (section 4).

## 2. Ce que j'ai vérifié moi-même

- **Bilan de la batterie** (`devenv/.batterie/2026-12-05_13-34-23/bilan.json`) : code 0, aucun échec, aucune note, aucun verrou mortel, 28 commandes. 1613 tests unitaires sur 169 fichiers ; fichiers attendus identiques à la référence (169, 32, 16, 3, 18). `--enregistrer` n'avait pas à être passé : les fichiers neufs portent les suffixes `.pv.mjs` et `.constat.mjs`, hors batterie.
- **Diff du lot** : seulement `devenv/`, `docs/` et `e2e/`. Aucun fichier de `src/`, `api/`, `supabase/`, `components/`, ni `vite.config.js` ou `vercel.json`. `generation-g1g2.mjs` accepte `--ref` et `--nom` et refuse tout autre argument avant le moindre geste ; sans eux, il se comporte comme avant.
- **État rendu** : verrou de la base libre. `base-g1g2.mjs verifier g1g2-apres-m5` donne 9 relevés conformes (R-02 à R-09 et R-18).
- **QALD-2** : `20261204b_planning_fermeture_suppression.rollback.sql` ne fait que `grant delete on table public.shifts to authenticated`, sans aucune garde. Le constat est juste : D-QA-9 n'est pas encore écrit.

## 3. Décisions de la section 12

| N° | Décision |
| --- | --- |
| L-D-1 | Accepté. Le plan nomme le front en ligne (`origin/main` de l'étape 0, aujourd'hui `6960e9b2`) pour S1, R et les anciens clients de QA-P. V0 et V1 restent les anciens clients de la chaîne dans la batterie. Le plan est corrigé dans le lot de la section 4. |
| L-D-2 | QALD-2 en priorité 1, dans le lot de la section 4, en commit séparé. La garde refuse le retour arrière de M13 tant que B-02A ou la garde de chevauchement sont posées, avec un message qui nomme ce qui reste à retirer. Un test de schéma le prouve dans les deux sens. C'est un fichier de la chaîne, absent de la production : il reste sur `hi-b1qa`. |
| L-D-3 | Les deux correctifs, comme recommandé : `remplacement_valider` prend le verrou consultatif de la maison et des jours avant la ligne (ordre du moteur), et l'écran RH-R1 traduit 40P01. Le même lot aligne l'ordre des verrous de `remplacement_proposer` (remarque de ma revue de RH-R1) et resserre `peutRemplacer`. C'est un lot sur `main`, avec une migration de production : il s'ouvre après le premier usage réel de RH-R1 (dimanche 06.12), pour reprendre ce que cet usage aura montré, et part en production avant l'étape de production de M15. Aujourd'hui, en production, `planning_appliquer` n'existe pas : le verrou mortel de QALB-7 ne peut pas s'y produire. |
| L-D-4 | QALB-8 monte dans le lot de L-D-3 pour l'écran seulement : une carte dont l'horaire n'existe plus le dit et ne propose que « Annuler ». Prévenir les personnes au moment de l'effacement reste en B2. |
| L-D-5 | Accepté : QALD-3 en B2, dans le lot d'interface de QALB-10. |
| L-D-6 | Accepté : QALC-16 est clos sur le banc. Reste PV-31 sur un iPad réel. |
| L-D-7 | QA-L-d accepté. QA-L accepté avec la réserve de L-D-2. QA-B11 (OUT-DEMO-ISOLEE, cause non prouvée) reste un constat ouvert, à surveiller dans chaque batterie. |

## 4. Suite pour P0-B1

Un lot neuf sur `hi-b1qa`, avant la validation finale de B1 :
1. P0-B-23 : L-C-1 (opération serveur de déplacement), L-C-2 (QALC-2 en priorité 1, QALC-3 et QALC-4) et L-C-3 (vérifier que l'app demande la durée de lien la plus courte utile).
2. QALD-2 (L-D-2), en commit séparé.
3. Correction du plan pour L-D-1.

À intégrer dès la conception de L-C-1 : le lot P1 « écritures concurrentes » (`fix/p1-ecritures-concurrentes`, accepté en revue le 05.12.2026, pas encore en production) ajoute deux policies restrictives sur `storage.objects` pour les dossiers `<maison>/achats/<document>/`. Après sa migration de contrat (`20261207c`), un dépôt ou un déplacement vers le dossier d'un document qui n'existe pas encore est refusé sans réservation. Les empreintes `documents_storage_*` ne changent pas ; un relevé qui compte toutes les policies du bucket change. Si ce lot part en production avant l'intégration, ses quatre migrations entrent au manifeste comme reconstitutions, comme RH-R1.

Batterie en deux passages à la fin, `--enregistrer` si la liste des tests change, livraison avec point d'arrêt pour ma revue.

## 5. Points réservés à Jérémy

- Le lot correctif de RH-R1 (L-D-3 et L-D-4) : il ouvrira une migration de production, à poser avec son accord, hors service.
- Les rappels en attente de la revue de QA-L-c, section 4, n'ont pas changé.

Fin de la revue de QA-L-d.
