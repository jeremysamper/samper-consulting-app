# P0-B-24-CORRECTIF : étape 3b et étape 4 (front), point d'arrêt (04.12.2026)

Suite de la revue du Lead (`P0-B-24-CORRECTIF-REVUE-LEAD-2026-12-04.md`, commit `904ca514`), sur la branche locale `hi-p0b24-correctif`. Base : section 3.4 du plan, décisions D-24-5, D-24-6, D-24C-2, D-24C-3, D-24C-7 et D-24C-8. Rien n'est poussé, rien n'est appliqué en production, aucune fusion, aucun fetch. Aucun fichier d'`api/` ni de `supabase/functions/` n'est modifié ; `components/`, `vite.config.js`, `registerType` et les `globPatterns` du précache ne bougent pas. La migration de production du superviseur (`20261205_etablissements_suppression_fermee`) n'est pas touchée.

## 1. Commits

| SHA | Contenu |
| --- | --- |
| `daf6fa44` | Étape 3b : P0-B-23 et P0-B-20 refusent leur rejeu par-dessus les étapes 2 et 3 |
| `b434edd9` | Étape 3b : tests, `confidentialite-documents` adapté, manifeste et copies locales `20261202100013` et `14` |
| `74b94c04` | R3 reproduit sur le vrai V1 installé, avant tout changement de `inventaireSync.js` |
| `181dacd8` | Étape 4 : file de l'Inventaire, liste « À régulariser », import relu, doublon averti, pièces restées annoncées, écran aligné sur la base, glossaires |
| `5c2205ba` | Essai PWA sur le V2 installé (parcours 1 à 5) |
| `c4939e31` | Étape 4 : facture réglée en lecture dans « Vérifier la lecture » ; test de parité des files suivi (section 7) |
| `01afaee1` | Essai PWA V2, parcours 6 (facture réglée) |
| `bbdd5fd8` | Essai V1 n° 4 : seul le silence de V1 est imposé, l'état de son écran est relevé (section 7) |
| commit suivant (`docs(hi)`) | Ce document et la ligne P0-B-24 du backlog |

## 2. Étape 3b (D-24C-2, D-24C-3)

Deux gardes de forme, ajoutées en tête des migrations anciennes encore hors production. Chacune refuse le rejeu par un message nommé, sans rien faire, et donne la procédure exceptionnelle dans son `hint`.

