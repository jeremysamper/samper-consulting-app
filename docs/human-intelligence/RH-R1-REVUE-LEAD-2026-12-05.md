# RH-R1 « Remplacer un absent » : revue du Lead (05.12.2026)

Livraison relue : `RH-R1-LIVRAISON-2026-12-05.md` et les commits `2bef718f`, `1e13c9c0` et `6b8d4300` sur `feat/rh-remplacement`, tirée d'`origin/main` `c009c9d8`. Rien n'est poussé ni appliqué en production.

## 1. Verdict

Le code est accepté pour la mise en ligne dans Démo. Deux points dépendent de Jérémy avant dimanche (section 4, A1 et A2).

## 2. Ce que j'ai rejoué moi-même

| Contrôle | Résultat |
| --- | --- |
| `npm.cmd run lint` (avec borders, glossary, capture, on-color, demo) | 0 erreur. lint:demo : 91 RPC simulées, la démo couvre tout |
| `npm.cmd run test:unit` | 1758 sur 1758 |
| `npm.cmd run build` | vert, précache de 496 entrées |
| Base locale G1G2 (verrou pris puis rendu) : migration, puis migration rejouée | 11 fonctions, 2 tables, 2 entrées de publication, deux fois |
| `node --test supabase/essais/rh-remplacement/essai-local.test.mjs` | 15 sur 15 |
| Retour arrière, puis retour arrière rejoué | 0 fonction, 0 table, 0 entrée, deux fois |
| Résidus des essais | 0 horaire `rhr1-`, 0 message d'essai |

Empreintes des fichiers (texte du dépôt, fins de ligne LF) :
- `20261205_rh_remplacement.sql` : blob `bbc9207dd0fc35b9f1214f81307936952770c5fe`, sha256 `4bd96361da713ef25b2cdb36f42f7e604381bb41ff9276aab5154e793819b794`, 37 391 octets ;
- `20261205_rh_remplacement.rollback.sql` : blob `fc15e4edf0274085a32896f18807a33133060445`, sha256 `80d855719cf137dd0e72969b3d29e05d67afca380300d765b0a0ee21582269fe`, 2 885 octets.

## 3. Relecture

**Base**
- Elle ne fait qu'ajouter. RLS en lecture seule, scopée par maison. Aucune écriture directe : les droits de table sont retirés et tout passe par les RPC.
- Les fonctions internes n'ont aucun droit d'exécution pour l'app ; les cinq RPC sont réservées à `authenticated`. Toutes en `security definer`, `search_path` vide, `auth.uid()::text`.
- La garde du chef est la même que celle des policies de `shifts` depuis `20261127_roles_hotel_droits`, gouvernante comprise.
- Concurrence : `remplacement_repondre` verrouille la demande puis la proposition. La seconde acceptation relit la demande déjà pourvue et reçoit « déjà pourvu » (essai 9).
- Les policies ne bouclent pas : celle des propositions ne lit pas les demandes.
- Valeurs d'absence conformes à la contrainte `absences_statut_check` (`demande`, `acceptee`, `refusee`).
- Aucun déclencheur sur `private_messages` : pas de notification push, comme annoncé. Sur `shifts`, le changement de main passe par les déclencheurs des points (`trg_points_shifts_maj`, `trg_points_shifts_suivi_maj`). Les essais sont verts avec eux.

**Front**
- Inerte hors des maisons qui ont la clé `remplacements` : `isModuleActiveForEtab` rend faux sur `NULL` pour une clé à activer, et le hook ne lit rien.
- Les gestes passent tous par les RPC et la raison de la base est montrée telle quelle. Temps réel par `subscribeReload`, désabonné au démontage. Fenêtres par `Fenetre`.
- Le module Planning n'est touché qu'aux points d'entrée (23 lignes), comme demandé.
- Paramètres : `normaliserModules` garde la clé, et « Tout cocher » garde les clés à activer déjà cochées.

## 4. Points à trancher avant la mise en ligne

