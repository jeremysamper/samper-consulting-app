---
paths:
  - "src/components/tutoriel/**"
---

# Tutoriels des modules

Demande de Jérémy du 25.12.2026 : un tutoriel par module, dans l'ordre cuisine, administratif, salle, chambres. Il se joue sur le vrai écran : la page s'assombrit, la chose expliquée reste éclairée, une explication se pose à côté.

## Où l'ouvrir
- Le bouton « Tutoriel » de la barre du haut, ou le menu « … » au téléphone. Un module qui cache la barre du téléphone ajoute l'entrée à son propre menu (`useShell()?.ouvrirTutoriel`, modèle : `Recettes.jsx`).
- Une bande le propose à la première visite, une fois par personne et par module (`tutoriels_vus` dans `user_settings`). Montrée, elle est vue. Jamais au KDS ni à la caisse (`SANS_INVITATION`).

## Ajouter un tutoriel
1. Les étapes dans un fichier par espace (modèle : `cuisine.js`), puis dans `registre.js`.
2. L'identifiant de la page dans `pagesTutoriel.js`, seule liste chargée au démarrage.
3. Chaque titre et chaque texte dans les cinq glossaires.
`registre.test.mjs` contrôle les trois, et que chaque cible existe encore dans le code.

## Une étape
- `{ cible, titre, texte }`, avec `fermer` et `dedans` quand elle ouvre un écran. Cinq à dix étapes par module, dans l'ordre du travail.
- La cible est une classe ou un attribut stable du module, sinon un repère `data-tuto` posé pour elle. Plusieurs cibles : la préférée d'abord, le repli ensuite (téléphone).
- Le titre est le nom affiché. Le texte tient en deux phrases : le geste, puis l'effet que l'écran ne montre pas.
- Avant d'écrire, lire `Documents/Samper Consulting/Formulation.md`. Un verbe au « vous » dit le geste, « nous » dit ce que fait l'application : « Changez le nombre de portions. Nous recalculons toutes les quantités. » Les choses ne font rien d'elles-mêmes (« Toutes les quantités suivent »), et aucune phrase ne perd son verbe.
- Un texte déjà validé dans l'app se reprend mot pour mot : chercher dans `glossary.js` avant d'en écrire un neuf.
- Une cible absente fait sauter son étape. Aucune phrase ne dit « si vous avez le droit ».

## Ce qui ne change pas
- Le tutoriel n'écrit rien. Un `dedans` ne vise qu'un bouton qui ouvre un écran ou une fenêtre, jamais un bouton qui crée, valide ou envoie.
- En sortant, il referme ce qu'il a ouvert, et rien d'autre. Le retour de l'appareil et Échap le ferment d'un geste.
- L'explication se replace quand sa taille change : sa traduction arrive après son affichage.

## Contrôle à l'écran
Jouer chaque tutoriel jusqu'au bout dans `/demo.html`, avec le rôle le plus large et le plus étroit, à la tablette, au téléphone et à 320 px en allemand. À relever : aucune écriture hors `tutoriels_vus`, l'écran identique avant et après, aucune fenêtre restée ouverte.
