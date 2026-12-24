import React from 'react';
import { X } from 'lucide-react';
import { Btn, Etat } from '../../../components/ui/index.jsx';
import { CATEGORIES_REC, UNITES_REC } from '../../consultant-tools/ConsultantTools.constants.js';
import ChoixAllergenes from '../../../components/fiches/ChoixAllergenes.jsx';
import { labelAllergene, sortAllergenes } from '../../../utils/allergenes.js';
import '../fenetres.css';

// Une recette est importable si elle a un nom et au moins un ingrédient.
export const isRecipeValid = (r) => Boolean(r && String(r.nom || '').trim()) && (r.ingredients || []).length > 0;

const N = ({ children }) => <span data-no-translate="">{children}</span>;

// Les fiches lues dans les fichiers, à relire avant l'import : une bande par
// fiche, son nom, sa rubrique et ses portions modifiables sur place, le reste au
// dépli. Un champ ne montre son contour qu'au toucher.
// Props : recipes, onChange(recipes), unrecognizedUnits
export default function ImportPreview({ recipes, onChange, unrecognizedUnits = [] }) {
  const [expanded, setExpanded] = React.useState(() => new Set());

  const toggleExpand = (id) => {
    const next = new Set(expanded);
    if (next.has(id)) next.delete(id); else next.add(id);
    setExpanded(next);
  };

  const patchRecipe = (idx, patch) => {
    onChange(recipes.map((r, i) => (i === idx ? { ...r, ...patch } : r)));
  };
  const patchIngredient = (rIdx, iIdx, patch) => {
    const recipe = recipes[rIdx];
    const ingredients = recipe.ingredients.map((ing, j) => {
      if (j !== iIdx) return ing;
      const next = { ...ing, ...patch };
      // Une édition manuelle lève le drapeau d'alerte.
      next._import = { ...(ing._import || {}), warning: false };
      return next;
    });
    patchRecipe(rIdx, { ingredients });
  };
  const removeIngredient = (rIdx, iIdx) => {
    patchRecipe(rIdx, { ingredients: recipes[rIdx].ingredients.filter((_, j) => j !== iIdx) });
  };
  const patchEtape = (rIdx, eIdx, value) => {
    patchRecipe(rIdx, { etapes: recipes[rIdx].etapes.map((e, j) => (j === eIdx ? value : e)) });
  };

  return (
    <div className="fenetre-bandes">
      {unrecognizedUnits.length > 0 && (
        <p className="phrase" data-ton="warning" style={{ paddingTop: 0 }}>
          <span>Unités que l’application ne connaît pas :</span> <N>{unrecognizedUnits.join(', ')}</N>. <span>Corrigez les lignes signalées avant l’import.</span>
        </p>
      )}
      <div className="bandes">
        {recipes.map((r, rIdx) => {
          const id = r._tempId;
          const open = expanded.has(id);
          const selected = r._selected !== false;
          const valid = isRecipeValid(r);
          const nbIng = (r.ingredients || []).length;
          const nbEtapes = (r.etapes || []).length;
          const flagged = (r.ingredients || []).filter(i => i._import && i._import.warning).length;
          // Alertes du parseur non couvertes par le compteur d'ingrédients
          // ci-dessus (allergènes non normalisés notamment) : elles étaient
          // collectées mais jamais affichées.
          const alertes = (r._warnings || []).filter(w => !/ingr[ée]dient/i.test(w));
          return (
            <div key={id} className="lue" data-ecartee={selected ? undefined : ''}>
              <div className="lue-tete">
                <input type="checkbox" checked={selected} onChange={e => patchRecipe(rIdx, { _selected: e.target.checked })} aria-label="Importer cette fiche" style={{ width: 20, height: 20, margin: 0, accentColor: 'var(--accent)' }} />
                <input className="lue-champ lue-nom" value={r.nom} onChange={e => patchRecipe(rIdx, { nom: e.target.value })} placeholder="Nom de la recette" aria-label="Nom de la recette" />
                <select className="lue-champ" value={r.categorie || 'Plats'} onChange={e => patchRecipe(rIdx, { categorie: e.target.value })} aria-label="Rubrique">
                  {CATEGORIES_REC.map(c => <option key={c} value={c}>{c}</option>)}
                </select>
                <label className="lue-portions">
                  <input className="lue-champ" type="number" min="1" inputMode="numeric" value={r.portions || 1} onChange={e => patchRecipe(rIdx, { portions: Number(e.target.value) || 1 })} />
                  <span>{(r.portions || 1) > 1 ? 'portions' : 'portion'}</span>
                </label>
              </div>
              <div className="lue-etat">
                <span>
                  <N>{nbIng}</N> <span>{nbIng > 1 ? 'ingrédients' : 'ingrédient'}</span>, <N>{nbEtapes}</N> <span>{nbEtapes > 1 ? 'étapes' : 'étape'}</span>
                </span>
                <span>
                  {(r.allergenesIds || []).length
                    ? sortAllergenes(r.allergenesIds).map(labelAllergene).map((a, i) => <React.Fragment key={a}>{i > 0 && ', '}<span>{a}</span></React.Fragment>)
                    : 'Aucun allergène noté'}
                </span>
                {!valid && <Etat ton="danger">{nbIng === 0 ? 'Nous n’avons pu lire aucun ingrédient.' : 'Nom absent'}</Etat>}
                {valid && flagged > 0 && <Etat ton="warning"><span><N>{flagged}</N> <span>{flagged > 1 ? 'lignes à vérifier' : 'ligne à vérifier'}</span></span></Etat>}
                {alertes.map((w, i) => <Etat key={i} ton="warning">{w}</Etat>)}
                <Btn onClick={() => toggleExpand(id)} aria-expanded={open}>{open ? 'Replier' : 'Relire'}</Btn>
              </div>

              {open && (
                <div className="lue-detail">
                  <h4>Allergènes</h4>
                  <ChoixAllergenes
                    choisis={r.allergenesIds}
                    onBasculer={(a) => patchRecipe(rIdx, { allergenesIds: (r.allergenesIds || []).includes(a) ? r.allergenesIds.filter(x => x !== a) : [...(r.allergenesIds || []), a] })}
                  />
                  <h4>Ingrédients</h4>
                  {nbIng === 0 && <p className="phrase" data-ton="danger">Ajoutez au moins un ingrédient à la fiche pour l’importer.</p>}
                  {(r.ingredients || []).map((ing, iIdx) => (
                    <div key={ing.id} className="lue-ing">
                      <input className="lue-champ" value={ing.nom} onChange={e => patchIngredient(rIdx, iIdx, { nom: e.target.value })} placeholder="Ingrédient" aria-label="Ingrédient" />
                      <input className="lue-champ" type="number" min="0" step="0.01" inputMode="decimal" value={ing.quantite} onChange={e => patchIngredient(rIdx, iIdx, { quantite: Number(e.target.value) })} aria-label="Quantité" />
                      <select className="lue-champ" value={ing.unite} onChange={e => patchIngredient(rIdx, iIdx, { unite: e.target.value })} aria-label="Unité">
                        {UNITES_REC.map(u => <option key={u} value={u}>{u}</option>)}
                        {!UNITES_REC.includes(ing.unite) && <option value={ing.unite}>{ing.unite}</option>}
                      </select>
                      <button type="button" className="picto" onClick={() => removeIngredient(rIdx, iIdx)} aria-label="Retirer l’ingrédient">
                        <X size={18} strokeWidth={1.75} aria-hidden="true" />
                      </button>
                      {ing._import?.warning && (
                        <Etat ton="warning">{ing._import.originalText ? <span><span>À vérifier, écrit dans le fichier :</span> <N>{ing._import.originalText}</N></span> : 'À vérifier'}</Etat>
                      )}
                    </div>
                  ))}

                  <h4>Étapes</h4>
                  {nbEtapes === 0 && <p className="phrase">Nous n’avons pu lire aucune étape.</p>}
                  {(r.etapes || []).map((etape, eIdx) => (
                    <div key={eIdx} className="lue-etape">
                      <span data-no-translate="">{eIdx + 1}</span>
                      <textarea className="lue-champ" value={etape} onChange={e => patchEtape(rIdx, eIdx, e.target.value)} rows={2} aria-label="Étape" />
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