- **A1. Essai en production (bloquant pour l'étape 5 de la livraison).** « Jouer le parcours une fois avec deux comptes réels avant dimanche » est un essai en production. C'est interdit depuis le 02.12.2026, même dans Démo. Proposé : le premier usage est le vrai, dimanche. Seule une décision écrite de Jérémy peut changer cela.
- **A2. Démo est une vitrine.** Ses profils fictifs n'ont pas de compte de connexion : la fenêtre les écarte (« Pas de compte »). La proposition ne part qu'à de vrais comptes rattachés à Démo, dans le même groupe de planning que l'absent (sans groupe, le même rôle). Avant dimanche, une lecture de production est donc nécessaire, sur l'accord écrit de Jérémy : `modules_actifs` de Démo, et le nombre de comptes réels par groupe et par rôle (agrégats, aucun nom).
- **A3. Chaîne HI.** La migration ajoute deux tables à la publication temps réel : le relevé R-18 changera en production. Avant les interventions A à D, QA-L-b doit inscrire RH-R1 au manifeste comme reconstitution (plan B1-QA, 4.2 point 4 et 4.6) et recalculer les attendus de R-18. La base locale est aujourd'hui dans l'état G1G2, pas dans celui de la chaîne : la batterie de QA-L-b commence par `db:synchroniser`, rien à faire de plus.

## 5. Remarques (sans effet sur la mise en ligne)

- Ordre des verrous : `remplacement_proposer` prend l'horaire puis la demande, `remplacement_valider` la demande puis l'horaire. Si deux chefs agissent sur le même horaire à la même seconde, Postgres coupe l'un des deux (40P01) et l'écran dit « Réessayez ». Acceptable en v1 ; à aligner au prochain lot.
- `peutRemplacer` ne vérifie pas que l'horaire a une personne. Sur un horaire sans personne, la base refuse avec « n'est pas disponible ». À resserrer au prochain lot.
- Vitrine : `vitrine.avancer` décale les dates des horaires semés pendant la nuit. Une demande restée ouverte d'un jour à l'autre sur un horaire semé ne se valide plus (« L'horaire a changé »). Le chef annule et recommence.
- Incident du volet d'aperçu (livraison, section 6) : lectures anonymes refusées par la production, rien lu ni écrit. Accepté. La règle est notée : ouvrir `/demo.html` directement.

## 6. Mise en ligne proposée (accord écrit de Jérémy pour chaque pas)

1. Hors service, samedi soir : lecture de production de A2, plus une vérification qu'aucun objet `remplacement_*` n'existe.
2. Migration par `execute_sql` : contrôle du sha256 de la section 2 en tête d'appel, ligne d'historique dans `supabase_migrations.schema_migrations`. Contrôle d'après : 11 fonctions, 2 tables, 2 entrées de publication, conseillers de sécurité.
3. Fusion de `feat/rh-remplacement` dans `main`, « Deployment safety » point par point. Lint, tests et build sont verts à `6b8d4300`. Preview, puis production, puis une chaîne du code cherchée dans le bundle de jouanet.com. Le front reste inerte tant que Démo n'a pas la clé : l'ordre migration puis front est sûr, et l'ordre inverse le serait aussi (« pas encore installé »).
4. Jérémy, en consultant : Paramètres, « Les modules de l'établissement », Démo, rubrique « Fonctions », cocher « Remplacer un absent ».
5. Dimanche : premier usage réel (A1). Retour arrière possible tant qu'aucune demande n'est validée ; ensuite, décision de Jérémy (le fichier refuse de tourner).

Fin de la revue de RH-R1.

## 7. Mise en ligne du 05.12.2026

Accord écrit de Jérémy, le 05.12.2026 : « oui dès que possible quand c'est prêt » (mise en ligne dans Démo, premier usage réel dimanche, aucun essai avant).

- **Lecture de production, avant la pose** (agrégats, aucun nom) :
  - aucun objet `remplacement_*` ;
  - Démo (`etab-1781452861459`) a une liste explicite de 29 modules, sans `remplacements` ;
  - comptes réels pouvant recevoir une proposition : 1 cuisinier dans le groupe Cuisine, 1 patron sans groupe ;
  - aucun en Salle ni au Spa : le responsable de cuisine, les serveurs, l'hôte et la praticienne n'ont pas de compte de connexion.
- **Migration** : posée le 05.12.2026 à 10 h 04 (Zurich) par `execute_sql`, avec le texte du fichier de `begin` à `commit`. Version inscrite `20261205090452`.
- **Contrôle d'après** : empreintes par famille d'objets (fonctions et leurs droits, colonnes, contraintes, index, policies, droits de table, publication, RLS) identiques en production et sur la base locale où le fichier exact a été posé :

| Famille | Nombre | Empreinte |
| --- | --- | --- |
| colonnes | 28 | `76d04b0e` |
| fonctions | 11 | `edef444b` |
| droits de table | 2 | `0ecc0d53` |
| index | 10 | `5b970243` |
| contraintes | 14 | `73ff10b6` |
| RLS | 2 | `47312d39` |
| policies | 2 | `5abb2edd` |
| publication | 2 | `3d459b9d` |

- **Conseillers de sécurité** : seules les cinq RPC apparaissent, sous `authenticated_security_definer_function_executable`, comme toutes les RPC de l'app. Aucune fonction interne et aucun droit `anon`.
- **Front** : preview `feat/rh-remplacement` READY, puis `main` avancé de `c009c9d8` à `6960e9b2` en avance rapide. Aucun fichier `api/`, `vite.config.js`, `vercel.json` ni `components/` dans le diff.
- **Production** : déploiement `dpl_4MW3ZAjJXYRpzKWwLFsRxWBihKPf` READY. La chaîne `remplacement_candidats` est trouvée dans 2 des 378 fichiers JS du précache de jouanet.com ; elle était absente des 377 fichiers d'avant. Retour arrière du front : Instant Rollback vers `dpl_8Lh4u5MGXArozD2kBSbNWqy7dXC8` (D12).
- **Reste** : Jérémy coche « Remplacer un absent » pour Démo dans Paramètres. Tant que la case n'est pas cochée, la fonction reste invisible partout.
