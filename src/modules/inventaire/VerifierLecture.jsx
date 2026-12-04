import React from 'react';
import { notifyLegacy } from '../../legacy/legacyApi.js';
import { Btn } from '../../components/ui/index.jsx';
import EcranTache from '../../components/parcours/EcranTache.jsx';
import LignesARattacher from './LignesARattacher.jsx';
import { libelleVoir, VisionneusePieces } from './achatsPieces.jsx';
import { libelleType, prixLusDuDocument } from './achatsLogic.js';
import { libelleTaux, montantTvaDepuisTotaux } from './tvaAchats.js';
import ChampTauxTva from './ChampTauxTva.jsx';
import { dateCH } from './inventaireLignes.js';

// ─────────────────────────────────────────────────────────────────────────────
// « Vérifier la lecture » : chaque document lu passe par cet écran, un à la
// fois. Les champs que la lecture n'a pas rendus sont marqués « Non lu » et
// obligatoires (fournisseur et date pour tout document, total TTC pour une
// facture) : « Enregistrer » reste inactif tant qu'ils sont vides. Le document
// et sa photo sont déjà en base (pièce puis upsert, à l'import) : quitter
// l'écran ne perd rien, le document reste signalé « à compléter ».
//
// Après « Enregistrer » : les lignes à rattacher de ce document, et, pour qui
// gère l'inventaire, les prix lus reportés sur les produits rattachés.
// Les écritures restent dans Inventaire.jsx (onEnregistrer, enregistrerDoc).
// ─────────────────────────────────────────────────────────────────────────────

