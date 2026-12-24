import React from 'react';
import { coutUnitaireRecette, suggererRecette, estMaison } from './produitsMaison.js';
import { montantLisible } from '../../services/qrFacture.js';
import { Btn, Compte, GroupeListe, Precisions, Rangee } from '../../components/ui/index.jsx';
import { Fenetre, st as stF } from '../../components/ui/Fenetres.jsx';

// Liaison des lignes d'inventaire aux fiches recettes (produits maison) et
// mise à jour de leur prix au coût matière actuel des fiches.
//
// Rien n'est écrit tant qu'on ne clique pas : le chiffrage est affiché, les
// liaisons sûres sont proposées, et chaque action enregistre l'inventaire.
//
// Props : lignes, recettes, refs, canEdit, onLier(liens: [{ ligneId, recette|null }]),
//         onMajPrix(maj: [{ ligneId, prixUnit }]), onClose

// Même écriture des montants que le reste du module (milliers groupés).
const chf = (n) => (n == null ? '-' : (montantLisible(n) || '-'));
const N = ({ children }) => <span data-no-translate="">{children}</span>;

export default function ProduitsMaisonModal({ lignes, recettes, refs, canEdit, onLier, onMajPrix, onClose }) {
  const [busy, setBusy] = React.useState(false);
  const parId = React.useMemo(() => new Map((recettes || []).map(r => [r.id, r])), [recettes]);
  const parNom = React.useMemo(() => new Map((recettes || []).map(r => [r.nom, r])), [recettes]);

  const liees = lignes.filter(estMaison).map(l => {
    const recette = parId.get(l.recetteId);
    const calcul = recette ? coutUnitaireRecette(recette, l.unite, refs) : { prix: null, detail: 'fiche supprimée ou archivée' };
    const actuel = Number(l.prixUnit) || 0;
    const aJour = calcul.prix == null || Math.abs(calcul.prix - actuel) < 0.005;
    return { l, recette, calcul, actuel, aJour };
  });
  const aMettreAJour = liees.filter(x => !x.aJour);

  const nonLiees = React.useMemo(() => lignes.filter(l => !estMaison(l)), [lignes]);
  // Rapprochement nom par nom : coûteux, recalculé seulement quand les lignes
  // ou les fiches changent.
  const suggestions = React.useMemo(() => nonLiees
    .map(l => ({ l, s: suggererRecette(l, recettes) }))
    .filter(x => x.s?.recette), [nonLiees, recettes]);
  const sures = suggestions.filter(x => x.s.sure);

  const agir = async (fn) => {
    setBusy(true);
    try { await fn(); } finally { setBusy(false); }
  };

  // Fenetre : portail, rôle de dialogue, Échap, « × » nommé, geste retour ;
  // le corps défile seul, le pied reste visible.
  return (
    <Fenetre
      id="inventaire-produits-maison"
      titre="Produits maison"
      sousTitre="Préparations liées à leur fiche, avec son coût matière."
      onClose={onClose}
      largeur={760}
      pied={(
        <>
          <span style={{ flex: '1 1 0' }} />
          <Btn variant="primary" onClick={onClose}>Fermer</Btn>
        </>
      )}
    >
        <div className="fenetre-bandes">
          <datalist id="inventaire-fiches">
            {(recettes || []).map(r => <option key={r.id} value={r.nom} />)}
          </datalist>

          {/* ── Liées ── */}
          <GroupeListe
            style={{ paddingTop: 0 }}
            titre={<Compte titre="Liées à une fiche" n={liees.length} />}
            outils={canEdit && aMettreAJour.length > 0 ? (
              <Btn disabled={busy}
                onClick={() => agir(() => onMajPrix(aMettreAJour.map(x => ({ ligneId: x.l.id, prixUnit: +x.calcul.prix.toFixed(4) }))))}>
                <span><span>Mettre à jour</span> <N>{aMettreAJour.length}</N> <span>prix au coût matière actuel</span></span>
              </Btn>
            ) : null}
          >
            {liees.length === 0 && <p>Aucun produit maison. Ajoutez-en avec « Ajouter des produits », ou liez une ligne ci-dessous.</p>}
            {liees.map(({ l, recette, calcul, actuel, aJour }) => (
              <Rangee
                key={l.id} brut titre={l.produit}
                detail={<><span>fiche</span> « <N>{recette?.nom || l.recetteNom || '?'}</N> »{calcul.detail ? <>, <span>{calcul.detail}</span></> : null}</>}
                droite={(
                  <>
                    {aJour
                      ? <N>{chf(actuel)} CHF/{l.unite}</N>
                      : <><N>{chf(actuel)}</N> <span>puis</span> <N><strong style={{ fontWeight: 'var(--g3)' }}>{chf(calcul.prix)}</strong> CHF/{l.unite}</N></>}
                    {calcul.estime && <span className="rangee-detail">estimé</span>}
                  </>
                )}
                geste={canEdit ? <span className="rangee-gestes"><Btn disabled={busy} onClick={() => agir(() => onLier([{ ligneId: l.id, recette: null }]))}>Délier</Btn></span> : null}
              />
            ))}
          </GroupeListe>

          {/* ── Suggestions ── */}
          {canEdit && suggestions.length > 0 && (
            <GroupeListe
              titre={<Compte titre="Fiches reconnues" n={suggestions.length} />}
              outils={sures.length > 0 ? (
                <Btn disabled={busy}
                  onClick={() => agir(() => onLier(sures.map(x => ({ ligneId: x.l.id, recette: x.s.recette }))))}>
                  {sures.length > 1
                    ? <span><span>Lier les</span> <N>{sures.length}</N> <span>fiches reconnues avec certitude</span></span>
                    : 'Lier la fiche reconnue avec certitude'}
                </Btn>
              ) : null}
            >
              {suggestions.map(({ l, s }) => {
                const calcul = coutUnitaireRecette(s.recette, l.unite, refs);
                return (
                  <Rangee
                    key={l.id} brut titre={l.produit}
                    detail={<><span>fiche</span> « <N>{s.recette.nom}</N> »{s.sure ? null : <>, <N>{s.confidence} %</N> <span>à confirmer</span></>}{calcul.detail ? <>, <span>{calcul.detail}</span></> : null}</>}
                    droite={(
                      <>
                        <N>{chf(Number(l.prixUnit) || 0)}</N> <span>puis</span> <N><strong style={{ fontWeight: 'var(--g3)' }}>{chf(calcul.prix)}</strong> CHF/{l.unite}</N>
                        {calcul.estime && <span className="rangee-detail">estimé</span>}
                      </>
                    )}
                    geste={<span className="rangee-gestes"><Btn variant="success" disabled={busy} onClick={() => agir(() => onLier([{ ligneId: l.id, recette: s.recette }]))}>Lier</Btn></span>}
                  />
                );
              })}
            </GroupeListe>
          )}

          {/* ── Liaison manuelle ── */}
          {canEdit && nonLiees.length > 0 && (
            <section className="groupe">
              <h3 className="groupe-titre">Lier une autre ligne</h3>
              <p className="phrase">Choisissez la ligne, puis sa fiche.</p>
              <LiaisonManuelle lignes={nonLiees} parNom={parNom} busy={busy} onLier={(ligneId, recette) => agir(() => onLier([{ ligneId, recette }]))} />
            </section>
          )}

          <Precisions titre="Prix estimés">
            <p>Un ingrédient n&apos;est pas lié au catalogue. Son prix vient du produit de même nom, sinon de la fiche.</p>
          </Precisions>
        </div>
    </Fenetre>
  );
}

function LiaisonManuelle({ lignes, parNom, busy, onLier }) {
  const [ligneId, setLigneId] = React.useState('');
  const [fiche, setFiche] = React.useState('');
  const recette = parNom.get(fiche);
  return (
    <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', marginTop: 8 }}>
      <select value={ligneId} onChange={e => setLigneId(e.target.value)} style={{ ...stF.champ, flex: '1 1 200px', width: 'auto' }} aria-label="Ligne à lier">
        <option value="">Ligne de l'inventaire</option>
        {lignes.map(l => <option key={l.id} value={l.id}>{l.produit}</option>)}
      </select>
      <input list="inventaire-fiches" value={fiche} onChange={e => setFiche(e.target.value)} placeholder="Fiche recette" style={{ ...stF.champ, flex: '1 1 200px', width: 'auto' }} aria-label="Fiche recette" />
      <Btn variant="success" disabled={busy || !ligneId || !recette}
        onClick={() => { onLier(ligneId, recette); setLigneId(''); setFiche(''); }}>
        Lier
      </Btn>
    </div>
  );
}
