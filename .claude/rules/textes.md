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
- Seules questions permises : une fenêtre de confirmation, qui commence par son verbe (« Supprimer la fiche ? »), et les questions posées au client (`groupes/demande/questions.js`, pages publiques).
- `npm.cmd run lint:titres` le contrôle : titres, libellés courts (`label`, `libelle`, `sous`, `etat`, `nom`, texte d'un `Btn`) et tables `TITRES`. Une exception s'écrit en commentaire : `titre-libre : la raison`.

## Une explication tient en une phrase courte
- Une idée, des mots courants, le présent, au vous. Deux phrases au plus.
- Elle dit un effet que l'écran ne montre pas. Une phrase qui décrit l'écran se retire.
- Un vide dit ce qui manque, et le geste s'il y en a un : « Aucune table. Dessinez la salle dans Réservations. »
- Un écran cité porte le nom affiché, mot pour mot.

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