const chf = (n) => (Number(n) || 0).toLocaleString('fr-CH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
// « 1'234.50 », « 1 234,50 », « 454.5 » : saisie libre du montant.
// null = vide, undefined = illisible.
const lireMontant = (texte) => {
  const t = String(texte ?? '').replace(/[\s'’]/g, '').replace(',', '.');
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : undefined;
};
const DATE_VALIDE = /^20\d{2}-\d{2}-\d{2}$/;
// Phrase fixe : le glossaire la traduit sans appel IA.
const FACTURE_FIGEE = "Facture réglée : fournisseur, numéro, date et montants ne se modifient plus qu'avec le droit de régler les factures.";

export default function VerifierLecture({
  doc, position, total, libelleSuivant, perimetres, fournisseurs, avecPiece, etabId,
  canRegler, canManage, canCreer, rapprochement, catalogue, docsRef, enregistrerDoc, onAjouterLignes, onAppliquerPrix,
  onEnregistrer, onRetour, onSuivant, onTerminer,
}) {
  const facture = doc.typeDocument === 'facture';
  // Facture réglée, sans le droit de régler : ce qui part en comptabilité est
  // figé en base (achats_documents_garde_colonnes et garde du règlement).
  // L'écran le montre en lecture au lieu d'un champ que la base refuserait.
  const figee = !!doc.regleLe && !canRegler;
  const [v, setV] = React.useState(() => ({
    fournisseurNom: doc.fournisseurNom || '',
    dateDocument: doc.dateDocument || '',
    numero: doc.numero || '',
    totalHT: doc.totalHT != null ? String(doc.totalHT) : '',
    totalTTC: doc.totalTTC != null ? String(doc.totalTTC) : '',
    dateEcheance: doc.dateEcheance || '',
    tvaTaux: doc.tvaTaux != null ? Number(doc.tvaTaux) : null,
    perimetre: (doc.perimetre || '').trim() || 'Général',
  }));
  // Facture à plusieurs taux : HT, TTC et taux ne s'accordent jamais, la
  // case la valide telle quelle et elle n'est plus « à compléter ».
  const [tvaValidee, setTvaValidee] = React.useState(() => !!doc.tvaValideeLe);
  const [etape, setEtape] = React.useState('champs'); // 'champs' | 'rattachement'
  const [busy, setBusy] = React.useState(false);
  const [apercu, setApercu] = React.useState(false);
  const fermerApercu = React.useCallback(() => setApercu(false), []);
  const maj = (patch) => setV(x => ({ ...x, ...patch }));

  // Ce que la lecture n'a pas rendu : la pastille reste tant que le champ est vide.
  const nonLu = {
    fournisseur: !String(doc.fournisseurNom || '').trim() && !v.fournisseurNom.trim(),
    date: !doc.dateDocument && !v.dateDocument,
    numero: !doc.numero && !v.numero.trim(),
    totalHT: doc.totalHT == null && !v.totalHT.trim(),
    totalTTC: facture && doc.totalTTC == null && !v.totalTTC.trim(),
    echeance: facture && !doc.dateEcheance && !v.dateEcheance,
    tva: facture && doc.tvaTaux == null && v.tvaTaux == null,
  };
  const nbLignes = (doc.lignes || []).length;
  const somme = (doc.lignes || []).reduce((t, l) => t + (Number(l.montantLigne) || 0), 0);
  const totalHTSaisi = lireMontant(v.totalHT);
  const ecart = totalHTSaisi != null && totalHTSaisi > 0 ? Math.round((somme - totalHTSaisi) * 100) / 100 : 0;
  // TVA recalculée à la volée depuis les totaux saisis et le taux choisi.
  const tva = facture ? montantTvaDepuisTotaux({ totalHT: totalHTSaisi, totalTTC: lireMontant(v.totalTTC), tvaTaux: v.tvaTaux }) : null;

  const manque = [];
  if (!v.fournisseurNom.trim()) manque.push('le fournisseur');
  if (!DATE_VALIDE.test(v.dateDocument)) manque.push('la date');
  if (facture && lireMontant(v.totalTTC) == null) manque.push('le total TTC');
  const illisible = lireMontant(v.totalHT) === undefined || lireMontant(v.totalTTC) === undefined;
  const peutEnregistrer = manque.length === 0 && !illisible && !busy;

  const enregistrer = async () => {
    if (!peutEnregistrer) return;
    setBusy(true);
    const ok = await onEnregistrer({
      fournisseurNom: v.fournisseurNom.trim(),
      numero: v.numero.trim(),
      dateDocument: v.dateDocument,
      totalHT: lireMontant(v.totalHT),
      totalTTC: facture ? lireMontant(v.totalTTC) : undefined,
      // L'échéance et le taux de TVA restent à qui règle les factures.
      dateEcheance: facture && canRegler ? (v.dateEcheance || null) : undefined,
      tvaTaux: facture && canRegler ? v.tvaTaux : undefined,
      tvaValidee: facture && tva.coherent === false && tvaValidee,
      perimetre: v.perimetre,
    });
    setBusy(false);
    if (ok) setEtape('rattachement');
  };

  // Document tel qu'il est en base après l'enregistrement (docsRef suit chaque écriture).
  const docCourant = (docsRef.current || []).find(d => d.id === doc.id) || doc;
  const prixLus = etape === 'rattachement' && canManage ? prixLusDuDocument(docCourant, rapprochement.ctx) : [];
  const appliquerPrix = async () => {
    if (!prixLus.length) return;
    setBusy(true);
    try {
      const n = await onAppliquerPrix(prixLus);
      notifyLegacy(`${n} prix mis à jour.`, 'success');
    } finally { setBusy(false); }
  };

  const champ = (cle, label, input) => (
    <label style={st.champ}>
      <span style={st.label}>{label}{nonLu[cle] && <span style={st.nonLu}>Non lu</span>}</span>
      {input}
    </label>
  );
  const styleChamp = (cle) => ({ ...st.input, ...(nonLu[cle] ? { borderColor: 'var(--warning-bd)' } : {}) });
  const enLecture = (texte) => <span style={st.lecture} data-no-translate>{texte || '-'}</span>;
  const montantLu = (t) => (lireMontant(t) == null ? '' : `CHF ${chf(lireMontant(t))}`);

  return (
    <EcranTache
      titre="Vérifier la lecture"
      etat={<>Document <span>{position}</span> / <span>{total}</span></>}
      onRetour={onRetour}
    >
      <div style={st.carte}>
        <div style={st.ligneTitre}>
          <div style={st.resume}>
            <span>{libelleType(doc.typeDocument)}</span>, lecture du <span>{dateCH(String(doc.createdAt || '').slice(0, 10))}</span>
            {doc.nomFichier ? <>, <span data-no-translate>{doc.nomFichier}</span></> : null}
            , <span>{nbLignes}</span> {nbLignes > 1 ? 'lignes lues' : 'ligne lue'}
          </div>
          {avecPiece && <Btn small variant="ghost" onClick={() => setApercu(true)}>{libelleVoir(doc)}</Btn>}
        </div>

        {etape === 'champs' && (
          <>
            {Math.abs(ecart) > 0.05 && (
              <div style={st.alerte}>
                Les lignes lues font <span data-no-translate>CHF {chf(somme)}</span>, le total lu <span data-no-translate>CHF {chf(totalHTSaisi)}</span> : vérifiez sur le document.
              </div>
            )}
            {figee && <div style={st.alerte}>{FACTURE_FIGEE}</div>}
            <div style={st.grille}>
              {champ('fournisseur', 'Fournisseur', figee ? enLecture(v.fournisseurNom) : (
                <>
                  <input
                    type="text"
                    list="verifier-lecture-fournisseurs"
                    value={v.fournisseurNom}
                    onChange={e => maj({ fournisseurNom: e.target.value })}
                    placeholder="Nom du fournisseur"
                    style={styleChamp('fournisseur')}
                    autoComplete="off"
                  />
                  <datalist id="verifier-lecture-fournisseurs">
                    {(fournisseurs || []).map(f => <option key={f.id} value={f.nom} />)}
                  </datalist>
                </>
              ))}
              {champ('date', 'Date du document', figee ? enLecture(v.dateDocument ? dateCH(v.dateDocument) : '') : (
                <input type="date" value={v.dateDocument} min="2000-01-01" max="2099-12-31" onChange={e => maj({ dateDocument: e.target.value })} style={styleChamp('date')} />
              ))}
              {champ('numero', 'Numéro', figee ? enLecture(v.numero) : (
                <input type="text" value={v.numero} onChange={e => maj({ numero: e.target.value })} style={styleChamp('numero')} autoComplete="off" />
              ))}
              {champ('totalHT', 'Total HT', figee ? enLecture(montantLu(v.totalHT)) : (
                <input type="text" inputMode="decimal" value={v.totalHT} onChange={e => maj({ totalHT: e.target.value })} placeholder="0.00" style={styleChamp('totalHT')} />
              ))}
              {facture && champ('totalTTC', 'Total TTC', figee ? enLecture(montantLu(v.totalTTC)) : (
                <input type="text" inputMode="decimal" value={v.totalTTC} onChange={e => maj({ totalTTC: e.target.value })} placeholder="0.00" style={styleChamp('totalTTC')} />
              ))}
              {facture && champ('tva', 'Taux de TVA', canRegler
                ? <ChampTauxTva valeur={v.tvaTaux} onChange={t => maj({ tvaTaux: t })} style={styleChamp('tva')} />
                : <span style={st.lecture} data-no-translate>{libelleTaux(v.tvaTaux) || '-'}</span>)}
              {facture && canRegler && champ('echeance', 'Échéance', (
                <input type="date" value={v.dateEcheance} min="2000-01-01" max="2099-12-31" onChange={e => maj({ dateEcheance: e.target.value })} style={styleChamp('echeance')} />
              ))}
              {perimetres.length > 1 && (
                <label style={st.champ}>
                  <span style={st.label}>Périmètre</span>
                  <select value={v.perimetre} onChange={e => maj({ perimetre: e.target.value })} style={st.input}>
                    {Array.from(new Set([...perimetres, v.perimetre])).map(p => <option key={p} value={p}>{p}</option>)}
                  </select>
                </label>
              )}
            </div>
            {facture && (
              <div style={st.tvaLigne}>
                {tva.montantTva != null
                  ? <>Montant de TVA : <span data-no-translate>CHF {chf(tva.montantTva)}</span>{tva.estime ? <>, <span>estimé depuis le taux</span></> : null}</>
                  : <>Montant de TVA : <span>non calculable</span></>}
                {tva.coherent === false && (
                  <span style={st.alerte}> Le taux ne correspond pas aux totaux : vérifiez sur le document.</span>
                )}
                {tva.coherent === false && (
                  <label style={st.valider}>
                    <input type="checkbox" checked={tvaValidee} onChange={e => setTvaValidee(e.target.checked)} style={st.case} />
                    <span>Les montants sont justes (plusieurs taux de TVA) : valider la facture telle quelle.</span>
                  </label>
                )}
              </div>
            )}
            <div style={st.pied}>
              <span style={st.aide}>
                {/* Chaque champ manquant dans son nœud : la phrase reste au glossaire. */}
                {manque.length
                  ? <>À saisir avant d’enregistrer : {manque.map((m, i) => <React.Fragment key={m}>{i ? ', ' : ''}<span>{m}</span></React.Fragment>)}. Le document et sa photo sont déjà gardés.</>
                  : illisible ? 'Montant illisible : écrivez par exemple 454.50.' : 'Le document et sa photo sont déjà gardés.'}
              </span>
              <Btn variant="primary" onClick={enregistrer} disabled={!peutEnregistrer}>{busy ? 'Enregistrement…' : 'Enregistrer'}</Btn>
            </div>
          </>
        )}

        {etape === 'rattachement' && (
          <div style={st.enregistre}>Document enregistré.</div>
        )}
      </div>

      {etape === 'rattachement' && (
        <>
          <LignesARattacher
            documents={[docCourant]}
            ctx={rapprochement.ctx}
            produits={rapprochement.produits}
            catalogue={catalogue}
            perimetreActif={v.perimetre}
            canCreer={canCreer}
            docsRef={docsRef}
            enregistrerDoc={enregistrerDoc}
            onAjouterLignes={onAjouterLignes}
          />
          <div style={st.actions}>
            {prixLus.length > 0 && (
              <Btn variant="ghost" onClick={appliquerPrix} disabled={busy}>
                Appliquer les prix lus <span>({prixLus.length})</span>
              </Btn>
            )}
            <span style={{ flex: 1 }} />
            <Btn variant="ghost" onClick={onTerminer}>Terminer</Btn>
            <Btn variant="primary" onClick={onSuivant}>{libelleSuivant}</Btn>
          </div>
        </>
      )}

      {apercu && <VisionneusePieces doc={doc} etabId={etabId} onClose={fermerApercu} />}
    </EcranTache>
  );
}

const st = {
  carte: { background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 'var(--r)', padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0 },
  ligneTitre: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' },
  resume: { fontSize: 'var(--t2)', color: 'var(--text)', lineHeight: 1.45 },
  alerte: { fontSize: 'var(--t1)', color: 'var(--warning-text)', lineHeight: 1.5 },
  grille: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 200px), 1fr))', gap: 10 },
  champ: { display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 },
  label: { fontSize: 'var(--t1)', fontWeight: 'var(--g2)', color: 'var(--text2)', display: 'flex', alignItems: 'center', gap: 8 },
  nonLu: { fontSize: 'var(--t1)', fontWeight: 'var(--g2)', padding: '2px 8px', borderRadius: 'var(--r)', background: 'var(--warning-bg)', color: 'var(--warning-text)', borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--warning-bd)' },
  input: { padding: '9px 10px', borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--champ-bord)', borderRadius: 'var(--r)', background: 'var(--surface)', color: 'var(--text)', fontSize: 'var(--t2)', fontFamily: 'var(--font)', minHeight: 44, boxSizing: 'border-box', width: '100%', minWidth: 0 },
  lecture: { display: 'flex', alignItems: 'center', minHeight: 44, fontSize: 'var(--t2)', color: 'var(--text)', fontFamily: 'var(--font-num)' },
  valider: { display: 'flex', alignItems: 'center', gap: 10, minHeight: 44, marginTop: 4, fontSize: 'var(--t2)', color: 'var(--text)', cursor: 'pointer' },
  case: { width: 20, height: 20, flex: '0 0 auto', accentColor: 'var(--accent)' },
  tvaLigne: { fontSize: 'var(--t1)', color: 'var(--text)', lineHeight: 1.5 },
  pied: { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', justifyContent: 'flex-end' },
  aide: { fontSize: 'var(--t1)', color: 'var(--text2)', flex: '1 1 220px', minWidth: 0, lineHeight: 1.45 },
  enregistre: { fontSize: 'var(--t2)', color: 'var(--success-text)' },
  actions: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
};
