# KDS, caisse et statistiques sans « Servi » obligatoire

Diagnostic et livraison du 02.12.2026. Branche `feat/caisse-service-sans-servi`, non poussée, rien déployé, aucune commande réelle touchée. Tout a été joué dans la démo locale et dans les tests.

## 1. Ce que la base garde réellement

| Événement | Où | Écrit par | Précision |
|---|---|---|---|
| Envoi en cuisine | `caisse_lignes.envoye_at`, `envoye_par` ; `kds_orders.opened_at` ; `kds_order_items.fired_at` | `caisse_bon_interne` (envoi du bon) | ligne, avec sa quantité ; bon pour `opened_at` |
| Annonce d'une suite | `caisse_lignes.annonce_at` ; item KDS `a_suivre = true` | même fonction, au premier envoi | ligne |
| Réclamation d'une suite | `caisse_lignes.reclame_at`, et `envoye_at` repris à l'heure de la réclamation ; item libéré, `fired_at` repris | `caisse_reclamer_suite` | ligne |
| Passage à Prêt | `kds_order_items.bump_status`, `bumped_at` ; copié dans `caisse_lignes.pret_at` | `kds_bump_item`, puis `trg_kds_item_pret_caisse` | ligne (un plat KDS = une ligne de caisse, quantité comprise) |
| Fin du bon au passe | `kds_orders.completed_at` | « Terminer » ou fin automatique quand toute la table n'a plus rien à faire ni à attendre | bon |
| Confirmation Servi | `caisse_lignes.statut = 'servi'` | toucher de la salle dans le ticket | ligne, **sans heure ni auteur** avant ce lot |
| Paiements | `caisse_paiements.created_at` | `caisse_encaisser` | ticket |
| Clôture définitive | `caisse_tickets.statut` passe à `encaisse` ou `annule` | `caisse_encaisser`, `caisse_annuler_ticket` | ticket |
| Avis « plats prêts » | `caisse_prets_avis` | déclencheur sur `pret_at`, soldé par l'Edge Function `notifications` | ligne, regroupé par ticket et suite |

Points qui comptent pour les chiffres :
- La précision la plus fine est la ligne. Une ligne de quantité 3 n'a qu'une heure de prêt. Le tour est la suite de la ligne (1 à 9).
- `kds_bump_item` reprend `bumped_at` à chaque appel, même rejoué. `caisse_lignes.pret_at` ne bouge qu'au changement d'état, et seulement sur un ticket ouvert : c'est la bonne source pour une statistique.
- `pret_at` peut manquer : croisement de verrous (300 ms, la cuisine cède), plat coché après la clôture.
- Le « Servi » d'avant ce lot n'a aucune heure. `updated_at` bouge à toute modification de la ligne : inutilisable.

## 2. Calculs réellement affectés

1. **Durée d'une commande en cuisine** (`kds.duree`, Statistiques). Elle va de l'ouverture du bon à sa fin au passe. Un bon de la caisse qui tient des suites ne finit qu'avec la dernière : pour une table à trois tours, la durée couvre le repas. Elle ne mesure pas la préparation. Définition gardée (c'est le minuteur du bon), phrase corrigée, et le temps de préparation passe dans une mesure neuve.
2. **Délai prêt vers servi.** Il n'existait nulle part et ne pouvait pas exister : aucune heure de Servi.
3. **Plan de la caisse, bandeau et « À faire maintenant ».** Une ligne prête restait en alerte tant qu'elle n'était pas cochée Servi, donc jusqu'à la clôture. La table restait « prête à servir » et n'arrivait jamais à « à suivre ». Le nombre affiché comptait des lignes, l'avis push des unités (« Tout est prêt (3 plats) »).
4. **File des avis.** Un avis à envoyer restait vivant après la clôture du ticket ; il n'était écarté qu'à la lecture par l'Edge Function.

Non affectés : `kds.terminees` (compte des bons, gardé tel quel), les familles Caisse (ventes, TVA, rapports, clôtures), qui ne lisent ni `pret_at` ni le statut Servi.

## 3. Modifications

