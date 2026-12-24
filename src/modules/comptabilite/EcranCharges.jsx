import React from 'react';
import { Plus } from 'lucide-react';
import EcranTache from '../../components/parcours/EcranTache.jsx';
import { BoutonActions, Fenetre, st as fs } from '../../components/ui/Fenetres.jsx';
import { Btn, Rangee } from '../../components/ui/index.jsx';
import { BandeauGestes } from '../../components/ui/Couleurs.jsx';
import { notify } from '../../components/toast/index.js';
import EtatAbsent from './EtatAbsent.jsx';
import FenetreCharge from './FenetreCharge.jsx';
import { cloreCharge, supprimerCharge } from './comptaService.js';
import { chargeActive, moyenneMensuelle, parPeriodicite } from './chargesFixes.js';
import { Chf, dateCH, pluriel, tauxTexte } from './comptaUi.jsx';

// ─────────────────────────────────────────────────────────────────────────────
// Charges fixes : saisies une fois, réparties sur chaque mois (D12). Un
// « Gérer » par ligne (Modifier, Arrêter à une date, Supprimer). Écriture :
// droit « Régler les factures » (factures_achat), comme en base.
// ─────────────────────────────────────────────────────────────────────────────

// ouvrirNouvelle (lot 5) : l'écran s'ouvre sur la fenêtre d'une charge neuve
// (manque « aucune charge fixe saisie » de l'accueil).
export default function EcranCharges({ etabId, charges, aujourdhui, peutEcrire, doublons, onRetour, onChange, ouvrirNouvelle = false }) {
  const [fenetre, setFenetre] = React.useState(() => (ouvrirNouvelle && peutEcrire ? { mode: 'nouvelle' } : null)); // { mode, charge }
  const fermer = React.useCallback(() => setFenetre(null), []);
  const [fin, setFin] = React.useState(aujourdhui);
  const [enCours, setEnCours] = React.useState(false);

  const absente = charges.status === 'absente';
  const lignes = React.useMemo(() => charges.lignes.slice().sort((a, b) => {
    const actA = chargeActive(a, aujourdhui) || a.debut > aujourdhui ? 0 : 1;
    const actB = chargeActive(b, aujourdhui) || b.debut > aujourdhui ? 0 : 1;
    return actA - actB || a.libelle.localeCompare(b.libelle, 'fr');
  }), [charges.lignes, aujourdhui]);
  const moyenne = moyenneMensuelle(charges.lignes, aujourdhui);

  const etat = absente || charges.status !== 'ready' ? null
    : <><span>{moyenne.n}</span> <span>{pluriel(moyenne.n, 'charge,', 'charges,')}</span> <Chf v={moyenne.ttc} /> <span>par mois en moyenne</span></>;

  async function agir(fn, succes) {
    if (enCours) return;
    setEnCours(true);
    try {
      const { error } = await fn();
      if (error) { notify(error, 'error'); return; }
      notify(succes, 'success');
      onChange?.();
      fermer();
    } finally {
      setEnCours(false);
    }
  }

  return (
    <EcranTache
      titre="Charges fixes"
      etat={etat}
      onRetour={onRetour}
      actions={peutEcrire && !absente && charges.status === 'ready'
        ? <Btn variant="primary" onClick={() => setFenetre({ mode: 'nouvelle' })}><Plus size={18} strokeWidth={1.75} aria-hidden="true" /><span>Ajouter une charge</span></Btn>
        : null}
    >
      {absente ? <EtatAbsent /> : charges.status === 'loading' ? <p className="phrase">Chargement…</p>
        : charges.status === 'error' ? <p className="phrase" data-ton="danger">Nous n’avons pas pu récupérer les charges pour l’instant. Nouvel essai en cours.</p>
          : (
            <div className="pile">
              <BandeauGestes
                titre="Doublons possibles"
                data-doublons=""
                lignes={doublons.map(d => ({
                  id: `${d.charge.id}-${d.facture.id}`, brut: true, titre: d.facture.fournisseurNom,
                  detail: <><span>Possible doublon avec une charge fixe :</span> <span>facture du</span> <span>{dateCH(d.facture.dateDocument)}</span></>,
                }))}
              />
              {!lignes.length && <p className="phrase">Ajoutez une première charge, comme le loyer ou une assurance. Jouanet la répartira par mois.</p>}
              <div className="bandes" data-charges="">
                {lignes.map((c) => {
                  const terminee = c.fin && c.fin < aujourdhui;
                  return (
                    <Rangee
                      key={c.id} brut titre={terminee ? <span style={{ color: 'var(--text2)' }}>{c.libelle}</span> : c.libelle} data-charge={c.id}
                      detail={(
                        <>
                          {c.tvaTaux ? <><span>TVA</span> <span>{tauxTexte(c.tvaTaux)}</span></> : <span>sans TVA</span>}
                          {c.debut > aujourdhui && <>, <span>dès le</span> <span>{dateCH(c.debut)}</span></>}
                          {c.fin && <>, <span>{terminee ? 'arrêtée le' : 'jusqu’au'}</span> <span>{dateCH(c.fin)}</span></>}
                          {c.fournisseur && <>, <span data-no-translate>{c.fournisseur}</span></>}
                        </>
                      )}
                      droite={<><Chf v={c.montant} /> <span className="rangee-detail">{parPeriodicite(c.periodicite)}</span></>}
                      geste={peutEcrire ? (
                        <BoutonActions
                          id={`compta-charge-${c.id}`}
                          label="Gérer"
                          style={fs.secondaire}
                          titre={c.libelle}
                          sections={[{
                            items: [
                              { titre: 'Modifier', detail: 'Montant, périodicité, TVA, dates.', onClick: () => setFenetre({ mode: 'modifier', charge: c }) },
                              !c.fin && { titre: 'Arrêter à une date', detail: 'La charge reste dans les mois passés.', onClick: () => { setFin(aujourdhui < c.debut ? c.debut : aujourdhui); setFenetre({ mode: 'arreter', charge: c }); } },
                              { titre: 'Supprimer', detail: 'Supprimée aussi des mois passés', danger: true, onClick: () => setFenetre({ mode: 'supprimer', charge: c }) },
                            ],
                          }]}
                        />
                      ) : null}
                    />
                  );
                })}
              </div>
            </div>
          )}

      {(fenetre?.mode === 'nouvelle' || fenetre?.mode === 'modifier') && (
        <FenetreCharge etabId={etabId} charge={fenetre.charge || null} aujourdhui={aujourdhui} onClose={fermer} onEnregistre={onChange} />
      )}

      {fenetre?.mode === 'arreter' && (
        <Fenetre
          id="compta-charge-arreter"
          titre="Arrêter la charge"
          sousTitre={fenetre.charge.libelle}
          onClose={fermer}
          pied={(
            <>
              <button type="button" style={fs.secondaire} onClick={fermer} disabled={enCours}>Annuler</button>
              <button
                type="button"
                style={{ ...fs.primaire, opacity: fin && fin >= fenetre.charge.debut && !enCours ? 1 : 0.5 }}
                disabled={!fin || fin < fenetre.charge.debut || enCours}
                onClick={() => agir(() => cloreCharge(fenetre.charge.id, fin), 'Charge arrêtée.')}
              >
                Enregistrer
              </button>
            </>
          )}
        >
          <label htmlFor="compta-charge-arret" style={fs.label}>Dernier jour compté</label>
          <input id="compta-charge-arret" type="date" style={{ ...fs.champ, minWidth: 200 }} value={fin} min={fenetre.charge.debut} onChange={e => setFin(e.target.value)} />
        </Fenetre>
      )}

      {fenetre?.mode === 'supprimer' && (
        <Fenetre
          id="compta-charge-supprimer"
          // titre-libre : formulation validée par Jérémy, 24.12.2026.
          titre="Voulez-vous supprimer cette charge ?"
          sousTitre={fenetre.charge.libelle}
          onClose={fermer}
          pied={(
            <>
              <button type="button" style={fs.secondaire} onClick={fermer} disabled={enCours}>Annuler</button>
              <Btn variant="danger" disabled={enCours} onClick={() => agir(() => supprimerCharge(fenetre.charge.id), 'La charge a été supprimée.')} style={{ minHeight: 44 }}>Supprimer</Btn>
            </>
          )}
        >
          <p style={fs.apercu}>Elle sera aussi retirée des mois passés. Pour l’arrêter seulement, indiquez une date de fin.</p>
        </Fenetre>
      )}
    </EcranTache>
  );
}
