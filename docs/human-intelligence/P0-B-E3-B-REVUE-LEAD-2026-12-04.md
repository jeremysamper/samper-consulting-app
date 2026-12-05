# P0-B-E3-B-CORRECTIF : revue du Lead, étage P0 accepté localement, mise en production anticipée recommandée à Jérémy (04.12.2026)

Revue rendue par le Lead Software Engineer, sans ChatGPT (décision de Jérémy du 04.12.2026), sur les décisions de `P0-B-24-REVUE-LEAD-2026-12-04.md` (sections 5, 6 et 8). Livraison : branche locale `hi-p0b-e3b`, tirée de `08d6d604`, quatre commits, jamais poussée. Document de livraison : `P0-B-E3-B-CORRECTIF-2026-12-04.md`.

| Commit | Contenu |
| --- | --- |
| `2bd455d8` | migration `20261205_etablissements_suppression_fermee.sql` et son retour arrière, non appliqués en production |
| `e05c5900` | écran Paramètres : plus aucun chemin de suppression, phrase de maintenance, `deleteEtablissement` retiré du pont |
| `bcaf790b` | manifeste, tests de la migration, de l'écran et d'un ancien bundle |
| `27ef69d4` | document de livraison et backlog |

## 1. Contrôles du Lead

Relancés par le Lead sur `27ef69d4`, verrou de la base réservé puis libéré :

| Commande | Résultat |
| --- | --- |
| lint | code 0, la démo couvre tout ce que l'application appelle |
| test:unit | 1601 réussis, 0 échec |
| build | code 0, précache 469 entrées |
| db:synchroniser:plan, db:synchroniser | code 0 ; 25 migrations dans l'ordre, la fermeture en 24e (empreinte c14f420e, celle de la procédure) ; 2192 lignes d'écart avec le snapshot, toutes attribuées, dont 5 à cette migration |
| db:reproductibilite | code 0 |
| db:reset:tests puis test:rls, deux fois de suite sans relance | chaque fois 316 réussis (268 comportement, 48 schéma), 0 échec, 0 ignoré, 22 todo, schéma final conforme, 0 verrou mortel (381 et 362 s) |
| fichiers seuls | `etablissements-consultant` 11 réussis et 2 todo ; garde de la migration et `planning-fermeture-suppression` (phase schéma) 11 réussis |
| test:e2e | 19 réussis |
| test:pwa, générations V0, V1, V2 reconstruites puis retirées | 20 réussis, dont l'ancien bundle V1 refusé sans rien effacer |
| db:comparer-schema | code 0, parité avec la production non vérifiée |
| db:inventaire-securite | 213 fonctions SECURITY DEFINER, 12 par anon, 97 par authenticated, 0 sans search_path, inchangé |
| droits effectifs locaux | `authenticated` sans DELETE sur `shifts` ni sur `etablissements`, UPDATE gardé ; policies `etabs_insert`, `etabs_read`, `etabs_update` |

Relecture du code :
- Migration : la garde de forme n'accepte que deux états connus des policies (avant ou après), compare le texte de `etabs_write` et de `etabs_read` à celui de l'instantané, et refuse tout autre état sans rien faire. La garde des droits vérifie après coup, par `has_table_privilege`, que ni `authenticated` ni `anon` ne gardent DELETE et que SELECT, INSERT et UPDATE restent : l'enregistrement de Paramètres ne peut pas casser sans que la transaction s'annule. Le retour arrière rend les policies et les droits à l'identique.
- `etabs_read` porte la lecture du consultant sur toutes les fiches : retirer `etabs_write` (ALL) ne change pas la lecture, et l'upsert de l'écran passe toujours.
- Écran : la confirmation fausse (« seront dissociées ») a disparu. La nouvelle fenêtre dit ce que ferait la base, que rien n'a été effacé, et ne lance aucune requête. Phrases courtes et complètes, au vous.
- `components/` n'est pas touché. L'application historique garde son propre `deleteEtablissement` et reçoit le même refus de la base.

## 2. Verdict : étage P0 accepté localement

Les cinq demandes du lot sont tenues : migration et gardes, inventaire des lecteurs de `actif` avant tout archivage, écran sans chemin destructeur, tests (dont un vrai ancien bundle V1 qui reçoit un refus propre et n'efface rien), batterie en deux passages et droits effectifs relevés. Relevé de production et procédure de mise en production anticipée préparés sans être exécutés.

Réserves :
- R5 : la fenêtre de maintenance n'a été vue ni sur iPad, ni au téléphone, ni en anglais ou en espagnol. Ses phrases sont hors glossaire et passent par la traduction à la volée.
- R6 : la parité de production des policies, des droits et des clés étrangères n'est pas relevée. La garde de forme refusera d'elle-même un état inattendu, mais le relevé D-E3B-5 reste un préalable de la mise en production.

## 3. Décisions du Lead

| N° | Décision |
| --- | --- |
| D-E3B-6 | Confirmé : pas d'archivage par `actif`, qui veut déjà dire « maison éteinte pour le public ». Un vrai archivage (masquage dans la coque, lectures des équipes, réservations) est un état à part, à concevoir en B3. |
| D-E3B-7 | Écart accepté : la consigne du Lead était fausse sur ce point. La modification d'une maison non rattachée ne peut pas être refusée sans la borne de l'étage P1, qui attend P0-B-17. Le todo 8 reste todo avec le rattachement à soi-même. |
| D-E3B-8 | Le libellé « Établissement actif (visible dans l'application) » est faux et se corrige maintenant, en un commit sur `hi-p0b-e3b`, sans changer le comportement : « Maison ouverte au public (carte, commande et demandes par QR) ». Il ne promet pas la fermeture de la réservation de table, qui l'ignore encore (C2, chantier Réservations). |
| D-E3B-9 | Le front part avec la chaîne HI, pas avec l'étage P0 anticipé. Tant que Jérémy garde la décision de ne rien pousser sur `main` avant la fin du projet, seul le SQL peut partir plus tôt, et il suffit : l'écran en ligne affiche déjà un refus propre. |

## 4. Décisions réservées à Jérémy

| N° | Décision | Recommandation du Lead |
| --- | --- | --- |
| DJ-E3B-3 | Ce correctif retire une fonctionnalité existante : supprimer une maison depuis l'application. Elle devient une maintenance faite après une sauvegarde. Si Jérémy veut la garder en libre-service, il faudra une fonction serveur gardée (consultant rattaché, nom de la maison retapé, refus tant que la maison porte un historique, journal), à concevoir en B3. | accepter le retrait : une maison ne se supprime presque jamais, et une erreur efface 143 tables sans retour |
| D-E3B-5 | Relevé de production en lecture seule (document de livraison, section 6) | oui, juste avant DJ-E3B-1 |
| DJ-E3B-1 | Mise en production anticipée de la migration seule, hors de la chaîne HI, hors service, selon la procédure de la section 7 du document de livraison | oui |
| DJ-E3B-2 | À qui s'adresse une demande de suppression : la fenêtre dit « l'administrateur de l'application » | laisser ainsi, ou nommer Samper Consulting |

## 5. Suite

1. Sur `hi-p0b-e3b` : le commit du libellé (D-E3B-8), glossaires anglais et espagnol complétés pour ce libellé.
2. **P0-B-24-CORRECTIF**, branche locale `hi-p0b24-correctif` tirée de ce commit de libellé : étapes 1 à 3 en base selon D-24-1 à D-24-7, point d'arrêt, puis étape 4 au front.
3. P0-B-13, puis B1-QA.

Fin de la revue P0-B-E3-B-CORRECTIF.