- **Servi facultatif.** `alertesPretes.js` : une ligne alerte quand la cuisine l'a cochée et que la salle ne l'a pas confirmée, sur un ticket ouvert. Les alertes sont groupées par ticket et par tour, avec le détail des quantités (`DetailPrets.jsx`, sur le plan, dans « À faire maintenant » et dans la liste des tickets). Le nombre affiché est celui des unités, comme l'avis push.
- **Clôture.** Un ticket encaissé ou annulé n'a plus d'alerte. Rien n'est écrit sur ses lignes : aucune heure de service. La migration solde aussi ses avis encore à envoyer (`annule`).
- **Ce qui ne confirme jamais le service.** Ouvrir une table, lire ou ouvrir une notification, laisser passer le temps, réclamer une suite, clôturer. Le seul chemin qui écrit `servi` reste le toucher de la ligne dans le ticket.
- **Heure de Servi.** Migration `20261202_caisse_servi_at.sql` : `servi_at` posée par la base au passage à Servi, retirée au retour à Envoyé, jamais écrite par l'écran. Pas de reprise de l'historique.
- **Statistiques, famille « Préparation et service ».** Lue sur `caisse_lignes` (tickets de test écartés), au jour de Zurich de l'envoi :
  - temps de préparation : de `envoye_at` à `pret_at`, mesuré seulement si les deux existent et se suivent ;
  - attente entre prêt et servi : de `pret_at` à `servi_at`, mesurée seulement si les deux existent ;
  - chaque durée affiche dans sa tuile « N sur M plats mesurés » ; les comptes et les parts sont aussi des mesures à part entière ;
  - une durée inconnue reste inconnue : ni zéro, ni heure de clôture, ni heure de réclamation.
- **Changement de tour (règle `ranger_tour_reclame`).** Réclamer la suite N range les alertes du tour juste avant, si toutes ses lignes attendues (boissons à part) étaient prêtes ou servies au moment de la réclamation. Un plat coché après la réclamation garde son alerte. Un tour mixte ou en partie prêt reste visible. Une suite ou une heure illisible : rien ne se range. Aucune heure de service. **Éteinte par défaut et en production** ; aucun écran de réglage ne l'offre ; seule la démo l'allume.
- **Démo.** Couplage caisse vers KDS et retour prêt imités comme la base (`rpc.js`), `servi_at` imité comme le déclencheur (`fauxSupabase.js`), cas de la table 5 semé, tables 8 et 9 pour le rangement.
- **Glossaires.** Libellés et phrases de la famille neuve, phrase corrigée de `kds.duree`, « plats mesurés », infobulle du Servi facultatif : dans les cinq langues.

## 4. Tests

`node --test` : 378 tests verts (caisse, KDS, statistiques, glossaires). `npm.cmd run lint` et `npm.cmd run build` verts.

