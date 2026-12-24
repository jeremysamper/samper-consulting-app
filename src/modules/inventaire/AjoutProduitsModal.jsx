import React from 'react';
import { ChevronDown } from 'lucide-react';
import { makeSearchMatcher } from '../../utils/searchText.js';
import { cleProduit } from './inventaireLignes.js';
import ChoixZone from './ChoixZone.jsx';
import { Btn } from '../../components/ui/index.jsx';
import { Fenetre, st as stF } from '../../components/ui/Fenetres.jsx';
import SegmentedTabs from '../../components/ui/SegmentedTabs.jsx';
import { nomMaison } from './produitsMaison.js';
import './inventaire.css';

const N = ({ children }) => <span data-no-translate="">{children}</span>;

// Ajout de produits à l'inventaire, en masse, depuis le catalogue.
//
// Avant : un produit = une modale, six champs, un clic « Ajouter ». Monter un
// inventaire de 140 produits prenait une matinée. Ici on coche une catégorie
// entière ou quelques produits, et unité, catégorie et prix viennent du
// catalogue. Les produits déjà présents restent visibles mais grisés : on voit
// ce qui est déjà compté au lieu de se demander s'il manque.
//
// Les produits ajoutés d'un coup sont en général rangés au même endroit (on
// coche la chambre froide, puis l'économat) : une zone commune est proposée.
//
// Second onglet : les fiches du module Cartes & Recettes, ajoutées comme
// produits maison (prix = coût matière de la fiche, affiché avant l'ajout).
// Elles sont rangées par carte (Buffet PDJ, Beverage…) : « Tout cocher » sur
// une carte ajoute toutes ses recettes d'un coup. Une fiche présente sur deux
// cartes apparaît sous chacune, et n'est ajoutée qu'une fois.
//
// Props : catalogue, lignesExistantes, onAjouter(produits, nomsLibres, zone),
//         recettes, cartesParFiche (Map recetteId → [{ id, nom, rang }]),
//         infoFiche(recette) → texte, onAjouterFiches(recettes, zone), onClose

const HORS_CARTE = 'Fiches hors carte';

