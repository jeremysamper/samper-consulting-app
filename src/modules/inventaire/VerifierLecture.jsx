import React from 'react';
import { notifyLegacy } from '../../legacy/legacyApi.js';
import { Btn, Etat } from '../../components/ui/index.jsx';
import { st as stF } from '../../components/ui/Fenetres.jsx';
import EcranTache from '../../components/parcours/EcranTache.jsx';
import LignesARattacher from './LignesARattacher.jsx';
import { libelleVoir, VisionneusePieces } from './achatsPieces.jsx';
import { libelleType, prixLusDuDocument } from './achatsLogic.js';
import { libelleTaux, montantTvaDepuisTotaux } from './tvaAchats.js';
import ChampTauxTva from './ChampTauxTva.jsx';
import { dateCH } from './inventaireLignes.js';
import './inventaire.css';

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

const N = ({ children }) => <span data-no-translate="">{children}</span>;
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

export default function VerifierLecture({
  doc, position, total, libelleSuivant, perimetres, fournisseurs, avecPiece, etabId,
  canRegler, canManage, canCreer, rapprochement, catalogue, docsRef, enregistrerDoc, onAjouterLignes, onAppliquerPrix,
  onEnregistrer, onRetour, onSuivant, onTerminer,
}) {
  const facture = doc.typeDocument === 'facture';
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
    <label key={cle}>
      <span style={{ ...stF.label, display: 'flex', alignItems: 'center', gap: 10 }}>{label}{nonLu[cle] && <Etat ton="warning">non lu</Etat>}</span>
      {input}
    </label>
  );
  const styleChamp = (cle) => ({ ...stF.champ, ...(nonLu[cle] ? { borderColor: 'var(--warning-bd)' } : {}) });

  return (
    <EcranTache
      titre="Vérifier la lecture"
      etat={<><span>Document</span> <N>{position} / {total}</N></>}
      onRetour={onRetour}
      actions={avecPiece ? <Btn onClick={() => setApercu(true)}>{libelleVoir(doc)}</Btn> : null}
    >
      <div className="inv-ecran pile">
      <p className="phrase">
        <span>{libelleType(doc.typeDocument)}</span>, <span>lecture du</span> <N>{dateCH(String(doc.createdAt || '').slice(0, 10))}</N>
        {doc.nomFichier ? <>, <N>{doc.nomFichier}</N></> : null}
        , <N>{nbLignes}</N> <span>{nbLignes > 1 ? 'lignes lues' : 'ligne lue'}</span>
      </p>
      {etape === 'champs' && (
        <section className="groupe">
          <div className="bandes">
            <div className="ach-verifier">
              {Math.abs(ecart) > 0.05 && (
                <p className="phrase" data-ton="warning">
                  <span>Les lignes lues font</span> <N>CHF {chf(somme)}</N>, <span>le total lu</span> <N>CHF {chf(totalHTSaisi)}</N> : <span>vérifiez sur le document.</span>
                </p>
              )}
              <div className="ach-champs">
              {champ('fournisseur', 'Fournisseur', (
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
              {champ('date', 'Date du document', (
                <input type="date" value={v.dateDocument} min="2000-01-01" max="2099-12-31" onChange={e => maj({ dateDocument: e.target.value })} style={styleChamp('date')} />
              ))}
              {champ('numero', 'Numéro', (
                <input type="text" value={v.numero} onChange={e => maj({ numero: e.target.value })} style={styleChamp('numero')} autoComplete="off" />
              ))}
              {champ('totalHT', 'Total HT', (
                <input type="text" inputMode="decimal" value={v.totalHT} onChange={e => maj({ totalHT: e.target.value })} placeholder="0.00" style={styleChamp('totalHT')} />
              ))}
              {facture && champ('totalTTC', 'Total TTC', (
                <input type="text" inputMode="decimal" value={v.totalTTC} onChange={e => maj({ totalTTC: e.target.value })} placeholder="0.00" style={styleChamp('totalTTC')} />
              ))}
              {facture && champ('tva', 'Taux de TVA', canRegler
                ? <ChampTauxTva valeur={v.tvaTaux} onChange={t => maj({ tvaTaux: t })} style={styleChamp('tva')} />
                : <span className="ach-lu" data-no-translate="">{libelleTaux(v.tvaTaux) || '-'}</span>)}
              {facture && canRegler && champ('echeance', 'Échéance', (
                <input type="date" value={v.dateEcheance} min="2000-01-01" max="2099-12-31" onChange={e => maj({ dateEcheance: e.target.value })} style={styleChamp('echeance')} />
              ))}
              {perimetres.length > 1 && (
                <label>
                  <span style={stF.label}>Périmètre</span>
                  <select value={v.perimetre} onChange={e => maj({ perimetre: e.target.value })} style={stF.champ}>
                    {Array.from(new Set([...perimetres, v.perimetre])).map(p => <option key={p} value={p}>{p}</option>)}
                  </select>
                </label>
              )}
              </div>
              {facture && (
                <p className="phrase">
                  <span>Montant de TVA</span> : {tva.montantTva != null
                    ? <><N>CHF {chf(tva.montantTva)}</N>{tva.estime ? <>, <span>estimé depuis le taux</span></> : null}.</>
                    : <span>non calculable.</span>}
                  {tva.coherent === false && <span style={{ color: 'var(--warning-text)' }}> Le taux ne correspond pas aux totaux : vérifiez sur le document.</span>}
                </p>
              )}
              {facture && tva.coherent === false && (
                <label className="ach-valider">
                  <span className="ach-case"><input type="checkbox" checked={tvaValidee} onChange={e => setTvaValidee(e.target.checked)} /></span>
                  <span>Montants justes, avec plusieurs taux de TVA.</span>
                </label>
              )}
            </div>
          </div>
          <div className="pile-tete" style={{ paddingTop: 14 }}>
            <p className="phrase" style={{ flex: '1 1 260px' }}>
              {/* Chaque champ manquant dans son nœud : la phrase reste au glossaire. */}
              {manque.length
                ? <>À saisir avant d’enregistrer&nbsp;: {manque.map((m, i) => <React.Fragment key={m}>{i ? ', ' : ''}<span>{m}</span></React.Fragment>)}. Le document et sa photo sont déjà gardés.</>
                : illisible ? 'Nous n’avons pas pu lire le montant. Écrivez-le en chiffres, par exemple 454.50.' : 'Le document et sa photo sont déjà gardés.'}
            </p>
            <Btn variant="primary" onClick={enregistrer} disabled={!peutEnregistrer}>{busy ? 'Enregistrement…' : 'Enregistrer'}</Btn>
          </div>
        </section>
      )}

      {etape === 'rattachement' && <div><Etat ton="success">Document enregistré</Etat></div>}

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
          <div className="pile-tete" style={{ paddingTop: 14, justifyContent: 'flex-end' }}>
            {prixLus.length > 0 && (
              <Btn onClick={appliquerPrix} disabled={busy}>
                <span><span>Appliquer les prix lus</span> <N>({prixLus.length})</N></span>
              </Btn>
            )}
            {/* Dernier document : « Terminer » est déjà le bouton plein. */}
            {libelleSuivant !== 'Terminer' && <Btn onClick={onTerminer}>Terminer</Btn>}
            <Btn variant="primary" onClick={onSuivant}>{libelleSuivant}</Btn>
          </div>
        </>
      )}
      </div>

      {apercu && <VisionneusePieces doc={doc} etabId={etabId} onClose={fermerApercu} />}
    </EcranTache>
  );
}
