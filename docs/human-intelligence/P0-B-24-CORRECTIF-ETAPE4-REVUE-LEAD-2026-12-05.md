# P0-B-24-CORRECTIF, étape 3b et étape 4 : revue du Lead, lot accepté localement et clos (05.12.2026)

Revue rendue par le Lead Software Engineer, sans ChatGPT (décision de Jérémy du 04.12.2026), sur les décisions D-24C-2, D-24C-3, D-24C-7 et D-24C-8 de `P0-B-24-CORRECTIF-REVUE-LEAD-2026-12-04.md`. Livraison : branche locale `hi-p0b24-correctif`, commits `daf6fa44` à `01d13243`, jamais poussée. Document de livraison : `P0-B-24-CORRECTIF-ETAPE4-2026-12-04.md`.

## 1. Contrôles du Lead

Batterie du Lead rejouée sur `01d13243` (même code que `bbdd5fd8`, plus le document), base locale réservée par le verrou, le 05.12.2026 de 0 h 34 à 0 h 59 (heure de Zurich), tous les codes à 0 :

| Commande | Résultat |
| --- | --- |
| `lint`, `build`, `build:localpwa` | 0 |
| `test:unit` | 1606 réussis, 0 échec, 0 todo |
| `db:synchroniser:plan`, `db:synchroniser`, `db:reproductibilite`, `db:comparer-schema` | 0 ; écart de schéma entièrement attribué ; deux remises à zéro donnent la même base |
| `db:reset:tests` puis `test:rls`, deux passages | 352 réussis (287 comportement, 65 schéma), 0 échec, 0 ignoré, 13 todo antérieurs au lot, à chaque passage ; 0 verrou mortel |
| fichiers seuls (`achats-inventaire-audit`, `confidentialite-documents`) et matrice P0-B-24 | 44 réussis, 0 échec, 1 todo (P0-B-23, constat P1 de lecture des documents sans le module, antérieur) ; matrice code 0 |
| `test:e2e` | 19 réussis |
| générations PWA puis `test:pwa` | V0 `1603b15e`, V1 `8070a382`, V2 `01d13243` ; 33 réussis ; générations retirées après |
| `db:inventaire-securite` | 216 fonctions SECURITY DEFINER, 12 exécutables par anon, 100 par authenticated, inchangé |
| droits relevés | DELETE refusé sur `shifts` et `etablissements` ; journaux hors ligne de l'Inventaire : `insert_own` et `select_own` seulement |
| journal du serveur local | 0 « deadlock » |

Les chiffres sont ceux de la livraison, au test près.

Relecture du code :
- Étape 3b : les deux gardes sont posées en tête des migrations anciennes, avant leur propre garde, et refusent sans rien faire (55000, `DOCUMENTS_ORPHELINS_REJEU_REFUSE` et `COMPTES_DESACTIVES_REJEU_REFUSE`), avec la procédure exceptionnelle dans le `hint`. Le repère de P0-B-20 se lit sur l'expression des policies restituée par la base : il ne dépend pas des fins de ligne, et la seule colonne `raison` ne le déclenche pas. Le repère de P0-B-23 compare des empreintes prises sans retour chariot.
- File de l'Inventaire : un élément sans auteur n'est plus jamais envoyé ; il quitte la file seulement s'il n'a pas changé (`removeIfUnchanged`) et entre dans la liste à régulariser. Seuls les éléments de la session présente sont rejoués. Un recomptage fait pendant l'envoi reste en file et l'ancien geste n'est pas gardé à tort. L'annonce, la liste et la relecture de l'écran partent dans le `finally`, après le rejeu : une erreur au milieu n'empêche pas de garder ce qui a déjà été jugé.
- Import : sur un échec apparent, le document est relu par son identifiant avant de toucher à la pièce ; une lecture impossible ne retire rien à l'aveugle. `removeAchatsPieces` rend le nombre de pièces restées, parce que Storage ne lève pas d'erreur quand ses règles refusent un retrait. L'avertissement de doublon passe par `.eq` sur la maison et le numéro, sans filtre construit à la main.
- Écran : la carte « À régulariser » est un `Panneau` aux jetons Galet. Produits, quantités et heures sont en `data-no-translate`, et les 36 phrases sont aux cinq glossaires. Captures relues : `v2-a-regulariser.png` et `v2-facture-reglee-figee.png`. Les phrases sont courtes, complètes et au vous.

## 2. Verdict : P0-B-24-CORRECTIF accepté localement, lot clos

Les étapes 3b et 4 tiennent D-24C-2, D-24C-3, D-24C-7 et D-24C-8. R3 a été reproduit sur le vrai V1 avant tout changement, puis fermé sur le V2 installé. Avec la revue des étapes 1 à 3, P0-B-24-CORRECTIF est clos en local. La mise en production attend P0-B-11, P0-B-23 et P0-B-20 (R7) et les décisions de Jérémy de la section 4.