export default function AjoutProduitsModal({ catalogue, lignesExistantes, onAjouter, recettes, cartesParFiche, infoFiche, onAjouterFiches, onClose }) {
  const [source, setSource] = React.useState('catalogue');
  const [recherche, setRecherche] = React.useState('');
  const [coches, setCoches] = React.useState(() => new Set());
  const [ouvertes, setOuvertes] = React.useState(() => new Set());
  const [busy, setBusy] = React.useState(false);
  const [zone, setZone] = React.useState('');

  const dejaPresents = React.useMemo(
    () => new Set((lignesExistantes || []).map(l => cleProduit(l.produit))),
    [lignesExistantes],
  );
  const fichesPresentes = React.useMemo(
    () => new Set((lignesExistantes || []).map(l => l.recetteId).filter(Boolean)),
    [lignesExistantes],
  );

  const avecFiches = (recettes || []).length > 0 && typeof onAjouterFiches === 'function';
  const produitsCatalogue = React.useMemo(
    () => (catalogue || []).filter(p => p && p.nom && p.actif !== false),
    [catalogue],
  );
  // Les fiches passent par la même liste que le catalogue : nom d'inventaire,
  // catégorie de la fiche, coût matière en information.
  const elementsFiches = React.useMemo(() => (source === 'fiches' ? (recettes || []).flatMap(r => {
    const base = { nom: nomMaison(r), info: infoFiche ? infoFiche(r) : '', recette: r };
    const cartes = cartesParFiche?.get(r.id) || [];
    if (!cartes.length) return [{ ...base, id: 'fiche:' + r.id, categorie: HORS_CARTE, rang: Infinity }];
    return cartes.map(c => ({ ...base, id: `fiche:${c.id}:${r.id}`, categorie: c.nom, rang: c.rang }));
  }) : []), [source, recettes, cartesParFiche, infoFiche]);
  const actifs = source === 'fiches' ? elementsFiches : produitsCatalogue;

  const changerSource = (id) => {
    setSource(id);
    setCoches(new Set());
    setOuvertes(new Set());
  };

  const match = makeSearchMatcher(recherche);
  const visibles = actifs.filter(p => match(p.nom, p.categorie, p.fournisseurNom));

  const parCategorie = React.useMemo(() => {
    const m = new Map();
    visibles.forEach(p => {
      const c = p.categorie || 'Autres';
      if (!m.has(c)) m.set(c, []);
      m.get(c).push(p);
    });
    // Fiches : dans l'ordre des cartes, hors carte à la fin. Catalogue : alphabétique.
    const rang = (produits) => produits[0]?.rang ?? 0;
    return Array.from(m.entries()).sort((a, b) => (source === 'fiches' ? rang(a[1]) - rang(b[1]) : 0)
      || a[0].localeCompare(b[0], 'fr'));
  }, [visibles, source]);

  const selectionnable = (p) => !dejaPresents.has(cleProduit(p.nom)) && !(p.recette && fichesPresentes.has(p.recette.id));

  const basculer = (id) => setCoches(prev => {
    const suite = new Set(prev);
    if (suite.has(id)) suite.delete(id); else suite.add(id);
    return suite;
  });

  const basculerCategorie = (produits) => {
    const ids = produits.filter(selectionnable).map(p => p.id);
    const toutCoche = ids.length > 0 && ids.every(id => coches.has(id));
    setCoches(prev => {
      const suite = new Set(prev);
      ids.forEach(id => (toutCoche ? suite.delete(id) : suite.add(id)));
      return suite;
    });
  };

  const basculerOuverture = (cat) => setOuvertes(prev => {
    const suite = new Set(prev);
    if (suite.has(cat)) suite.delete(cat); else suite.add(cat);
    return suite;
  });

  // Nom tapé qui n'existe nulle part : on propose de l'ajouter hors catalogue.
  const nomLibre = source === 'catalogue' ? recherche.trim() : '';
  const nomLibreConnu = !nomLibre
    || dejaPresents.has(cleProduit(nomLibre))
    || actifs.some(p => cleProduit(p.nom) === cleProduit(nomLibre));

  const valider = async (libres = []) => {
    const choisis = actifs.filter(p => coches.has(p.id));
    if (!choisis.length && !libres.length) return;
    setBusy(true);
    try {
      if (source === 'fiches') {
        const parId = new Map(choisis.map(x => [x.recette.id, x.recette]));
        await onAjouterFiches(Array.from(parId.values()), zone);
      }
      else await onAjouter(choisis, libres, zone);
    } finally { setBusy(false); }
  };

  const nbCoches = source === 'fiches'
    ? new Set(actifs.filter(p => coches.has(p.id)).map(p => p.recette.id)).size
    : coches.size;
  // Pendant une recherche, on déplie tout : le résultat doit se voir sans clic.
  const estOuverte = (cat) => match.active || ouvertes.has(cat) || parCategorie.length === 1;

  // Fenetre : portail, rôle de dialogue, Échap, « × » nommé, geste retour. La
  // liste défile seule (hauteur bornée) pour garder le pied et son bouton
  // « Ajouter » visibles sans faire défiler toute la fenêtre.
  return (
    <Fenetre
      id="inventaire-ajout-produits"
      titre="Ajouter des produits"
      sousTitre={source === 'fiches'
        ? 'Cochez les préparations à compter. Leur prix vient de la fiche.'
        : 'Cochez une catégorie ou des produits. Unité et prix viennent du catalogue.'}
      onClose={onClose}
      largeur={640}
      pied={(
        <>
          <label className="ajout-zone">
            <span style={stF.label}>Ranger dans</span>
            <ChoixZone value={zone} onChange={setZone} lignes={lignesExistantes} style={{ ...stF.champ, width: 'auto', minWidth: 180 }} ariaLabel="Zone des produits ajoutés" videLabel="D'après le nom" />
          </label>
          <span style={{ flex: '1 1 0' }} />
          <Btn onClick={onClose} disabled={busy}>Annuler</Btn>
          <Btn variant="primary" onClick={() => valider()} disabled={!nbCoches || busy}>
            {busy ? 'Ajout…' : nbCoches ? <span><span>Ajouter</span> <N>{nbCoches}</N> <span>{nbCoches > 1 ? 'produits' : 'produit'}</span></span> : 'Ajouter'}
          </Btn>
        </>
      )}
    >
        {avecFiches && (
          <div>
            <SegmentedTabs
              size="sm"
              active={source}
              onChange={changerSource}
              tabs={[
                { id: 'catalogue', label: 'Catalogue' },
                { id: 'fiches', label: `Fiches recettes (${recettes.length})` },
              ]}
            />
          </div>
        )}
        <div>
          <input
            type="search"
            autoFocus
            value={recherche}
            onChange={e => setRecherche(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter' && !nomLibreConnu && nbCoches === 0) { e.preventDefault(); valider([nomLibre]); }
            }}
            placeholder={source === 'fiches' ? 'Rechercher une fiche recette' : 'Rechercher un produit du catalogue'}
            aria-label="Rechercher"
            style={stF.champ}
          />
          {!nomLibreConnu && (
            <Btn onClick={() => valider([nomLibre])} disabled={busy} style={{ marginLeft: -8 }}>
              <span><span>Ajouter hors catalogue :</span> <N>{nomLibre}</N></span>
            </Btn>
          )}
        </div>

        <div className="ajout-liste">
          {actifs.length === 0 && source === 'catalogue' && (
            <p className="phrase">
              Catalogue vide. Tapez un nom ci-dessus ou déposez vos factures avec « Facture reçue ».
            </p>
          )}
          {source === 'fiches' && (
            <p className="phrase">
              Chaque fiche devient un produit maison, au kilo ou à la portion.
            </p>
          )}
          {actifs.length > 0 && parCategorie.length === 0 && (
            <p className="phrase">Nous n’avons pas trouvé de produit correspondant à votre recherche.</p>
          )}
          {parCategorie.map(([cat, produits]) => {
            const dispo = produits.filter(selectionnable);
            const nbCat = dispo.filter(p => coches.has(p.id)).length;
            const toutCoche = dispo.length > 0 && nbCat === dispo.length;
            return (
              <div key={cat}>
                <div className="ach-periode">
                  <button type="button" className="ach-periode-tete" onClick={() => basculerOuverture(cat)} aria-expanded={estOuverte(cat)}>
                    <span className="ajout-cat">
                      <span className="rangee-titre">{cat}</span>{' '}
                      <span className="rangee-detail">
                        {nbCat > 0 && <><N>{nbCat}</N> <span>{nbCat > 1 ? 'cochés' : 'coché'}</span>, </>}
                        {dispo.length ? <><N>{dispo.length}</N> <span>à ajouter</span></> : <span>déjà dans la liste</span>}
                      </span>
                    </span>
                    <ChevronDown size={18} strokeWidth={2} aria-hidden="true" className="ach-chevron" />
                  </button>
                  {dispo.length > 0 && <Btn onClick={() => basculerCategorie(produits)}>{toutCoche ? 'Tout décocher' : 'Tout cocher'}</Btn>}
                </div>
                {estOuverte(cat) && produits.map(p => {
                  const present = !selectionnable(p);
                  const coche = coches.has(p.id);
                  return (
                    <label key={p.id} className="ajout-produit" data-present={present ? '' : undefined}>
                      <span className="ach-case">
                        <input type="checkbox" checked={present || coche} disabled={present} onChange={() => basculer(p.id)} />
                      </span>
                      <span className="rangee-corps">
                        <span data-no-translate>{p.nom}</span>
                        <span className="rangee-detail">
                          {present ? 'déjà dans l\'inventaire' : (p.info || [p.uniteRef, p.fournisseurNom].filter(Boolean).join(', '))}
                        </span>
                      </span>
                    </label>
                  );
                })}
              </div>
            );
          })}
        </div>
    </Fenetre>
  );
}
