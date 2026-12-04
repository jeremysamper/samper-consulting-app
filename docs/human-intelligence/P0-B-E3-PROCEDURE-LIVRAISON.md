# P0-B-E3 : procédure de livraison en production du Planning (P0-B-24-PRE, 04.12.2026)

Procédure écrite, rien d'exécuté. Aucune étape ne part sans le feu vert écrit de Jérémy, hors service, et chaque lecture distante (relevé, contrôle de droits) attend le même accord. Ordre confirmé par le Product Architect : `P0-B-E3-REVUE-CHATGPT-2026-12-04.md`, Partie 3, section 7. Le manifeste porte la même étape dans le bloc `livraison` de chaque migration (`devenv/supabase/manifeste-reference.json`, légende `notionsLivraison`).

Cinq notions, à ne pas confondre :
- **Dépendance technique** : la migration échoue ou refuse sans elle (champ `dependances`). Trois gardes d'ordre la vérifient en SQL : a2 refuse sans `planning_supprimer`, B-02A refuse sans moteur, `planning_supprimer` et a2, la garde de chevauchement refuse tant que le droit DELETE est ouvert.
- **Ordre de reconstruction locale** : la séquence de la base locale (ordre du manifeste et des noms). Il respecte les dépendances, il ne dit rien de la production.
- **Étape de production** : l'ordre ci-dessous.
- **Prérequis fonctionnel** : ce qu'aucune garde SQL ne prouve (front en ligne sur les appareils, relevé, décision).
- **Retour arrière** : fichier, ordre de retrait, conditions.

## Étapes

| Étape | Contenu | Garde SQL | Prérequis fonctionnel |
| --- | --- | --- | --- |
| 0 | Intégration de la chaîne HI sur la référence main actualisée, protections des previews Vercel, parité, sauvegarde, batterie complète | aucune | accord écrit de Jérémy pour la récupération distante, le rebasage et chaque action Vercel |
| 1 | `20261204_planning_operations_atomiques` (moteur) | aucune | étape 0 ; migration additive, aucun front ne l'appelle encore |
| 2 | `20261204_planning_supprimer`, puis `20261204_compatibilite_clients` (registre) | aucune | étape 1 ; **registre obligatoire avant le front V2** (remarque 2) |
| 3 | Front V2 en ligne | aucune | étapes 1 et 2 ; nouveau build diffusé (voir « Front en ligne ») |
| 4 | `20261204b_planning_fermeture_suppression` (a2) | refuse sans `planning_supprimer` | front V2 en ligne |
| 5 | `20261203_horaires_affectation_garde` (B-02A) | refuse sans moteur, `planning_supprimer` et a2 effectifs | front V2 en ligne ; proposition front de P0-B-02 acceptée et en ligne |
| 6 | `20261204c_planning_garde_chevauchement` | refuse tant que authenticated garde DELETE sur shifts | READ COMMITTED vérifié ; nouveau relevé agrégé des chevauchements |
| 7 | Contrôles après activation, surveillance | aucune | voir « Contrôles » |

Le registre peut aussi partir à l'étape 1 : il est additif et indépendant. Il ne part jamais après le front V2.

## Droits effectifs, relevés à chaque étape

Relever avant et après chaque étape, en lecture seule. Les droits effectifs, jamais les seules instructions REVOKE : `has_table_privilege` et `has_function_privilege` lisent les droits propres, ceux de PUBLIC et ceux des rôles hérités.

```sql
-- Suppression directe des horaires (a2) : f attendu après l'étape 4.
select has_table_privilege('authenticated', 'public.shifts', 'DELETE') as delete_authenticated,
       has_table_privilege('anon', 'public.shifts', 'DELETE') as delete_anon;

-- Fonctions du Planning : SECURITY DEFINER, exécutables par authenticated, pas par anon.
select f, to_regprocedure(f) is not null as presente,
       (select prosecdef from pg_proc where oid = to_regprocedure(f)) as definer,
       has_function_privilege('authenticated', to_regprocedure(f), 'EXECUTE') as authenticated,
       has_function_privilege('anon', to_regprocedure(f), 'EXECUTE') as anon
  from unnest(array['public.planning_appliquer(uuid, text, text, jsonb, jsonb)',
                    'public.planning_annuler(uuid)',
                    'public.planning_supprimer(text, jsonb)',
                    'public.compatibilite_lire()']) f;

-- Déclencheurs posés sur shifts (B-02A, garde de chevauchement).
select tgname, tgenabled from pg_trigger
 where tgrelid = 'public.shifts'::regclass and not tgisinternal order by tgname;

-- Policies de shifts, inchangées par tout le chantier.
select polname, polcmd, pg_get_expr(polqual, polrelid) from pg_policy
 where polrelid = 'public.shifts'::regclass order by polname;
```

Valeurs attendues : après l'étape 1, `planning_appliquer` et `planning_annuler` présentes, definer vrai, authenticated vrai, anon faux ; après l'étape 2, idem pour `planning_supprimer` et `compatibilite_lire` ; après l'étape 4, `delete_authenticated` faux ; après l'étape 5, `trg_shifts_verif_affectation` actif ; après l'étape 6, les deux `trg_shifts_verif_chevauchement_*` actifs. Toute autre valeur arrête la procédure.

## Isolation READ COMMITTED : prérequis formel de la garde de chevauchement

La garde prend ses verrous consultatifs puis relit shifts dans une nouvelle instruction. Sous READ COMMITTED, cette lecture voit l'horaire validé par la transaction qui tenait le verrou. Sous REPEATABLE READ, elle garde l'image du début de la transaction et ne le voit pas.

