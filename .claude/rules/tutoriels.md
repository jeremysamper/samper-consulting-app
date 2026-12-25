---
paths:
  - "src/components/tutoriel/**"
  - "src/modules/tutoriels/**"
  - "public/tutoriels/**"
---

# Tutoriels des modules

Demande de Jérémy du 25.12.2026 : un tutoriel et une vidéo par module, réunis dans le module « Tutoriels ». Le tutoriel se joue sur le vrai écran : la page s'assombrit, la chose expliquée reste éclairée, une explication se pose à côté.

## Où l'ouvrir
- Le module « Tutoriels », pour tous les rôles : chacun y voit les modules de son menu, avec leur vidéo et « Essayer pas à pas » (`shell.lancerTutoriel`).
- Le bouton « Tutoriel » de la barre du haut, ou « Tutoriel de cet écran » dans le menu « … » au téléphone. Un module qui cache la barre du téléphone ajoute l'entrée à son propre menu (`useShell()?.ouvrirTutoriel`, modèle : `Recettes.jsx`). La caisse au téléphone prend tout l'écran : elle passe par le module « Tutoriels ».
- Une bande le propose à la première visite, une fois par personne et par module (`tutoriels_vus` dans `user_settings`). Montrée, elle est vue. Jamais au KDS ni à la caisse (`SANS_INVITATION`).

## Ajouter un tutoriel
1. Les étapes dans le fichier de leur espace (`cuisine.js`, `administratif.js`, `salle.js`, `chambres.js`), réunis par `registre.js`.
2. L'identifiant de la page dans `pagesTutoriel.js`, seule liste chargée au démarrage.
3. Chaque titre et chaque texte dans les cinq glossaires.
4. La vidéo et son image dans `public/tutoriels/`, sa durée et ses phrases dans `videos.js` (généré).
`registre.test.mjs` contrôle les quatre, que chaque cible existe encore dans le code, et que chaque langue ferme ses guillemets.

## Une étape
- `{ cible, titre, texte }`, avec `fermer` et `dedans` quand elle ouvre un écran. Cinq à dix étapes par module, dans l'ordre du travail.
- La cible est une classe ou un attribut stable du module, sinon un repère `data-tuto` posé pour elle. Jamais un `aria-label` : il est traduit. Plusieurs cibles : la préférée d'abord, le repli ensuite (téléphone).
- Au téléphone, une rangée d'onglets se range dans un menu (`.segmented-tabs-replie`) : ses étapes sautent, « Autres écrans » les remplace.
- Le titre est le nom affiché, unique dans son module : la vidéo retrouve sa phrase par lui.
- Le texte va droit au but (correction de Jérémy du 25.12.2026) : le vrai bouton entre guillemets, tel qu'il est écrit à l'écran, puis un vrai exemple. « Cliquez sur « Terminé ». Votre liste est prête. » « Écrivez la quantité, par exemple 2 kg. » Deux phrases au plus.
- Avant d'écrire, lire `Documents/Samper Consulting/Formulation.md`, et chercher dans `glossary.js` un texte déjà validé, à reprendre mot pour mot.
- Une cible absente fait sauter son étape. Aucune phrase ne dit « si vous avez le droit ».

## Ce qui ne change pas
- Le tutoriel n'écrit rien. Un `dedans` ne vise qu'un bouton qui ouvre un écran ou une fenêtre, jamais un bouton qui crée, valide ou envoie.
- En sortant, il referme ce qu'il a ouvert, et rien d'autre. Le retour de l'appareil et Échap le ferment d'un geste.
- `toucher` attend qu'une fenêtre ait fini de sortir : son retour d'historique, arrivé pendant l'étape suivante, passerait pour celui de l'appareil et fermerait le tutoriel.
- L'explication se replace quand sa taille change : sa traduction arrive après son affichage.

## Les vidéos
- Filmées sur les vrais écrans de `/demo.html`, jamais inventées : elles montrent les gestes des étapes, sans son ni texte dans l'image. La phrase se lit sous la vidéo, elle suit donc la langue choisie.
- Un écran qui change de façon visible fait refilmer sa vidéo. L'outil est hors git, dans `__harness__/video-tutoriels/` (son LISEZMOI dit l'ordre des commandes).
- Le service worker ne les garde pas d'avance : elles se lisent avec du réseau.

## Contrôle à l'écran
Jouer chaque tutoriel jusqu'au bout avec `essais.sh` du même dossier : tablette, téléphone, 320 px en allemand, rôle le plus large et le plus étroit. À relever : aucune écriture hors `tutoriels_vus`, aucune étape présente mais sautée, l'écran identique avant et après, aucune fenêtre restée ouverte.
