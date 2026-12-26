---
paths:
  - "src/**/*.jsx"
  - "src/**/*.js"
---

# Les textes de l'app

Décision de Jérémy (23.12.2026) : les petits titres parlés (« C'est combien ? », « Ce qu'il faut dire ») font « typique IA » et partent de toute l'app. Les explications restent claires et courtes.

## Un titre est le nom de la chose
- Un nom ou un groupe nominal : « Menus et prix », « Client de la table », « Source des chiffres », « Équipe du jour ». Un geste se nomme par son verbe : « Compter le stock », « Pointer l'arrivée ».
- Pas d'article en tête d'un titre ni d'un libellé court : « Arrivées du jour », pas « Les arrivées du jour ».
- Jamais une question, jamais « Ce que », « Ce qui », « Qui », « Où », « Comment », « D'où », « À quoi », jamais « Je » ni « J' ». Pas de « votre » quand il n'apprend rien.
- Seules questions permises : une fenêtre de confirmation (« Voulez-vous supprimer cette charge ? », ou le verbe seul quand la question est longue), et les questions posées au client (`groupes/demande/questions.js`, pages publiques).
- `npm.cmd run lint:titres` le contrôle : titres, libellés courts (`label`, `libelle`, `sous`, `etat`, `nom`, texte d'un `Btn`) et tables `TITRES`. Une exception s'écrit en commentaire : `titre-libre : la raison`.

## Une explication tient en une phrase courte
Modèle : les textes corrigés du 24.12.2026 (388ecad3), à reprendre mot pour mot là où ils existent.
- Une idée, des mots courants, au vous, avec un verbe : « Retrouvez », « Choisissez », « Vous pouvez ». Deux phrases au plus, onze mots en moyenne, sans point-virgule.
- Elle dit un effet que l'écran ne montre pas. Une phrase qui décrit l'écran se retire.
- Un vide est une phrase complète, et le geste s'il y en a un : « Vous n'avez aucun article. », « Aucun fournisseur pour le moment. Vous pouvez ajouter vos fournisseurs dans le Catalogue. »
- Une erreur dit ce qui n'a pas marché, puis le geste : « Nous n'avons pas pu récupérer les groupes. Vérifiez votre connexion. » Jamais « impossible », « introuvable », « invalide ».
- Une attente et une réussite sont des phrases : « Nous chargeons les documents… », « L'adresse a été enregistrée. »
- Le texte d'une confirmation demande, puis dit la suite : « Voulez-vous supprimer ce modèle ? Les listes déjà préparées ne changent pas. »
- « Établissement » et non « maison », « Jouanet » ou « l'application » et non « l'app », « service » et non « shift ».
- Un écran cité porte le nom affiché, mot pour mot.

## Relire avant de livrer
Règle de Jérémy du 26.12.2026, « pour toujours ». Un lot était parti avec « Il manque raison sociale. » et « Adresse : non renseigné » alors que la règle était écrite.
- Avant d'écrire : lire `Formulation.md`, puis chercher le texte déjà validé (glossaire, `docs/textes-corriges-2026-12-24/`). Il se reprend mot pour mot.
- `npm.cmd run lint:textes` lit les textes ajoutés depuis `origin/main`. Il refuse les mots bannis, l'article oublié après « Il manque », le point-virgule, l'apostrophe droite et la phrase de plus de 25 mots. Une exception s'écrit en commentaire : `texte-libre : la raison`.
- Il affiche ensuite chaque texte neuf. Les relire un par un : l'article, l'accord, le nom derrière chaque pronom, le verbe, et si la phrase est vraie. Le contrôle ne voit pas ces fautes.
- Un message de la base ou d'une fonction Edge n'est pas lu par ce contrôle : le relire à la main.

## Écrire pour être traduit
Le moteur (`src/i18n/domTranslator.js`) traduit chaque texte entier, sans le voir en contexte.
- Un nombre, un nom, une date ont leur propre nœud `data-no-translate`. Une phrase assemblée avec eux part à l'IA à chaque valeur, sauf si le glossaire porte son modèle (`glossaire.md`, « Clés à place »).
- Un pluriel est un mot entier (`n > 1 ? 'couverts' : 'couvert'`), jamais un « s » ajouté dans le JSX, jamais « fiche(s) » : `lint:titres` refuse les deux.
- Un mot traduit est souvent plus long (« Angekommen », « Administração »). Des cases côte à côte ne descendent pas sous leur mot (`minmax(min-content, 1fr)`), et un écran neuf se regarde à 320 px en allemand ou en portugais.
- Une abréviation garde son point (« auj. ») : le moteur le retire quand la langue dit le mot en entier (« heute »).
- Le moteur n'envoie jamais un texte de moins de trois lettres, ni un texte qui contient un numéro de téléphone ou un e-mail. « à », « au », « du », « et », « ou », « ni » seuls dans leur nœud se traduisent par le glossaire, et « à » entre deux heures dit une plage. « le » passe par `<PetitMot mot="le" />` (`src/components/ui/PetitMot.jsx`).
- Une date écrite en lettres passe par `src/i18n/enClair.js` (`dateEnClair`, `periodeEnClair`, `moisEnClair`) avec `useLangueAffichee()`, sous `data-no-translate` : l'ordre et les mots changent d'une langue à l'autre.
- En texte JSX, une apostrophe s'écrit telle quelle ou `&apos;`. `\'` affiche sa barre oblique, et aucun contrôle ne le voit.
- Tout texte neuf entre dans les cinq glossaires ; rien ne signale un texte absent, seule la parité des clés est contrôlée. Un mot à plusieurs sens : voir `glossaire.md`.
