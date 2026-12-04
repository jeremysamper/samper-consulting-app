# P0-B-E3 : livraison, Samper Secure Client Lifecycle et PWA (04.12.2026)

Lot local. Branche `hi-p0b-e3`, créée depuis `hi-p0b-22`. Version finale, après les décisions du Lead du 04.12.2026 (section 20). Rien de poussé, rien de fusionné, aucune lecture ni écriture distante, aucun essai en production, aucun service payant, aucune donnée réelle, aucun secret. Prompt officiel : `P0-B-22-REVUE-CHATGPT-2026-12-04.md`, Partie 2, sections 1 à 27. Plan : `P0-B-E3-PLAN-2026-12-04.md` (cde0eaa6).

Niveaux de preuve : S lecture statique du source, C test de contrat, X exécution effective (vrai build `localpwa` et son service worker, ou base locale).

## 0. Décisions proposées

| Objet | Proposition | Raison |
| --- | --- | --- |
| B-02A en production | **GO proposé, dans l'ordre de la section 21 et après la batterie finale** | Avec B-02A seule, un client V0 qui fait « Remplacer » sur une personne désactivée après l'aperçu perd la semaine cible (953217cf, X). a2 ferme ce chemin : livrée en migration (c0116798, f9d3f45d), elle laisse la semaine intacte sur le vrai V0 installé, le refus s'affiche (`anciens-clients-planning.pwa.mjs`, X, dans la batterie). `/index.html` avec `components/` n'existe qu'en développement (section 10). Ordre : moteur, `planning_supprimer` et front V2, a2, B-02A, garde. |
| Contract de P0-B-03 en production | **NO-GO, inchangé** | Sous Contract, le vrai calcul de l'ancien client (d8e05704) montre un solde faux de 12 heures, sans réserve (7aed7041, X). Le registre ne change rien : un ancien client ne le lit jamais. Aucun contrôle serveur ne distingue un calcul local sur des données déjà téléchargées. |
| P0-B-24 (Purchase Document Integrity) | **NO-GO pour un diff, GO pour un audit en lecture seule** | Section 21. |
| E3-05 étape 2, fermeture de la suppression directe | **a2 livrée en local**, migration `20261204b_planning_fermeture_suppression` non appliquée (c0116798, f9d3f45d) | Tranché par le Lead sur délégation de Jérémy le 04.12.2026 : a2, d écarté (sections 10 et 20). a1 écarté (corruption muette). |
| E3-C2, garde de chevauchement | **Livrée en local**, migration `20261204c_planning_garde_chevauchement` non appliquée (9a97b668, 7ffb9171) | Par instruction, portée maison, jours passés compris, sans exemption ; elle refuse de s'appliquer avant a2 (sections 11 et 20). Aucun pointage contrôlé. Le 40P01 restant (mise à jour directe contre « Remplacer ») est accepté comme refus sans perte ; l'écran le dit clairement (dae58faa). |
| E3-C3, chevauchements déjà en production | **Fait par le Lead, en lecture seule** | 0 dans une maison réelle, 0 entre maisons, 0 à venir ; 23 paires dans la maison Démo, laissées au chantier vitrine (P0-B-E3-C au backlog). |
| I-8, appareil partagé et mise à jour | **Livré en local** (5ae8006f) | Seul ce que la session courante enverra fait attendre la mise à jour ; les éléments d'un autre compte restent en file et s'annoncent à part (section 4). |
| Registre de compatibilité (E3-03, B) | Livré en local, migration non appliquée | Section 7. Il coordonne les clients à jour ; il ne protège aucun ancien client. |
| Indépendance du moteur (D4) | Condition remplie | Section 12. Constat du manifeste corrigé (6a18da89). |
| GO global | **Aucun** | La protection des anciens clients est démontrée pour le Planning (a2 et garde, X), pas pour les soldes RH sous Contract. |

## 1. Commits du lot

| Commit | Objet |
| --- | --- |
| 0a160ebd | PRE : indice des refus `DOCUMENTS_REJEU_REFUSE` et `DOCUMENTS_RETOUR_REFUSE` réécrit (D6) |
| c607566c | Manifeste et copie locale de `20261203_documents_ecriture_droits` au commit de l'indice |
| db203a0f | Suites de P0-B-22 au backlog (A à J), tests de l'empreinte et du rejeu après annulation |
| 805267d5 | D2 : le retour arrière ordinaire du moteur garde le journal ; démantèlement en procédure distincte |
| cde0eaa6 | Plan technique |
| 1a7ac9cd | Note D1 corrigée dans la revue |
| 89e4e424 | Inventaire E3-01 |
| b9c95036 | Aperçu PWA local `localpwa` |
| e1385672 | Générations V0 et V1, cycle de vie du vrai service worker, garde réseau |
| 953217cf | Ancien client du Planning reproduit sur le vrai V0 |
| 0c27a3a1 | Concurrence mesurée, ADR |
| ad5bf36f | Variante sans B-02A, indépendance du moteur |
| b854f082 | File des pointages sur le vrai V1, inventaire corrigé |
| 7aed7041 | Contract de P0-B-03 contre le vrai calcul de l'ancien client ; caches vidés à la déconnexion |
| a7ec6009 | E3-C1 : règle de nuit de `dureeHoraire.js` reprise par le chevauchement, à l'écran et dans le moteur |
| 6a18da89 | Manifeste au commit de la règle de nuit ; constat d'ordre de B-02A corrigé |
| f32b0159 | E3-05 étape 1 : `planning_supprimer`, front V2 par elle |
| d609ee29 | Manifeste et copie locale de `20261204_planning_supprimer` |
| 8c3d8efc | E3-05 étape 2 : prototype a1 et a2 en variante locale, vrai V0 sous a2 |
| 027b9f07 | E3-C2 : prototype de la garde de chevauchement en variante locale |
| 12c4ef54 | E3-03 : registre de compatibilité des clients (option B) |
| a6cc36bc | Manifeste et copie locale de `20261204_compatibilite_clients`, tests de sécurité du registre |
| 32efffca | E3-C2 : verrous mortels mesurés, variante par ligne et variante par instruction, témoin sans garde |
| 5d781e49 | Points d'arrêt E3-05 étape 2 et E3-C2 versés au dépôt (`P0-B-E3-POINTS-ARRET-2026-12-04.md`) ; constats P0-B-E3-A et B au backlog |
| 839cefe7 | E3-C2 : le test de la garde entre enfin dans la phase schéma du banc ; verrous mortels mesurés sur demande seulement |
| 7bd96318 | Test temps réel de la désactivation : témoin d'abonnement aux horaires avant l'événement attendu (section 14.1) |
| 5ae8006f | I-8 : sur un appareil partagé, seul ce que la session courante enverra fait attendre la mise à jour |
| c0116798 | E3-05 étape 2 : a2, migration `20261204b_planning_fermeture_suppression` |
| f9d3f45d | Manifeste et copie locale de a2 |
| 9a97b668 | E3-C2 : garde de chevauchement, migration `20261204c_planning_garde_chevauchement` |
| 7ffb9171 | Manifeste et copie locale de la garde |
| dae58faa | Message clair du 40P01 restant à l'écran du Planning |
| 9ec9e789 | P0-B-E3-C au backlog : chevauchements de Démo, chantier vitrine |
| 8f6e6773 | Test pg_net des destinations refusées : compte limité à ses propres adresses (isolement en phase comportement, section 14.1) |
| 93654ac0 | Tests sous la garde livrée : variantes gardées pour comparaison, tests inversés, jeux d'essai ajustés, crochets inertes en phase comportement |

Plus le commit de ce document.

## 2. Suites de la revue de P0-B-22 (sections 1 à 4)

- **D6, indice des refus** : section 3.
- **D2, conservation du journal** (805267d5) : `20261204_planning_operations_atomiques.rollback.sql` retire les cinq fonctions et garde `planning_operations` et ses lignes (RLS active, aucun droit pour `anon` ni `authenticated`). La migration rejouée retrouve le journal intact. Le démantèlement complet est un fichier à part (`rollback-demantelement.sql`), refusé tant que les fonctions sont là ou sans confirmation de session. Testé en local.
- **Backlog** (db203a0f) : P0-B-22-A à J dans `P0-B-BACKLOG-2026-12-03.md`.
  - A, empreinte : le md5 couvre maison, type, paramètres, créations et effacements. L'acteur est comparé à part sur la ligne du journal avant tout résultat (refus 23505 `PLANNING_OPERATION_ID_REUTILISE`). Fermé sans changement.
  - B, rejeu après annulation : rien n'est écrit, mais la réponse liste encore les identifiants remis en place. Refus serveur explicite proposé à la prochaine révision du moteur.
  - E (pointages encore sur un appareil) et G (D2) : traités dans ce lot, sections 8 et 2.
- **D1** : le commit 6787f3aa (`feat/roles-hotel-droits-gerer`) est déjà dans `origin/main` par la fusion 94f1ed5c du 03.12.2026, donc en production. Il manque seulement à la chaîne hi (base 4b7dfd87). Ses rôles correspondent aux quatre rôles effectifs des policies de `shifts`. Rien n'est fait dans Human Intelligence : le rebasage de la chaîne hi est une étape du jour de la mise en production (décision de Jérémy, section 20, point 7).
- **D3** : annulation réservée à l'auteur, inchangée. **D4** : section 12.

## 3. Correctif du HINT 55000 (D6)

