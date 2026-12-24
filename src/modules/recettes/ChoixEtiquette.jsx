import React from 'react';
import ChampRecherche from '../../components/ui/ChampRecherche.jsx';
import { platCatRank } from '../../utils/categoriesPlat.js';
import { makeSearchMatcher } from '../../utils/searchText.js';
import './fenetres.css';

// ─────────────────────────────────────────────────────────────────────────────
// Écran « Étiquette » : les préparations de l'établissement, celles qui
// portent aujourd'hui le bouton Étiquette de la bibliothèque (ni cachées ni
// archivées), rangées par rubrique et filtrées par un champ toujours ouvert. Un
// toucher ouvre la fenêtre d'étiquette d'aujourd'hui (EtiquetteRapideModal) ;
// on reste sur la liste pour l'étiquette suivante.
//
// chargement : la lecture des fiches n'a pas abouti (null sinon) ; tant qu'il
// est posé, une liste vide ne s'annonce pas comme un établissement sans fiche.
// ─────────────────────────────────────────────────────────────────────────────

const AUTRES = 'Autres';

export default function ChoixEtiquette({ recettes, chargement, onChoisir }) {
  const [frappe, setFrappe] = React.useState('');
  // Au doigt, le clavier ne se lève pas tout seul : il cacherait la moitié de la
  // liste, et une préparation courante se touche sans l'écrire.
  const [auDoigt] = React.useState(() => window.matchMedia('(pointer: coarse)').matches);
  // Rangées une fois par liste reçue : la frappe ne fait que filtrer.
  const rubriques = React.useMemo(() => {
    const ordre = new Intl.Collator('fr');
    const parRubrique = new Map();
    for (const r of recettes) {
      const c = r.categorie || AUTRES;
      if (!parRubrique.has(c)) parRubrique.set(c, []);
      parRubrique.get(c).push(r);
    }
    return [...parRubrique]
      .map(([nom, liste]) => ({ nom, liste: liste.sort((a, b) => ordre.compare(a.nom || '', b.nom || '')) }))
      .sort((a, b) => (a.nom === AUTRES) - (b.nom === AUTRES) || platCatRank(a.nom) - platCatRank(b.nom) || ordre.compare(a.nom, b.nom));
  }, [recettes]);
  const match = makeSearchMatcher(frappe);
  const visibles = match.active
    ? rubriques.map((r) => ({ ...r, liste: r.liste.filter((x) => match(x.nom)) })).filter((r) => r.liste.length)
    : rubriques;

  return (
    <div className="pile">
      <ChampRecherche value={frappe} onChange={setFrappe} placeholder="Nom de la préparation" libelle="Nom de la préparation" autoFocus={!auDoigt} style={{ display: 'flex', flex: 'none' }} />
      {visibles.map((r) => (
        <section key={r.nom} className="groupe">
          <div className="groupe-tete"><h2 className="groupe-titre">{r.nom}</h2></div>
          <div className="grille etq-index">
            {r.liste.map((x) => <button key={x.id} type="button" onClick={() => onChoisir(x)}>{x.nom}</button>)}
          </div>
        </section>
      ))}
      {visibles.length === 0 && (
        <p className="phrase">
          {chargement || (match.active ? 'Nous n’avons trouvé aucune préparation correspondant à votre recherche.' : 'Vous n’avez pas encore de préparation pour cet établissement.')}
        </p>
      )}
    </div>
  );
}
