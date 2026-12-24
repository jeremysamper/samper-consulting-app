import { libelleDuGroupe, motMenu, nomEvenement, typeMenu } from './typesGroupe.js';

// « Mariage n°4 », « Baptême, menu n°3 », « Anniversaire, menu Groupe n°3 » : le nom
// d'un groupe, chaque mot dans son nœud pour la traduction.
export default function NomGroupe({ g }) {
  if (!g.menuNumero || (!g.occasion && typeMenu(g) === g.typeGroupe)) return <span>{libelleDuGroupe(g)}</span>;
  return <><span>{nomEvenement(g)}</span>, <span>{motMenu(g)}</span></>;
}
