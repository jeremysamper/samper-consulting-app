import React from 'react';
import ColonnesFiches, { LigneFiche, hauteurLigne } from '../../components/fiches/ColonnesFiches.jsx';
import { fichesDuPlat, sousRecettesDeLaCarte } from '../../components/fiches/colonnesFiches.js';
import { categorieDuPlat } from '../../utils/categoriesPlat.js';
import MosaiquePlats from './MosaiquePlats.jsx';

// ─── VitrineCarte : la carte du moment ──────────────────────────────────────
// Deux lectures de la même carte (22.12.2026, choisies par Jérémy) :
// - « plats » : la mosaïque (MosaiquePlats), chaque plat en photo ou son nom
//   en grand, ses sous-recettes écrites dessous ;
// - « sous-recettes » : toutes celles de la carte, une fois chacune, en
//   colonnes par catégorie, avec les plats qui s'en servent.
// Un plat sans fiche visible le dit. Aucun montant : la carte du moment est
// une vue de service.
//
// Props :
//   vue             : 'plats' ou 'sous-recettes'
//   plats, categories : plats déjà filtrés, catégories dans l'ordre du service
//   recettesVisibles: recettes ouvrables (ni archivées ni cachées)
//   groupesSous     : sousRecettesDeLaCarte, déjà filtré par catégorie
//   largeur         : largeur réelle de la page
//   canFiches, crayons : droit « fiches » ; crayons montrés sur chaque plat
//   onOuvrirRecette(recette, cle, plat), onModifierPlat(plat)
//   ficheQuitteeId, refQuittee : la ligne quittée à l'ouverture d'une fiche
//                     reçoit la ref, pour la ramener à l'écran au retour.
export const clePlat = (plat) => `plat:${plat.id}`;
const cleSousRecette = (r) => `sous-recette:${r.id}`;
export { sousRecettesDeLaCarte };

// « Velouté », « a, b », « a, b et 4 autres » : chaque nom dans son nœud.
export function NomsDesPlats({ plats, avant = null }) {
  if (!plats.length) return null;
  const montres = plats.slice(0, 2);
  const reste = plats.length - montres.length;
  return (
    <span className="cf-detail">
      {avant}
      {montres.map((p, i) => <React.Fragment key={p.id}>{i > 0 && ', '}<span>{p.nom}</span></React.Fragment>)}
      {reste > 0 && <>{' '}<span>et</span> <span data-no-translate="">{reste}</span> <span>{reste > 1 ? 'autres' : 'autre'}</span></>}
    </span>
  );
}

export default function VitrineCarte({
  vue = 'plats', plats, categories, recettesVisibles, groupesSous, largeur, canFiches, crayons = false,
  onOuvrirRecette, onModifierPlat, ficheQuitteeId, refQuittee,
}) {
  const lignes = React.useMemo(() => {
    const visibles = new Map((recettesVisibles || []).map((r) => [r.id, r]));
    return new Map((plats || []).map((p) => [p.id, fichesDuPlat(p, visibles)]));
  }, [plats, recettesVisibles]);

  if (vue === 'sous-recettes') {
    return (
      <ColonnesFiches
        groupes={groupesSous}
        largeur={largeur}
        compter
        hauteur={({ recette, plats: p }, piste) => hauteurLigne({ nom: recette.nom, detail: p.slice(0, 2).reduce((s, x) => s + String(x.nom || '').length + 2, 0) }, piste)}
      >
        {({ recette, plats: p }) => {
          const cle = cleSousRecette(recette);
          return (
            <LigneFiche
              key={recette.id}
              refLigne={cle === ficheQuitteeId ? refQuittee : undefined}
              nom={recette.nom}
              precisions={<NomsDesPlats plats={p} />}
              onOuvrir={() => onOuvrirRecette(recette, cle)}
            />
          );
        }}
      </ColonnesFiches>
    );
  }

  return (
    <MosaiquePlats
      groupes={categories.map((c) => [c, plats.filter((p) => categorieDuPlat(p) === c)])}
      largeur={largeur}
      lignes={lignes}
      crayons={crayons}
      onOuvrir={(r, plat) => onOuvrirRecette(r, clePlat(plat), plat)}
      onModifier={canFiches ? onModifierPlat : null}
      refDe={(plat) => (clePlat(plat) === ficheQuitteeId ? refQuittee : undefined)}
    />
  );
}
