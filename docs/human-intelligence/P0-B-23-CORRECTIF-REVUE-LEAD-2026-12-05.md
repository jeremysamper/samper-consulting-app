# P0-B-23 correctif, QALD-2 et plan pour L-D-1 : revue du Lead (05.12.2026)

Livraison relue : `P0-B-23-CORRECTIF-2026-12-05.md`, commits `8bf53737`, `9771714f`, `fd3f5c60`, `9be533ff`, `3ed5b131`, `861e3306` et `a2a5e069` sur `hi-b1qa`.

## 1. Verdict

Le lot est accepté, avec une condition à remplir avant toute production de `20261205e` (section 3, L-E-1). QA-L est clos. La suite est l'étape 0 de QA-P, qui attend une décision de Jérémy (section 5).

## 2. Ce que j'ai vérifié moi-même

- **Bilan de la batterie** (`devenv/.batterie/2026-12-05_14-58-24/bilan.json`) : code 0, aucun échec, aucun verrou mortel, 28 commandes. Quatre notes : les trois changements de liste annoncés (`dureesLiens.test.mjs`, `documents-fichiers-correctif.test.mjs`, `planning-fermeture-suppression.test.mjs` à 3 tests), puis la référence réenregistrée. Fichiers attendus : 170, 32, 17, 3, 18.
- **Périmètre** : aucun fichier d'`api/`, de `supabase/functions/`, de `components/`, ni `vite.config.js` ou `vercel.json`. Dans `src/`, seules les durées des liens changent (`dureesLiens.js`, son test, deux appels du pont).
- **État rendu** : verrou libre ; `base-g1g2.mjs verifier g1g2-apres-m5` donne 9 relevés conformes.
- **QALD-2** : le retour arrière de M13 compte les déclencheurs de la garde et de B-02A, éteints compris, et refuse en 55000 en nommant ce qui reste et les retours à jouer, dans l'ordre. Conforme à D-QA-9.
- **Garde de droits de `20261205e`** : elle compare les corps (`prosrc`), les attributs SECURITY DEFINER et `search_path`, et les droits. Elle ne contrôle pas la volatilité (section 3, L-E-1).

## 3. Décisions de la section 12

| N° | Décision |
| --- | --- |
| L-E-1 | Accepté : tout déplacement vers un chemin sans objet est refusé, à la place de l'opération serveur, tant qu'aucun écran ne déplace de fichier. Condition : ce refus repose sur `documents_stockage_ecriture` en STABLE. Un `create or replace` futur qui oublierait le mot STABLE la rendrait VOLATILE, sa requête verrait la ligne déjà renommée, et le refus tomberait sans erreur. Avant toute production de `20261205e`, la garde `DOCUMENTS_CORRECTIF_DROITS` exige `provolatile = 's'`, et un test de schéma de la batterie l'affirme. L'opération serveur n'est pas commandée ; si un écran en a un jour besoin, elle suit la conception de la section 4 de la livraison, refus des destinations achats compris. |
| L-E-2 | Accepté : `20261205e` après l'étape 2 de P0-B-24 (`20261205c`), étape fixée à l'intégration. QALC-2 (priorité 1) part donc avec la séquence de la chaîne. |
| L-E-3 | Accepté : 60 s pour un téléchargement, 3600 s pour un aperçu. Un lien de 60 s se suit tout de suite, et son échéance se juge sur le serveur, pas sur l'horloge de l'appareil. PV-31 (iPad réel) ajoute un téléchargement depuis Documents et depuis les pièces d'un achat. |
| L-E-4 | Accepté, usages de mesure compris : ils mesurent un état avec B-02A en place, que la garde refuse justement de produire par le retour. |
| L-E-5 | QALE-1 : P3, en B2. QALE-2 : P3, à l'intégration, qui ajoute une garde d'ordre au retour de `20261205c`, sur le modèle de celle du correctif. |
| L-E-6 | Accepté : plan corrigé pour L-D-1 (`3ed5b131`). |

## 4. Points réservés à Jérémy, avec ma recommandation

- **DJ-E-1, lien de 7 jours d'`envoi-documents`.** Je recommande de le garder : le destinataire d'un courriel l'ouvre souvent plus tard, et le lien ne vise qu'un fichier. On le revoit avec le lot Brevo.
- **DJ-E-2, `20261205e` en production.** Il part dans la séquence de production de la chaîne (QA-P, étape 2), pas seul. Aucun feu vert n'est à donner maintenant.

## 5. Suite

1. **P0-B1, tout de suite, sur `hi-b1qa`** : la condition de L-E-1 (garde de volatilité dans `20261205e` et test de schéma). Une batterie en deux passages suffit, `--enregistrer` si la liste change.
2. **QA-P, étape 0 (intégration).** Elle demande la lecture d'`origin` (DJ-24-7, « à la fin de QA-L ») : une mise à jour des références distantes, sans fusion ni push, sur l'accord écrit de Jérémy. Ensuite, branche `hi-integration` sur `origin/main` actualisé, rapprochement du manifeste (RH-R1 en reconstitution, et les quatre migrations du lot P1 s'il est en production d'ici là), deux batteries vertes, build de production contrôlé.

Fin de la revue du correctif de P0-B-23.

## 6. Suite de L-E-1 : revue de la livraison `P0-B-23-L-E-1-2026-12-05.md`

Commits relus : `d28096f9`, `2c86eaad`, `87c0a735` et `56870c73`. Bilan `devenv/.batterie/2026-12-05_15-42-29/bilan.json` : code 0, aucun échec, aucun verrou mortel, 28 commandes ; une seule note de liste (`documents-fichiers-correctif.test.mjs` à 10 tests), puis la référence réenregistrée. Verrou libre, `verifier g1g2-apres-m5` : 9 relevés conformes. La migration ne change que la ligne `provolatile` de la garde et des commentaires ; les empreintes des corps ne bougent pas.

Ma condition reposait sur une prémisse fausse. Postgres évalue le WITH CHECK de la RLS d'un UPDATE avant d'écrire la nouvelle version de la ligne : aucune lecture n'y voit le nouveau nom, que la fonction soit STABLE ou VOLATILE. La mesure du test 10 le montre (refus en STABLE comme en VOLATILE, permis avec les corps de l'étape 2). P0-B1 a eu raison de mesurer au lieu d'écrire le témoin que je demandais.

| N° | Décision |
| --- | --- |
| L-F-1 | La ligne de volatilité reste. Elle ne protège pas le refus ; elle fige la forme livrée, sans coût, et un changement de volatilité devient un geste délibéré. |
| L-F-2 | Accepté : le témoin tel que mesuré. Le refus des déplacements est protégé par l'empreinte du corps, par QA-B3 lignes 4 et 5, et par le test 10. |
| L-F-3 | Accepté : l'explication corrigée dans la migration, le manifeste, la section 4 de la livraison du correctif et l'observation 0556. |

L-E-1 est soldé. L'étape 0 de QA-P s'ouvre : Jérémy a donné DJ-24-7 le 05.12.2026, et j'ai lu `origin` (références distantes seulement) : `origin/main` est inchangé, `6960e9b2`, le front en ligne.
