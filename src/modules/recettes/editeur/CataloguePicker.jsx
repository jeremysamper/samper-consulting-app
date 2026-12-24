import React from 'react';
import { Btn, ChoixFiltre, Rangee } from '../../../components/ui/index.jsx';
import ChampRecherche from '../../../components/ui/ChampRecherche.jsx';
import { Fenetre } from '../../../components/ui/Fenetres.jsx';
import { getBrowserWindow } from '../../../legacy/legacyApi.js';
import { normalizeSearch } from '../../../utils/searchText.js';
import { LigneACocher } from '../ListeACocher.jsx';

// ─────────────────────────────────────────────────────────────────────────────
// Choix dans le catalogue produits, pour l'éditeur de fiches : un produit pour
// une ligne (mode « ligne »), ou plusieurs lignes d'un coup (mode « multi »).
// Sans les prix : ils se lisent et se tiennent dans le Chiffrage.
//   onDelier : la ligne est déjà reliée ; le geste retire ce lien.
//   propositions : les produits de nom voisin, en tête tant que la recherche est
//   le nom de la ligne (« Courgete » ne trouve rien par la recherche seule).
// ─────────────────────────────────────────────────────────────────────────────

const N = ({ children }) => <span data-no-translate="">{children}</span>;

// Rubrique et fournisseur d'un produit, chacun dans son nœud.
const detailDe = (p) => (p.categorie || p.fournisseurNom ? (
  <>
    {p.categorie && <span>{p.categorie}</span>}
    {p.categorie && p.fournisseurNom && ', '}
    {p.fournisseurNom && <N>{p.fournisseurNom}</N>}
  </>
) : null);

export default function CataloguePicker({ catalogue = [], mode = 'ligne', rechercheInitiale = '', propositions = [], onChoisir, onAjouter, onDelier = null, onClose }) {
  const multi = mode === 'multi';
  const [recherche, setRecherche] = React.useState(rechercheInitiale);
  const [categorie, setCategorie] = React.useState('Tous');
  const [choisis, setChoisis] = React.useState(() => new Set());
  // Au doigt, le clavier cacherait la liste : le champ ne prend pas la main.
  const [auDoigt] = React.useState(() => Boolean(getBrowserWindow()?.matchMedia?.('(pointer: coarse)').matches));

  const categories = [...new Set(catalogue.map((p) => p.categorie).filter(Boolean))];
  const q = normalizeSearch(recherche);
  const deLaCategorie = (p) => categorie === 'Tous' || p.categorie === categorie;
  const enTete = recherche === rechercheInitiale ? propositions.filter(deLaCategorie) : [];
  const visibles = [...enTete, ...catalogue
    .filter((p) => deLaCategorie(p) && (q === '' || normalizeSearch(p.nom).includes(q)) && !enTete.includes(p))
    .sort((a, b) => String(a.nom || '').localeCompare(String(b.nom || '')))];

  const basculer = (id) => setChoisis((avant) => {
    const suite = new Set(avant);
    if (suite.has(id)) suite.delete(id); else suite.add(id);
    return suite;
  });

  return (
    <Fenetre
      id="fiche-catalogue"
      titre={multi ? 'Ajouter depuis le catalogue' : 'Choisir un produit'}
      onClose={onClose}
      largeur={600}
      pied={(
        <>
          {!multi && onDelier && <Btn onClick={onDelier} style={{ marginRight: 'auto' }}>Délier ce produit</Btn>}
          <Btn onClick={onClose}>Annuler</Btn>
          {multi && (
            <Btn
              variant="primary"
              disabled={choisis.size === 0}
              onClick={() => onAjouter([...choisis].map((id) => catalogue.find((p) => p.id === id)).filter(Boolean))}
            >
              {choisis.size > 1 ? <span>Ajouter <N>{choisis.size}</N> produits</span> : 'Ajouter'}
            </Btn>
          )}
        </>
      )}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 18 }}>
        <ChampRecherche
          autoFocus={!auDoigt}
          value={recherche}
          onChange={setRecherche}
          placeholder="Nom d’un produit"
          libelle="Chercher un produit"
          style={{ flex: '1 1 200px', maxWidth: 'none' }}
        />
        {categories.length > 1 && (
          <ChoixFiltre
            libelle="Catégorie"
            court
            valeur={categorie}
            defaut="Tous"
            onChange={setCategorie}
            options={[{ id: 'Tous', label: 'Toutes' }, ...categories.map((c) => ({ id: c, label: c }))]}
          />
        )}
      </div>
      <div className="cocher">
        {visibles.length === 0 && (
          <p className="phrase">{catalogue.length === 0 ? 'Catalogue vide. Ajoutez des produits dans le module Catalogue.' : 'Nous n’avons pas trouvé de produit portant ce nom.'}</p>
        )}
        {visibles.map((p) => (multi ? (
          <LigneACocher key={p.id} nom={p.nom} detail={detailDe(p)} droite={p.uniteRef ? <N>{p.uniteRef}</N> : null} coche={choisis.has(p.id)} onBasculer={() => basculer(p.id)} />
        ) : (
          <Rangee key={p.id} titre={p.nom} detail={detailDe(p)} droite={p.uniteRef ? <span style={{ color: 'var(--text2)' }}><N>{p.uniteRef}</N></span> : null} onClick={() => onChoisir(p)} />
        )))}
      </div>
    </Fenetre>
  );
}