- Les deux refus disent désormais que l'ordre qui permettrait l'opération passe par le retour arrière de P0-B-23, qu'il rouvre temporairement le défaut de confidentialité des fichiers orphelins, que c'est une procédure exceptionnelle, qu'en production il faut une décision écrite de Jérémy, un créneau hors service et des mesures de protection pendant la fenêtre, et qu'un correctif en avant est préférable.
- Test de schéma : l'indice est lu dans la sortie de psql. Définitions et policies inchangées, intégrité des policies vérifiée.
- Manifeste et copie locale mis à jour (blob 3426e100, sha256 9f6a9335). La migration n'est pas appliquée en production : aucune migration appliquée n'est modifiée.

## 4. Inventaire des versions et stockages (E3-01)

Document : `P0-B-E3-INVENTAIRE-2026-12-04.md` (89e4e424, corrigé dans b854f082).

| N° | Constat | État final |
| --- | --- | --- |
| I-1 | Rejeu des pointages sans filtre de compte | **Faux tel qu'écrit d'abord**, corrigé. Le filtre existe depuis 2cbe2639. Démontré en X : l'élément d'une autre personne attend sous la session courante et part à la session de son auteur. Restent : un élément sans personne serait rejoué sous toute session (aucun appelant n'en crée) ; l'élément d'un autre compte attend sans limite, annoncé à part depuis 5ae8006f (I-8). |
| I-2 | Pointage refusé retiré sans preuve | **Précisé.** Le serveur garde le geste au journal `pointages_offline` (`applied` faux) ; l'appareil retire l'élément sans rien dire ; aucun écran ne montre ces gestes. X. |
| I-3 | Borne : refus, révocation et délai de 24 h effacent des gestes | S |
| I-4 | Borne : codes personnels en clair dans `localStorage` jusqu'à 24 h | S |
| I-5 | `inventaire-queue` rejoue un élément sans personne sous toute session | S |
| I-6 | `sc_utilisateurs` (prénom, nom, email, rôle) jamais retiré à la déconnexion | S |
| I-7 | Aucune version ni capacité côté client ; un V0 en attente sert sans limite de durée | X pour l'attente (section 6). Le registre (section 7) donne une capacité aux clients V2 et suivants ; V0 et V1 restent sans. |
| I-8 | Sur un appareil partagé, l'élément d'un autre compte bloquait la proposition de mise à jour (suite de I-1, relevé à la relecture du superviseur) | **Corrigé en local** (5ae8006f, X), décision du Lead du 04.12.2026 : détail ci-dessous. |

**I-8, correction (5ae8006f).** Seul ce que la session courante enverra fait attendre la mise à jour. `src/pwa/filesEnAttente.js` relit les cinq files en lecture seule et les partage selon le filtre d'envoi de chaque module, recopié de leur source et vérifié par un test de parité (10 tests unitaires) ; tant que la lecture ne rend pas compte de toute la file, toute la file bloque comme avant. Les éléments d'un autre compte restent en file (aucune file modifiée, aucune purge, format `samper-offline` 7 inchangé) et s'annoncent à part : « 1 pointage d'un autre compte attend sa prochaine connexion sur cet appareil. » `registerType` et précache intacts. Parcours `e2e/pwa/appareil-partage-maj.pwa.mjs` (X, 3 tests) : V1 bloque (constat d'avant, gardé en témoin) ; la file passe intacte de V1 à V2 ; V2 propose la mise à jour à B, puis le pointage de A part sous la session de A. Reste : l'élément de A attend sans limite le retour de A sur cet appareil, et un appareil ne change de version qu'une fois toutes ses fenêtres fermées (I-7).

**I-8, constat d'avant la correction (S).** `OfflineBanner` ne monte la fenêtre de mise à jour, et ne montre le bouton « Mettre à jour » du bandeau, que si l'app est en ligne, la mise à jour prête et les cinq compteurs à zéro : `if (enAttente)` rend le bandeau d'attente avant `if (updateReady)` (`src/components/OfflineBanner.jsx`, lignes 60 à 91). Les compteurs comptent toute la file, tous comptes confondus, alors que l'envoi ne prend que ce que la session courante peut envoyer :

| File | Compteur | Envoi |
| --- | --- | --- |
| Pointages | `punchQueue.count()` (`punchSync.js`, ligne 55) | `!item.userId \|\| item.userId === sessionUserId` (ligne 108) |
| Inventaire | `inventaireQueue.count()` (`inventaireSync.js`, ligne 52) | même filtre (ligne 141) |
| HACCP | `haccpReleveQueue.count()` (`haccpReleveSync.js`, ligne 41) | `item.userId === sessionUserId` (ligne 104) |
| Étages | `etagesQueue.count()` (`etagesSync.js`, ligne 41) | `item.userId === sessionUserId` (ligne 103) |
| Caisse | toutes les ventes en état `attente` (`caisseSync.js`, ligne 62) | `e.userId === sessionUserId` (ligne 104) |

Un élément laissé par A sur une tablette de cuisine où B travaille reste en file sans limite (X pour les pointages, `file-pointage.pwa.mjs` test 1) et garde son compteur au-dessus de zéro : la fenêtre et le bouton ne viennent pas tant que A ne s'est pas reconnecté sur cet appareil. Le bandeau dit pourtant, aux niveaux 2 et 3, que la mise à jour « vous sera proposée une fois l'envoi terminé » : cet envoi ne finit jamais sous B. L'appareil change de version seulement quand toutes ses fenêtres sont fermées (X, `cycle-de-vie.pwa.mjs` test 3) ; une tablette ou une borne laissée ouverte reste sur son ancienne version sans limite. Antérieur au lot : à hi-p0b-22, la même condition (`if (enAttente)` avant `if (updateReady)`) existait, et les filtres d'envoi datent de 2cbe2639 (pointages) et 0557f2a8 (inventaire) ; le lot a ajouté les niveaux et la phrase du bandeau, pas la condition. Ce constat a été démontré en X par le premier test de `appareil-partage-maj.pwa.mjs`, puis corrigé (paragraphe précédent).

Aucune file n'est purgée ni retirée par ce lot : chaque purge ou retrait reste un point d'arrêt.

Non inventorié en C ni en X : canaux Realtime à la déconnexion et au changement de maison, pages publiques servies par le service worker, états du PAD et du KDS pendant une commande, affectations des Étages gardées sur l'appareil.

## 5. Architecture PWA locale (E3-02) et gardes réseau

Aperçu `localpwa` (b9c95036) :
- `build:localpwa`, `preview:localpwa`, `test:pwa` ; sortie `dist-localpwa/`, ignorée par Git ; aperçu sur `127.0.0.1:4177` seulement.
- `.env.localdb` exigé ; variables de production, de projet distant ou secrètes refusées.
- Adresses de production réécrites avant le calcul des révisions du précache ; chaque cache d'exécution qui vise `*.supabase.co` reçoit son équivalent local, mêmes options (`integration.configureOptions`, inerte hors du mode).
- Avant de servir : marqueur, manifeste du build, scan des ressources. Un build qui contient une adresse de production ne se sert pas.
- `registerType` et `globPatterns` inchangés.
- Tests : `devenv/tests/localpwa.test.mjs`, 8 tests.

Gardes réseau (`e2e/pwa/garde-reseau.pwa.mjs`, X), trois couches :
1. politique de contenu de l'aperçu sur chaque réponse, `sw.js` compris ;
2. résolution des noms coupée (`host-resolver-rules`) ;
3. garde des parcours sur le contexte (`context.route`), chaque tentative relevée et vérifiée à la fin de chaque fichier.

Build de production : identique octet pour octet avant et après le changement de `vite.config.js` (b9c95036). 455 fichiers de `dist-vite` comparés par sha256, 0 différence (empreinte de l'ensemble 7d7bd976b2d565e8). `vite.config.js` n'a plus changé depuis. Le front livrable change ensuite par f32b0159, a7ec6009 et 12c4ef54 (section 16), voulu.

## 6. Générations V0, V1 et V2

| Génération | Commit | Contenu |
| --- | --- | --- |
| V0 | 1603b15e | Avant le moteur atomique : duplication par DELETE direct puis insertion |
| V1 | 8070a382 | Moteur P0-B-22 |
| V2 | dossier courant (`hi-p0b-e3`) | Moteur, règle de nuit (a7ec6009), suppression par `planning_supprimer` (f32b0159), registre de compatibilité (12c4ef54), appareil partagé (5ae8006f), message du 40P01 (dae58faa) |

V0 et V1 sont construites dans des worktrees détachés depuis leur `src` exact, avec la cible locale de V2 (`devenv/scripts/generations-pwa.mjs`). Aucun bundle téléchargé. V2 est le build `localpwa` du dossier courant.

Cycle de vie (`e2e/pwa/cycle-de-vie.pwa.mjs`, X, même origine et même profil) :
- V0 s'installe, la page est contrôlée après rechargement, le précache est rempli ;
- V1 publiée : la mise à jour attend ; l'onglet ouvert et un onglet neuf restent sur V0 ;
- tous les onglets fermés : la navigation suivante charge V1, l'ancien bundle quitte le précache ;
- redémarrage du navigateur : V1 reste installée et sert sans réseau ;
- retour arrière : le serveur revient à V0, le service worker V0 s'installe puis remplace V1.

Passage V1 vers V2 dans le navigateur, file des pointages comprise : `appareil-partage-maj.pwa.mjs` (5ae8006f, X), la file IndexedDB survit au changement de version, format inchangé. Non testé : deux onglets de générations différentes pendant une mutation, mise à jour sans réseau, cache incomplet, réponse de mutation perdue (section 14.3).

## 7. Protocole de compatibilité et politique de mise à jour (E3-03)

**Option C (refus serveur), la seule qui protège :** livrée en local pour le Planning, migrations non appliquées (a2, section 10 ; garde de chevauchement, section 11), sur décision du Lead du 04.12.2026.

**Option B (registre), livrée en local** (12c4ef54, a6cc36bc). Migration additive `20261204_compatibilite_clients`, inscrite non appliquée.
- Table `compatibilite_capacites` : capacité (nom pointé, 80 caractères au plus), niveau (1 ordinaire, 2 requise, 3 critique), module, opérations suspendues (20 au plus, aucune valeur nulle), message (280 caractères au plus), date. RLS active, aucune policy, aucun droit pour `anon` ni `authenticated`. Le client n'écrit jamais.
- Lecture par `compatibilite_lire()` seulement : SECURITY DEFINER, `search_path` vide, accordée à `authenticated` seul (ni `anon`, ni `service_role`). La page de connexion et la borne n'en ont pas besoin : avant la connexion, l'app ne sait rien faire de la réponse. Réponse : protocole 1 et la liste des capacités, sans date, auteur ni appareil.
- `src/pwa/compatibilite.js` : les capacités fonctionnelles de ce build (`absences.motifs.confidentiels`, `compatibilite.registre`, `planning.operations.atomiques`, `planning.suppression.serveur`), jamais une version ni un SHA. Comparaison pure en quatre états (compatible, ordinaire, requise, critique), opérations suspendues et messages des niveaux 2 et 3 seulement. Un protocole plus récent ou une réponse illisible donnent « inconnu ».
- Lecture au montage de la coque, au retour du réseau et toutes les heures, par un seul suivi pour les deux bandeaux. Fonction absente (base sans la migration) : état « inconnu », l'app se comporte comme aujourd'hui. Erreur passagère : l'état d'avant reste.
- Politique de mise à jour : au niveau 2 ou 3, le bandeau le dit et la nouvelle version est cherchée tout de suite (`registration.update()`, rien d'activé). La fenêtre de mise à jour dit le niveau et le message du registre, et revient après 5 minutes au lieu de 10. Jamais de mise à jour forcée : « Plus tard » reste, et la proposition attend toujours la fin de l'envoi des files hors ligne. Sur un appareil partagé, seuls les éléments que la session courante enverra font attendre cette proposition ; ceux d'un autre compte restent en file et s'annoncent à part (I-8, section 4, 5ae8006f). Mode `prompt` gardé, pas de `skipWaiting` ni de `clients.claim`, aucune boucle de rechargement, `vite.config.js` intact.
- Vu dans l'app sur la base locale : bandeau aux niveaux 2 et 3, une seule lecture au montage, ligne d'essai retirée ensuite.

**Ce que le registre ne fait pas :**
- Il ne protège aucun ancien client : V0, V1 et l'ancien calcul RH ne le lisent jamais. Seul un refus serveur les arrête.
- `operationSuspendue(nom)` existe, mais aucun module ne la lit encore : le branchement par module se décide avec les premières lignes du registre.
- Aucune application automatique « au bon moment » : écartée, la mise à jour reste au geste.

Constat en X : une mise à jour attend que tous les onglets soient fermés. Un onglet resté ouvert garde V0 sans limite de durée (I-7). C'est la raison pour laquelle un écran « mettez à jour » ne protège pas V0.

## 8. Files hors ligne (E3-04) et matrice par module

Une base `samper-offline`, version 7. Aucune suppression globale d'IndexedDB dans `src`. Aucun diff sur les files : Caisse, Inventaire et pointage sont en lecture et tests seulement. Le registre ne touche à aucune file : il attend leur envoi avant de proposer la mise à jour.

File des pointages, sur le vrai build V1 et sa vraie file (`e2e/pwa/file-pointage.pwa.mjs`, X) :
- appareil partagé : l'arrivée de A, en file, n'est pas rejouée sous la session de B, qui pourrait pointer pour elle ; elle survit à la déconnexion et part sous A à sa session suivante ;
- horaire disparu : le serveur garde le geste au journal (`applied` faux), l'appareil retire l'élément sans avis ;
- compte désactivé pendant l'attente : écran « Accès suspendu » au rechargement ; la file part sous le jeton encore valide ; le serveur journalise sans appliquer ; l'appareil retire l'élément sans avis.

Matrice par module (section 12). Colonnes : peut continuer, doit être limité, doit être suspendu, validation humaine, état local à ne jamais perdre.

| Module | Peut continuer | Limité | Suspendu | Validation humaine | Ne jamais perdre | Preuve |
| --- | --- | --- | --- | --- | --- | --- |
| Planning | Lecture, écritures unitaires, moteur (V1, V2), suppression par `planning_supprimer` (V2) | Suppression directe et « Remplacer » de V0 : refusés sous a2, refus visible ; écritures qui créent un chevauchement dans la maison : refusées par la garde | Aucun, dans l'ordre de la section 21 | Annulation (auteur seul) | Semaine cible | X (953217cf, c0116798, 9a97b668), S |
| RH, absences | Saisie et lecture du motif par le nouveau front | Soldes sans le droit des motifs : réservés | Soldes de l'ancien client sous Contract | Régularisation des soldes | Motif réel (table `absences_motifs`) | X (7aed7041) |
| Pointage | Arrivée et départ en ligne, rejeu de sa propre file ; tous les pointages sous la garde de chevauchement (jamais contrôlés) | Rejeu d'un compte désactivé : journalisé, non appliqué | Aucun | Gestes `applied` faux (pas d'écran aujourd'hui) | Le geste en file, et sa trace au journal | X (b854f082, 9a97b668) |
| Borne | Gestes avec code, sous la garde de chevauchement (jamais contrôlés) | Gestes de plus de 24 h oubliés | Borne révoquée : file effacée | Aucune | Gestes en attente (I-3) | S, X pour la garde |
| Caisse et PAD | Encaissement en ligne ; espèces sans réseau si allumé | Refus gardés en état `refuse` avec motif | Aucun | Refus à reprendre | Toute vente en file (`caisse-queue`, jamais abandonnée) | S |
| KDS | Lecture des tickets | Aucune file locale | Aucun | Aucune | Aucun état local propre | S |
| HACCP | Relevés en file, personne exigée | Refus : avis persistant puis retrait | Aucun | Relevés refusés | Relevé et heure du geste | S |
| Inventaire | Saisies en file | Élément sans personne rejoué sous toute session (I-5) | Aucun | Aucune | Saisies de stock | S |
| Étages | Changements d'état en file, personne exigée | Refus : avis puis retrait | Aucun | Aucune | Geste et heure | S |

## 9. Révocation et confidentialité (section 14)

Démontré en X :
- changement de compte sur un appareil partagé : aucune synchronisation sous l'identité d'un autre (section 8) ;
- déconnexion : les caches de données du service worker (`sb-*`, `supabase-cache`) sont remplis pendant la session et vidés à la déconnexion ; la file des pointages reste (la purge du cache de lecture ne touche pas aux preuves) ;
- compte désactivé : écran « Accès suspendu », rejeu journalisé sans application ;
- registre : `anon` et la clé de service refusés ; un compte connecté lit le protocole et les capacités, rien d'autre ; aucune lecture ni écriture directe de la table par l'API, pour aucun rôle (`devenv/tests/compatibilite.test.mjs`).

Déjà démontré dans P0-B-03 (`absences.test.mjs`) : un ancien bundle lit sous Contract une valeur neutre en REST et en Realtime, jamais le motif réel, jamais une erreur.

Non testé en navigateur : retrait d'établissement, retrait de permission, ancien JWT au-delà du rejeu ci-dessus, compte réactivé. Limite écrite telle quelle : hors ligne, ni révocation immédiate ni effacement à distance. Constats ouverts : I-4 (codes de la borne en clair) et I-6 (`sc_utilisateurs`).

## 10. Anciens clients et Planning destructeur (E3-05)

**Défaut reproduit** sur le vrai build V0 et son service worker installé, contre la base qui porte le moteur et B-02A (`e2e/pwa/anciens-clients-planning.pwa.mjs`, 953217cf, X) : mode Remplacer, personne désactivée après l'aperçu, la semaine cible est effacée par DELETE direct, puis B-02A refuse l'insertion. Rien n'est réécrit.

**Étape 1, livrée en local** (f32b0159, d609ee29). `planning_supprimer(p_etablissement_id, p_horaires [{id, maj}])`, migration additive `20261204_planning_supprimer`, non appliquée :
- droits de la policy `shifts_delete` relus avec le compte actif ;
- un horaire d'une autre maison est traité comme absent (ni verrou, ni effacement, même réponse) ;
- version relue sous verrou de ligne (40001 si elle a changé), verrou du jour partagé avec `planning_appliquer`, tout ou rien, rejeu sans effet ;
- aucun refus neuf : horaire pointé, jour passé et personne partie se suppriment comme avec la policy.

Le front V2 supprime par elle (fiche, sélection, annulation d'une copie). Sans la fonction en base, il ne supprime rien et le dit, jamais de repli sur la suppression directe. Tests : 7 de sécurité (`devenv/tests/planning-supprimer.test.mjs`), 6 unitaires (`suppressionHoraires.test.mjs`). Aucune écriture directe n'est fermée par cette étape.

**Qui supprime des horaires aujourd'hui** (recherche citée sur `src/`, `components/`, `supabase/functions/`, `supabase/migrations/`, `api/`, `scripts/`) :

| Chemin | Après fermeture |
| --- | --- |
| V2 : fiche, sélection groupée, annulation d'une copie | `planning_supprimer` |
| V2 : duplication et saisie groupée Remplacer | `planning_appliquer`, `planning_annuler`, inchangés |
| V0 (production) : fiche, sélection, Remplacer, saisie groupée, annulation (1603b15e) | DELETE direct |
| `/index.html` avec `components/` (intouchable, **développement seulement**) : fiche, copier une journée, copier la semaine, démultiplier (`components/planning.jsx`) | DELETE direct, refusé sous a2 |
| Suppression d'une maison (consultant) | cascade de `shifts_etablissement_id_fkey` |
| Edge Functions, routes `api/` | aucune ne supprime d'horaire |

**Étape 2, mesurée d'abord en variante locale** (8c3d8efc, `devenv/tests/planning-fermeture-suppression.test.mjs`, vrai code de V0 extrait de 1603b15e, B-02A en place, X) :

| Geste | Sans fermeture | a1, policy retirée | a2, droit DELETE retiré |
| --- | --- | --- | --- |
| V0 Remplacer, personne désactivée après l'aperçu | semaine cible perdue | intacte, mais V0 annonce « remise échouée » | intacte, refus 42501 visible |
| V0 Remplacer, personnes actives | remplacé | V0 croit avoir remplacé : 8 lignes, 4 chevauchements | refusé (42501), rien ne change |
| V0 suppression d'un horaire | supprimé | muette : sans erreur, l'horaire reste | refus 42501 visible |
| V2 `planning_supprimer` | supprime | supprime | supprime |
| Suppression d'une maison (cascade) | passe | passe | passe |
| Remise de la variante | sans objet | identique octet pour octet | identique octet pour octet |

Sur le vrai V0 installé (service worker) sous a2 : la semaine cible reste intacte, aucune copie, « Duplication impossible. Vous n'avez pas le droit de faire cette action. » s'affiche (X).

Comparaison qui a servi à l'arbitrage (S sauf mention) :

| | a2 | a1 (écarté) | c, déclencheur au-delà de N lignes | d, B-02A seulement après la sortie de V0 et de `/index.html` |
| --- | --- | --- | --- | --- |
| V0, personne désactivée, B-02A en place | intacte, refus visible (X) | intacte, message trompeur (X) | perdue en deçà de N lignes | pas de perte tant que B-02A attend |
| V0, personnes actives | Remplacer et supprimer refusés, visibles (X) | suppression muette, chevauchements (X) | Remplacer refusé au-delà de N | comme aujourd'hui |
| `/index.html` (développement seulement) | supprimer refusé, visible ; copier une journée et la semaine s'arrêtent avant de créer ; démultiplier avale l'erreur et crée quand même (`components/planning.jsx:555`) | tout muet | aucune protection (boucles d'une ligne) | avec B-02A, Remplacer efface puis la création est refusée |
| V2 et cascade d'une maison | passent (X) | passent (X) | à démontrer : la cascade passe par les déclencheurs de `shifts` | passent |
| Retour arrière | `grant delete on public.shifts to authenticated` | recréer la policy | retirer le déclencheur | sans objet |

**Décision du Lead, sur délégation de Jérémy (04.12.2026) : a2, d écarté.** Raison : l'application historique n'existe qu'en développement. En production, `productionIndexPlugin` (`vite.config.js`, lignes 121 à 136 sur `origin/main`, même logique aux lignes 124 à 142 de cette branche) recopie `vite-index.html` sur `index.html` dans `dist-vite`, et `components/` n'est pas dans `dist-vite` : `/index.html` sert le même bundle que `/vite-index.html`. Ce que les versions précédentes de ce document disaient de `/index.html` « pour toujours » ne vaut qu'en développement. Le seul prix en production : les bundles V0 encore ouverts reçoivent un refus visible, sans perte, jusqu'à leur mise à jour.

**Étape 2, livrée en local** (c0116798, manifeste f9d3f45d). Migration `20261204b_planning_fermeture_suppression`, inscrite non appliquée :
- `revoke delete on table public.shifts from authenticated`, rien d'autre : la policy `shifts_delete` reste en place, inerte sans le droit, aucune donnée touchée ;
- garde d'ordre : la migration refuse de s'appliquer sans `planning_supprimer` (`PLANNING_FERMETURE_SANS_SUPPRIMER`) ; elle se joue après le front V2 qui l'appelle ;
- la cascade d'une maison passe toujours (action référentielle, droits du propriétaire de la table) ; la clé de service, les Edge Functions et les tâches pg_cron gardent leur droit ; `anon` garde ses droits de table, sans policy qui lui ouvre `shifts` (hors du périmètre arbitré) ;
- retour arrière : rend le droit à l'identique.

Tests (X) : `planning-fermeture-suppression.test.mjs` mesure l'état livré contre V0, V2 et la cascade d'une maison ; « sans fermeture » et a1 restent mesurés pour comparaison ; la migration est rejouée, retirée, reprise, et refusée sans `planning_supprimer`. Dans `anciens-clients-planning.pwa.mjs`, le todo nommé de V0 est devenu un vrai parcours (refus visible, semaine intacte), et le défaut d'avant reste en témoin sous le retour arrière. `planning-atomique.test.mjs` : la suppression directe est refusée sur-le-champ, l'ancien chemin s'arrête dès l'effacement.

Ordre de production : section 21. Le texte des notes envoyées au superviseur est versé au dépôt : `P0-B-E3-POINTS-ARRET-2026-12-04.md` (5d781e49).

Constats hors périmètre, inscrits au backlog sans correction (5d781e49) : P0-B-E3-A, `authenticated` garde TRUNCATE sur 105 des 206 tables publiques en local, `shifts` comprise, par les droits par défaut du schéma (TRUNCATE ne passe pas par RLS ; l'API ne l'expose pas) ; P0-B-E3-B, les policies `etabs_write` et `etabs_read` laissent un consultant modifier, supprimer ou lire une maison hors de ses établissements.

## 11. Écritures concurrentes (E3-06, E3-C1, E3-C2, E3-C3)

ADR : `P0-B-E3-ADR-CONCURRENCE-PLANNING-2026-12-04.md` (0c27a3a1). Statut : proposé.

Mesuré d'abord en X (`devenv/tests/planning-concurrence-e3.test.mjs`) : l'ordre de P0-B-22 et l'ordre inverse laissent tous deux un chevauchement ; la règle commune ignorait les horaires de nuit, les chevauchements sur deux dates et les autres maisons ; le service coupé aux bornes jointives est accepté, à garder.

**E3-C1, fait** (a7ec6009, 6a18da89). La règle de nuit de `dureeHoraire.js` est reprise par le chevauchement, à l'écran (chevauchement, duplication, glisser, modèles, démo) et dans le moteur (étapes 9 et 10, annulation, verrous du jour d'avant et du lendemain) : une fin avant le début tombe le lendemain, un horaire vide ne recoupe rien, bornes jointives permises. Une ancienne proposition est refusée en entier. 12 tests unitaires, tests de concurrence mis à jour.

**E3-C2, garde livrée en local** (9a97b668, manifeste 7ffb9171). Migration `20261204c_planning_garde_chevauchement`, inscrite non appliquée, dépendante de a2. Décisions du Lead du 04.12.2026 (section 20) :
- variante par instruction : `after insert referencing new table` et `after update referencing old table, new table`, `for each statement`, deux déclencheurs (`trg_shifts_verif_chevauchement_ins`, `trg_shifts_verif_chevauchement_maj`), fonction `shifts_verif_chevauchement()` en SECURITY DEFINER, `search_path` vide, aucun droit d'exécution pour `public`, `anon`, `authenticated` ni `service_role` ;
- portée maison : une personne ne peut avoir deux horaires qui se recoupent dans la même maison ; seules les bornes jointives passent (service coupé) ; règle de nuit du moteur ; un horaire vide ne recoupe rien ;
- jours passés compris, sans exemption : la correction d'un jour passé qui recoupe est refusée avec un message clair ;
- une mise à jour sans changement de clé (statut, note, pointage) n'est jamais contrôlée, sans verrou ni lecture de `shifts` ; les colonnes de pointage ne sont jamais lues ;
- les chevauchements déjà là restent tels quels : seule une écriture qui en crée un, ou qui change la clé d'une ligne qui recoupe encore, est refusée ;
- clés du jour du moteur (`planning|maison|jour`, pour la veille, le jour et le lendemain) rassemblées, triées par maison puis par jour comme le moteur, prises dans cet ordre avant le contrôle ;
- refus stable : 23P01, `HORAIRE_CHEVAUCHEMENT`, « Cet horaire chevauche un autre horaire de la même personne. » ;
- garde d'ordre : la migration refuse de s'appliquer tant que `authenticated` garde le droit DELETE sur `shifts` (`PLANNING_GARDE_SANS_FERMETURE`) ;
- retour arrière : retire les deux déclencheurs puis la fonction, avant celui de a2.

Essai local (X, `planning-garde-chevauchement.test.mjs`, phase schéma, 31 sous-tests) : la garde livrée est retirée au départ ; les variantes de comparaison (par ligne et par instruction, dans les deux portées) et la garde livrée se mesurent tour à tour, posées sur des chevauchements déjà là ; puis la migration elle-même : pose, rejeu, retour, retour rejoué, reprise, empreinte de la fonction égale à celle de la copie locale du manifeste, refus nommé sans a2. À la fin, la garde est remise et comparée (définitions des déclencheurs, empreinte de la fonction, droits), et l'inventaire du schéma est identique à celui du départ.

Mesures (X) ; la garde livrée donne la colonne « portée maison » :

| Geste (sur des chevauchements déjà là) | Portée maison (livrée) | Portée toutes (écartée) |
| --- | --- | --- |
| Statut, note, ligne renvoyée entière | passent | passent |
| `pointer_arrivee`, `pointer_depart`, `pointer_offline` | passent | passent |
| `pointer_hors_planning`, `pointer_borne` (arrivée, départ, hors planning) | passent | passent |
| `clore_pointages_oublies` (fin automatique) | passe | passe |
| Clé changée qui recoupe encore | 23P01, ligne inchangée | 23P01 |
| Ajout qui recoupe dans la maison | 23P01 | 23P01 |
| Ajout qui recoupe dans une autre maison | passe (limite) | 23P01 |
| Moteur puis ajout direct, ajout direct puis moteur | 23P01, ou 40001 `PLANNING_APERCU_PERIME` | idem |
| Deux maisons en même temps | 1 chevauchement (limite) | refusé |

Tests du lot inversés par la garde, parce qu'ils constataient le défaut d'avant :
- `planning-concurrence-e3.test.mjs`, ordre inverse : l'ajout direct attend la fin du tour du moteur (2,9 s mesurées, délai d'essai 3 s), puis il est refusé en 23P01 ; l'opération est validée ; 0 chevauchement réel ;
- `planning-atomique.test.mjs`, verrous : l'ajout direct et l'opération lancés ensemble attendent tous deux les clés du jour (2,9 s), une autre maison n'attend pas (14 ms) ; un ajout direct pendant le tour du moteur est refusé en 23P01, l'opération passe, le journal en compte une ; un ajout direct resté ouvert fait attendre le moteur, qui refuse en 40001 `PLANNING_APERCU_PERIME` (indice `occupe`), journal vide, l'ajout validé, 0 chevauchement.

Tests dont le jeu d'essai recoupait par hasard, ajustés sans changer leur intention, chacun avec un commentaire : `affectations.test.mjs` (B-02A : créneau ou date hors des horaires semés, profil d'essai pour le cas futur) ; `e2e/pwa/file-pointage.pwa.mjs` et `appareil-partage-maj.pwa.mjs` (horaire témoin de 00:00 à 06:30 au lieu de 00:00 à 23:30 : `pointer_offline` ne regarde que la date du geste).

**Verrous mortels (40P01), mesurés** (32efffca, X ; `deadlock_timeout` local 1 s). Le moteur prend ses clés du jour dans l'ordre des jours, puis verrouille ses lignes. Ces scénarios provoquent un 40P01 exprès, que le banc refuse par principe : ils tournent hors batterie, sur demande (`SAMPER_PHASE_TESTS=schema SAMPER_MESURE_VERROUS_MORTELS=1 node --import ./devenv/scripts/reseau-local.mjs --test devenv/tests/planning-garde-chevauchement.test.mjs`) : 42 sur 42 le 04.12.2026 avec la garde livrée (93654ac0), garde remise à la même empreinte ensuite.

| Scénario | Sans garde (témoin) | Par ligne (écartée) | Par instruction (livrée) |
| --- | --- | --- | --- |
| Ajout direct de deux lignes à dates décroissantes pendant que le moteur copie la semaine | aucun verrou mortel possible : l'ajout ne prend aucune clé (S) | 40P01 pour le moteur | **les deux passent**, l'ajout attend la fin du moteur |
| Mise à jour directe (début changé) d'un horaire que le moteur remplace au même moment | la mise à jour passe, le moteur refuse en 40001 `PLANNING_APERCU_PERIME` | 40P01 pour le moteur | 40P01 pour le moteur, la mise à jour passe |

- Le 40P01 restant vient de toute garde : une mise à jour verrouille sa ligne avant ses déclencheurs, puis la garde attend une clé du jour ; le moteur tient ses clés puis attend la ligne. Le même côté perd que sans garde (le moteur, dont l'aperçu est périmé de toute façon), une seconde plus tard et sous 40P01 au lieu de 40001 ; rien n'est perdu.
- **Décision du Lead (suite c) : accepté comme refus sans perte.** L'écran V2 le dit désormais (dae58faa) : `src/modules/planning/messageEcriture.js` traduit 40P01 en « Une autre modification du planning était en cours au même moment : rien n'a été enregistré. Relisez le planning puis réessayez. », aux points d'écriture des horaires (`useEcrituresHoraires.js`, `Planning.jsx`), au lieu du message générique « Une erreur est survenue. Réessayez. ». Le 23P01 de la garde passe tel quel : son message est déjà en français. Les corrections de pointage gardent leur message : elles ne changent jamais la clé, la garde ne les voit pas. 3 tests unitaires.
- Reste aussi, non mesuré : une transaction de plusieurs instructions dont chacune trie ses propres clés. L'API n'en produit pas (une requête REST, une instruction) ; les fonctions qui écrivent dans `shifts` (`planning_appliquer`, `planning_annuler`, pointages, `echange_decider`) n'y font qu'une instruction, après leurs verrous (S).

**Limites et constats :**
1. **Toute garde sur l'insertion dans `shifts` fait perdre la semaine à V0 sans a2**, comme B-02A : « Remplacer » efface d'abord par DELETE direct, puis la création est refusée. La garde de chevauchement porte sa garde d'ordre ; B-02A, écrite avant, n'en a pas (section 19).
2. Corrections d'un jour passé : refusées si elles recoupent encore, sans exemption (décision du Lead).
3. Portée maison seule, à revoir en B3 : deux maisons en même temps peuvent encore donner un chevauchement entre maisons, et un ajout direct dans une autre maison passe.
4. **READ COMMITTED requis.** La garde voit l'écriture concurrente parce que chaque requête de sa fonction prend une image neuve après les verrous. Sources : `show default_transaction_isolation` vaut `read committed` sur la base locale (X) ; aucun rôle, aucune base ni aucune fonction ne change l'isolation (`pg_roles.rolconfig`, `pg_db_role_setting`, `pg_proc.proconfig` : 0, X) ; aucune migration, fonction Edge, route `api/` ni fichier de `src/` ne demande REPEATABLE READ ou SERIALIZABLE (recherche citée, S).
5. **Vitrine hors de la garde.** `vitrine.avancer()` (`20261126_vitrine_demo.sql`, appelée chaque heure par pg_cron via `vitrine.rattraper()`) écrit en `session_replication_role = replica` : ni la garde ni B-02A ne partent, contournement voulu. Elle décale les dates des lignes semées sans toucher aux heures. Les chevauchements de Démo relevés par E3-C3 viennent de là ou du semis ; la prochaine correction de clé de l'une de ces lignes butera sur la règle du point 2. Démo seulement, données fictives.
6. `echange_decider` change la personne : un échange vers quelqu'un déjà pris à cette heure dans la maison serait refusé en 23P01 (S, non testé).
7. Les ajouts directs attendent désormais la fin du tour du moteur dans la même maison (2,9 s mesurées en local avec un tour tenu exprès 3 s) ; une mise à jour sans changement de clé n'attend jamais.

**E3-C3, fait par le Lead, en lecture seule (04.12.2026).** 1681 horaires ; 23 paires qui se recoupent, toutes dans la maison Démo, datées des 11 et 12.11.2026, dont 2 de nuit ou sur deux dates ; 0 dans une maison réelle, 0 entre maisons, 0 à venir. Suite : nettoyage des 23 paires de Démo dans le chantier vitrine (P0-B-E3-C au backlog, 9ec9e789), rien maintenant.

Ordre de production : section 21.

## 12. Indépendance de B-02A (section 17)

Variante de test identifiée et réversible (`devenv/tests/planning-sans-b02a.test.mjs`, ad5bf36f, X). B-02A est retirée par son propre fichier de retour arrière ; le manifeste de référence n'est pas touché.
- Dans une transaction annulée : le moteur refuse seul la personne retirée de la maison et la personne désactivée (`PLANNING_PERSONNE_ECARTEE`) ; l'annulation refuse seule de remettre une personne désactivée depuis (`PLANNING_ANNULATION_CONFLIT`) ; droits, atomicité, idempotence et annulation exacte tenues ; aucune référence SQL à B-02A dans les fonctions du moteur ni dans `pg_depend`.
- Concurrence : retrait validé le temps du test, deux duplications simultanées, une seule passe, l'autre est refusée en entier.
- Remise : depuis la copie locale du manifeste (`fichierLocal`), puis comparée à l'état de départ octet pour octet.

Qualification : **B-02A est une garde métier des écritures directes, pas une dépendance technique du moteur.** Constat du manifeste corrigé (6a18da89) : l'ordre « moteur après B-02A » est une dépendance de validation.

Non exécuté : parcours navigateur de la variante. V1 n'appelle que `planning_appliquer` et `planning_annuler`, couverts par appels directs sous les mêmes jetons.

## 13. Contract de P0-B-03 (section 18)

Test : `devenv/tests/contract-anciens-clients-rh.test.mjs` (7aed7041, X). Le vrai calcul de l'ancien client d8e05704 (parent de 3a16075c), extrait du commit avec ses imports relatifs, reçoit les lignes que son `select('*')` lirait dans quatre états de la base, une même transaction annulée à la fin. Personne à 100 %, 42 h par semaine, deux jours de vacances acceptés en novembre.

| État de la base | Ancien client | Nouveau front |
| --- | --- | --- |
| Avant Expand | 28 jours dus, 168 h : juste | Sans objet |
| Expand seul | Identique à avant : juste | Sans objet |
| Contract appliqué | 30 jours dus, 180 h : **faux de 12 h, sans réserve** | Juste ; réservé (aucun chiffre) sans le droit des motifs |

L'ancien calcul n'a aucune réserve : il montre le chiffre faux comme exact. Aucun contrôle serveur ne distingue un calcul local sur des données déjà téléchargées. Le registre (section 7) ne change pas cette conclusion : l'ancien client ne le lit pas, et la capacité `absences.motifs.confidentiels` ne sert qu'aux clients à jour.

Voies possibles, à arbitrer :
1. Prérequis opérationnel vérifiable avant le Contract : registre en production, capacité RH en niveau critique, puis preuve que plus aucun client antérieur à 3a16075c ne lit les absences. Le moyen de cette preuve sans gestion d'appareils reste à définir (par exemple un relevé des journaux de l'API par Jérémy).
2. Colonne illisible sous Contract : l'ancien client reçoit une erreur au lieu d'un chiffre faux, mais perd aussi la lecture et la saisie des absences. Écartée dans P0-B-03 pour cette raison ; à rouvrir seulement sur décision.

Expand seul reste sans effet sur l'ancien client. Contract reste interdit en production.

## 14. Tests exécutés et non exécutés

Batterie de la section 24, cinq passages consécutifs, verrou tenu de bout en bout, aucune relance : section 14.1.

### 14.1 Batteries

Script : `batterie-e3.cjs` (hors dépôt, dans le dossier de travail de la session). Cinq passages, chaque commande une fois par passage, sans relance : `lint`, `test:unit`, `build`, `build:demo`, `build:localpwa`, `db:synchroniser:plan`, `db:synchroniser`, `db:comparer-schema`, `db:reproductibilite`, `db:inventaire-securite`, `db:reset:tests`, `test:rls`, `test:e2e`, `test:pwa`. Verrou de la base locale tenu de bout en bout. Avant chaque commande et à la fin, une garde d'état arrête la batterie (code 4) si B-02A manque ou n'a plus l'empreinte de sa copie locale, si a2 n'est plus en place (policy `shifts_delete` présente, droit DELETE de `authenticated` retiré), si la garde de chevauchement manque (deux déclencheurs actifs, empreinte 1ec351f4) ou si une variante de test est restée posée. Arrêt propre possible entre deux commandes par un fichier ARRET, jamais pendant une commande.

Toutes les batteries du jour, dans l'ordre (heures locales de fin, relevées sur leurs bilans), pour dire laquelle compte :

| Batterie | État du code | Résultat | Compte ? |
| --- | --- | --- | --- |
| 1, un passage, finie à 06:23 | avant a2 et la garde | `test:e2e` en échec (2) : `demo-isolee`, `page.goto` interrompu (`net::ERR_ABORTED`) sur `/` du serveur de démo ; parcours absences, clic attendu 90 s | non |
| 2, finie à 07:33 | avant a2 et la garde | arrêtée proprement par ARRET après un passage vert | non |
| 3, cinq passages, finie à 08:26 | avant a2 et la garde | cinq passages verts, **mais le test de la garde E3-C2 n'était pas dans la phase schéma du banc** : ses mesures ne tournaient pas. Corrigé par 839cefe7 | non |
| 4, cinq passages, finie à 09:20 | 839cefe7 | passages 1, 3, 4 et 5 verts ; **passage 2 : `test:rls` 240 réussis, 1 échoué**, le test temps réel de la désactivation (P0-B-20) n'a pas reçu les événements attendus en 15 s | non |
| 5, finale, cinq passages, de 11:16 à 12:09 | 93654ac0 | **cinq passages consécutifs sans échec : 70 commandes sur 70 en code 0**, aucune relance | **oui** |

**Enquête sur l'échec temps réel du passage 2** (7bd96318). 80 essais isolés du test, à chaud et à froid, sur HEAD et sur `hi-p0b-22`, plus 6 phases comportement complètes : aucun échec. Aucun DDL de `shifts`, de déclencheur ni de publication pendant les essais. Le code du test est identique entre `hi-p0b-22` et HEAD : pas de régression d'E3. Cause plausible, jamais reproduite : `SUBSCRIBED` peut précéder le suivi effectif de la table, et seul l'abonnement aux messages avait son témoin. Correctif : un horaire témoin d'un collègue, posé puis retiré, attend sa suppression sur l'abonnement aux horaires avant l'événement attendu, même délai de 15 s.

**Hors batterie, après a2 et la garde, avant la batterie finale.** Quatre échecs ; les trois premiers sont corrigés avant la batterie finale :
- `test:pwa` : `file-pointage` et `appareil-partage-maj` posaient un horaire témoin de 00:00 à 23:30 qui recoupait les horaires semés de la même personne ; la garde le refusait. Horaire témoin de 00:00 à 06:30 (93654ac0) : `pointer_offline` ne regarde que la date.
- `test:rls`, `planning-concurrence-e3`, ordre inverse : un ajout direct est passé sans garde. Cause : le banc charge aussi le test de la garde dans la phase comportement, où ses crochets retiraient la garde livrée sous les tests parallèles. Ses crochets ne font plus rien dans cette phase (93654ac0).
- `test:rls`, `reseau.test.mjs` : le test des destinations refusées a compté une ligne de la file pg_net alors que chacun de ses appels avait levé le refus attendu ; la ligne venait d'un autre fichier en parallèle. Le compte est limité à ses propres adresses (8f6e6773).
- `test:e2e` : `demo-isolee` a de nouveau donné `net::ERR_ABORTED` une fois (comme dans la batterie 1), ni au rejeu ni dans les quinze passages des batteries 3, 4 et 5. Hors du périmètre d'E3 (démo isolée, lot P0-B1-E1), non corrigé ; cause supposée, non prouvée : un rechargement de la page de démo par le serveur de développement pendant la navigation suivante.

**Batterie finale** (93654ac0, cinq passages, 3163 s de commandes). Garde d'état vérifiée avant chaque commande et à la fin : `1|b4fffa2c4e626454d4d7e31c0b58d1da|fbf549f621e654ca0b39123e1e16e83a|2|1ec351f4003444dbe604cf6c14c3f7aa|0`, soit B-02A, a2, la garde de chevauchement et aucune variante restée posée.

| Commande | Résultat, identique aux cinq passages |
| --- | --- |
| `lint` (eslint, bordures, glossaires, captures, couleurs, couverture de la démo) | code 0 |
| `test:unit` | 1601 réussis, 0 échoué, 0 todo, 0 ignoré |
| `build`, `build:demo`, `build:localpwa` | code 0 ; précache 469 entrées (11698,58 KiB, 11707,26 KiB, 11707,86 KiB) |
| `db:synchroniser:plan`, `db:synchroniser` | code 0 |
| `db:comparer-schema` | 0 non attribué, 0 effet déclaré sans trace ; a2 2 lignes, garde 74 lignes attribuées ; parité avec la production actualisée non vérifiée (lot local) |
| `db:reproductibilite`, `db:inventaire-securite`, `db:reset:tests` | code 0 |
| `test:rls` | comportement : 27 fichiers, 241 réussis, 0 échoué, 11 todo (défauts connus pour P0-B) ; schéma : 13 fichiers, 27 réussis, 0 échoué ; 0 verrou mortel au journal du serveur et dans la sortie ; schéma final conforme |
| `test:e2e` | 19 réussis, 0 échoué, 0 ignoré |
| `test:pwa` | 14 réussis, 0 échoué, 0 ignoré |

Preuve d'inclusion (observation 0518) : le journal de la phase schéma de chaque passage contient les quatre variantes de comparaison, la garde livrée et la migration 20261204c (`planning-garde-chevauchement.test.mjs`), et a2 livrée (`planning-fermeture-suppression.test.mjs`). Les 11 todo sont les défauts connus du banc, inchangés ; aucun test n'a été retiré ni passé en todo. Non lancée dans la batterie, par principe du banc : la mesure des verrous mortels (section 11, 42 sur 42 hors batterie).

### 14.2 Tests ajoutés ou changés par le lot

| Fichier | Phase | Tests |
| --- | --- | --- |
| `devenv/tests/localpwa.test.mjs` | sécurité, comportement (sans base) | 8 |
| `devenv/tests/planning-atomique.test.mjs` | sécurité | empreinte, rejeu après annulation, D2 ; suppression directe refusée sous a2 ; verrous et ajout direct pendant le tour du moteur sous la garde |
| `devenv/tests/documents.test.mjs` | sécurité, schéma | indice D6 |
| `devenv/tests/planning-concurrence-e3.test.mjs` | sécurité, comportement | 4, mis à jour par E3-C1, ordre inverse inversé par la garde |
| `devenv/tests/planning-sans-b02a.test.mjs` | sécurité, schéma | 2 |
| `devenv/tests/contract-anciens-clients-rh.test.mjs` | sécurité, schéma | 1 |
| `devenv/tests/planning-supprimer.test.mjs` | sécurité, comportement | 7 |
| `devenv/tests/planning-fermeture-suppression.test.mjs` | sécurité, schéma | 2 : état livré (a2, garde en place) contre sans fermeture et a1 (garde retirée le temps de la mesure) ; migration rejouée, retirée, reprise, refusée sans `planning_supprimer` |
| `devenv/tests/planning-garde-chevauchement.test.mjs` | sécurité, schéma | 6 : variantes par ligne et par instruction dans deux portées, garde livrée, migration 20261204c ; 31 sous-tests dans la batterie ; avec `SAMPER_MESURE_VERROUS_MORTELS=1`, plus le témoin sans garde et deux mesures de verrous mortels par configuration, hors batterie |
| `devenv/tests/affectations.test.mjs` | sécurité, comportement | 14, jeu d'essai ajusté sous la garde |
| `devenv/tests/desactivation.test.mjs` | sécurité, comportement | témoin d'abonnement aux horaires dans le test temps réel (7bd96318) |
| `devenv/tests/compatibilite.test.mjs` | sécurité, comportement | 4 |
| `devenv/tests/outils.mjs` | outil | `gardeChevauchement` : pose depuis la copie locale du manifeste, retrait, état |
| `src/modules/planning/*.test.mjs` (duplication, glisser, modèles) | unitaires | 12 (règle de nuit) |
| `src/modules/planning/suppressionHoraires.test.mjs` | unitaires | 6 |
| `src/modules/planning/messageEcriture.test.mjs` | unitaires | 3 (40P01, 23P01, autres codes) |
| `src/pwa/compatibilite.test.mjs` | unitaires | 10 |
| `src/pwa/filesEnAttente.test.mjs` | unitaires | 10 (I-8, parité des filtres d'envoi) |
| `e2e/pwa/cycle-de-vie.pwa.mjs` | PWA | 5 |
| `e2e/pwa/garde-reseau.pwa.mjs` | PWA | 1 |
| `e2e/pwa/anciens-clients-planning.pwa.mjs` | PWA | 2 : V0 sous a2 livrée (semaine intacte, refus visible), défaut d'avant en témoin sous le retour arrière ; plus de todo |
| `e2e/pwa/file-pointage.pwa.mjs` | PWA | 3, horaire témoin ajusté sous la garde |
| `e2e/pwa/appareil-partage-maj.pwa.mjs` | PWA | 3 (I-8 : V1 bloque, file intacte de V1 à V2, V2 propose la mise à jour) |

Les tests qui constataient un défaut aujourd'hui fermé en local (V0 destructeur, concurrence entre le moteur et un ajout direct, I-8) sont inversés : ils prouvent la protection, et le défaut d'avant reste mesuré en témoin (retour arrière de a2, variantes sans garde, V1). Le Contract de P0-B-03 décrit toujours un défaut ouvert : son test passe parce qu'il le constate. Les variantes (sans B-02A, a1, sans fermeture, variantes de la garde) se posent et se retirent dans le test, et le schéma est comparé octet pour octet après.

### 14.3 Non exécutés

- Onglets de générations différentes pendant une mutation, mise à jour sans réseau, cache incomplet, réponse de mutation perdue : parcours non écrits.
- Fenêtre de mise à jour aux niveaux 2 et 3 : jamais vue, le service worker est éteint en dev et aucun parcours `localpwa` ne publie une V3 pendant que le registre demande une capacité. Le bandeau, lui, a été vu.
- Garde de chevauchement dans le navigateur : un ajout unitaire de V0 ou de V2 qui recoupe n'est pas parcouru (le refus 23P01 et son message sont prouvés par la base et par le test unitaire du message) ; le message du 40P01 n'a pas été vu à l'écran (test unitaire seulement : le provoquer demande deux écritures tenues au même instant).
- `echange_decider` sous la garde ; transaction de plusieurs instructions face au moteur ; verrou d'une ligne avant un déclencheur `before`.
- `/index.html` avec `components/` sous a2 et sous la garde : développement seulement, non parcouru.
- Parcours navigateur de la variante sans B-02A (section 12).
- Retrait d'établissement, retrait de permission, compte réactivé en navigateur (section 9).
- Section 21 du prompt : aucun test neuf pour Caisse, KDS, PAD, Borne (hors pointages sous la garde), HACCP, Inventaire et Étages ; seuls les tests existants de la batterie tournent.
- E3-C3 : relevé fait par le Lead en lecture seule, pas par cette session (aucune lecture distante ici).

## 15. Performances

Mesures de la base locale (`deadlock_timeout` à 1 s), sur la batterie finale sauf mention contraire. Ce sont des repères de banc, pas des promesses de production : la base en ligne n'a ni le même matériel ni la même charge.

**Durée des commandes, par passage de la batterie finale** (secondes, plus petite et plus grande valeur des cinq passages) :

| Commande | Durée |
| --- | --- |
| `lint` | 9 à 10 |
| `test:unit` | 2 à 3 |
| `build`, `build:demo`, `build:localpwa` | 11 à 13 chacune |
| `db:synchroniser:plan` | 2 |
| `db:synchroniser` | 25 |
| `db:comparer-schema` | 4 |
| `db:reproductibilite` | 39 à 41 |
| `db:inventaire-securite` | 1 |
| `db:reset:tests` | 19 à 20 |
| `test:rls` | 353 à 363 (comportement environ 135, schéma environ 214, intégrité 3,6) |
| `test:e2e` | 80 à 85 |
| `test:pwa` | 56 à 59 |
| Total des cinq passages | 3163 |

`test:rls` passe d'environ 235 s (batterie 3) à environ 325 s (batterie 4) puis environ 353 s (batterie finale) : la hausse vient des tests de schéma ajoutés par E3-C2 (variantes de la garde, migration 20261204c, a2 livrée), qui tournent un fichier à la fois.

**Attente des verrous dans la batterie** (`planning-atomique.test.mjs`, `planning-concurrence-e3.test.mjs`). Le test tient volontairement le tour du moteur environ 3 s ; les écritures qui doivent l'attendre l'attendent, les autres passent :

| Cas | Attente mesurée |
| --- | --- |
| Écriture directe du même jour pendant le tour du moteur | 2913 à 2924 ms, puis passe |
| Écriture d'une autre maison pendant le tour | 12 à 13 ms, aucune attente |
| Même maison et même jour | 2907 à 2919 ms, puis passe |
| Ajout direct qui recoupe un horaire posé par le tour | refus 23P01 après 2556 à 2577 ms |
| Concurrence E3, ordre inverse (ajout direct pendant le moteur) | refus 23P01 après 2760 à 2817 ms |

**Verrous mortels, mesure hors batterie** (section 11, 42 sur 42) :

| Cas | Résultat |
| --- | --- |
| Garde livrée, deux écritures en dates décroissantes | les deux passent (3922 et 3925 ms) |
| Mise à jour directe contre « Remplacer » du moteur | le moteur perd en 40P01 après 4923 ms, la mise à jour passe ; aucune écriture perdue, message clair au front (dae58faa) |
| Témoin sans garde | le moteur refuse en 40001 (occupé) après 3926 ms, la mise à jour passe en 376 ms |

Le coût propre de la garde pour une écriture seule, sans concurrence, n'est pas isolé par ces mesures. Aucune mesure n'est faite sur la production (lot local).

## 16. Diff Git

`git diff --stat hi-p0b-22..93654ac0` : 80 fichiers, 7404 insertions, 182 suppressions ; plus ce document.
- `src/` : 22 fichiers, 1117 insertions, 56 suppressions : règle de nuit du Planning (a7ec6009), suppression par `planning_supprimer` (f32b0159), registre et bandeau (12c4ef54), appareil partagé (5ae8006f), message du 40P01 (dae58faa), démo, tests unitaires.
- **Aucun fichier de `components/`, `api/` ni `supabase/functions/`.** Aucun changement de `registerType` ni des `globPatterns`. `vite.config.js` : seulement le crochet inerte hors du mode `localpwa` (b9c95036).
- Banc et outillage : `devenv/` (gardes Vite, `vite-garde-localpwa.mjs`, `generations-pwa.mjs`, tests, variantes, manifeste et copies locales), `e2e/pwa/`, `package.json` (trois scripts), `.gitignore`.
- Migrations, toutes inscrites non appliquées : `20261203_documents_ecriture_droits` (indice D6) ; `20261204_planning_operations_atomiques` (règle de nuit) et ses retours arrière (D2, démantèlement) ; `20261204_planning_supprimer` ; `20261204_compatibilite_clients` ; `20261204b_planning_fermeture_suppression` (a2) ; `20261204c_planning_garde_chevauchement` ; chacune avec son retour arrière.
- Documents : plan, inventaire, ADR, points d'arrêt, backlog, note D1 de la revue, cette livraison.

## 17. Manifeste

| Entrée | Source | Blob, sha256 | Dépendance | Production |
| --- | --- | --- | --- | --- |
| `20261203_documents_ecriture_droits` | 0a160ebd | 3426e100, 9f6a9335 | | non appliquée |
| `20261204_planning_operations_atomiques` | a7ec6009 | d06cdf02, d2f3ef81 | `20261203_horaires_affectation_garde` (validation) | non appliquée |
| `20261204_planning_supprimer` | f32b0159 | 04b2551c, f864b07e | moteur | non appliquée |
| `20261204_compatibilite_clients` | 12c4ef54 | 1e86d04b, 754b514f | | non appliquée |
| `20261204b_planning_fermeture_suppression` (a2) | c0116798 | 97f4d82f, e5e1c0c9 | `planning_supprimer` | non appliquée |
| `20261204c_planning_garde_chevauchement` | 9a97b668 | 5731b14c, 05d2d828 | a2 | non appliquée |

- Constats révisés : retour arrière du moteur (D2) ; concurrence et nuit ; ordre « moteur après B-02A » noté dépendance de validation (6a18da89).
- Écart à signaler, sans correction : le texte de production de l'entrée du moteur dit encore « après B-02A », alors que l'ordre décidé place B-02A après a2 (section 21). La dépendance au manifeste ne sert qu'à l'ordre de validation locale ; l'entrée du moteur n'est pas modifiée dans ce lot.
- Synchronisation locale : 24 migrations dans l'ordre, a2 et la garde comprises ; effets attribués, 0 non attribué, 0 effet sans trace.
- Les variantes de test (sans B-02A, a1, sans fermeture, variantes de la garde, retours arrière du Contract et de l'Expand) ne touchent jamais le manifeste.
- Piège relevé : une migration rejouée depuis `supabase/migrations/` peut changer les octets d'une fonction installée depuis la copie locale du synchroniseur (fins de ligne), sans que le comparateur le voie. Toute remise passe par `fichierLocal` ; les tests le font et comparent l'empreinte (B-02A : b4fffa2c4e626454d4d7e31c0b58d1da ; garde : 1ec351f4003444dbe604cf6c14c3f7aa).

## 18. Retour arrière

- Rien n'est en production : aucun retour arrière distant.
- Local : abandonner la branche, ou annuler les commits du lot.
- Ordre inverse de la pose, du dernier au premier :
  1. garde : `20261204c_planning_garde_chevauchement.rollback.sql` retire les deux déclencheurs puis la fonction ;
  2. a2 : `20261204b_planning_fermeture_suppression.rollback.sql` rend le droit DELETE à `authenticated`, à l'identique ;
  3. `20261204_planning_supprimer.rollback.sql` retire la fonction. **Interdit tant que a2 est appliquée** : sans la fonction ni le droit DELETE, plus personne ne supprime d'horaire ;
  4. moteur : retour arrière ordinaire qui garde le journal (D2) ; démantèlement à part.
- B-02A garde son propre retour arrière (lot P0-B-02). Le retirer laisse a2 et la garde en place, sans perte : la garde ne dépend que de a2.
- `20261204_compatibilite_clients.rollback.sql` : retire la fonction puis la table. Le front tolère l'absence (état « inconnu »).
- Front : I-8 (5ae8006f) et le message du 40P01 (dae58faa) s'annulent par leurs commits, sans effet sur la base ni sur les files.
- L'indice D6 revient avec le commit c607566c annulé (copie locale et manifeste ensemble).

## 19. Risques résiduels

1. **Ordre de production.** B-02A appliquée avant a2 ferait perdre la semaine à un V0 encore ouvert (953217cf, X). La garde de chevauchement refuse de s'appliquer avant a2 ; B-02A, écrite dans le lot P0-B-02, n'a pas cette garde d'ordre. Seul l'ordre de la section 21 protège. Proposition, à décider : la même garde d'ordre dans B-02A (section 20).
2. Sous a2, un V0 encore ouvert ne supprime plus et ne remplace plus : refus visibles, sans perte, jusqu'à sa mise à jour. `/index.html` avec `components/` n'existe qu'en développement.
3. Chevauchements entre maisons possibles (portée maison, à revoir en B3). Une mise à jour directe et « Remplacer » sur le même horaire au même moment finissent en 40P01 : un refus sans perte, expliqué à l'écran.
4. Un ancien client montre un solde d'heures faux sous Contract.
5. V0 et V1 n'ont aucune capacité : rien ne limite la durée de vie de ces bundles ; le registre ne sert qu'à partir de V2.
6. Pointages non appliqués : aucun avis à la personne, aucun écran pour la direction (I-2).
7. Borne : gestes perdus après 24 h ou à la révocation (I-3), codes en clair sur l'appareil (I-4).
8. `inventaire-queue` et `punch-queue` rejouent un élément sans personne sous toute session (I-1, I-5 ; aucun appelant n'en crée aujourd'hui).
9. `sc_utilisateurs` reste après la déconnexion (I-6).
10. Parité de production non vérifiée (lot local). Les 23 paires qui se recoupent dans Démo restent jusqu'au chantier vitrine ; la vitrine écrit hors de la garde (mode replica).
11. Appareil partagé, après I-8 : l'élément d'un autre compte attend sans limite le retour de ce compte sur l'appareil, annoncé à part ; un appareil laissé ouvert ne change de version qu'une fois toutes ses fenêtres fermées (I-7).
12. Les ajouts directs attendent la fin d'un tour du moteur dans la même maison (quelques secondes au plus en local).

## 20. Décisions

**Prises par le Lead le 04.12.2026, sur délégation de Jérémy, avec leurs raisons :**
1. **`/index.html` : a2, d écarté.** `productionIndexPlugin` (`vite.config.js`) recopie `vite-index.html` sur `index.html` dans `dist-vite`, et `components/` n'est pas dans `dist-vite` : l'application historique n'existe qu'en développement. Le seul coût en production : les bundles V0 reçoivent un refus visible, sans perte, jusqu'à leur mise à jour. Sections 0, 10, 19 et 21 corrigées : « `/index.html` pour toujours » ne vaut qu'en développement.
2. **Recouvrements légitimes : aucun.** Seul le service coupé aux bornes jointives reste permis. Un besoin futur deviendra une exception typée, en B3 ou dans RH Core, et non une exemption de la garde.
3. **Portée : la maison seule**, à revoir en B3. Raison : la portée toutes les maisons révèle qu'une personne est prise ailleurs, question RH non tranchée.
4. **Corrections d'un jour passé : aucune exemption.** Un chevauchement est refusé avec un message clair. Les colonnes de pointage ne sont jamais contrôlées.
5. **E3-C3, fait par le Lead en lecture seule** : 1681 horaires, 23 paires, toutes dans Démo (11 et 12.11.2026, 2 de nuit ou sur deux dates), 0 dans une maison réelle, 0 entre maisons, 0 à venir. Raison du report : données fictives, et la vitrine écrit en mode replica, hors de la garde. Nettoyage au chantier vitrine (P0-B-E3-C), rien maintenant.
6. **I-8 : compter seulement ce que la session courante peut envoyer**, montrer à part les éléments des autres comptes, gardés en file. Feu vert pour le code : fait (5ae8006f).

Suites demandées et livrées : a) a2 dans son propre fichier (c0116798, f9d3f45d) ; b) la garde, variante par instruction, portée maison, dans son propre fichier qui dépend de a2, variantes de test gardées pour comparaison (9a97b668, 7ffb9171, 93654ac0) ; c) le 40P01 restant accepté comme refus sans perte, avec un message compréhensible à l'écran, vérifié par test unitaire (dae58faa).

**Décision de Jérémy :**
7. D1 : Jérémy a décidé le 04.12.2026 de ne rien commiter ni pousser sur `main` avant la fin du projet. Le rebasage de la chaîne hi sur `origin/main` devient une étape du jour de la mise en production, pas un geste à faire maintenant. Relevé sur la référence locale `origin/main` (sans lecture distante, dernier commit du 03.12.2026 à 23:41) : la chaîne hi a 35 commits de retard et n'a pas 6787f3aa, que `origin/main` contient.

**Encore ouvertes :**
8. B-02A : lui donner la même garde d'ordre que la garde de chevauchement (refus tant que `authenticated` garde le droit DELETE sur `shifts`). Cela change une migration du lot P0-B-02, non appliquée, et son entrée au manifeste.
9. Registre : premières lignes (capacité, niveau, message) et branchement de `operationSuspendue` par module.
10. Contract : voie 1 ou 2 de la section 13.
11. I-2 : avis à la personne sur un pointage non appliqué et liste pour la direction. I-3 : même question pour la borne.
12. I-6 : ne plus écrire `sc_utilisateurs` quand le pont Supabase est là, ou le retirer à la déconnexion.
13. P0-B-22-B : refus serveur explicite du rejeu après annulation.

## 21. GO ou NO-GO

Ordre de production décidé par le Lead, chaque étape avec le feu vert écrit de Jérémy, hors service :
1. `20261204_planning_operations_atomiques` (moteur) ;
2. `20261204_planning_supprimer`, puis le front V2 en ligne (il supprime par elle) ;
3. `20261204b_planning_fermeture_suppression` (a2), qui refuse de s'appliquer sans `planning_supprimer` ;
4. `20261203_horaires_affectation_garde` (B-02A) ;
5. `20261204c_planning_garde_chevauchement`, qui refuse de s'appliquer tant que le droit DELETE est ouvert.

`20261204_compatibilite_clients` est additive et indépendante de cet ordre ; le front tolère son absence. Avant la première étape : rebasage de la chaîne hi sur `origin/main` (section 20, point 7), puis la batterie rejouée sur le résultat.

- **B-02A en production : GO proposé, à l'étape 4 de cet ordre.** La protection du vrai V0 installé est démontrée sous a2 livrée en migration (c0116798, X, dans la batterie finale) ; V1 et V2 passent par le moteur. Condition : les étapes 1 à 3 en place avant, la batterie finale verte (section 14.1).
- **Garde de chevauchement : GO proposé, à l'étape 5**, aux mêmes conditions. Rien de perdu pour un ancien client : un refus visible, ou un 40P01 sans perte.
- **Contract de P0-B-03 en production : NO-GO.** Condition de levée : une des voies de la section 13 décidée et démontrée. Le registre ne suffit pas.
- **P0-B-24 : NO-GO pour un diff, GO pour un audit en lecture seule.** P0-B-24 resserrera des droits de l'Inventaire, qui a sa propre file hors ligne (I-5) et ses anciens clients. Un ancien client ne lit pas le registre : seul un refus serveur ordonné comme a2, après le front qui remplace l'écriture fermée, le protège. Le chemin est maintenant tranché pour le Planning, mais l'inventaire des écritures directes de l'Inventaire et de leurs remplaçants reste à faire, comme l'étape 1 d'E3-05. L'audit des droits effectifs de `achats_documents` peut se faire en parallèle, sans diff : en local, ou en production avec l'accord écrit de Jérémy.
- **GO global : aucun.**
