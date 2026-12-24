import React from 'react';
import { Btn, ChoixFiltre, Etat } from '../../components/ui/index.jsx';
import { Fenetre } from '../../components/ui/Fenetres.jsx';
import { notify } from '../../components/toast/index.js';
import { applyProductToIngredient as applyProduct, resolvePrixProduit } from '../../services/prixResolution.js';
import { detailHomonyme, propositionsUtiles, tokenize } from '../../services/recipeProductMatching.js';
import { ajouterAllergenes } from '../../utils/allergenes.js';
import { messageErreur } from '../../utils/messageErreur.js';
import { detectPerteDePrix, MOT_PRIX_NUL } from '../consultant-tools/bulkLinkLogic.js';
import { prixAffiche } from '../catalogue/prixAffiche.js';
import '../catalogue/catalogue.css';

const N = ({ children, ...reste }) => <span data-no-translate="" {...reste}>{children}</span>;

const SANS_PROPOSITION = {
  pret: 'Nous n’avons pas trouvé de produit similaire dans votre catalogue.',
  chargement: 'Chargement…',
  erreur: "Nous n’avons pas pu récupérer le catalogue.",
};

// Relier ce produit ferait-il tomber à zéro le prix saisi sur la ligne ?
const perdLePrix = (ing, produit) => detectPerteDePrix({ occurrences: [ing] }, produit);

// Lève le drapeau sans lier de produit.
function ignoreMatch(ing) {
  const next = { ...ing };
  delete next.needsReview;
  delete next.matchSuggestions;
  return next;
}