| Cas demandé | Test |
|---|---|
| Deux plats prêts ensemble | `deuxAppareils.test.mjs`, `alertesPretes.test.mjs` |
| Deux plats prêts à des moments différents | idem |
| Dernier dessert sans tour suivant | `alertesPretes.test.mjs`, `deuxAppareils.test.mjs` (l'alerte tient jusqu'à la clôture) |
| Ticket ouvert longtemps | idem (le temps ne retire rien) |
| Paiement partiel, prépaiement, addition divisée, transfert | `alertesPretes.test.mjs` (ticket ouvert : alertes gardées ; transfert : elles suivent le ticket) |
| Clôture sans confirmation, annulation | `alertesPretes.test.mjs`, `deuxAppareils.test.mjs` (plus d'alerte, aucune heure de service, avis annulés) |
| Reconnexion qui rejoue un événement | `deuxAppareils.test.mjs`, `serieService.test.mjs` (ni statistique doublée, ni alerte ressuscitée) |
| Règle de rangement : éteinte, tour complet, partiel, mixte, illisible | `alertesPretes.test.mjs`, `deuxAppareils.test.mjs` |
| Durée inconnue jamais remplacée | `serieService.test.mjs` |

## 5. Démonstration : le serveur ne touche jamais à Servi

Démo locale, 02.12.2026, heure de Zurich. Deux postes simulés dans le même onglet par le sélecteur de rôle (Serveur pour la salle, Cuisinier pour le KDS) ; les écritures passent par les services de l'app, les mêmes que les boutons.

1. **Table 5 de la démo** : « 3 plats prêts à servir, À suivre 2 : 1 Tarte fine aux pommes, 2 Mousse au chocolat noir ». En direct et À suivre déjà servis, rien ne vient après.
2. **22 h 46, salle** : table 6 ouverte, En direct envoyé (Tartare de bœuf ×2, Velouté ×1), À suivre et À suivre 2 annoncés en cuisine.
3. **22 h 47, cuisine** : « Valider En direct » au KDS, deux plats prêts ensemble (22 h 47 min 29 s).
4. **Salle** : plan, « 3 plats prêts à servir, En direct : 2 Tartare de bœuf, 1 Velouté de courge ». Aucun toucher sur Servi.
5. **22 h 48, salle** : réclamation d'À suivre. Les alertes d'En direct se rangent (règle allumée dans la démo). Les lignes restent « envoyé », sans heure de service.
6. **Cuisine** : Filet de féra prêt à 22 h 48 min 20 s, Suprême de volaille à 22 h 48 min 40 s. Rejeu du Filet à 22 h 48 min 43 s : le KDS reprend son heure, la ligne de caisse garde 22 h 48 min 20 s.
7. **Salle** : réclamation d'À suivre 2 ; dessert prêt à 22 h 49 min 19 s. Plan : « 1 plat prêt à servir, À suivre 2 : 1 Moelleux au chocolat ». Dernier dessert, pas de tour suivant : l'alerte tient.
8. **Salle** : encaissement de 166 CHF. Plus d'alerte sur la table 6, ticket encaissé, les cinq lignes « envoyé », `servi_at` vide partout.
9. **Cuisine, après la clôture** : dessert décoché puis recoché deux fois. La ligne garde 22 h 49 min 19 s, aucune alerte ne revient.
10. **Statistiques, patron, aujourd'hui** : 35 plats envoyés, temps de préparation 11 min (« 29 sur 35 plats mesurés »), attente entre prêt et servi 3 min (« 2 sur 29 plats mesurés »). Les 27 autres restent inconnus.

Un premier clic au KDS, tombé pendant un rafraîchissement de la file, a validé le bon de la table 3 de la démo. Données fictives seulement.

## 6. Limites connues

- Un plat lancé par la cuisine avant la réclamation de sa suite (« Lancer ») : coché avant la réclamation, sa préparation reste inconnue ; coché après, elle est comptée depuis la réclamation, donc trop courte. La base ne garde pas l'heure du « Lancer ».
- Les boissons entrent dans les plats envoyés ; le bar ne les coche pas toujours. La part mesurée baisse, elle ne ment pas.
- Une notification déjà affichée sur un téléphone y reste jusqu'à ce qu'on la balaie. L'ouvrir mène à la caisse et ne confirme rien.
- Les commandes Lightspeed n'ont pas de ligne de caisse : hors de la famille neuve, elles restent dans « Écran de cuisine ».

## 7. Mise en production

1. Essai de `20261202_caisse_servi_at.sql` fait le 02.12.2026 sur une base jetable sans réseau, chargée du schéma exporté de la prod (`supabase/essais/jouer.sh`, `supabase/essais/20261202_caisse_servi_at.sql`) : 33 tests sur 33. Ils couvrent le rejeu de la migration, l'inverse puis une nouvelle application, l'empreinte d'un ticket scellé inchangée, le parcours caisse et KDS sous les rôles serveur, cuisinier et patron, le prépaiement, le paiement partiel, l'annulation et la suppression. Aucun essai sur la base de production (décision du 02.12.2026). À rejouer si la migration ou le schéma de la prod change.
2. Migration appliquée en production le 02.12.2026 à 23:18, hors service (aucune écriture de caisse depuis 11:55, aucun avis en attente), avant le front : historique `20261202221835 caisse_servi_at`. Contrôle en lecture seule après coup : colonne présente et vide, deux déclencheurs actifs, fonctions fermées à anon et authenticated, aucune alerte de sécurité sur les objets neufs. Le front déployé n'en est pas changé : « Servi » pose désormais son heure, et la clôture solde les avis.
3. Branche reprise sur `main` le 02.12.2026 (`9b731f42`, carte QR lots 1 et 2 compris), sans conflit : 1581 tests, lint et build verts, plan et statistiques revus dans la démo. Fusion sur `main` et mise en ligne le 02.12.2026, après la migration, lint et build refaits sur l'arbre fusionné. La règle de rangement reste éteinte : la clé `ranger_tour_reclame` n'existe dans aucune maison.
4. Validation métier du rangement par la réclamation avant de l'offrir dans les réglages.

Retour arrière : `20261202_caisse_servi_at.rollback.sql` retire les deux déclencheurs ; la colonne reste tant qu'un front la lit.
