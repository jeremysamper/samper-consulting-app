# P0-B-04, C1 : fiche de remise au chantier Carte QR, comptages de `carte_compter` (03.12.2026)

**Statut** : préparée par Human Intelligence dans le lot P0-B-20, **non remise**. La remise à la session ou au chantier Carte QR est un message à un autre chantier : elle attend l'accord écrit de Jérémy. Aucune branche du chantier Carte QR n'a été touchée.

**Priorité** : P1, non bloquant pour Human Intelligence (revue de P0-B-04, partie 1 section 3, et partie 2 section 3).

## 1. Objet

- Fonction : `public.carte_compter(p_adresse text, p_jeton text default null, p_evenements jsonb default '[]')`, SECURITY DEFINER, exécutable par `anon`.
- Migration : `20261203_carte_qr_langues_stats` (lot 4 de la carte interactive, en production depuis main 80393a9f ; statut « documentee » au manifeste de la sandbox).
- Appelant : la carte interactive publique, `src/carte/api.js`.
- Écrit : `public.carte_consultations`, un compteur par carte, maison, jour de Zurich, type, source et plat (clé unique `nulls not distinct`, ajout par `on conflict do update`). Au plus 50 événements par appel ; une fiche ne compte que pour un plat d'une zone de cette carte.
- Rendu : toujours `{ "ok": true }`, même en cas de refus ou d'erreur.
- Engagement de confidentialité posé par la migration (commentaire de la table) : ni IP, ni cookie, ni appareil, ni table, ni heure.

## 2. Défaut démontré

Aucun plafond : 40 appels identiques, en quelques secondes, ajoutent 40 ouvertures. N'importe qui connaissant l'adresse d'une carte peut gonfler à volonté les ouvertures et les fiches d'un plat.

- Test : `devenv/tests/anon.test.mjs`, « P0-B : carte_compter devrait plafonner les comptages répétés d'une même source (40 appels identiques en quelques secondes n'ajoutent pas 40 ouvertures) », marqué todo depuis P0-B-04.
- Reproduction sur la sandbox locale : `npm run db:local`, puis `npm run test:rls` ; le test apparaît en todo avec le nombre d'ouvertures comptées.
- Ce que le défaut n'est pas : ni fuite de données, ni accès à une autre maison. La taille de la table reste bornée par sa clé unique (une ligne par carte, jour, type, source et plat) ; seule la valeur des compteurs grossit, et chaque appel coûte une écriture.

## 3. Pourquoi c'est P1

Ces chiffres alimenteront le menu engineering, la mise en avant des plats, les conversions entre consultation et commande, les décisions commerciales et les prévisions. Une donnée facile à manipuler ne doit pas devenir une source de décision automatique.

## 4. Critères d'acceptation (fixés par Human Intelligence)

| Exigence | Résultat attendu |
| --- | --- |
| Appels répétés | Pollution artificielle limitée |
| Consultations légitimes | Comptage préservé |
| Double envoi réseau | Pas de double comptage involontaire quand il est détectable |
| Volume par maison | Protection contre les excès |
| Concurrence | Compteurs cohérents |
| Conservation | Purge documentée |
| Confidentialité | Aucun pistage individuel disproportionné |
| Performance | Aucun ralentissement notable de la carte |

Orientation de la revue : déduplication raisonnable, limitation des volumes, agrégation. Ne pas promettre de distinguer parfaitement un visiteur d'un robot.

## 5. Contraintes à garder

- L'engagement « ni IP, ni cookie, ni appareil, ni table, ni heure » de la table, ou sa révision explicite et décidée par Jérémy. Une déduplication qui exigerait un identifiant persistant du visiteur sort du cadre de confidentialité.
- Un plafond fondé sur la source réseau dépend de la confiance accordée aux en-têtes de la passerelle (risque H1 de P0-B-04) : leur relevé en production attend l'accord écrit de Jérémy. Tant qu'il manque, la source réseau n'est qu'un signal, et un plafond par maison et par carte reste la borne effective (même principe que `carte_appeler`).
- Le rendu `{ "ok": true }` en toutes circonstances : la carte ne doit jamais dire si un comptage a été retenu.
- Les refus déjà testés : brouillon, adresse inconnue, plat d'une autre maison, forme fausse, maison éteinte n'écrivent rien ; source « table » pour un jeton de la maison seulement.

## 6. Tests attendus du chantier

- Le test todo ci-dessus devient un test ordinaire et passe ; son seuil peut être ajusté à la règle retenue, sans revenir à « 40 appels, 40 ouvertures ».
- Un test de consultations légitimes : plusieurs ouvertures espacées ou de sources distinctes restent comptées.
- Un test de concurrence : des appels simultanés donnent un compteur cohérent avec la règle.
- Les tests existants de `carte_compter` dans `devenv/tests/anon.test.mjs` restent verts, ainsi que le contrôle du catalogue des fonctions anonymes (douze fonctions, propriétaire, `search_path`, aucun droit à PUBLIC).
- La purge des compteurs, si elle change, est documentée dans la migration.

## 7. Livraison

- Migration additive, compatible avec la carte en ligne et les anciens bundles ; essayée sur la base locale (appliquer, rejouer, revenir en arrière, `npm run db:comparer-schema`), jamais à blanc sur la production.
- Inscrite au manifeste de la sandbox en `non-appliquee` jusqu'à son application, puis livrée par le chantier Carte QR avec son propre retour arrière, selon « Deployment safety » du CLAUDE.md et `.claude/rules/gouvernance-sessions.md`.
- Application en production par Jérémy ou sur son feu vert écrit.

## 8. Références

- `docs/human-intelligence/P0-B-04-LIVRAISON-2026-12-03.md`, sections 6.4, 7 et 8.
- `docs/human-intelligence/P0-B-04-REVUE-CHATGPT-2026-12-03.md`, partie 1 section 3 et partie 2 section 3.
- `docs/human-intelligence/P0-B-BACKLOG-2026-12-03.md`, « Suites de la revue de P0-B-04 ».
