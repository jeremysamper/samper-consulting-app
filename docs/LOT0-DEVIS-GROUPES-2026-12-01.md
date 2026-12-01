# Lot 0 : devis Groupes et Mariages, étape 0

01.12.2026. Étape 0 du plan `docs/PLAN-DEVIS-GROUPES-MARIAGES-2026-12-01.md` (non suivi par git). Aucune migration, aucune écriture en base, aucune Edge Function, aucun changement de comportement de l'app. Seuls ajouts : ce rapport, `src/modules/groupes/devis/casDevis.fixture.mjs` et `src/modules/groupes/devis/moteur.test.mjs`.

Base lue en lecture seule (connecteur Supabase, projet `ppmtoiqgajwcdkbnrcll`) le 01.12.2026 entre 21:34 et 21:40 UTC. Branche : `claude/devis-groupes-lot0-b98943`.

## 0. En bref

- Les 6 documents existants : total stocké, `groupe_lignes_total(lignes)` en base et `totaux()` en Node sont égaux au centime. Écart : zéro. Les deux factures émises (1'606.00 et 912.00) sont épinglées dans un test.
- Les 6 fonctions lues dans `pg_proc` sont identiques au texte des migrations du dépôt (corps normalisé, même empreinte). Aucun écart de code. Un écart d'archive : la migration `20261123_groupes_devis_factures` n'a aucune ligne dans `supabase_migrations.schema_migrations` (voir 2.7).
- Les droits effectifs ne s'écartent pas des défauts du code : personne n'a `factures_groupes` hors consultant et patron, et personne n'a `factures_groupes` sans avoir `manage:groupes`. Un seul écart personnel : une personne au rôle serveur, à Woodland, a `manage:groupes` coché.
- Une migration en attente sur la branche `feat/roles-hotel-droits-gerer` (commit `6787f3aa`, `20261127_roles_hotel_droits.sql`) redéfinit aussi `groupe_evenements_avant_maj` pour ajouter `receptionniste` au droit `manage:groupes`. Non appliquée, aucun compte concerné aujourd'hui. À retenir pour le lot 3 : voir 1.3 et le point 6 de la section 6.
- Les cinq cas du plan sont en tests : 6 tests actifs verts, 18 tests `todo` en attente de `moteur.js`. `npm.cmd run test:unit` : 1333 tests, 1315 passent, 0 échec, 18 todo.
- Lint, build et test:unit passent.
- Des points que le plan ne dit pas et que les lots 1 et 3 doivent absorber, résumés en section 6. Les trois qui comptent le plus : `menu_personnalise` ne doit contenir aucun prix (la table est lisible par tout l'établissement) ; le code actuel devine un taux de TVA quand il manque (8,1 % ou 0 % selon le chemin) ; une deuxième fonction `groupe_lignes_total(jsonb, text default ...)` rendrait l'appel à un argument ambigu.

## 1. Droits effectifs

Lus le 01.12.2026 à 21:35 UTC dans `permissions` (par rôle), `permissions_utilisateurs` (par personne) et `profiles` (comptes actifs), puis recalculés avec la règle exacte de `user_peut_gerer` (consultant toujours vrai, puis la clé de la personne, puis la clé du rôle, puis la liste par défaut de la requête).

### 1.1 Ce que la base contient

- `permissions` : cinq lignes (consultant, cuisinier, patron, resp_cuisine, serveur). Aucune ne porte `manage:groupes` ni `manage:factures_groupes`. Seule clé liée aux groupes : `groupes: true` pour le cuisinier (posée le 30.09.2026). Pas de ligne pour `hote` ni `praticien_spa`.
- `permissions_utilisateurs` : deux lignes touchent aux groupes.
  - une personne au rôle patron, au Rucher d'Evolène : `groupes: false` (visibilité du module). Le module n'est de toute façon pas actif au Rucher (`modules_actifs`). Elle garde `factures_groupes` côté base ; sans effet puisqu'aucun devis n'existe là.
  - une personne au rôle serveur, à Woodland Village : `manage:groupes: true`.
- Aucune ligne, par rôle ou par personne, ne touche `manage:factures_groupes`.

### 1.2 Droits effectifs par rôle (comptes actifs)

| Rôle | Actifs | `factures_groupes` | `manage:groupes` | Module Groupes visible |
|---|---|---|---|---|
| consultant | 2 | 2 | 2 | oui (défaut du code) |
| patron | 6 | 6 | 6 | oui, sauf 1 personne (Rucher, module inactif) |
| resp_cuisine | 6 | 0 | 6 | oui (défaut du code) |
| cuisinier | 11 | 0 | 11 | oui (`groupes: true` en base) |
| hote | 1 | 0 | 1 | oui (défaut du code) |
| serveur | 9 | 0 | 1 (personne, Woodland) | oui (défaut du code) |
| praticien_spa | 2 | 0 | 0 | non |

Personne n'a `factures_groupes` sans `manage:groupes` aujourd'hui (décompte fait compte par compte, pas par rôle).

### 1.3 Comparaison avec le code

| Élément du code | Valeur | Base | Verdict |
|---|---|---|---|
| `droitsAction` `factures_groupes`, `defaultRoles` | consultant, patron | policies de `groupe_devis`, `groupe_factures`, `groupe_paiements` et SELECT de `facturation_reglages` : `user_peut_gerer('factures_groupes', ['consultant','patron'])` | identique |
| `manageableModules` `groupes`, `defaultRoles` | consultant, patron, resp_cuisine, cuisinier, hote | trigger `groupe_evenements_avant_maj` et policy INSERT : `user_peut_gerer('groupes', [consultant, patron, resp_cuisine, hote, cuisinier])` | même ensemble, autre ordre |
| `ROLES_MENUS` (Groupes.jsx) | consultant, patron, resp_cuisine | policies INSERT, UPDATE, DELETE de `groupe_menus` : le même ensemble, écrit en dur | identique, et c'est une vraie garde base |
| `ROLES_SUPPRESSION` | consultant, patron | policy DELETE de `groupe_evenements` : le même ensemble | identique, vraie garde base |
| `ROLES_PRIX` | consultant, patron, resp_cuisine, hote | aucune : la policy SELECT de `groupe_menus` est `user_can_access_etab` seule | garde de présentation seulement |

Ce droit va changer quand une migration en attente passera. `supabase/migrations/20261127_roles_hotel_droits.sql` (commit `6787f3aa`, branche `feat/roles-hotel-droits-gerer`, poussée, non fusionnée dans `main`) ajoute `receptionniste` à la liste par défaut de `manage:groupes` : la policy INSERT de `groupe_evenements` (une policy), la fonction `groupe_evenements_avant_maj` et `defaultRoles` de `groupes` dans `moduleConfig.js`. Ce rapport a été fait sur `main`, qui n'a pas ce commit : le tableau ci-dessus compare la base au code de `main`. Relu le 01.12.2026 à 21:47 UTC, la migration n'est pas appliquée (la fonction ne contient pas `receptionniste`, aucune policy de `groupe_evenements` ne le contient, aucune ligne dans l'historique). Effet sur les droits effectifs au jour de la lecture : aucun, il n'y a aucun compte au rôle réceptionniste dans `profiles`. Conséquence pour le lot 3 : voir 6.

Constat : le code et la base sont en phase. Les droits sont ceux des défauts, plus une personne. Deux conséquences pour le chantier :

1. Les tables neuves du lot 4 (`devis_catalogue`, `devis_categories`, `devis_modeles`) protégées par `factures_groupes` seront lues par 8 personnes aujourd'hui (2 consultants, 6 patrons).
2. `groupe_evenements` se lit sans condition de droit (`user_can_access_etab`) et s'écrit, pour les colonnes de contenu, avec `manage:groupes` (voir 2.1). Tout ce qui est posé dans `menu_personnalise` sera donc lu par chaque cuisinier, serveur et hôte de l'établissement.

## 2. Fonctions lues dans `pg_proc`

Lues le 01.12.2026 à 21:34 UTC. Empreinte = md5 du corps (`prosrc`) avec les espaces réduits ; le même calcul sur la dernière définition de chaque fonction dans `supabase/migrations/` donne le même résultat pour les six.

| Fonction | Dernière migration du dépôt | Empreinte (8 premiers caractères) | Écart |
|---|---|---|---|
| `groupe_evenements_avant_maj` | `20261028_groupes_droit_modifier.sql` | ba5fadd9 | aucun |
| `groupe_vers_reservation(g, ancien)` | `20261028_groupes_vers_reservations.sql` | a69ff4ed | aucun |
| `groupe_evenements_apres_ecriture` | `20261028_groupes_vers_reservations.sql` | 30d96503 | aucun |
| `groupe_devis_garde` | `20261123_groupes_devis_factures.sql` | 888541af | aucun |
| `groupe_factures_garde` | `20261123_groupes_devis_factures.sql` | 0a10040c | aucun |
| `groupe_lignes_total(jsonb)` | `20261123_groupes_devis_factures.sql` | d4fbd38b | aucun |

Les six sont `SET search_path = public, pg_temp`. `groupe_vers_reservation` et `groupe_evenements_apres_ecriture` sont `SECURITY DEFINER` ; les quatre autres sont `SECURITY INVOKER`. Seuls appelants de `groupe_lignes_total` en base : `groupe_devis_garde` et `groupe_factures_garde` (aucune vue, aucune colonne par défaut, aucune contrainte).

Pour chaque fonction : ce qu'elle fait à la valeur (refuse, réécrit, laisse passer), puis ce que les lots doivent y changer.

### 2.1 `groupe_evenements_avant_maj` (déclencheur BEFORE UPDATE de `groupe_evenements`)

Colonnes de contenu (15) : `date_evenement, heure, type_groupe, menu_numero, nom, contact, nb_pax, allergenes_ids, allergies_note, modifications, commentaires, annule, choix, nb_vegetariens, nb_enfants`.

- Refuse : changer l'établissement ; changer une colonne de contenu sans `user_peut_gerer('groupes', …)` quand il y a une session (message « Vous n'avez pas le droit de modifier les groupes… », 42501).
- Réécrit : si une colonne parmi les 12 « à relire » change (les 15 moins `nom`, `contact`, `annule`), le groupe repasse à `a_lire`, `lu_par`, `lu_at`, `pret_par`, `pret_at` remis à nul, `modifie_at = now()` ; rétablir un groupe annulé fait de même. Les horodatages d'état, `id`, `created_by`, `created_at` sont gelés ; `updated_at` est posé.
- Laisse passer : tout appel sans session (service role, éditeur SQL), et tout changement d'une colonne hors liste (une colonne neuve passe sans garde et sans passage au rouge tant qu'elle n'est pas ajoutée).

Une autre migration, en attente sur une autre branche, redéfinit aussi cette fonction : voir 1.3 et le point 6 du lot 3 en section 6. Le corps ci-dessus est celui de la base au 01.12.2026, sans `receptionniste`.

Lot 3 : ajouter `menu_personnalise` aux deux tuples, `contenu_change` (15 devient 16) et `a_relire` (12 devient 13), des deux côtés (`new.` et `old.`). `jsonb` se compare dans un tuple sans fonction supplémentaire (c'est déjà le cas de `choix`). Colonne nullable, sans défaut `'{}'` : nul = le modèle, comme aujourd'hui. Effet voulu : un menu modifié repasse le groupe en rouge et exige `manage:groupes`.

Deux précautions à écrire dans le brief du lot 3 :

1. Ne pas écrire `menu_personnalise` quand le menu du devis est identique au modèle : sinon l'acceptation d'un devis pour un groupe déjà « prêt » le repasse en rouge sans raison.
2. L'acceptation écrit deux tables en deux appels, sans transaction : le devis (droit `factures_groupes`) et le groupe (droit `manage:groupes`). Écrire d'abord le groupe (réversible), puis passer le devis à `accepte` (figé). Si l'ordre est inverse et que le second appel échoue (personne avec `factures_groupes` sans `manage:groupes`, cas possible car la case est cochable par personne), le devis est figé sans que la cuisine ait son menu.

`groupe_evenements_avant_insert` (lu aussi, 412 caractères) ne touche pas au contenu : il pose l'auteur et remet l'état à `a_lire`. Rien à y changer.

### 2.2 `groupe_vers_reservation(g, ancien)` et `groupe_evenements_apres_ecriture`

- `groupe_evenements_apres_ecriture` (AFTER INSERT OR UPDATE) ne rappelle la fonction que si l'un de 12 champs a changé : `date_evenement, heure, nb_pax, nom, contact, type_groupe, menu_numero, allergenes_ids, allergies_note, nb_vegetariens, nb_enfants, annule`. Elle enveloppe l'appel dans un bloc d'exception : une erreur devient un avertissement, l'écriture du groupe n'échoue jamais à cause de la réservation.
- `groupe_vers_reservation` (SECURITY DEFINER) crée ou réécrit la réservation liée : couverts = `nb_pax`, nom, téléphone et e-mail tirés de `contact`, note libre « Mariage, menu n°3. Dont 12 végétariens, 8 enfants. Allergies : … », statut, tags d'allergènes. Elle ne lit ni `choix` ni `modifications` ni `menu_personnalise`. Elle réécrit toujours ; elle ne refuse jamais (retour anticipé seulement pour un groupe annulé sans réservation).
- Lot 3 : rien d'obligatoire. Option : afficher « menu personnalisé » dans la note de la réservation ; il faudrait alors ajouter `menu_personnalise` au filtre de `groupe_evenements_apres_ecriture` et au texte de `v_notes`, sinon la réservation ne se rafraîchit pas.
- À trancher avant le lot 3 : `nb_pax` alimente `nb_couverts`. Les convives détaillés du devis (adultes, enfants, végétariens, prestataires, hébergés) doivent s'écrire dans le groupe avec une règle explicite : les prestataires et les hébergés ne sont pas des couverts de salle sans choix du patron.

### 2.3 `groupe_devis_garde` (déclencheur BEFORE INSERT OR UPDATE de `groupe_devis`)

- À l'insertion : réécrit `numero` (nul, posé ensuite par `groupe_docs_numeroter`), `created_by` (l'appelant), `created_at`, `accepte_le`, `accepte_par`, `envoye_le`, `refuse_le` selon le statut ; refuse un groupe d'un autre établissement (42501).
- À la modification : refuse de changer établissement, numéro, auteur, date de création ; refuse de modifier un devis resté accepté sauf pour les colonnes libres `groupe_evenement_id, notes, envoye_le, statut, accepte_le, accepte_par, refuse_le, updated_at` et `total` ; refuse de défaire une acceptation quand une facture prévue ou émise existe (« Ce devis a déjà des factures : il reste accepté ») ; réécrit les horodatages et auteurs aux changements de statut ; refuse un groupe d'un autre établissement.
- Toujours, à chaque écriture : réécrit `total := groupe_lignes_total(new.lignes)`.
- Laisse passer : toute colonne neuve, sur un devis non accepté.

Ce que cela dit du plan :

- Rien à ajouter pour figer `contenu` à l'acceptation : la comparaison est faite sur `to_jsonb(new) - libres - 'total'`, donc toute colonne neuve y entre d'office, `contenu` comme `prix_mode`. À prouver par un essai à blanc au lot 1 (begin, update, rollback sur un devis de test), comme le plan le prévoit.
- Garde contre l'ancien bundle (lot 1), à poser après le contrôle du devis accepté et avant `new.total := …` :

```sql
if tg_op = 'UPDATE'
   and old.contenu is not null
   and new.lignes is distinct from old.lignes
   and new.contenu is not distinct from old.contenu then
  raise exception 'Mettez l''app à jour pour modifier ce devis' using errcode = '42501';
end if;
```

Ce que le front actuel écrit, relevé dans `src/hooks/useFacturationGroupes.js` : seul `modifierDevis` (ligne 341) envoie `lignes` (après `lignesEnregistrables`) ; `changerStatutDevis` (345), `notesDevis` (344) et le lien au groupe (347) n'envoient chacun qu'une colonne. La garde ne bloque donc que la modification d'un devis v2 par un ancien bundle ; envoyer, accepter ou refuser un devis v2 depuis un ancien bundle reste possible, ce qui est le comportement voulu (il ne touche pas au contenu). Conditions à tenir :

- `contenu` nul pour tous les devis v1 : colonne nullable, aucun défaut `'{}'`, sinon la garde frapperait les devis d'aujourd'hui. Les 3 devis existants gardent donc `contenu` nul.
- Les lignes projetées doivent porter exactement les champs que `ligneEnregistrable` conserve (`id, libelle, detail, quantite, prixUnitaire, tvaTaux, deduction`) si l'on veut qu'un ancien bundle qui réenregistre sans rien changer passe ; avec des champs en plus (`categorieId`, `tvaCode`, comme le plan 2.2 le prévoit pour les rapports), toute réécriture par l'ancien bundle change `lignes` et reçoit le refus. C'est préférable (le message est clair) et c'est ce qu'il faut annoncer dans l'écran.
- `lignes` doit changer seulement quand `contenu` change : un taux de TVA modifié dans `tva_taux` ne doit pas réécrire les lignes d'un devis sans réécrire son `contenu` (le plan fige déjà `tvaTaux` dans la ligne).
- Le faux serveur de la démo (`src/demo/fauxSupabase.js`, `avantEcriture`, ligne 294 pour `groupe_devis`) doit imiter la nouvelle garde, sinon `lint:demo` ou l'essai en démo divergent de la base.

### 2.4 `groupe_factures_garde`

- À l'insertion : refuse un statut autre que `prevue` ou `emise` ; remet à nul `annulee_le`, `motif_annulation`, `emise_le`, `emise_par` ; réécrit `numero`, `created_by`, `created_at`.
- Facture émise : réécrit `montant := groupe_lignes_total(new.lignes)` avant de comparer, refuse tout changement hors `echeance, mode_prevu, envoyee_le, relances, notes, groupe_evenement_id, statut, annulee_le, motif_annulation, updated_at`, refuse de redevenir prévue, refuse l'annulation tant qu'un paiement existe.
- Facture prévue : réécrit `montant` à chaque écriture.
- Facture annulée : ne se modifie plus (sauf notes, groupe).
- Laisse passer : toute colonne neuve sur une facture prévue.

Point de vigilance vérifié sur les données : pour une facture émise, `montant` est recalculé puis comparé à l'ancien. Si le montant stocké ne valait pas le total de ses lignes, la moindre écriture (même l'annulation) serait refusée comme « contenu figé ». Les deux factures émises sont cohérentes (1'606.00 et 912.00, voir section 3), donc aucune n'est bloquée.

Lot 6 (mode HT) : la fonction de total est appelée ici aussi. Voir 2.5.

### 2.5 `groupe_lignes_total(p_lignes jsonb)`

SQL, IMMUTABLE. Somme des `round(quantite * prixUnitaire, 2)` sur les éléments du tableau. Un champ qui n'est pas un nombre JSON compte pour 0 sans erreur ; elle ignore `tvaTaux`, `remise` et tout autre champ. Elle ne refuse jamais : elle réécrit le total via les deux gardes. `round` sur `numeric` arrondit la demi-unité loin de zéro, comme `arrondiLoinDeZero` côté front.

Points pour les lots :

- Lot 1 : la projection doit émettre `quantite` et `prixUnitaire` en nombres JSON, jamais en chaînes (la base les lirait comme 0 sans alerte). `calculs.js` le fait déjà (`normaliserQuantite`, `normaliserPrix`) ; un test du moteur doit le vérifier.
- Lot 1 : la base ne sait rien d'un taux de TVA. Aucune de ces fonctions ne peut refuser une ligne « TVA à choisir » ; ce blocage reste côté front (PDF et envoi), comme le plan le dit.
- Lot 6 (mode HT) : si la fonction gagne un second paramètre avec valeur par défaut (`groupe_lignes_total(p_lignes jsonb, p_mode text default 'ttc')`) tout en gardant la version à un argument, l'appel `groupe_lignes_total(x)` des deux gardes devient ambigu (« function is not unique »). Remplacer la version à un argument dans la même migration que ses deux appelants, ou nommer la nouvelle fonction autrement. Dans tous les cas, le mode par défaut reproduit le calcul actuel à l'identique : les factures émises doivent garder leur total.

### 2.6 Triggers en place

`trg_groupe_devis_10_garde`, `trg_groupe_devis_20_numero`, `trg_groupe_devis_updated_at` ; `trg_groupe_factures_10_garde`, `_20_numero`, `_updated_at` ; `trg_groupe_paiements_10_garde` ; `trg_groupe_evenements_avant_insert`, `_avant_maj`, `_vers_reservation`. Tous activés. L'ordre de nom (`10_garde` avant `20_numero`) est celui qui fait numéroter après la garde ; un déclencheur de versions (lot 5) doit prendre un nom qui passe après `10_garde` pour lire les valeurs déjà réécrites.

### 2.7 Écart d'archive : migration non enregistrée

`supabase_migrations.schema_migrations` n'a aucune ligne pour `20261123_groupes_devis_factures` (ni pour `20261123_carte_boissons_droits`). Les objets existent et correspondent au dépôt, donc le SQL a été appliqué autrement que par `apply_migration`. Sans effet sur l'app. À retenir : appliquer les migrations du chantier par `apply_migration`, pour que `list_migrations` les montre, et ne pas se fier à cette liste pour dire que la 20261123 manque.

## 3. Recalcul des six documents

Établissement Démo (`etab-1781452861459`), seul établissement qui porte des devis. Lus le 01.12.2026 à 21:36 UTC : 3 devis, 3 factures (2 émises, 1 prévue), 2 paiements. `Stocké` : colonne `total` ou `montant` posée par la base. `Base` : `groupe_lignes_total(lignes)` exécutée au même instant. `Node` : `totaux(lignes).total` de `src/modules/groupes/facturation/calculs.js`.

| Document | Statut | Stocké | Base | Node | Écart | TVA incluse (Node) |
|---|---|---|---|---|---|---|
| DEV-2026-0001 | accepté | 3'040.00 | 3'040.00 | 3'040.00 | 0 | 227.79 (8,1 %) |
| DEV-2026-0002 | envoyé | 10'144.00 | 10'144.00 | 10'144.00 | 0 | 746.30 (8,1 % : 733.12 ; 3,8 % : 13.18) |
| DEV-2026-0003 | accepté | 1'606.00 | 1'606.00 | 1'606.00 | 0 | 120.34 (8,1 %) |
| FAC-2026-0001 | émise | 1'606.00 | 1'606.00 | 1'606.00 | 0 | 120.34 (8,1 %) |
| FAC-2026-0002 | émise | 912.00 | 912.00 | 912.00 | 0 | 68.34 (8,1 %) |
| facture prévue (sans numéro) | prévue | 2'128.00 | 2'128.00 | 2'128.00 | 0 | 159.45 (8,1 %) |

Aucun écart. Les lignes sont conservées dans `DOCUMENTS_PROD` de la fixture ; un test les rejoue et épingle les deux factures émises.

Remarque qui sert au lot 1 : DEV-2026-0002 contient une « Location de la salle » à 8,1 % et des chambres à 3,8 %, saisies au moment de la mise en place de la vitrine. Ce sont des données de démonstration, pas des choix de la fiduciaire.

## 4. Les cinq cas en tests

### 4.1 Fichiers

- `src/modules/groupes/devis/casDevis.fixture.mjs` : la saisie (forme du contenu v2 du plan, 2.2), les attendus au centime et la projection plate de chacun des cinq cas, soit sept jeux (le cas 1 a deux variantes A et B, le cas 2 deux traitements de la salle). Elle contient aussi les six documents de production et le total que la base a rendu pour chaque projection.
- `src/modules/groupes/devis/moteur.test.mjs` : les tests.

### 4.2 Comment `test:unit` les trouve

`package.json` : `"test:unit": "node --test \"src/**/*.test.mjs\""`. Le motif `src/**/*.test.mjs` ramasse `moteur.test.mjs` ; `casDevis.fixture.mjs` ne se termine pas par `.test.mjs`, donc n'est pas pris pour un test. Preuve : `npm.cmd run test:unit` rend 1333 tests, 1315 passent, 0 échec, 18 todo ; ces 18 todo et 6 des tests actifs sont ceux du nouveau fichier (lancé seul : 24 tests).

### 4.3 Ce que les tests font

Actifs (6), avec le `totaux()` actuel :

1. Cohérence interne des attendus (sommes des bases, des TVA, de la remise répartie, brut moins remise du cas 1B).
2. Cas 1A, 2 (salle imposée), 2 (salle exclue), 3 et 4 contractuel : `totaux()` rend le total, la TVA, la base et la TVA de chaque taux, la base hors TVA (salle exclue plus taxes) et la somme des lignes projetées, tous au centime.
3. Cas 1B et 5 : la projection plate avec lignes négatives (remise de ligne, remise globale répartie) donne les mêmes attendus. Le `totaux()` actuel ne calcule pas de remise ; il sait sommer les lignes négatives que le moteur produira.
4. Les sept projections valent ce que `groupe_lignes_total` a rendu en base (valeurs lues le 01.12.2026).
5. Les six documents de production : stocké, base et `totaux()` égaux au centime.
6. Les deux factures émises gardent 1'606.00 et 912.00.

Todo (18), actifs dès que `moteur.js` existe : pour chaque jeu, `calculerDevis(saisie, { taux, date })` rend les attendus (total, TVA par taux, hors TVA, taxes et débours) puis une projection égale à celle du plan et à la valeur lue en base ; plus quatre tests propres aux cas (menu modèle non modifié et prix gardé à 65 en 1B, options non retenues hors total avec leur montant en 4, remise répartie sans perdre un centime et sans toucher les taxes en 5). La forme exacte de la sortie du moteur est isolée dans la fonction `lire()` du test : le lot 1 peut renommer les clés sans toucher aux nombres.

Preuve que les todo sont bien câblés : avec un `moteur.js` provisoire qui renvoie la fixture, les 24 tests passent (essai fait puis supprimé). Sans lui, les 18 sont déclarés `todo` sans corps, donc la suite reste verte et le compte des todo dit ce qui reste.

### 4.4 Les attendus du plan tiennent

Les chiffres de la section 4 du plan sont tous retrouvés par `totaux()` (indépendant du script de calcul du plan) et par la base : 1A 1'740.00 (TVA 130.38) ; 1B 1'755.00 (131.50) ; 2 : 5'240.00 (TVA 392.64 si la salle est imposée, 355.17 si elle est exclue) ; 3 : 29'450.00 (2'101.82) ; 4 contractuel 2'325.00 (174.21) ; 5 : 9'210.00 (430.03). Aucune correction à apporter au plan.

### 4.5 Ce que la projection plate ne dit pas

Dans la projection, la salle exclue du champ (cas 2, cas 5), la taxe de séjour et les débours portent tous `tvaTaux: 0`. Le `totaux()` actuel les range sous « Hors TVA » ensemble ; la distinction entre exclu, exonéré et taxe ne vit que dans `contenu`. Les factures, bâties sur les lignes plates, ne pourront pas afficher « Taxes et débours » à part sans reprendre `tvaCode` ou `genre` dans la ligne. C'est le même point que celui des champs conservés par `ligneEnregistrable` (2.3). À décider au lot 1 : une ligne plate porte `genre` et `tvaCode` en plus, et `ligneEnregistrable`, `lignesAcompte` et `lignesSolde` les conservent.

## 5. Questions de TVA pour la fiduciaire

Mail prêt à envoyer, rien n'a été envoyé. À joindre à l'envoi si possible : un exemple de devis de mariage.

> Objet : Quatre questions de TVA pour nos devis de groupes et de mariages
>
> Madame, Monsieur,
>
> Nous préparons un nouvel outil de devis pour les groupes et les mariages. Il applique le taux de TVA que nous lui indiquons et ne le devine jamais. Quatre cas restent à trancher avec vous, pour que nous les enregistrions une fois pour toutes.
>
> 1. Location ou privatisation de salle. Quand la salle est louée seule, ou facturée à part du repas, à quel traitement est-elle soumise : taux normal de 8,1 %, hors champ de la TVA, ou imposée par option ? Et quand la salle est comprise dans le prix du repas, suit-elle le taux du repas ?
>
> 2. Forfait qui mêle repas et nuitées. Pour un prix unique qui comprend le repas et les chambres (un mariage avec hébergement, par exemple), devons-nous répartir le prix entre le repas à 8,1 % et les nuitées à 3,8 %, ou le traiter comme une seule prestation selon l'article 19 LTVA ? Si nous répartissons, sur quelle base : les prix de nos tarifs, ou une autre clé ?
>
> 3. Petit-déjeuner compris dans la nuitée. Le petit-déjeuner suit-il le taux de l'hébergement à 3,8 %, ou doit-il être sorti à 8,1 % ?
>
> 4. Droit de bouchon. Quand le client apporte ses bouteilles et que nous facturons un montant par bouteille, quel taux devons-nous appliquer ?
>
> Pouvez-vous aussi nous dire, pour chaque réponse, à partir de quelle date elle vaut, puisque les taux changent. Une réponse écrite nous permettra de la garder au dossier.
>
> Nous vous remercions d'avance.
>
> Avec nos meilleures salutations,
> Jérémy Samper

Les réponses alimentent le catalogue du lot 4 (code de TVA par défaut de chaque catégorie), pas le moteur.

## 6. Ce que cela change au plan

Aucune décision du plan n'est remise en cause. Le principe « contenu riche, lignes projetées » tient : rien dans la base ne s'y oppose, et les chiffres de la section 4 sont exacts.

### Lot 1 (moteur et TVA)

1. Garde contre l'ancien bundle : le texte de 2.3 convient. Elle ne bloque que `modifierDevis` d'un ancien bundle sur un devis v2 ; envoyer, accepter, refuser et relier restent permis. `contenu` nullable sans défaut. Mettre à jour `fauxSupabase.js` (`avantEcriture`, `groupe_devis`).
2. Figer `contenu` : acquis par la structure de `groupe_devis_garde` (2.3), à prouver par un essai à blanc.
3. Aucun taux deviné : le code actuel en devine deux fois, différemment. Une ligne sans taux (`tvaTaux` absent ou illisible) est enregistrée à 8,1 % par `ligneEnregistrable` et comptée à 0 % par `totaux()` ; `null` ou une chaîne vide valent 0 % aux deux endroits. Mesuré en Node le 01.12.2026. Le plan dit déjà « une ligne neuve prend le taux de sa catégorie, sinon TVA à choisir » ; il faut en plus que le moteur et la projection refusent de produire une ligne sans taux, et retirer `TAUX_DEFAUT` des chemins de création (`nouvelleLigne`, repli de `lignesAcompte`) au fil des lots.
4. La projection plate doit porter `genre` et `tvaCode` si les factures doivent distinguer exclu, exonéré et taxes (4.5), et les nombres en JSON.
5. Table `tva_taux` lisible par tout compte connecté, comme prévu : rien dans les droits actuels ne s'y oppose.

### Lot 3 (menus personnalisés)

1. `groupe_evenements_avant_maj` : ajouter `menu_personnalise` aux deux tuples (2.1). Colonne nullable sans défaut.
2. `menu_personnalise` ne contient aucun prix : `groupe_evenements` se lit par tout l'établissement (cuisiniers et serveurs compris) alors que `ROLES_PRIX` n'est qu'une garde d'écran et que le modèle porte `prix_pax`. Le plan 2.7 écrit « sous la forme d'un menu modèle » : retirer `prix_pax` et tout montant à l'écriture. Les prix restent dans `contenu` du devis, qui est gardé par `factures_groupes`.
3. N'écrire `menu_personnalise` que si le menu diffère du modèle (sinon un groupe « prêt » repasse en rouge sans raison).
4. Acceptation en deux écritures : le groupe d'abord, le devis ensuite (2.1).
5. `groupe_vers_reservation` : aucune modification obligatoire (2.2). Décider comment les convives détaillés du devis s'écrivent dans `nb_pax`, `nb_enfants` et `nb_vegetariens`.

6. La migration du lot 3 qui refait `groupe_evenements_avant_maj` part du corps lu dans `pg_proc` le jour où elle s'écrit, et de nouveau juste avant son application, pas du dernier fichier de `main` : le dernier `create or replace` appliqué l'emporte. La migration `20261127_roles_hotel_droits.sql` (commit `6787f3aa`, non fusionnée, non appliquée au 01.12.2026 21:47 UTC) change dans cette fonction l'appel `user_peut_gerer('groupes', array['consultant','patron','resp_cuisine','hote','cuisinier'])` pour y ajouter `receptionniste`. Deux ordres sont possibles :
   - 20261127 appliquée d'abord, lot 3 ensuite : un corps recopié de `20261028_groupes_droit_modifier.sql` effacerait `receptionniste` de la liste, sans erreur ni alerte. C'est le risque réel.
   - Lot 3 appliqué d'abord, 20261127 ensuite : `menu_personnalise` reste, parce que la 20261127 ne remplace pas la fonction par un texte écrit à l'avance. Elle lit la définition vivante (`pg_get_functiondef`), y remplace l'appel exact ci-dessus, et exige une seule occurrence. Si le lot 3 reformate cet appel (espaces, guillemets, ordre des rôles), elle s'arrête avec « appel(s) attendu(s) 1 » au lieu de s'appliquer : garder l'appel tel quel, ou adapter la 20261127 avant de la lancer.
   Écrire la migration du lot 3 de la même façon que la 20261127 (remplacer dans la définition vivante les deux tuples, avec un contrôle du nombre d'occurrences) évite de dépendre de l'ordre. Dans tous les cas, relire `pg_get_functiondef` juste avant d'appliquer.

### Lots 4 à 6

- Lot 4 : le droit `factures_groupes` couvre aujourd'hui 8 personnes ; les questions de TVA de la section 5 doivent partir avant ce lot (décision 3 du plan).
- Lot 5 : le déclencheur de versions prend un nom qui passe après `trg_groupe_devis_10_garde` (2.6).
- Lot 6 : voir 2.5 pour la signature de `groupe_lignes_total` (pas de surcharge ambiguë ; mode par défaut identique à l'actuel).
- Tous les lots : appliquer les migrations par `apply_migration` (2.7).

## 7. Vérifications faites

- `npm.cmd run lint` : vert (eslint, borders, glossary, capture, on-color, demo).
- `npm.cmd run build` : vert.
- `npm.cmd run test:unit` : 1333 tests, 1315 passent, 0 échec, 18 todo (les 18 du moteur).
- Base : uniquement des `select` (catalogue, `pg_proc`, `pg_policies`, `pg_trigger`, tables de droits, six documents, `groupe_lignes_total` sur les sept projections). Rien d'écrit, aucune fonction créée.
- Non fait, par construction : la lecture n'a vu aucun écran. Le test d'égalité avec la base compare des valeurs lues le 01.12.2026, pas un appel en direct ; il se refait avec la requête de la section 4.3 si la fonction change.
