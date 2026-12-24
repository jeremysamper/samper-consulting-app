import React from 'react';
import { Btn, Compte } from '../../components/ui/index.jsx';
import { st as stF } from '../../components/ui/Fenetres.jsx';
import { notifyLegacy, confirmLegacy } from '../../legacy/legacyApi.js';
import { normalizeName } from '../../services/recipeProductMatching.js';
import { rapprocherLigneDoc, nomDepuisLibelle, ligneInventaireDepuisDoc, appliquerDecision } from './achatsLogic.js';

// ─────────────────────────────────────────────────────────────────────────────
// Lignes lues sur les documents que l'app n'a pas reconnues avec certitude :
// une entrée par libellé, à rattacher à un produit de l'inventaire (suggestion,
// choix dans la liste, création du produit) ou à ignorer (port, consigne).
// Une décision vaut pour toutes les lignes de même libellé, dans tous les
// documents de l'établissement, ce mois-ci et les suivants.
//
// Extrait d'AchatsPanel.jsx (07.10.2026) pour servir aussi après une lecture
// (« Vérifier la lecture »), sur un seul document. Rien n'est rendu quand il
// n'y a rien à rattacher.
//
// Props : documents (ceux dont les lignes sont à examiner), ctx (contexte de
// rapprochement), produits ([{ cle, nom, unite, prixUnit }]), catalogue,
// perimetreActif, canCreer (créer un produit dans l'inventaire), docsRef (tous
// les documents de l'établissement, pour propager une décision),
// enregistrerDoc(doc), onAjouterLignes(lignes).
// ─────────────────────────────────────────────────────────────────────────────