// Produits à confirmer : les ingrédients rapprochés du catalogue avec un doute
// (needsReview). Un toucher sur le bon produit l'écrit dans la recette.
// Props : recettes, catalogue, legacySB, onClose, onResolved, avecIA (« Proposer
// un produit », qui appelle l'IA : réservé au consultant, faux par défaut),
// catalogueEtat ('pret', 'chargement' ou 'erreur') : sans catalogue lu, aucune
// proposition ne peut s'afficher, et « Aucun produit » effacerait celles gardées
// en base.
export default function AmbiguousMatchReview({ recettes, catalogue, catalogueEtat = 'pret', legacySB, onClose, onResolved, avecIA = false }) {
  const [filterRecette, setFilterRecette] = React.useState('all');
  const [busy, setBusy] = React.useState(false);
  const [aiBusy, setAiBusy] = React.useState(false);
  const [parIA, setParIA] = React.useState({}); // clé de ligne -> produit proposé par l'IA
  const cleLigne = (it) => `${it.recetteId}:${it.ing.id}`;

  const catalogueById = React.useMemo(() => {
    const m = new Map();
    (catalogue || []).forEach(p => m.set(p.id, p));
    return m;
  }, [catalogue]);

  // Produits proches d'une ligne : cherchés une fois tant que la ligne et le
  // catalogue ne changent pas.
  const prochesDe = React.useMemo(() => {
    const faits = new WeakMap();
    return (ing) => {
      if (!faits.has(ing)) faits.set(ing, propositionsUtiles(ing.nom, catalogue, ing.matchSuggestions, ing.unite));
      return faits.get(ing);
    };
  }, [catalogue]);

  // Lignes à valider, dérivées des recettes.
  const items = [];
  (recettes || []).forEach(r => {
    (r.ingredients || []).forEach(ing => {
      if (ing && ing.needsReview) items.push({ recetteId: r.id, recetteNom: r.nom, ing });
    });
  });
  const recetteOptions = Array.from(new Set(items.map(it => it.recetteId)))
    .map(id => ({ id, label: (recettes.find(r => r.id === id) || {}).nom || id, brut: true }));
  // Une recette filtrée dont tout est confirmé rend la liste entière.
  const filtre = recetteOptions.some(o => o.id === filterRecette) ? filterRecette : 'all';
  const filtered = (filtre === 'all' ? items : items.filter(it => it.recetteId === filtre))
    .map(it => ({ ...it, propositions: prochesDe(it.ing) }));

  // Applique un lot de résolutions, groupées par recette (une écriture par
  // recette). La fiche est relue juste avant : celle de l'écran peut dater d'un
  // geste précédent, dont elle effacerait le lien et les allergènes.
  const resolveMany = async (resolutions) => {
    if (!legacySB || !resolutions.length) return;
    setBusy(true);
    const byRecette = new Map();
    resolutions.forEach(res => {
      if (!byRecette.has(res.recetteId)) byRecette.set(res.recetteId, []);
      byRecette.get(res.recetteId).push(res);
    });
    let ok = 0;
    let echecs = 0;
    for (const [recetteId, list] of byRecette) {
      const faites = [];
      const calculer = (fiche) => {
        const ingredients = fiche.ingredients.map(ing => {
          const res = ing?.needsReview && list.find(x => x.ingId === ing.id);
          if (!res) return ing;
          faites.push(res);
          return res.product ? applyProduct(ing, res.product) : ignoreMatch(ing);
        });
        if (!faites.length) return null;
        // Les allergènes des produits liés s'ajoutent à ceux de la fiche.
        return { ingredients, allergenesIds: ajouterAllergenes(fiche.allergenesIds, ...faites.map(x => x.product?.allergenes)) };
      };
      try {
        await legacySB.db.majRecetteLignes(recetteId, calculer);
        ok += faites.length;
      } catch (err) {
        console.error('[AmbiguousMatchReview]', err);
        echecs += 1;
      }
    }
    if (ok > 1) notify(`${ok} produits confirmés.`, 'success');
    if (echecs) notify("Nous n’avons pas pu enregistrer certains choix. Réessayez dans un instant.", 'error');
    // Les fiches relues avant de rendre la main : la ligne traitée, ici ou sur un
    // autre appareil, quitte la liste.
    if (onResolved) await onResolved();
    setBusy(false);
  };

  const resolveOne = (it, product) => resolveMany([{ recetteId: it.recetteId, ingId: it.ing.id, product }]);

  // L'IA propose un produit du catalogue, une personne le lie. Elle ne lit que
  // les 200 premiers : les noms proches d'abord.
  const suggererIA = async (it) => {
    setAiBusy(true);
    try {
      const { matchProductSemantic } = await import('../../services/aiService.js');
      const mots = new Set(tokenize(it.ing.nom));
      const proches = [
        ...it.propositions.map(s => s.product),
        ...(catalogue || []).filter(p => tokenize(p.nom).some(t => mots.has(t))),
      ];
      const res = await matchProductSemantic(it.ing.nom, [...new Set([...proches, ...(catalogue || [])])]);
      const product = res.produitId ? catalogueById.get(res.produitId) : null;
      if (product) {
        setParIA(prev => ({ ...prev, [cleLigne(it)]: product }));
        notify('Un produit est proposé. Touchez-le pour le relier.', 'info');
      } else {
        notify(`Nous n’avons trouvé aucun produit correspondant à « ${it.ing.nom} » dans votre catalogue.`, 'info');
      }
    } catch (err) {
      notify(`Nous n’avons pas pu vous faire de suggestion. ${messageErreur(err, 'import des recettes')}`, 'error');
    } finally {
      setAiBusy(false);
    }
  };

  // Les lignes affichées dont la première proposition est sûre à 85 % ou plus,
  // sauf quand le produit effacerait le prix de la ligne.
  const sures = filtered.map(it => {
    const top = it.propositions[0];
    return top && top.confidence >= 85 && !perdLePrix(it.ing, top.product) && { recetteId: it.recetteId, ingId: it.ing.id, product: top.product };
  }).filter(Boolean);

  return (
    <Fenetre
      id="produits-a-confirmer"
      titre="Produits à confirmer"
      sousTitre="Choisissez le produit du catalogue pour chaque ingrédient."
      onClose={onClose}
      largeur={760}
      pied={(
        <>
          {sures.length > 1 && (
            <Btn style={{ marginRight: 'auto' }} disabled={busy} onClick={() => resolveMany(sures)}>
              <span>Accepter les <N>{sures.length}</N> plus sûrs</span>
            </Btn>
          )}
          <Btn variant="primary" onClick={onClose}>Terminé</Btn>
        </>
      )}
    >
      {recetteOptions.length > 1 && (
        <ChoixFiltre
          libelle="Recette" valeur={filtre} defaut="all" onChange={setFilterRecette} style={{ alignSelf: 'flex-start' }}
          options={[{ id: 'all', label: 'Toutes les recettes' }, ...recetteOptions]}
        />
      )}
      {filtered.length === 0 && <p className="phrase">Tous les produits sont confirmés.</p>}
      {filtered.length > 0 && (
        <div className="fenetre-bandes">
          <div className="bandes">
            {filtered.map((it) => {
              // Le produit proposé par l'IA passe en tête : une personne le touche.
              const produits = [...new Set([parIA[cleLigne(it)], ...it.propositions.map(s => s.product)].filter(Boolean))];
              return (
                <div key={cleLigne(it)} className="scan-ligne">
                  <div className="scan-corps">
                    <strong className="rangee-titre">{it.ing.nom ? <N>{it.ing.nom}</N> : 'Sans nom'}</strong>
                    <span className="rangee-detail">{it.recetteNom}</span>
                    <div className="scan-choix">
                      <span className="rangee-detail">{produits.length > 1 ? 'Produits proches' : produits.length ? 'Produit proche' : SANS_PROPOSITION[catalogueEtat]}</span>
                      {produits.length > 0 && (
                        <span className="mots">
                          {produits.map((p) => {
                            const prix = prixAffiche(resolvePrixProduit(p), p.uniteRef);
                            const detail = detailHomonyme(p, produits);
                            return (
                              <button key={p.id} type="button" disabled={busy} onClick={() => resolveOne(it, p)} title={prix || undefined}>
                                <N>{p.nom}</N>
                                {detail && <N style={{ color: 'var(--text2)', fontWeight: 'var(--g1)' }}>{detail}</N>}
                                {perdLePrix(it.ing, p) && <span style={{ color: 'var(--warning-text)', fontWeight: 'var(--g1)' }}>sans prix</span>}
                              </button>
                            );
                          })}
                        </span>
                      )}
                      <span className="scan-geste">
                        {avecIA && <Btn disabled={busy || aiBusy} onClick={() => suggererIA(it)}>Proposer un produit</Btn>}
                        <Btn disabled={busy || catalogueEtat !== 'pret'} onClick={() => resolveOne(it, null)}>Aucun produit</Btn>
                      </span>
                    </div>
                    {produits.some(p => perdLePrix(it.ing, p)) && <Etat ton="warning">{MOT_PRIX_NUL}</Etat>}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </Fenetre>
  );
}
