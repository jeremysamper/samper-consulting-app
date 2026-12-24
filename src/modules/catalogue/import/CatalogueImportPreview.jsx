import React from 'react';
import { CATEGORIES_PRODUITS } from '../categoriesCatalogue.js';
import { prixAffiche } from '../prixAffiche.js';
import SegmentedTabs from '../../../components/ui/SegmentedTabs.jsx';
import { Etat } from '../../../components/ui/index.jsx';

// ═══════════════════════════════════════════════════════════════
// Les produits lus dans un fichier, avant leur entrée au catalogue.
//
// Une ligne par produit ; chaque valeur se corrige en la touchant. Chaque
// produit porte `_selected`, `issues` (anomalies relevées à la lecture et
// contrôles locaux), `confidence`, et pour un produit déjà au catalogue
// `_existing` et `_dupAction` (le mettre à jour, en créer un autre, l'ignorer).
// Un produit bien lu ne porte aucun mot de plus.
// ═══════════════════════════════════════════════════════════════

const UNITES = ['g', 'ml', 'pcs'];
const CONFIANCE_BASSE = 60;
const N = ({ children }) => <span data-no-translate="">{children}</span>;

const lectureIncertaine = (p) => (p.confidence || 0) < CONFIANCE_BASSE;
const aVerifier = (p) => (p.issues || []).length > 0 || lectureIncertaine(p);
// « déjà au catalogue » se dit par le produit retrouvé, pas une seconde fois.
const anomalies = (p) => (p.issues || []).filter((i) => !(p._existing && /catalogue|doublon/i.test(i)));

export default function CatalogueImportPreview({ produits, onChange }) {
  const [vue, setVue] = React.useState('tous');
  const patch = (tempId, champs) => onChange(produits.map((p) => (p._tempId === tempId ? { ...p, ...champs } : p)));

  const vues = {
    tous: produits,
    verifier: produits.filter((p) => aVerifier(p) && !(p._existing && anomalies(p).length === 0 && !lectureIncertaine(p))),
    connus: produits.filter((p) => p._existing),
  };
  const lignes = vues[vue];

  return (
    <section>
      <SegmentedTabs
        titre="Produits lus" active={vue} onChange={setVue}
        tabs={[
          { id: 'tous', label: <>Tous <N>{vues.tous.length}</N></> },
          ...(vues.verifier.length ? [{ id: 'verifier', label: <>À vérifier <N>{vues.verifier.length}</N></> }] : []),
          ...(vues.connus.length ? [{ id: 'connus', label: <>Déjà au catalogue <N>{vues.connus.length}</N></> }] : []),
        ]}
      />
      <div className="fenetre-bandes">
        <div className="imp-tete" aria-hidden="true">
          <span /><span>Produit</span><span>Catégorie</span><span>Conditionnement</span><span>Référence</span><span>Prix en CHF</span><span>Unité</span>
        </div>
        <div className="bandes">
          {lignes.length === 0 && <p>Vous n’avez aucun produit dans cette liste.</p>}
          {lignes.map((p) => {
            const nom = p.nom || 'Produit sans nom';
            const prix = prixAffiche(p.prixUnitaire, p.uniteRef);
            const dejaLa = p._existing && prixAffiche(p._existing.prixUnitaire, p._existing.uniteRef);
            return (
              <div key={p._tempId} className="imp-ligne" data-ecarte={!p._selected || p._dupAction === 'skip' ? '' : undefined}>
                <input type="checkbox" className="cat-case" checked={!!p._selected} onChange={() => patch(p._tempId, { _selected: !p._selected })} aria-label={nom} />
                <input className="imp-nom" value={p.nom || ''} onChange={(e) => patch(p._tempId, { nom: e.target.value })} placeholder="Nom du produit" aria-label="Produit" />
                <select value={p.categorie || 'Autres'} onChange={(e) => patch(p._tempId, { categorie: e.target.value })} aria-label="Catégorie">
                  {CATEGORIES_PRODUITS.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
                <input value={p.conditionnement || ''} onChange={(e) => patch(p._tempId, { conditionnement: e.target.value })} placeholder="Conditionnement" aria-label="Conditionnement" />
                <input value={p.referenceFourn || ''} onChange={(e) => patch(p._tempId, { referenceFourn: e.target.value })} placeholder="Référence" aria-label="Référence" />
                <input type="number" step="0.0001" value={p.prixUnitaire ?? 0} onChange={(e) => patch(p._tempId, { prixUnitaire: parseFloat(e.target.value) || 0 })} aria-label="Prix en CHF" />
                <select value={p.uniteRef || 'g'} onChange={(e) => patch(p._tempId, { uniteRef: e.target.value })} aria-label="Unité">
                  {UNITES.map((u) => <option key={u} value={u}>{u}</option>)}
                </select>
                <div className="imp-etat">
                  {prix && p.uniteRef !== 'pcs' && <span><span>soit</span> <N>{prix}</N></span>}
                  {anomalies(p).map((i) => <Etat key={i} ton="warning">{i}</Etat>)}
                  {lectureIncertaine(p) && <Etat ton="danger">lecture incertaine</Etat>}
                  {p._existing && (
                    <>
                      <span><span>Au catalogue :</span> <N>{p._existing.nom}{dejaLa ? `, ${dejaLa}` : ''}</N></span>
                      <select className="cat-choix" value={p._dupAction || 'update'} onChange={(e) => patch(p._tempId, { _dupAction: e.target.value })} aria-label="Action pour ce produit">
                        <option value="update">Le mettre à jour</option>
                        <option value="create">En créer un autre</option>
                        <option value="skip">Ne pas l’importer</option>
                      </select>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