const N = ({ children }) => <span data-no-translate="">{children}</span>;
const chf = (n) => (Number(n) || 0).toLocaleString('fr-CH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default function LignesARattacher({
  documents, ctx, produits, catalogue, perimetreActif, canCreer, docsRef, enregistrerDoc, onAjouterLignes,
}) {
  const [creations, setCreations] = React.useState({}); // cle libellé -> nom en cours
  const [busy, setBusy] = React.useState(false);

  // Lignes à rattacher, une par libellé : décider une fois vaut pour tous
  // les documents qui portent ce libellé, ce mois-ci et les suivants.
  const aRattacher = React.useMemo(() => {
    const m = new Map();
    (documents || []).forEach(d => {
      (d.lignes || []).forEach(l => {
        const r = rapprocherLigneDoc(l, ctx);
        if (r.mode !== 'aucun' && r.mode !== 'ambigu') return;
        const cle = normalizeName(l.libelle);
        if (!m.has(cle)) m.set(cle, { cle, ligne: l, fournisseur: d.fournisseurNom, suggestions: r.suggestions, montant: 0, occurrences: 0 });
        const e = m.get(cle);
        e.montant += Number(l.montantLigne) || 0;
        e.occurrences += 1;
      });
    });
    return Array.from(m.values()).sort((a, b) => b.montant - a.montant);
  }, [documents, ctx]);

  const nomsProduits = React.useMemo(
    () => (produits || []).map(p => p.nom).sort((a, b) => a.localeCompare(b, 'fr')),
    [produits],
  );

  // Applique une décision à toutes les lignes portant ce libellé, dans tous
  // les documents de l'établissement.
  const decider = async (cleLibelle, patch) => {
    for (const d of appliquerDecision(docsRef.current || [], cleLibelle, patch)) await enregistrerDoc(d);
  };
  const rattacher = (cleLibelle, produitNom) => decider(cleLibelle, { lien: 'manuel', produitNom });
  const ignorer = (cleLibelle) => decider(cleLibelle, { lien: 'ignore', produitNom: null });

  // Crée la ligne d'inventaire depuis la ligne de document, puis rattache.
  const creerDepuisDoc = async (entree, nom) => {
    const nomFinal = String(nom || '').trim();
    if (!nomFinal) return;
    setBusy(true);
    try {
      await onAjouterLignes([ligneInventaireDepuisDoc(entree.ligne, nomFinal, catalogue)]);
      await rattacher(entree.cle, nomFinal);
      setCreations(c => { const s = { ...c }; delete s[entree.cle]; return s; });
    } finally { setBusy(false); }
  };

  const toutCreer = async () => {
    const cibles = aRattacher.filter(e => e.suggestions.length === 0);
    if (!cibles.length) return;
    if (!confirmLegacy(`Ajouter ${cibles.length} produit${cibles.length > 1 ? 's' : ''} lu${cibles.length > 1 ? 's' : ''} sur les documents à l'inventaire « ${perimetreActif} » ?\nNom, unité et prix sont repris des documents ; vous pourrez les compter tout de suite.`)) return;
    setBusy(true);
    try {
      const lignes = cibles.map(e => ligneInventaireDepuisDoc(e.ligne, nomDepuisLibelle(e.ligne.libelle, e.ligne.conditionnement), catalogue));
      await onAjouterLignes(lignes);
      for (let i = 0; i < cibles.length; i += 1) await rattacher(cibles[i].cle, lignes[i].produit);
      notifyLegacy(`${cibles.length} produit${cibles.length > 1 ? 's' : ''} ajouté${cibles.length > 1 ? 's' : ''} à l'inventaire.`, 'success');
    } finally { setBusy(false); }
  };

  if (!aRattacher.length) return null;
  const inconnus = aRattacher.filter(e => e.suggestions.length === 0).length;
  const oublierCreation = (cle) => setCreations(c => { const s = { ...c }; delete s[cle]; return s; });

  return (
    <section className="groupe" data-lignes-a-rattacher="">
      <div className="groupe-tete">
        <h2 className="groupe-titre"><Compte titre="Lignes à rattacher" n={aRattacher.length} /></h2>
        {canCreer && inconnus > 0 && (
          <Btn disabled={busy} onClick={toutCreer}>
            {inconnus > 1
              ? <span><span>Ajouter les</span> <N>{inconnus}</N> <span>produits inconnus à l'inventaire</span></span>
              : 'Ajouter le produit inconnu à l\'inventaire'}
          </Btn>
        )}
      </div>
      <p className="phrase" style={{ paddingBottom: 10 }}>
        Choisissez le produit de chaque ligne. Votre choix est gardé pour les prochains documents.
      </p>
      <datalist id="achats-produits-inventaire">
        {nomsProduits.map(n => <option key={n} value={n} />)}
      </datalist>
      <div className="bandes">
        {aRattacher.map(e => (
          <div key={e.cle} className="ach-rattacher">
            <span className="rangee-corps">
              <span className="rangee-titre" data-no-translate="">{e.ligne.libelle}</span>
              <span className="rangee-detail">
                <span data-no-translate={e.fournisseur ? '' : undefined}>{e.fournisseur || 'Fournisseur non lu'}</span>, <N>CHF {chf(e.montant)}</N>
                {e.occurrences > 1 && <> <span>sur</span> <N>{e.occurrences}</N> <span>documents</span></>}
              </span>
            </span>
            <span className="ach-rattacher-choix">
              {e.suggestions.map(s => (
                <Btn key={s.produit.cle} variant="success" title="Rattacher à ce produit" onClick={() => rattacher(e.cle, s.produit.nom)}>
                  <N>{s.produit.nom} <span style={{ color: 'var(--text2)', fontWeight: 'var(--g1)' }}>{s.confidence} %</span></N>
                </Btn>
              ))}
              {creations[e.cle] != null ? (
                <>
                  <input
                    autoFocus
                    value={creations[e.cle]}
                    onChange={ev => setCreations(c => ({ ...c, [e.cle]: ev.target.value }))}
                    onKeyDown={ev => { if (ev.key === 'Enter') creerDepuisDoc(e, creations[e.cle]); if (ev.key === 'Escape') oublierCreation(e.cle); }}
                    style={stF.champ}
                    aria-label="Nom du produit à créer"
                  />
                  <Btn onClick={() => oublierCreation(e.cle)}>Annuler</Btn>
                  <Btn variant="success" disabled={busy} onClick={() => creerDepuisDoc(e, creations[e.cle])}>Créer</Btn>
                </>
              ) : (
                <>
                  <input
                    list="achats-produits-inventaire"
                    placeholder="Produit de l'inventaire"
                    aria-label="Produit de l'inventaire"
                    style={stF.champ}
                    onChange={ev => {
                      const p = (produits || []).find(x => x.nom === ev.target.value);
                      if (p) rattacher(e.cle, p.nom);
                    }}
                  />
                  {canCreer && (
                    <Btn onClick={() => setCreations(c => ({ ...c, [e.cle]: nomDepuisLibelle(e.ligne.libelle, e.ligne.conditionnement) }))}>Nouveau produit</Btn>
                  )}
                  <Btn onClick={() => ignorer(e.cle)} title="Port, consigne, emballage : hors stock">Ignorer</Btn>
                </>
              )}
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}
