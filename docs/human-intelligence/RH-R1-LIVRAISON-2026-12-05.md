# RH-R1 « Remplacer un absent » : livraison locale du 05.12.2026

Branche `feat/rh-remplacement`, partie d'`origin/main` (c009c9d8). Commits locaux, rien poussé, rien fusionné, aucune migration appliquée en production. Arrêt avant toute action en production : le Lead relit, puis demande le feu vert de Jérémy.

## 1. Ce que fait la fonction

1. Un chef (droit Modifier du Planning dans la maison : `user_peut_gerer('planning', consultant, patron, resp_cuisine, gouvernante)`, la garde des policies de `shifts`) ouvre un horaire du jour ou à venir, non pointé. Le détail de l'horaire et la fenêtre de modification portent un bandeau « Absence imprévue : proposez ce service à l'équipe. » et un bouton « Remplacer ».
2. La fenêtre « Remplacer un absent » liste les remplaçants possibles, calculés par la base (`remplacement_candidats`) :
   - même maison, compte actif, rôle non vide, ni consultant ni compte de pointage partagé ;
   - même groupe de planning que l'absent (`planning_groupe_de`) ; sans groupe, même rôle ;
   - écarté, avec sa raison : pas de compte de connexion, absence acceptée ce jour, horaire qui chevauche (toutes maisons), repos de moins de 11 h avant ou après ; le service coupé reste permis ;
   - avertissement, jamais blocage : heures de la semaine au-delà du contrat, pas de contrat, demande de congé en attente ;
   - aucun score : l'ordre est « moins d'heures cette semaine d'abord », chaque ligne dit ses heures et son contrat.
   Les personnes écartées restent visibles dans un pli, avec leur raison.
3. Le chef coche une ou plusieurs personnes (vingt au plus), ajoute un message s'il veut (300 caractères), et envoie (`remplacement_proposer`). Chaque personne reçoit un message interne (`private_messages`). Pas de notification push en v1 : le message interne seul, et l'écran le dit (« Chaque personne reçoit un message. »).
4. La personne sollicitée voit, en haut de l'accueil du Planning sur son téléphone, « Pouvez-vous remplacer … ? » avec le créneau et le message, et répond Accepter ou Refuser (`remplacement_repondre`). La réponse est transactionnelle : la demande est verrouillée (`for update`) avant la proposition, le premier qui accepte l'emporte, les autres propositions se ferment et leurs destinataires sont prévenus.
5. Le chef voit le suivi (« a accepté », « En attente de réponse », « tout le monde a refusé ») et valide d'un geste (`remplacement_valider`) : l'horaire passe au remplaçant (`shifts.user_id`), l'absent reste écrit sur la demande, les deux reçoivent un message. Tant que rien n'est validé, le chef peut annuler (`remplacement_annuler`) ; les personnes sollicitées sont prévenues. Si tout le monde refuse, « Proposer à d'autres » rouvre la fenêtre.

Activation : la fonction est éteinte partout. Elle s'allume par maison avec la clé `remplacements` de `etablissements.modules_actifs`, comme un module à activer : `NULL` ne l'allume pas. Le consultant la coche dans Paramètres, écran « Les modules de l'établissement », rubrique « Fonctions », ligne « Remplacer un absent (à activer) ». Le front n'affiche rien et ne lit rien ailleurs ; la base refuse les RPC ailleurs (42501).

## 2. Fichiers

Base :
- `supabase/migrations/20261205_rh_remplacement.sql` : deux tables (`remplacement_demandes`, `remplacement_propositions`), RLS en lecture seule scopée par maison, aucune policy d'écriture et droits de table retirés, six fonctions internes et cinq RPC (SECURITY DEFINER, `search_path` vide, `auth.uid()::text`), index sur chaque clé étrangère, index unique partiel (une demande ouverte par horaire), deux tables ajoutées à la publication temps réel. `begin`, `commit`, `lock_timeout` de 3 s, idempotente.
- `supabase/migrations/20261205_rh_remplacement.rollback.sql` : retour arrière.
- `supabase/essais/rh-remplacement/essai-local.test.mjs` : 15 essais sur la base locale Docker.

