# P0-B-E3 : ADR, concurrence des écritures du planning (04.12.2026)

Statut : proposé. Aucun changement de `shifts`, de ses droits ni de ses déclencheurs n'est fait : fermer des accès directs à `shifts` et poser une contrainte globale de non-chevauchement sont des points d'arrêt (prompt, section 25). Choix soumis à Jérémy par le superviseur.

Lot P0-B-E3, E3-06, prompt section 16. Base locale seulement. Niveaux de preuve : S lecture statique, C test de contrat, X exécution effective sur la base locale.

## 1. Constat

### 1.1 La règle de chevauchement d'aujourd'hui

Une seule règle, écrite deux fois : `chevauche` (`src/modules/planning/planningModeles.js:85`) à l'écran, et l'étape 10 de `planning_appliquer` (`20261204_planning_operations_atomiques.sql`, lignes 511 à 523) au serveur. Même personne, même jour, même maison, heures comparées telles quelles, bornes jointives permises (S).

Elle ne suit pas la règle de durée de l'app (`dureeHoraire.js`) : une fin avant le début tombe le lendemain (22:00 à 02:00 vaut 4 h). Pour la règle de chevauchement, ce service ne recoupe rien après 22:00 le même jour, et rien du lendemain.

### 1.2 Aucune garde de chevauchement sur une écriture directe

Gardes de `shifts` en base locale (X, relevé `pg_constraint`, `pg_trigger`) : clé primaire, deux clés étrangères, RLS, B-02A (`trg_shifts_verif_affectation`), fin automatique du pointage, Points, `updated_at`. Aucune contrainte d'exclusion, et l'extension `btree_gist` n'est pas installée (le dépôt ne l'utilise pas, `20261028_hotel_h0.sql`).

Écrivent dans `shifts` :
- l'écran, en direct : `Planning.jsx` (création, modification, suppression, suppression groupée), `useEcrituresHoraires.js` (création, déplacement, copie, retour, suppression), `planningGlisser.js` ;
- des fonctions du serveur (X, `pg_get_functiondef`) : `planning_appliquer`, `planning_annuler`, `echange_decider`, `pointer_arrivee`, `pointer_depart`, `pointer_borne`, `pointer_hors_planning`, `pointer_offline`, `clore_pointages_oublies`.

Seul `planning_appliquer` contrôle le chevauchement. `echange_decider` donne l'horaire au repreneur sans regarder sa journée (S, `20261119_echanges_horaires.sql`, ligne 140).

### 1.3 Mesures

| Cas | Aujourd'hui | Preuve |
| --- | --- | --- |
| Ordre A : ajout direct ouvert pendant les contrôles, validé après | l'opération passe en moins d'une seconde, un chevauchement reste | X, `planning-atomique.test.mjs`, section 11, cas 5 |
| Ordre B : opération écrite mais pas validée, ajout direct pendant ce temps | l'écran relit la journée, ne voit pas la copie, ajoute en 15 ms ; validés tous deux, un chevauchement reste | X, `planning-concurrence-e3.test.mjs`, test 1 |
| Horaire de nuit (18:00 à 01:30) et copie 20:00 à 23:00 | copie acceptée par l'écran et par le moteur ; chevauchement réel | X, test 2 |
| Deux dates (lundi 22:00 à 03:00, mardi 01:00 à 05:00) | copie acceptée ; chevauchement réel le mardi de 01:00 à 03:00 | X, test 2 |
| Même personne dans deux maisons | le moteur ne cherche que dans la maison de l'opération ; le patron d'une seule maison ne voit rien de l'autre (RLS) ; chevauchement accepté | X, test 3 |
| Service coupé aux bornes jointives (10 à 14, 14 à 18, 18 à 22) | accepté, aucun chevauchement : à garder | X, test 4 |
| Contrainte naïve `tsrange(date + debut, date + fin)` | refuse tout horaire de nuit (borne basse au-dessus de la borne haute) | X, test 2 |
| Échange accepté | l'horaire passe au repreneur sans contrôle de sa journée | S |