Essai local ciblé du 04.12.2026 (base locale, personne du semis, deux transactions, la première tient son ajout 3 s, la seconde ajoute un horaire qui la recoupe ; script hors dépôt, horaires d'essai retirés) :

| Isolation des deux transactions | Résultat |
| --- | --- |
| READ COMMITTED | la seconde attend environ 2 s puis est refusée en 23P01 HORAIRE_CHEVAUCHEMENT ; un horaire posé |
| REPEATABLE READ | la seconde attend environ 2 s puis **passe** ; **deux horaires qui se recoupent** |
| SERIALIZABLE | la seconde attend environ 2 s puis est refusée en 40001 (sérialisation) ; un horaire posé |

Qualification : REPEATABLE READ est incompatible avec la garde, SERIALIZABLE la remplace par un refus de sérialisation sans perte. Aucun chemin incompatible n'est démontré dans l'application : en local, l'isolation par défaut est READ COMMITTED, aucun rôle ni aucune base ne la change (`pg_db_role_setting`), aucune fonction ne porte de réglage d'isolation (`proconfig`), aucune Edge Function ni route `api/` n'ouvre de connexion directe à Postgres, et le code ne règle l'isolation nulle part. Aucun correctif n'est donc proposé maintenant. Option à arbitrer si un tel chemin apparaît : la garde refuse d'elle-même sous REPEATABLE READ (fermée par défaut).

Relevé à faire avant l'étape 6, en production et en lecture seule, avec l'accord écrit de Jérémy :

```sql
show default_transaction_isolation;
select coalesce(r.rolname, '(tous)') as role, coalesce(d.datname, '(toutes)') as base, s.setconfig
  from pg_db_role_setting s
  left join pg_roles r on r.oid = s.setrole
  left join pg_database d on d.oid = s.setdatabase
 where array_to_string(s.setconfig, ',') ~* 'isolation';
select n.nspname || '.' || p.proname, p.proconfig
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where array_to_string(p.proconfig, ',') ~* 'isolation';
select jobname, command from cron.job where command ~* 'isolation|shifts';
```

Attendu : `read committed`, aucune ligne aux trois requêtes suivantes. Ne jamais lire `setconfig` en entier dans un rapport : il peut contenir des secrets ; seule la ligne qui cite l'isolation est relevée. PostgREST ouvre ses transactions au niveau par défaut de la base, sauf réglage de fonction (aucun relevé en local).

## Front en ligne (prérequis opérationnel)

Aucune garde SQL ne prouve que le front V2 est en ligne sur les appareils. Avant les étapes 4 à 6 :
- le déploiement de production Vercel pointe le commit du front V2 ;
- le bundle servi contient une chaîne de code propre à ce commit (preuve par la chaîne, jamais par le SHA) ;
- le service worker garde `registerType: 'prompt'` : un appareil ouvert reste sur son ancien bundle jusqu'à son accord ou la fermeture de toutes ses fenêtres (I-7). a2 protège ces appareils côté serveur : Remplacer et la suppression y sont refusés, le refus s'affiche, rien n'est effacé.

## Retour arrière

Règle : un retour arrière ne réintroduit jamais en silence le chemin destructeur. Après a2, revenir à un ancien bundle par Instant Rollback rend la suppression et Remplacer indisponibles sur ce bundle : c'est voulu, préférable à une perte de planning. Le retour sûr est un front V2 antérieur, jamais un ancien bundle accompagné des anciens droits.

| État en production | Retour du front (Instant Rollback) | Retour de base permis, dans cet ordre |
| --- | --- | --- |
| Après l'étape 1 | libre | moteur (le journal reste) |
| Après l'étape 2 | libre | registre, `planning_supprimer`, moteur |
| Après l'étape 3 | vers un front d'avant V2 : libre (aucune fermeture posée) | front d'abord, puis comme à l'étape 2 |
| Après l'étape 4 (a2) | vers un front V2 antérieur ; un front d'avant V2 perd la suppression et Remplacer, sans perte | a2 seulement sur décision écrite de Jérémy, hors service, en sachant qu'il rouvre le chemin de V0 |
| Après l'étape 5 (B-02A) | idem | B-02A d'abord ; a2 ensuite seulement si nécessaire, jamais B-02A posée |
| Après l'étape 6 (garde) | idem | garde, puis B-02A, puis a2 ; jamais a2 avant les deux autres |

Interdits :
- rendre DELETE à authenticated (retour d'a2) tant que B-02A ou la garde sont posées : un V0 qui efface puis recrée verrait la recréation refusée et perdrait la semaine (P0-B-E3, section 10) ;
- retirer `planning_supprimer` tant qu'a2 est posée : le planning n'aurait plus aucun chemin pour supprimer ;
- retirer le registre pendant qu'une capacité demande un niveau 2 ou 3.

Le retour d'a2 n'a pas de garde SQL : l'ordre ci-dessus est une consigne. Option à arbitrer : une garde dans `20261204b_planning_fermeture_suppression.rollback.sql` qui refuse tant que B-02A ou la garde de chevauchement sont posées.

## Contrôles après activation (étape 7)

- Droits effectifs relevés (section ci-dessus), comparés aux valeurs attendues.
- Relevé agrégé des chevauchements et des horaires hors règle, en nombres seulement, sans donnée personnelle.
- Journal `planning_operations` : nombre d'opérations et de refus par code, sans contenu.
- Premier service suivi par Jérémy : un refus visible (23P01, 40P01 ou 42501) se lit sur l'écran, rien ne se perd.