Réserves :
- R11 : la garde de rejeu de P0-B-23 refuse aussi sa première application si `document_fichier_lisible` existe déjà en production sous un autre corps. L'instantané du 02.12.2026 ne la contient pas, et un refus ne fait rien. À confirmer par le relevé de production de l'intégration (DJ-24-4).
- R12 : les anciens bundles gardent leur défaut tant qu'ils restent ouverts. V1 rejoue encore un élément sans auteur sous la session présente, et il efface sans message une quantité refusée dix fois. Il ne corrige son écran que si l'événement en direct de la validation lui parvient. D'où l'ordre de livraison : le front de l'étape 4 part juste après les étapes 1 à 3. Le registre des versions incite alors les appareils ouverts à se mettre à jour.
- R13, méthode : la première batterie s'est arrêtée parce que `181dacd8` avait été commité sans la suite unitaire complète. Règle de ce chantier : tout commit qui touche `src/` passe d'abord `npm.cmd run test:unit` en entier.
- R14 : parcours non vérifiés de la section 8 de la livraison (lecture IA réelle, écrans rôle par rôle hors cuisine, Comptabilité et export fiduciaire, V0, iPad, Realtime, H-1 à H-4). Ils vont à B1-QA.

## 3. Décisions du Lead

| N° | Décision |
| --- | --- |
| D-24C-9 | Accepté : rien n'est enregistré avant la décision, « Importer quand même » sans nouvelle lecture IA. |
| D-24C-10 | Accepté : liste à régulariser dans le `localStorage` de l'appareil, 200 éléments, en attendant Samper Recovery Center (ZA-RECOVERY). Elle ne garde ni nom ni coordonnées : produit, quantité, heure, identifiant de l'auteur et maison. |
| D-24C-11 | Accepté : un geste sans auteur est visible par toute personne de la maison sur cet appareil. C'est le seul moyen qu'il soit recompté, et il ne porte aucune donnée personnelle. |
| D-24C-12 | Rien à corriger dans ce lot : la relecture montre que l'écran refuse déjà, avant toute écriture, l'import qui fusionne dans un inventaire validé (« est validé : il est figé. Rouvrez-le... », en place depuis août 2026). Le format multi-feuilles crée un inventaire neuf et reste permis. Seul reste un défaut de confort : le refus arrive après le choix du fichier. Il va au backlog P0-B en I-9, à traiter en B1-QA. La section 8 de la livraison est corrigée par cette décision. |
| D-24C-13 | Accepté : le recomptage écrasé par `put({ ...item, attempts })` après une erreur est antérieur au lot. Il va au backlog P0-B en I-10, avec une priorité P1, comme ZA-RECOVERY. |
| D-24C-14 | Accepté : `VerifierLecture.jsx`, `filesEnAttente.js` et son test, hors de la liste R4, sont justifiés (section 4 de la livraison). |
| D-24C-15 | Les phrases sont relues avec le responsable Inventaire avant la mise en production. Cette relecture devient une décision de Jérémy (DJ-24-8), qui choisit la personne et le moment. |

## 4. Décisions réservées à Jérémy

Inchangées, à fixer à l'intégration : DJ-24-5 (fenêtre hors service et consigne à la brigade sur les comptages hors ligne en cours), DJ-24-6 (mise en production de P0-B-11, P0-B-23 et P0-B-20 d'abord), DJ-24-4 (relevés de production, dont R11), DJ-24-7 (lecture de `origin` pour R4), DJ-24-3 (durées de conservation, après avis de la fiduciaire). Nouvelles : DJ-24-8, relecture des phrases de l'Inventaire avec son responsable ; DJ-13-1, envoi de la demande au support Supabase pour pg_net (P0-B-13), si elle n'est pas déjà partie.

## 5. Suite

1. **P0-B-13 (pg_net) attend le fournisseur.** Selon l'arbitrage D11 (`P0-B1-ARBITRAGES-CHATGPT-2026-12-03.md`), la correction passe par le support Supabase (L0). Le déclencheur sur la file est reporté (L1) et la révocation du schéma n'est pas retenue (L3), parce que les objets de l'extension appartiennent à `supabase_admin` et qu'un retrait fait à la main ne survit pas aux mises à jour. La surveillance et les tests de garde (L2) sont en place : deux todo qui ne passeront qu'avec une correction effective. La demande est prête, en anglais, dans `P0-B1-SUITES-D06-D11-2026-12-03.md`, section 2. Seul Jérémy peut l'envoyer (DJ-13-1). Aucun développement P0-B-13 avant la réponse.
2. **B1-QA, maintenant, en commençant par son plan** : validation finale de B1 (parité, sécurité, non-régression, déploiement). Le plan rassemble les parcours non vérifiés de tous les lots (R2, R5, R10, R14 : iPad, téléphone, anglais et espagnol, écrans rôle par rôle, V0, Realtime, H-1 à H-4). Il range aussi les points du backlog marqués « avant B1-QA » : D12 (`sc_utilisateurs` sur un appareil partagé) et I-9. Il fixe l'ordre d'intégration et de mise en production de toute la chaîne HI, avec retours arrière. Enfin, il liste les relevés de production en lecture seule à faire approuver par Jérémy (DJ-24-4, dont R11). Plan d'abord, sans code, puis revue du Lead.

Rappel hors de ce lot : l'étage P0 de P0-B-E3-B (migration `20261205_etablissements_suppression_fermee` seule) est en production depuis le 04.12.2026 à 22 h 57, avec l'accord écrit de Jérémy. Il est inscrit `20261204215756` et les contrôles d'après sont conformes : `etabs_insert`, `etabs_read`, `etabs_update`, aucun DELETE pour authenticated ni pour anon, 8 maisons.

Fin de la revue de l'étape 3b et de l'étape 4 de P0-B-24-CORRECTIF.