Le cas résiduel de P0-B-22 n'est donc qu'une partie du sujet : une écriture directe ne contrôle rien côté serveur, avec ou sans opération en cours. Un écran qui relit avant d'écrire fait un contrôle sans verrou, que n'importe quelle écriture concurrente contourne. Et la règle partagée ignore la nuit et les autres maisons.

## 2. Options

### A. Verrou transactionnel commun

Un déclencheur sur `shifts` (insertion, et modification de personne, date ou heures) prend le verrou consultatif du moteur : `planning|maison|jour`, et aussi le lendemain pour un horaire de nuit.
- Ferme l'ordre A : l'ajout tient le verrou, l'opération attend, relit, refuse (`occupe`).
- Ne ferme pas l'ordre B : l'ajout attend la fin de l'opération, puis écrit sans rien contrôler.
- Coût : un verrou par ligne écrite. Une insertion de plusieurs lignes prend ses verrous dans l'ordre des lignes, le moteur dans l'ordre des jours : un interblocage reste possible, Postgres en refuse un des deux (40P01).
- Seul, A ne protège pas. Il ne vaut qu'avec B.

### B. Garde serveur ciblée, sous le verrou de A

Un déclencheur `before insert or update` prend le verrou de A, puis refuse l'écriture si la personne a déjà un horaire qui la recoupe, avec la règle métier : fin avant le début au lendemain, bornes jointives permises, horaire de durée nulle ignoré (pointage hors planning, `fin = debut`).
- Ferme les ordres A et B, pour tous les écrivains : écran actuel, anciens bundles, échange, pointage, moteur.
- Un ancien client reçoit un refus au lieu d'un chevauchement muet : message générique de son écran, pas de perte.
- Ne regarde que les écritures neuves : un chevauchement déjà en base n'empêche pas de poser la garde. Une correction historique qui touche un horaire déjà en chevauchement serait refusée tant que l'autre n'est pas corrigé.
- Périmètre à choisir : la maison (ce que fait le moteur) ou toutes les maisons de la personne. Toutes les maisons : le refus ne doit rien dire de l'autre maison (ni heures, ni nom), sinon il révèle ce que la RLS cache.
- Diff attendu : une migration additive (fonction et déclencheur, en `non-appliquee`), son retour arrière, la règle de nuit reprise dans `chevauche` et dans l'étape 10 du moteur, les tests ci-dessus inversés. Aucun droit retiré.

### C. Passage des écritures en RPC

Toutes les créations, modifications et suppressions d'horaires passent par des fonctions du serveur qui verrouillent et contrôlent ; `authenticated` perd l'insertion, la modification et la suppression directes sur `shifts`.
- Ferme tout, y compris le chemin destructeur de V0 (E3-05) : un ancien client reçoit un refus de droits sur chaque écriture.
- Coût : réécriture de tous les écrivains de l'écran (`Planning.jsx`, `useEcrituresHoraires.js`, `planningGlisser.js`), contrôles de droits redits en SQL, démo (`src/demo/rpc.js`) à suivre. Tout ancien client perd l'écriture du planning d'un coup : la mise à jour devient critique pour le module.
- Point d'arrêt : fermeture d'accès directs à `shifts`.

### D. Contrainte d'exclusion

`exclude using gist (user_id with =, plage with &&)`, la plage calculée avec la règle de nuit, bornes `[)`.
- Ferme les deux ordres sans verrou : la seconde transaction validée échoue (23P01).
- Demande l'extension `btree_gist` en production (changement distant), et une base sans aucun chevauchement : il faut d'abord un relevé en lecture seule de la production, puis une correction de données décidée par Jérémy, hors service.
- Règle globale et définitive : elle interdit tout cas légitime de recouvrement qu'on ne connaît pas encore (formation pendant un service, passation, astreinte, praticien du Spa). Point d'arrêt : contrainte globale de non-chevauchement.