Front, module neuf `src/modules/remplacements/` :
- `regles.js` et `regles.test.mjs` : miroir pur des règles des candidats (pour la démo), libellés, suivi d'une demande, `peutRemplacer`.
- `remplacementsService.js` : `useRemplacements` (lecture sous RLS, temps réel, gestes par les RPC) et `messageRemplacement` (raison de la base montrée telle quelle, sinon une phrase générique).
- `FenetreRemplacer.jsx` (passe par `Fenetre`), `CarteRemplacements.jsx` (carte « Remplacements » de l'accueil du Planning), `BandeauRemplacer.jsx`, `index.js`.

Front, points d'entrée :
- `src/modules/planning/Planning.jsx` (+23 lignes) : le hook, le bandeau dans le détail et dans la modification d'un horaire, la fenêtre, la carte passée à l'accueil.
- `src/modules/planning/AccueilPlanning.jsx` : une prop `carteRemplacements` rendue au-dessus de « À traiter ».
- `src/modules/moduleConfig.js` : `remplacements` dans `optInModuleKeys`, liste `fonctionsActivables`.
- `src/modules/parametres/Parametres.jsx` : rubrique « Fonctions » dans les deux écrans de choix des modules ; `normaliserModules` garde la clé.

Démo et contrôles :
- `src/demo/rpc.js` : les cinq RPC simulées, mêmes gardes et mêmes messages que la base ; `src/demo/donnees/index.js` : les deux tables, vides.
- `scripts/check-demo-coverage.mjs` : entrée RELAIS pour les appels de `remplacementsService.js`.
- Glossaires `glossary.js`, `glossaryEs.js`, `glossaryDe.js`, `glossaryIt.js`, `glossaryPt.js` : 53 clés chacun, parité vérifiée.

Non touchés : `components/`, `registerType`, `globPatterns` du précache, le worktree `hi-b1qa`.

## 3. Migration et retour arrière

- Expand seul : rien d'existant n'est modifié, le front déployé ne lit rien de neuf. La migration peut précéder le front.
- Clés étrangères :
  - `shift_id` vers `shifts` en `on delete set null` : la demande garde le créneau (date, début, fin, poste) et l'absent. La vitrine Démo (`vitrine.avancer`, `vitrine.effacer`) écrit `shifts` sous `session_replication_role = replica` : aucune action référentielle ne part, son cron ne peut pas échouer sur ces clés (essai 15).
  - `absent_id`, `remplacant_id`, `candidat_id` vers `profiles` en `on delete restrict` (historique RH, comme `20261203_historiques_rh_restrict`).
  - `etablissement_id` en `on delete cascade`, comme `echanges_horaires`.
- Retour arrière : retire les cinq RPC, les six fonctions internes, les deux policies, puis les deux tables (et avec elles leurs index et leur place dans la publication temps réel). Il refuse de tourner s'il existe une demande validée (son historique serait effacé) : sortir les demandes en JSON et décider avec Jérémy. Il ne défait pas les horaires déjà passés au remplaçant ni les messages envoyés.
- Correction faite pendant la preuve : la première version du retour arrière échouait (« policy remplacement_demandes_select depends on table remplacement_propositions ») ; elle tournait dans sa transaction, rien n'avait été retiré. Les policies partent maintenant avant les tables.

Preuve sur la base locale (conteneur `supabase_db_samper-hi-local`, verrou pris puis libéré) :

| Étape | Résultat |
|---|---|
| Retour arrière | 0 fonction, 0 table, 0 entrée de publication |
| Retour arrière rejoué | sans effet, sans erreur |
| Migration | 11 fonctions, 2 tables, 2 entrées de publication |
| Migration rejouée | identique, sans erreur |
| Essais | 15 sur 15 |
| Retour arrière avec une demande validée | refusé : « REFUS : 1 demande(s) de remplacement validée(s) … » |
| Retour arrière final | 0 fonction, 0 table : base rendue dans l'état G1G2 |

## 4. Tests et résultats

- Essais SQL, base locale : 15 sur 15. Liste : un chef liste les candidats avec leurs raisons et un salarié est refusé ; une autre maison ne voit rien et ne peut rien ; compte désactivé exclu ; chevauchement exclu, service coupé permis ; repos de 11 h avant et après ; heures du contrat dépassées en avertissement seulement ; écritures directes refusées ; candidat non disponible refusé à l'envoi ; deux acceptations simultanées, une seule gagne ; validation refusée à un salarié ; annulation avant validation, réponse ensuite refusée ; refus ; horaire changé après acceptation, validation refusée ; compte sans connexion écarté ; vitrine sous `replica`.
- Tests unitaires du module : 10 sur 10 (`node --test src/modules/remplacements/regles.test.mjs`).
- `npm.cmd run test:unit` : 1758 sur 1758.
- `npm.cmd run lint` : 0 erreur, tous les sous-contrôles verts (borders, glossary, capture, on-color, demo).
- `npm.cmd run build` : vert.
- Parcours joué de bout en bout dans la démo locale (vraie app sur le faux Supabase) : chef sur iPad (1024 × 768), salarié sur téléphone (390 × 844). Horaire `sh-356` passé au cuisinier, demande validée, proposition acceptée, quatre messages internes aux textes de la base. Aucune erreur dans la console de la démo.

## 5. Captures

Dossier `docs/human-intelligence/captures-rh-r1/` :
1. `01-chef-ipad-fenetre-remplacer.jpg` : fenêtre « Remplacer un absent », candidats et raisons.
2. `02-chef-ipad-demande-envoyee.jpg` : demande envoyée, suivi.
3. `03-salarie-telephone-proposition.jpg` : « Pouvez-vous remplacer … ? » sur le téléphone.
4. `04-salarie-telephone-accepte.jpg` : après « Accepter ».
5. `05-chef-ipad-a-valider.jpg` : le chef voit l'acceptation.
6. `06-chef-ipad-valide.jpg` : remplacement validé, planning à jour.

Pour les captures, la fonction a été allumée dans la maison de la démo locale en écrivant `modules_actifs` dans la base de l'onglet (sessionStorage). La démo publique reste éteinte : `etab-demo` n'a pas la clé.

## 6. Risques et points ouverts

- Incident à signaler : le volet d'aperçu ouvre la racine du serveur Vite, donc l'ancienne app `index.html`, qui lit la configuration Supabase de production. À l'ouverture, elle a envoyé des lectures anonymes à la production (`etablissements`, `profiles`, `permissions`). La production les a refusées (401 et 42501 « permission denied ») : aucune donnée lue, rien écrit. Aucune session n'était ouverte. Tout le travail s'est fait ensuite sur `/demo.html`. À éviter la prochaine fois : servir le worktree avec une base (`--base`) ou ouvrir directement `/demo.html`.
- Pas de notification push en v1 : la personne sollicitée doit ouvrir l'app (message interne et carte du Planning). Pour dimanche, prévenir l'équipe Démo par un autre canal si l'urgence le demande.
- Activer la fonction dans une maison dont `modules_actifs` vaut `NULL` remplace `NULL` par la liste explicite des modules standard plus `remplacements` (même effet que cocher le Spa) : un module standard ajouté plus tard à l'app n'apparaîtra plus d'office dans cette maison. Décocher la fonction rend `NULL` si la liste redevient exactement la liste standard. La valeur actuelle de `modules_actifs` de Démo en production n'a pas été lue (aucune lecture de la production sans l'accord du Lead).
- Démo en production : les profils fictifs sans compte de connexion sont écartés (« Pas de compte »). Il faut au moins un vrai compte dans le même groupe ou le même rôle que l'absent pour qu'une proposition parte.
- Vitrine Démo : un horaire semé dont la date avance après la demande n'est plus « inchangé » ; la validation le refuse (« L'horaire a changé depuis la demande. Annulez-la et recommencez. »). Un horaire effacé sous `replica` laisse un `shift_id` qui ne pointe plus rien ; la demande garde son créneau, la validation répond le même refus et le chef annule.
- La rubrique « Fonctions » de Paramètres n'a pas été vue à l'écran : l'écran est réservé au consultant et la démo n'a pas de consultant. Le code suit les cases voisines ; à regarder au premier usage.
- Jamais vu sur un vrai iPad ni un vrai téléphone : captures prises dans le volet d'aperçu, aux tailles de l'iPad et du téléphone.

## 7. Reste à faire pour la mise en ligne dans Démo

1. Le Lead relit la branche et ce document, puis demande le feu vert de Jérémy.
2. Hors service, appliquer `20261205_rh_remplacement.sql` en production (fichier unique collé dans l'éditeur SQL si `apply_migration` reste suspendu), puis vérifier en lecture, avec l'accord du Lead : 11 fonctions `remplacement_%`, 2 tables, 2 entrées dans `supabase_realtime`.
3. Fusionner `feat/rh-remplacement` dans `main` après `lint`, `test:unit` et `build` (« Deployment safety » point par point), puis vérifier le bundle en production par une chaîne du code.
4. Le consultant ouvre Paramètres, « Les modules de l'établissement », choisit Démo et coche « Remplacer un absent » dans la rubrique « Fonctions ».
5. Vérifier que l'équipe de Démo a de vrais comptes dans les groupes concernés, puis jouer le parcours une fois avec deux comptes réels avant dimanche.
