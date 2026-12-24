import React from 'react';
import { Btn, CarteRepere, Compte, Etat, Precisions } from '../../components/ui/index.jsx';
import { st as stF } from '../../components/ui/Fenetres.jsx';
import { dbService } from '../../services/dbService.js';
import { notifyLegacy, confirmLegacy } from '../../legacy/legacyApi.js';
import { normalizeName } from '../../services/recipeProductMatching.js';
import {
  TYPES_DOCUMENT, libelleType, periodeInventaire, dansPeriode,
  statutsDocuments, appliquerDecision, estACompleter,
  rapprocherLigneDoc, calculerConsommation,
  SEUIL_ECART_PRIX_PCT,
} from './achatsLogic.js';
import { libelleVoir, VisionneusePieces } from './achatsPieces.jsx';
import LignesARattacher from './LignesARattacher.jsx';
import { useRapprochement } from './useRapprochement.js';
import { dateCH } from './inventaireLignes.js';
import { messageErreur } from '../../utils/messageErreur.js';
import './inventaire.css';

// ─────────────────────────────────────────────────────────────────────────────
// Consommation de la période et documents, sous les écarts de l'écran
// « Écarts et documents ».
//
// Les factures et les bons de la période (déposés par « Livraison reçue » et
// « Facture reçue », lus par l'IA, vérifiés un à un) ont leurs lignes
// rattachées aux produits de l'inventaire, et le module calcule :
//
//   consommation = stock de début + achats - stock de fin
//
// Principe de sûreté : l'IA ne fait que LIRE. Elle n'écrit ni dans le
// catalogue ni dans les prix ; les prix de l'inventaire ne changent que sur
// un bouton explicite, et un rattachement douteux attend une décision.
//
// La lecture des documents est ouverte à toute l'équipe qui a accès à
// l'inventaire (ai-proxy : parse-facture autorisé pour tous les rôles).
//
// Depuis le 03.10.2026, chaque photo ou PDF déposé est aussi gardé (bucket
// `documents`, <etab>/achats/<id>/) et se revoit par « Voir la photo ».
// Depuis le 07.10.2026, les documents, l'import et la visionneuse sont
// partagés avec « Régler les factures » (prop `achats` = useAchatsDocuments
// appelé par Inventaire.jsx, ImportDocumentsAchats, achatsPieces).
// ─────────────────────────────────────────────────────────────────────────────