## 3. Cas métier

| Cas | Aujourd'hui | A | B | C | D |
| --- | --- | --- | --- | --- | --- |
| Service coupé | permis | permis | permis (bornes jointives) | permis | permis (`[)`) |
| Horaire de nuit | non contrôlé | idem | contrôlé si la règle de nuit est écrite | idem B | contrôlé si la plage est calculée ainsi ; la plage naïve refuse toute nuit |
| Chevauchement sur deux dates | non contrôlé | verrou du lendemain nécessaire | contrôlé | idem B | contrôlé |
| Multisite | non contrôlé | clé par maison : non | au choix, sans fuite d'information | au choix | toutes maisons par construction |
| Pointage | RPC, sans contrôle | sans effet | horaire de durée nulle ignoré ; pointage d'un horaire existant inchangé | déjà en RPC | durée nulle : plage vide, jamais en conflit |
| Correction historique | libre | libre | refusée si elle crée un chevauchement | idem B | idem, et la contrainte exige un historique propre avant sa pose |
| Modèle de semaine | écran, contrôle sans verrou | idem | contrôlé au serveur | RPC | contrôlé |
| Échange | sans contrôle | idem | contrôlé (refus si le repreneur est pris) | contrôlé dans la RPC | contrôlé |
| Saisie groupée | moteur, par maison | inchangé | contrôlé ligne à ligne en plus | inchangé | contrôlé |
| Import | aucun import d'horaires dans `src` (S) | sans objet | couvert d'office | couvert d'office | couvert d'office |

## 4. Choix proposé

B, sous le verrou de A, avec la règle de nuit partagée par l'écran, le moteur et la garde. C seulement pour le chemin destructeur de E3-05 (suppression par RPC dédiée), pas pour toutes les écritures. D écarté pour l'instant.

Raisons :
- B ferme les deux ordres pour tous les écrivains, anciens bundles compris, sans retirer un seul droit ni casser l'écriture d'un ancien client qui ne crée pas de chevauchement.
- B est additif et réversible (un déclencheur se retire), compatible avec le front en ligne (expand). Il ne demande ni extension ni correction préalable des données.
- D impose une règle globale et un historique propre avant d'en savoir assez : B en production donnerait la preuve (refus comptés) avant de décider D.
- C pour toutes les écritures coûte une réécriture et une rupture des anciens clients que B rend inutile pour la concurrence.

À trancher par Jérémy :
1. Périmètre de la garde : la maison seule, ou toutes les maisons de la personne (avec un refus muet sur l'autre maison).
2. Un recouvrement est-il jamais légitime (formation, passation, astreinte, Spa) ? Si oui, lequel et comment il se marque.
3. Ordre de livraison : la règle de nuit dans l'écran et le moteur d'abord, puis la garde.

Tickets distincts si l'arbitrage les retient :
- E3-C1 : règle de chevauchement de nuit, partagée par `chevauche` et l'étape 10 de `planning_appliquer` (le moteur n'est pas en production, sa migration est encore modifiable). Hors E3, suite de P0-B-22.
- E3-C2 : garde B sous verrou A, migration additive `non-appliquee`, tests de `planning-concurrence-e3.test.mjs` inversés. Bloquant pour déclarer fermées les écritures concurrentes.
- E3-C3 : relevé en lecture seule des chevauchements existants en production (nuit et multisite compris), par Jérémy ou sur son feu vert, avant de poser B.

## 5. Effet sur les GO

- Aucune fermeture n'est démontrée : les quatre limites mesurées restent ouvertes.
- La concurrence ne conditionne pas B-02A elle-même (B-02A garde l'affectation, pas le chevauchement). Ce qui bloque B-02A est le chemin destructeur de V0 (E3-05) : voir la livraison.
- Pas de GO pour déclarer fermées les écritures directes concurrentes, ni pour une contrainte globale, sans l'arbitrage ci-dessus.