| Migration | Refus | Repère |
| --- | --- | --- |
| `20261204_documents_fichiers_orphelins.sql` (P0-B-23) | 55000, `DOCUMENTS_ORPHELINS_REJEU_REFUSE` | `document_fichier_lisible` existe sous un autre corps que celui de P0-B-23 (forme de l'étape 2, ou forme inconnue), ou `documents_stockage_ecriture` porte le corps de l'étape 2. Corps comparés par empreinte md5 prise sans retour chariot |
| `20261203_comptes_desactives.sql` (P0-B-20) | 55000, `COMPTES_DESACTIVES_REJEU_REFUSE` | une policy des deux journaux hors ligne mentionne `applique` ou `raison`, lue dans `pg_policies` (expression restituée par la base, sans dépendre des fins de ligne). La seule colonne `raison` ne suffit pas : le retour arrière de l'étape 3 la garde, et le rejeu de P0-B-20 doit repasser après lui |

Tests (`devenv/tests/achats-inventaire-garde.test.mjs`, 13 tests avant, 17 après) :
- rejeu de P0-B-23 sous l'étape 2 : refus nommé avec la procédure, les deux fonctions restent sous la forme de l'étape 2 (ancien constat b) ;
- chaque repère refuse seul (écriture de l'étape 2 avec la lecture de P0-B-23 ; lecture d'une forme inconnue) ;
- rejeu de P0-B-23 permis après le retour arrière de l'étape 2, première application et rejeu permis, l'étape 2 se repose à l'identique ;
- même série pour P0-B-20 face à l'étape 3 (ancien constat d), rejeu permis après le retour arrière de l'étape 3.

`confidentialite-documents.test.mjs` retire P0-B-24 (ordre sûr 3, 2, 1) avant de rejouer P0-B-23 et le repose ensuite, dans la même transaction annulée de la base locale. Manifeste et copies locales `20261202100013` et `20261202100014` mis à jour.

## 3. Étape 4 (front)

### 3.1 R3 reproduit d'abord (D-24C-8)

`e2e/pwa/inventaire-file-r3.pwa.mjs`, sur le vrai V1 installé (`8070a382`), avant tout changement de la file :
- une quantité en file sans identité est rejouée sous la session présente et appliquée à son nom ;
- une quantité refusée par une erreur métier est retirée de la file au dixième refus, sans message ; ni l'appareil ni la base ne la gardent (trace seulement dans la console).

### 3.2 File hors ligne de l'Inventaire (D-24C-7, D-24-5)

`src/services/offline/inventaireSync.js` :
- un élément sans auteur n'est plus jamais rejoué : il quitte la file (`removeIfUnchanged`) et entre dans la liste à régulariser avec le motif `sans_identite` ;
- seuls les éléments de la session présente sont rejoués ;
- au rejeu, une réponse `stale` ou `not_applied` garde le geste avec son motif (`stale`, ou la `raison` rendue par la base : `inventaire_valide`, `droit_absent`, `inventaire_absent`, `ligne_absente`) ;
- au dixième refus, l'élément abandonné est gardé (motif `abandon`) au lieu de disparaître ;
- une seule annonce par rejeu (`notify`, avertissement, 12 s), puis l'écran Inventaire est prévenu (`subscribeRejeuInventaire`) et relit l'inventaire : la quantité refusée quitte l'écran ;
- un geste recompté pendant l'envoi reste en file et n'entre pas dans la liste (l'ancien, remplacé, n'est pas à régulariser) ;
- le commentaire « journalisée quoi qu'il arrive » est corrigé.

`src/services/offline/inventaireRegularisation.js` (nouveau) : la liste à régulariser de l'appareil, clé `sc_inventaire_regularisation` de `localStorage`, 200 éléments au plus (les plus récents restent), sans doublon par `client_uuid`, valeur illisible lue comme une liste vide. Chaque élément garde le produit, la zone, la quantité ou l'opération, l'heure du geste, l'auteur et la maison. Tests : `inventaireRegularisation.test.mjs` (5).

`src/modules/inventaire/ARegulariser.jsx` (nouveau) : carte Galet « À régulariser » sur l'accueil de l'Inventaire, une ligne par geste (produit et quantité non traduits, heure de Zurich, motif), bouton « Retirer de la liste ». Chacun voit ses propres gestes et ceux dont l'auteur est inconnu, dans la maison ouverte. Sans geste, la carte n'est pas rendue. Rien n'y est rejoué : la personne recompte si besoin.

`Inventaire.jsx` : relecture au rejeu, carte posée sous l'encart des saisies en attente, et messages des refus en ligne fondés sur le motif rendu par la base (comptage, comptage par zone, modification de produit).

### 3.3 Import des documents d'achat (`ImportDocumentsAchats.jsx`, `legacySupabase.js`)

- Échec apparent de la création : le document est relu par son identifiant (`getAchatsDocument`). Présent : la pièce est gardée et l'écran dit « Document enregistré. La réponse du serveur s'était perdue : le document a été relu. » Absent : la pièce est retirée et c'est dit (« La photo ou le PDF déposé a été retiré. »), ou annoncé restée si le serveur la garde. Lecture impossible : la pièce est gardée et l'incertitude est dite.
- `removeAchatsPieces` rend le nombre de pièces restées : le `remove` de Storage refusé par la RLS ne lève pas d'erreur, il rend une liste vide.
- Doublon (D-24-6) : même fournisseur et même numéro, cherché dans la base (`listAchatsDocumentsParNumero`) avec la liste chargée en repli. Avertissement seul, rien n'est enregistré avant la décision ; « Importer quand même » enregistre sans relancer la lecture IA. Aucune contrainte d'unicité.

### 3.4 Liste des documents (`AchatsPanel.jsx`)

La suppression attend le retrait des pièces. Une pièce restée sur le serveur, ou un retrait en erreur, est annoncée : « Document supprimé. Sa photo ou son PDF n'a pas pu être retiré du serveur : il reste à retirer. »

### 3.5 L'écran refuse ce que la base refuse

| Geste | Base | Écran |
| --- | --- | --- |
| Exclure ou réintégrer un document | « Modifier » requis (étape 1) | bouton seulement avec « Modifier » (déjà en place) ; masqué sur une facture réglée sans « Régler les factures » (ajouté) |
| Supprimer un document | `user_peut_gerer` (étape 1) | seulement avec « Modifier » (déjà en place) |
| Type d'une facture réglée | figé sans « Régler les factures » (étape 1) | liste du type fermée (ajouté) ; la date l'était déjà |
| Fournisseur, numéro, date, HT, TTC d'une facture réglée | figés sans « Régler les factures » (étape 1 et gardes plus anciennes) | « Vérifier la lecture » les montre en lecture avec une phrase, et les renvoie tels qu'en base (ajouté, `c4939e31`) ; `FacturesPanel` ne les ouvrait déjà qu'avec ce droit |
| Lignes d'un inventaire validé | figées (`inventaires_garde`) | comptage fermé, « Rouvrir » seulement avec « Modifier » (déjà en place) ; la liaison aux fiches, qui réécrit les lignes, est masquée sur un inventaire validé (ajouté) |

### 3.6 Textes

36 phrases fixes (messages, annonces, motifs, carte), écrites au vous, ajoutées aux cinq glossaires (`lint:glossary` : 7689 clés alignées). Produits, quantités et heures sont dans des nœuds `data-no-translate`.

## 4. Fichiers hors de la liste R4

Liste R4 : `ImportDocumentsAchats.jsx`, `AchatsPanel.jsx`, `FacturesPanel.jsx`, `Inventaire.jsx`, `comptaService.js`, `inventaireSync.js`, `legacySupabase.js`. `FacturesPanel.jsx` et `comptaService.js` ne sont pas modifiés. Fichiers hors de cette liste, signalés :
- nouveaux : `src/services/offline/inventaireRegularisation.js` et son test, `src/modules/inventaire/ARegulariser.jsx`, `e2e/pwa/inventaire-file-r3.pwa.mjs`, `e2e/pwa/inventaire-file-v2.pwa.mjs` ;
- les cinq glossaires (consigne de l'étape) ;
- `src/modules/inventaire/VerifierLecture.jsx` : champs d'une facture réglée en lecture (section 3.5) ;
- `src/pwa/filesEnAttente.js` (commentaire seul, règles inchangées) et `src/pwa/filesEnAttente.test.mjs` (extraits attendus du filtre de l'Inventaire) : section 7.

Le relevé R4 de la livraison des étapes 1 à 3 reste valable : aucun commit des branches locales postérieur à `4b7dfd87` ne touche ces fichiers ; `origin` n'est pas lu (DJ-24-7).

## 5. Résultats de la batterie

Batterie complète sur `bbdd5fd8`, deux passages consécutifs sans relance (du 05.12.2026 à 0 h 04 au 05.12.2026 à 0 h 32, heure de Zurich), tous les codes à 0. Générations PWA : V0 `1603b15e`, V1 `8070a382`, V2 `c4939e31` (même bundle que `bbdd5fd8`) ; retirées après. Deux batteries précédentes, arrêtée puis en échec, sont décrites en section 7.

| Commande | Passage 1 | Passage 2 |
| --- | --- | --- |
| `lint`, `build`, `build:demo`, `build:localpwa` | 0 | 0 |
| `test:unit` | 1606 réussis, 0 échec | 1606 réussis, 0 échec |
| `db:synchroniser:plan`, `db:synchroniser`, `db:comparer-schema`, `db:reproductibilite` | 0 | 0 |
| `db:inventaire-securite` | 216 fonctions SECURITY DEFINER, 12 exécutables par anon, 100 par authenticated, 0 sans search_path | identique |
| `db:reset:tests` puis `test:rls` | 352 réussis (287 comportement, 65 schéma), 0 échec, 0 ignoré, 13 todo | identique |
| `test:e2e` | 19 réussis | 19 réussis |
| `test:pwa` (V0, V1, V2) | 33 réussis, 0 ignoré | 33 réussis, 0 ignoré |

Écarts avec la batterie des étapes 1 à 3 (`b279cc21` : unit 1601, test:rls 348 dont 61 schéma, pwa 25) :
- unit +5 : `inventaireRegularisation.test.mjs` ;
- schéma +4 : les gardes de rejeu de l'étape 3b (`achats-inventaire-garde.test.mjs`, 13 tests puis 17) ;
- pwa +8 : `inventaire-file-r3.pwa.mjs` (2) et `inventaire-file-v2.pwa.mjs` (6) ;
- todo inchangés : les 13 sont antérieurs au lot (défauts connus de P0-B, dont l'étage P1 de P0-B-E3-B) ;
- `db:inventaire-securite` inchangé.

Gardes de la batterie, relues avant chaque commande des deux passages et à la fin : l'état de P0-B-24 (policies des quatre tables, déclencheurs de garde, empreintes des fonctions du lot et de `user_peut_ouvrir`, droits des tables) est resté égal à la référence relue au départ ; B-02A, la fermeture a2 et la garde de chevauchement de `shifts` sont restées à leurs empreintes livrées, aucune variante posée. Aucun arrêt.

Verrous mortels : aucun 40P01 réel. Les seules mentions dans les sorties sont des titres de tests qui simulent l'erreur (`planning-refus-ecran.pwa.mjs`, test unitaire 1135). Journal du serveur local sur toute la fenêtre de la batterie : 0 « deadlock ».

Relevé des droits effectifs après la batterie (lecture seule, base locale) : identique, ligne pour ligne, à celui de la livraison des étapes 1 à 3 (droits de table, policies, déclencheurs actifs, fonctions du lot en SECURITY DEFINER avec `search_path` vide, colonnes `raison`, aucun rôle membre d'un autre, restes d'essai : 0).

## 6. Essais localpwa sur V1 et V2

Générations reconstruites avant la batterie : V0 `1603b15e`, V1 `8070a382`, V2 `c4939e31` (le bundle de `01afaee1` est le même : ce commit ne touche qu'un essai). Lecture IA de l'import simulée par l'interception d'`ai-proxy` dans le navigateur : la vraie fonction n'est pas jouée.

Sur le vrai V1 installé (`achats-inventaire-correctif.pwa.mjs` et `inventaire-file-r3.pwa.mjs`, 7 essais verts) : au retour du réseau, la base refuse le comptage d'un inventaire validé et le journalise, et V1 ne dit rien. Son écran ne se corrige que si l'événement en direct de la validation lui parvient (abonnement `subscribeReload('inventaires')`) : essai seul, il garde la quantité 7 « compté » ; en batterie, il a relu l'inventaire validé (capture `batterie-p2-v1-comptage-refuse-au-retour.png`). Une quantité sans identité est appliquée sous la session présente ; une quantité refusée dix fois disparaît sans message.

Sur le V2 installé (`inventaire-file-v2.pwa.mjs`, responsable de cuisine d'Alpha, 6 essais verts, tout retiré à la fin, contrôle à zéro) :

| Parcours | Mesuré |
| --- | --- |
| Comptage hors ligne, inventaire validé entre-temps, retour du réseau | annonce « l'inventaire était déjà validé », inventaire relu (validé), quantité 7 retirée de l'écran, carte « À régulariser » avec le geste ; journal de la base `false, inventaire_valide, 7` |
| Élément de file sans auteur | rien n'est envoyé, il quitte la file, il est annoncé et gardé |
| Quantité refusée dix fois | retirée au dixième refus, annoncée, gardée |
| « Retirer de la liste » | la carte et la liste de l'appareil se vident |
| Import, réponse de création perdue | document relu et gardé avec sa pièce, une seule lecture IA ; même numéro réimporté : avertissement, rien d'enregistré avant « Importer quand même », qui enregistre sans relire ; import refusé par le serveur : pièce retirée et annoncée, aucune pièce orpheline |
| « Vérifier la lecture » d'une facture réglée, sans « Régler les factures » | phrase de la facture figée, fournisseur, date, numéro, HT et TTC en lecture (aucun champ de saisie) ; « Enregistrer » est accepté par la base, la facture ne change pas |

Captures relues : `v2-comptage-refuse-au-retour.png`, `v2-a-regulariser.png`, `v2-import-doublon-averti.png`, `v2-import-non-enregistre.png`, `v2-facture-reglee-figee.png`.

## 7. Écarts et incidents de méthode

- Première batterie arrêtée proprement (fichier ARRET, entre deux commandes, après `db:synchroniser:plan`) : `test:unit` y avait un échec. Le test de parité `src/pwa/filesEnAttente.test.mjs` exige que la règle de mise à jour des files recopie le filtre d'envoi de chaque module ; `181dacd8` avait changé celui de l'Inventaire sans lancer toute la suite unitaire (seul le test neuf avait été lancé). Corrigé dans `c4939e31` : la règle reste `!e.userId || e.userId === s`, car l'élément sans auteur quitte bien la file sous la session présente (vers la liste à régulariser, sans envoi) ; le test attend désormais les deux extraits du nouveau filtre.
- Pendant ce même arrêt, relecture de l'écran : « Vérifier la lecture » laissait modifier fournisseur, numéro, date et montants d'une facture réglée sans le droit de régler, que la base refuse. Corrigé dans `c4939e31`, prouvé par le parcours 6.
- Deuxième batterie complète (de 23 h 32 à 0 h 01, heure de Zurich) : tous les codes à 0 sauf `test:pwa`, un échec et un ignoré aux deux passages, sur l'essai V1 n° 4 de la livraison des étapes 1 à 3 (le n° 5, en série, est alors ignoré). L'essai imposait l'état de l'écran de V1 (« en cours », quantité 7) ; en batterie, V1 avait relu l'inventaire validé par son abonnement en direct, sans message. Le constat de la section 6 de cette livraison (« V1 garde la quantité ») n'est donc vrai que si l'événement en direct n'arrive pas, ce que rien ne garantit dans un sens ni dans l'autre. Corrigé dans `bbdd5fd8` : l'essai impose le silence de V1, la base et la file ; il relève l'état de l'écran dans son annotation. La batterie a été relancée en entier.
- La liste à régulariser est dans `localStorage`, pas dans IndexedDB : monter la version de la base `samper-offline` serait bloqué par les onglets restés ouverts sur un ancien bundle.

## 8. Parcours non vérifiés

- Lecture IA réelle de l'import (`parse-facture` par `ai-proxy`) : simulée.
- Écrans rôle par rôle : le V2 n'est joué que par la responsable de cuisine. Comptabilité, export fiduciaire avant et après, `FacturesPanel` : non joués.
- Import XLSX sur un inventaire validé : l'entrée « Importer un classeur XLSX » reste offerte au consultant et au patron, alors que la base refuse de changer les lignes d'un inventaire validé. Non corrigé (le même geste peut aussi créer un inventaire neuf) ; proposition en D-24C-12.
- `put({ ...item, attempts })` après une erreur peut écraser un recomptage fait pendant l'envoi (course rare, antérieure au lot) : proposition en D-24C-13.
- V0 pour ce lot, iPad réel, Realtime de l'Inventaire après une validation sur un autre appareil, H-1 à H-4 : non vérifiés.
- Phrases des messages : non relues avec le responsable Inventaire (plan, section 3.4).
- Production : rien n'est joué ni relevé.
- Compétence `samper-web-builder` non chargée (une seule compétence de travail par session) : la charte Galet et les règles du dépôt ont été suivies à la main.

## 9. Décisions attendues du Lead

| N° | Question | Proposition |
| --- | --- | --- |
| D-24C-9 | Avertissement du doublon : rien n'est enregistré avant la décision, « Importer quand même » sans nouvelle lecture IA | accepter |
| D-24C-10 | Liste à régulariser dans `localStorage` de l'appareil (200 éléments, filtrée par personne et maison) plutôt qu'IndexedDB, en attendant Recovery Center | accepter |
| D-24C-11 | Un geste sans auteur est visible par toute personne de la maison sur cet appareil (motif « Auteur inconnu sur cet appareil ») | accepter |
| D-24C-12 | Import XLSX sur un inventaire validé (section 8) | masquer la mise à jour des lignes tant que l'inventaire est validé et proposer « Rouvrir » d'abord, dans B1-QA |
| D-24C-13 | Recomptage écrasé par le compteur d'essais après une erreur (section 8) | inscrire au backlog P0-B, hors de ce lot |
| D-24C-14 | `VerifierLecture.jsx`, `filesEnAttente.js` et son test hors de la liste R4 (section 4) | accepter |
| D-24C-15 | Phrases des messages et de la carte à relire avec le responsable Inventaire | à l'intégration, avant la mise en production |

## 10. Décisions réservées à Jérémy

Inchangées : DJ-24-5 (fenêtre hors service et consigne à la brigade sur les comptages hors ligne en cours), DJ-24-6 (mise en production de P0-B-11, P0-B-23 et P0-B-20 d'abord, chacune sur sa livraison), DJ-24-4 (relevés de production), DJ-24-7 (lecture de `origin` pour R4), DJ-24-3 (durées de conservation, après avis de la fiduciaire). L'étape 4 ne part qu'avec les étapes 1 à 3, après elles : un front qui lit les motifs `raison` sans la RPC de l'étape 3 retombe sur les messages par défaut, sans rien perdre.

Fin de la livraison de l'étape 3b et de l'étape 4.