const chf = (n) => (Number(n) || 0).toLocaleString('fr-CH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const N = ({ children }) => <span data-no-translate="">{children}</span>;
const Signe = ({ children }) => <span className="ach-signe" aria-hidden="true">{children}</span>;
const qte = (n) => (n == null ? '-' : String(+Number(n).toFixed(3)));

export default function AchatsPanel({
  vue = 'documents', user, etabId, perimetreActif, perimetres, inv, previousInv, estValide = true, catalogue,
  canEditLignes, canAppliquerPrix = canEditLignes, canModifierDocs = true, canRegler, onAjouterLignes, onMajPrix, achats, onCompleter,
}) {
  const legacySB = dbService.getBridge();
  // Documents partagés avec « Régler les factures » (useAchatsDocuments, tenu par Inventaire.jsx).
  const {
    docs, tousLesDocs, tableAbsente, loadError, docsRef, majDocs, reload, avecPieces, setAvecPieces,
  } = achats;
  const [tousDocs, setTousDocs] = React.useState(false);
  const [docOuvert, setDocOuvert] = React.useState(null);
  const [busy, setBusy] = React.useState(false);
  // Document dont on regarde la photo ou le PDF, ou null.
  const [apercu, setApercu] = React.useState(null);
  const fermerApercu = React.useCallback(() => setApercu(null), []);

  // ── Période et documents du périmètre ──
  const periode = periodeInventaire(inv, previousInv);
  const docsPerimetre = React.useMemo(
    () => tousLesDocs.filter(d => ((d.perimetre || '').trim() || 'Général') === perimetreActif),
    [docs, perimetreActif],
  );
  const docsPeriode = React.useMemo(
    () => docsPerimetre.filter(d => dansPeriode(d.dateDocument, periode)),
    [docsPerimetre, periode.debut, periode.fin, periode.debutInclus],
  );
  const docsSansDate = docsPerimetre.filter(d => !d.dateDocument);
  const statuts = React.useMemo(() => statutsDocuments(docsPeriode), [docsPeriode]);

  // ── Rapprochement + calcul ──
  const { produits, ctx } = useRapprochement({ etabId, inv, previousInv, documents: tousLesDocs, catalogue });

  const calcul = React.useMemo(
    () => calculerConsommation({ inv, previousInv, documents: docsPeriode, statuts, ctx }),
    [inv, previousInv, docsPeriode, statuts, ctx],
  );

  // Documents dont les lignes sont à rattacher : ceux de la période qui
  // comptent dans le calcul (LignesARattacher en fait une entrée par libellé).
  const docsARattacher = React.useMemo(
    () => docsPeriode.filter(d => statuts.get(d.id)?.compte),
    [docsPeriode, statuts],
  );

  // ── Écritures ──
  const enregistrerDoc = async (doc) => {
    majDocs(liste => liste.map(d => (d.id === doc.id ? doc : d)));
    try {
      await legacySB.db.upsertAchatsDocument(doc);
    } catch (err) {
      notifyLegacy(`Nous n’avons pas pu enregistrer le document. ${messageErreur(err, 'achats')}`, 'error');
      reload();
    }
  };

  const supprimerDoc = async (doc) => {
    if (!confirmLegacy(`Voulez-vous supprimer le document ${[libelleType(doc.typeDocument).toLowerCase(), doc.numero, doc.fournisseurNom && `de ${doc.fournisseurNom}`].filter(Boolean).join(' ')} ?\n${doc.fournisseurNom ? '' : 'Nous n’avons pas reconnu ce fournisseur. '}Il sort du calcul des achats et de la liste des factures.`)) return;
    majDocs(liste => liste.filter(d => d.id !== doc.id));
    try { await legacySB.db.deleteAchatsDocument(doc.id); }
    catch (err) { notifyLegacy(`Nous n’avons pas pu terminer la suppression. ${messageErreur(err, 'achats')}`, 'error'); reload(); return; }
    // Toujours tenté : la liste des photos a pu ne pas se charger.
    setAvecPieces(s => { const n = new Set(s); n.delete(doc.id); return n; });
    legacySB.db.removeAchatsPieces(etabId, doc.id).catch(err => console.error('[AchatsPanel pièces]', err));
  };

  // Délier une ligne depuis la liste des documents : même propagation qu'un
  // rattachement (toutes les lignes de même libellé, tous les documents).
  const delier = async (cleLibelle) => {
    for (const d of appliquerDecision(docsRef.current || [], cleLibelle, { lien: null, produitNom: null })) await enregistrerDoc(d);
  };

  const prixAMettreAJour = calcul.lignes.filter(r => r.prixFacture != null && r.prixFacture > 0
    && (r.prixInventaire === 0 || (r.ecartPrixPct != null && Math.abs(r.ecartPrixPct) >= 0.5)));

  const appliquerPrix = async () => {
    if (!prixAMettreAJour.length) return;
    if (!confirmLegacy(`Appliquer le dernier prix facturé à ${prixAMettreAJour.length} produit${prixAMettreAJour.length > 1 ? 's' : ''} ?\nLa valeur du stock sera recalculée.`)) return;
    setBusy(true);
    try {
      const n = await onMajPrix(prixAMettreAJour.map(r => ({ cle: r.cle, prixUnit: r.prixFacture })));
      notifyLegacy(`${n} prix mis à jour.`, 'success');
    } finally { setBusy(false); }
  };

  // ─────────── Rendu ───────────
  if (docs === null) return <p className="phrase">Nous chargeons les documents…</p>;
  const surConsommation = vue === 'consommation';
  const peutMajPrix = canAppliquerPrix && prixAMettreAJour.length > 0;

  const docsAffiches = (tousDocs ? docsPerimetre : docsPeriode)
    .slice()
    .sort((a, b) => String(b.dateDocument || '').localeCompare(String(a.dateDocument || '')));
  const nbComptes = docsPeriode.filter(d => statuts.get(d.id)?.compte).length;
  const nonComptesFin = (inv?.lignes || []).filter(l => l.stockReel == null).length;
  const incoherents = calcul.lignes.filter(r => r.incoherent);
  const lignesTableau = calcul.lignes
    .filter(r => r.debutVal || r.achatsVal || r.finVal)
    .sort((a, b) => b.consoVal - a.consoVal);

  return (
    <div className="inv-ecran pile">
      {tableAbsente && (
        <p className="phrase" data-ton="warning" role="alert">
          Enregistrement indisponible. Demandez au support d’activer les documents d’achat avec la mise à jour « 20260928_achats_documents ».
        </p>
      )}
      {loadError && (
        <div className="bandeau-alerte" role="alert">
          <span>Nous n’avons pas pu récupérer les documents. Le calcul peut être incomplet.</span>
          <Btn onClick={reload}>Réessayer</Btn>
        </div>
      )}

      {/* ── Période + synthèse ── */}
      {/* Lot B, B6 : la période et la consommation attendent la validation de
          l'inventaire ; documents et lignes à rattacher restent. */}
      {surConsommation && !estValide && (
        <p className="phrase">Jouanet calcule votre consommation dès que l’inventaire est validé.</p>
      )}
      {surConsommation && estValide && (
        <section className="groupe">
          <div className="groupe-tete">
            <h2 className="groupe-titre">Consommation de la période, en CHF</h2>
            <span className="rangee-detail">
              <span>du</span> <N>{dateCH(periode.debutInclus ? periode.debut : lendemain(periode.debut))}</N> <span>au</span> <N>{dateCH(periode.fin)}</N>
            </span>
          </div>
          <div className="ach-equation">
            <CarteRepere
              valeur={previousInv ? chf(calcul.stockDebut) : '-'} libelle="Stock de début"
              detail={previousInv ? <><span>inventaire du</span> <N>{dateCH(previousInv.date)}</N></> : <span>Vous n’avez aucun inventaire précédent.</span>}
            />
            <CarteRepere
              valeur={<><Signe>+</Signe> {chf(calcul.achatsTotal)}</>} libelle="Achats"
              detail={<><N>{nbComptes}</N> <span>{nbComptes > 1 ? 'documents retenus' : 'document retenu'}</span></>}
            />
            <CarteRepere
              valeur={<><Signe>−</Signe> {chf(calcul.stockFin)}</>} libelle="Stock de fin"
              detail={<><span>inventaire du</span> <N>{dateCH(inv?.date)}</N></>}
            />
            <CarteRepere valeur={<><Signe>=</Signe> {chf(calcul.consommation)}</>} libelle="Consommation" detail={<span>matière consommée</span>} />
          </div>
          {(!previousInv || calcul.sansDebut || nonComptesFin > 0 || calcul.lignesARattacher > 0 || incoherents.length > 0 || docsSansDate.length > 0) && (
            <ul className="inv-avis">
              {calcul.sansDebut && <li>Vous n’avez pas d’inventaire précédent. Le calcul part donc d’un stock de 0 et surestime votre consommation.</li>}
              {nonComptesFin > 0 && <li><N>{nonComptesFin}</N> <span>{nonComptesFin > 1 ? 'produits non comptés à la fin : ils valent 0.' : 'produit non compté à la fin : il vaut 0.'}</span></li>}
              {calcul.lignesARattacher > 0 && <li><N>CHF {chf(calcul.achatsNonRattaches)}</N> <span>d’achats non rattachés à un produit. Ils comptent dans le total, pas dans le détail.</span></li>}
              {incoherents.length > 0 && <li><N>{incoherents.length}</N> <span>{incoherents.length > 1 ? 'produits ont' : 'produit a'} trop de stock à la fin. Document manquant ou comptage à revoir.</span></li>}
              {docsSansDate.length > 0 && <li><N>{docsSansDate.length}</N> <span>{docsSansDate.length > 1 ? 'documents sans date. Saisissez-la pour les compter.' : 'document sans date. Saisissez-la pour le compter.'}</span></li>}
            </ul>
          )}
        </section>
      )}

      {/* ── Lignes à rattacher ── */}
      {!surConsommation && (
        <LignesARattacher
          documents={docsARattacher}
          ctx={ctx}
          produits={produits}
          catalogue={catalogue}
          perimetreActif={perimetreActif}
          canCreer={canEditLignes}
          docsRef={docsRef}
          enregistrerDoc={enregistrerDoc}
          onAjouterLignes={onAjouterLignes}
        />
      )}

      {/* ── Consommation par produit ── */}
      {/* En cours, il ne reste que la mise à jour des prix lus sur les factures. */}
      {surConsommation && (estValide || peutMajPrix) && (
        <section className="groupe">
          <div className="groupe-tete">
            <h2 className="groupe-titre">{estValide ? 'Consommation par produit' : 'Prix des dernières factures'}</h2>
            {/* Reporter les prix lus sur l'inventaire : case « Modifier » du module. */}
            {peutMajPrix && (
              <Btn disabled={busy} onClick={appliquerPrix}>
                <span><span>Mettre à jour</span> <N>{prixAMettreAJour.length}</N> <span>prix avec les dernières factures</span></span>
              </Btn>
            )}
          </div>
          {estValide && lignesTableau.length === 0 && (
            <p className="phrase">Comptez l’inventaire et importez les documents de la période.</p>
          )}
          {estValide && lignesTableau.length > 0 && (
            <div className="tableau">
              <table style={{ minWidth: 700 }}>
                <thead>
                  <tr>
                    <th>Produit</th>
                    <th className="num">Début</th>
                    <th className="num">+ Achats</th>
                    <th className="num">− Fin</th>
                    <th className="num">= Consommé</th>
                    <th className="num">CHF</th>
                    <th className="num">Prix facturé</th>
                  </tr>
                </thead>
                <tbody>
                  {lignesTableau.map(r => (
                    <tr key={r.cle}>
                      <td><N>{r.produit}</N>{!r.finCompte && <span style={{ color: 'var(--warning-text)' }}>, pas compté</span>}</td>
                      <td className="num"><N>{qte(r.debutQte)} {r.unite}</N></td>
                      <td className="num">
                        {r.achatsQteIncomplete ? <span title="Unité du document non convertible">? </span> : null}
                        <N>{r.nbLignesAchat ? `${qte(r.achatsQte)} ${r.unite}` : '-'}</N>
                      </td>
                      <td className="num"><N>{qte(r.finQte)} {r.unite}</N></td>
                      <td className="num" style={{ fontWeight: 'var(--g3)', color: r.incoherent ? 'var(--warning-text)' : undefined }}>
                        <N>{r.consoQte == null ? '?' : `${qte(r.consoQte)} ${r.unite}`}</N>
                        {r.incoherent && <span style={{ display: 'block', fontWeight: 'var(--g1)' }}>à revoir</span>}
                      </td>
                      <td className="num" style={{ fontWeight: 'var(--g3)' }}><N>{chf(r.consoVal)}</N></td>
                      <td className="num">
                        {r.prixFacture == null ? '-' : <N>{chf(r.prixFacture)}/{r.unite}</N>}
                        {r.prixFacture != null && r.ecartPrixPct != null && Math.abs(r.ecartPrixPct) >= SEUIL_ECART_PRIX_PCT && (
                          <span style={{ display: 'block', color: r.ecartPrixPct > 0 ? 'var(--danger-text)' : 'var(--success-text)' }}>
                            <N>{r.ecartPrixPct > 0 ? '+' : ''}{r.ecartPrixPct.toFixed(0)} %</N> <span>face à l'inventaire</span>
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* ── Documents ── */}
      {!surConsommation && <section className="groupe">
        <div className="groupe-tete">
          <h2 className="groupe-titre"><Compte titre="Documents d'achat" n={docsAffiches.length} /></h2>
          <div className="mots" role="group" aria-label="Documents affichés">
            <button type="button" aria-pressed={!tousDocs} onClick={() => setTousDocs(false)}>De la période</button>
            <button type="button" aria-pressed={tousDocs} onClick={() => setTousDocs(true)}>Tous</button>
          </div>
        </div>
        <div className="bandes">
          {docsAffiches.length === 0 && <p>{tousDocs ? 'Vous n’avez aucun document.' : 'Vous n’avez aucun document daté dans cette période.'}</p>}
          {docsAffiches.map(d => {
            const s = statuts.get(d.id);
            const horsPeriode = !dansPeriode(d.dateDocument, periode);
            const somme = (d.lignes || []).reduce((t, l) => t + (Number(l.montantLigne) || 0), 0);
            const ecartTotal = d.totalHT != null && d.totalHT > 0 ? somme - d.totalHT : 0;
            const ouvert = docOuvert === d.id;
            const nbLignes = (d.lignes || []).length;
            const compte = s?.compte && !horsPeriode;
            return (
              <div key={d.id} data-document={d.id}>
                <div className="rangee">
                  <button type="button" className="rangee-bouton" onClick={() => setDocOuvert(ouvert ? null : d.id)} aria-expanded={ouvert}>
                    <span className="rangee-corps">
                      <span className="rangee-titre" data-no-translate={d.fournisseurNom ? '' : undefined}>{d.fournisseurNom || 'Fournisseur non lu'}</span>
                      <span className="rangee-detail">
                        <span>{libelleType(d.typeDocument)}</span>{d.numero ? <> <N>n° {d.numero}</N></> : null}
                        {d.dateDocument ? <>, <N>{dateCH(d.dateDocument)}</N></> : null}
                        {nbLignes ? ', ' : '. '}{nbLignes ? <><N>{nbLignes}</N> <span>{nbLignes > 1 ? 'lignes' : 'ligne'}</span></> : <span>Nous n’avons pu lire aucune ligne.</span>}
                      </span>
                      {nbLignes > 0 && Math.abs(ecartTotal) > 0.05 && (
                        <span style={{ color: 'var(--warning-text)' }}>
                          <span>Les lignes lues font</span> <N>CHF {chf(somme)}</N>, <span>le total du document</span> <N>CHF {chf(d.totalHT)}</N>.
                        </span>
                      )}
                    </span>
                    <span className="rangee-droite">
                      <N>CHF {chf(d.totalHT != null ? d.totalHT : somme)}</N>
                      <span className="rangee-detail">
                        <Etat ton={!d.dateDocument ? 'warning' : compte ? 'success' : 'neutre'}>
                          {!d.dateDocument ? 'Choisissez la date pour continuer.' : horsPeriode ? 'hors période' : s?.compte ? 'compté' : (s?.raison || 'non compté')}
                        </Etat>
                      </span>
                    </span>
                  </button>
                  {/* La lecture n'a pas tout rendu : « Vérifier la lecture » sur ce document. */}
                  {onCompleter && estACompleter(d) && <span className="rangee-gestes"><Btn variant="success" onClick={() => onCompleter(d)}>Compléter</Btn></span>}
                </div>
                {ouvert && (
                  <div className="ach-detail">
                    <div className="ach-champs">
                      <label>
                        <span style={stF.label}>Date du document</span>
                        <input
                          type="date"
                          value={d.dateDocument || ''}
                          onChange={e => enregistrerDoc({ ...d, dateDocument: e.target.value || null })}
                          // Facture réglée : sa date est verrouillée en base pour qui ne règle pas
                          // les factures. Le libellé ne dit pas pourquoi : hors de ce droit,
                          // aucun statut de paiement n'apparaît dans le module.
                          disabled={!!d.regleLe && !canRegler}
                          title={d.regleLe && !canRegler ? 'Date verrouillée' : undefined}
                          style={{ ...stF.champ, ...(d.dateDocument ? {} : { borderColor: 'var(--warning-bd)' }) }}
                        />
                      </label>
                      <label>
                        <span style={stF.label}>Type de document</span>
                        <select value={d.typeDocument} onChange={e => enregistrerDoc({ ...d, typeDocument: e.target.value })} style={stF.champ}>
                          {TYPES_DOCUMENT.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
                        </select>
                      </label>
                      <label>
                        <span style={stF.label}>Périmètre</span>
                        <select value={(d.perimetre || '').trim() || 'Général'} onChange={e => enregistrerDoc({ ...d, perimetre: e.target.value })} style={stF.champ}>
                          {Array.from(new Set([...(perimetres || []), (d.perimetre || '').trim() || 'Général'])).map(p => <option key={p} value={p}>{p}</option>)}
                        </select>
                      </label>
                    </div>
                    {nbLignes > 0 && (
                      <ul className="ach-lignes">
                        {(d.lignes || []).map((l, i) => {
                          const r = rapprocherLigneDoc(l, ctx);
                          return (
                            <li key={i}>
                              <N>{l.libelle}</N>
                              <span className="num">
                                <N>{l.quantiteTotale != null ? `${qte(l.quantiteTotale)} ${l.uniteTotale}, ` : l.quantite != null ? `${l.quantite} colis, ` : ''}</N>
                                {l.montantLigne != null ? <N>CHF {chf(l.montantLigne)}</N> : <span>montant non lu</span>}
                              </span>
                              <span style={{ color: r.produit || r.mode === 'ignore' ? 'var(--text2)' : 'var(--warning-text)' }}>
                                {r.produit ? <><span>compté sur</span> <N>{r.produit.nom}</N></> : r.mode === 'ignore' ? 'ligne ignorée' : 'à rattacher'}
                                {canModifierDocs && (l.lien === 'manuel' || l.lien === 'ignore') && (
                                  <button type="button" className="ach-defaire" onClick={() => delier(normalizeName(l.libelle))}>Défaire ce choix</button>
                                )}
                              </span>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                    {!avecPieces.has(d.id) && <p>Aucune photo n’a été conservée pour ce document.</p>}
                    {d.nomFichier && <p data-no-translate="">{d.nomFichier}</p>}
                    <div className="module-actions">
                      {avecPieces.has(d.id) && <Btn onClick={() => setApercu(d)}>{libelleVoir(d)}</Btn>}
                      {/* Exclure, supprimer, délier : case « Modifier » du module (canModifierDocs). */}
                      {canModifierDocs && <Btn onClick={() => enregistrerDoc({ ...d, exclu: !d.exclu })}>{d.exclu ? 'Remettre dans le calcul' : 'Exclure du calcul'}</Btn>}
                      {/* Une facture réglée est une pièce comptable : la base refuse sa
                          suppression à qui n'a pas le droit de régler les factures. */}
                      {canModifierDocs && (d.regleLe && !canRegler
                        ? <span className="rangee-detail">Seule la direction peut supprimer cet élément.</span>
                        : <Btn variant="danger" onClick={() => supprimerDoc(d)}>Supprimer</Btn>)}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
        <Precisions titre="Documents comptés">
          <p>Par fournisseur, priorité aux factures, puis aux bons de livraison, puis aux commandes. Chaque livraison compte une seule fois.</p>
        </Precisions>
      </section>}

      {apercu && <VisionneusePieces doc={apercu} etabId={etabId} onClose={fermerApercu} />}
    </div>
  );
}

function lendemain(iso) {
  if (!iso) return '';
  const d = new Date(iso + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}
