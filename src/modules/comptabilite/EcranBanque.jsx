import React from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import EcranTache from '../../components/parcours/EcranTache.jsx';
import { Btn, Compte, GroupeListe, Precisions, Rangee } from '../../components/ui/index.jsx';
import { BoutonActions, Fenetre, st as fs } from '../../components/ui/Fenetres.jsx';
import { notify } from '../../components/toast/index.js';
import EtatAbsent from './EtatAbsent.jsx';
import FenetreReleve from './FenetreReleve.jsx';
import FenetreChoixFacture from './FenetreChoixFacture.jsx';
import { DescFacture, Paiement } from './LigneBanque.jsx';
import { defaireRapprochement, ignorerLigne, rapprocher, regleeParLigne, supprimerReleve } from './comptaService.js';
import { decoderTexte } from '../../utils/lireClasseur.js';
import { apparier, etatBanque, lireReleve } from './rapprochement.js';
import { BandeauMontant, Chf, dateCH, pluriel } from './comptaUi.jsx';

// ─────────────────────────────────────────────────────────────────────────────
// Banque (droit « Régler les factures ») : import du relevé (camt.053 ou CSV
// de la banque), puis rapprochement des paiements avec les factures d'achat
// (règle D17). Rien ne s'écrit sans un geste : « Valider les rapprochements »
// pour les sûrs, « Confirmer » ou « Choisir la facture » pour les autres. Une
// facture encore à régler, rapprochée ici, est marquée réglée à la date de la
// ligne, par virement (comptaService.rapprocher) ; aucune autre colonne de la
// facture n'est écrite. Les encaissements (crédits) ne se rapprochent pas.
// Défaire un rapprochement qui avait réglé la facture propose de la remettre
// à régler (sinon elle sortirait de l'échéancier sans être payée). Un relevé
// importé par erreur se supprime avec ses lignes, s'il n'a aucun paiement
// rapproché. Un seul bouton plein à la fois : valider ce qui est sûr, sinon
// importer un relevé.
// ─────────────────────────────────────────────────────────────────────────────

const MESSAGE_CSV = 'CSV non reconnu. Téléchargez le relevé camt.053 depuis votre banque en ligne.';
const MESSAGE_XML = 'Ce fichier n’est pas un relevé camt.053. Dans votre banque en ligne, choisissez camt.053. Le format camt.054 sert aux notifications.';

// Texte d'un fichier : UTF-8, sinon Windows-1252 (anciens exports CSV).
async function texteFichier(fichier) {
  return decoderTexte(new Uint8Array(await fichier.arrayBuffer()));
}

// Une liste repliée : son nom et son compte ; ses lignes s'ouvrent dessous.
function Pli({ id, titre, n, ouvert, onBasculer, phrase = null, children }) {
  const Chevron = ouvert ? ChevronDown : ChevronRight;
  return (
    <>
      <Rangee
        avant={<Chevron size={18} strokeWidth={1.75} aria-hidden="true" style={{ flexShrink: 0 }} />}
        titre={titre} droite={n} onClick={onBasculer} aria-expanded={ouvert} data-section-banque={id}
      />
      {ouvert && phrase && <p>{phrase}</p>}
      {ouvert && children}
    </>
  );
}

export default function EcranBanque({ etabId, userId, releves, lignes, docs, onRetour, onChange }) {
  const inputRef = React.useRef(null);
  // { type: 'releve', releve, nomFichier } | { type: 'choix', ligne }
  // | { type: 'defaire', ligne, facture } | { type: 'supprimer', releve, n }
  const [fenetre, setFenetre] = React.useState(null);
  const [enCours, setEnCours] = React.useState(false);
  const [plis, setPlis] = React.useState({ encaissements: true, rapprochees: true, releves: true });
  const fermer = React.useCallback(() => setFenetre(null), []);

  const absente = releves.status === 'absente' || lignes.status === 'absente';
  const pret = releves.status === 'ready' && lignes.status === 'ready';
  const etat = etatBanque(releves.lignes, lignes.lignes);
  const paires = React.useMemo(() => apparier(lignes.lignes, docs), [lignes.lignes, docs]);
  const parId = React.useMemo(() => new Map((docs || []).map(d => [d.id, d])), [docs]);
  const rapprochees = React.useMemo(() => lignes.lignes
    .filter(l => l.documentId || l.ignoree)
    .sort((a, b) => b.dateOperation.localeCompare(a.dateOperation)), [lignes.lignes]);

  const etatTitre = !pret ? null
    : etat.dernier
      ? (
        <>
          <span>Relevé du</span> <span>{dateCH(etat.dernier.dateDebut)}</span> <span>au</span> <span>{dateCH(etat.dernier.dateFin)}</span>,{' '}
          <span>{etat.aRapprocher}</span> <span>{pluriel(etat.aRapprocher, 'paiement à rapprocher', 'paiements à rapprocher')}</span>
        </>
      )
      : 'Aucun relevé n’a été importé.';

  async function choisirFichier(e) {
    const fichier = e.target.files?.[0];
    e.target.value = '';
    if (!fichier) return;
    try {
      const releve = lireReleve(await texteFichier(fichier));
      if (releve.erreur === 'colonnes') { notify(MESSAGE_CSV, 'error'); return; }
      if (releve.erreur) { notify(MESSAGE_XML, 'error'); return; }
      if (!releve.lignes.length) { notify('Nous n’avons pu lire aucune ligne dans ce relevé.', 'warning'); return; }
      setFenetre({ type: 'releve', releve, nomFichier: fichier.name });
    } catch (err) {
      console.error('[comptabilité] lecture du relevé', err);
      notify('Nous n’avons pas pu lire votre fichier.', 'error');
    }
  }

  async function agir(fn, succes) {
    if (enCours) return false;
    setEnCours(true);
    try {
      const { error } = await fn();
      if (error) { notify(error, 'error'); return false; }
      if (succes) notify(succes, 'success');
      return true;
    } finally {
      setEnCours(false);
      onChange?.();
    }
  }

  const valider = () => agir(
    () => rapprocher(paires.surs.map(s => ({ ligne: s.ligne, facture: s.facture })), 'auto', userId),
    'Les rapprochements ont été enregistrés.',
  );
  const confirmer = (ligne, facture, mode = 'manuel') => agir(() => rapprocher([{ ligne, facture }], mode, userId), 'Rapprochement enregistré.');
  const ignorer = (ligne, oui = true) => agir(() => ignorerLigne(ligne.id, oui), oui ? 'Ligne ignorée.' : 'Ligne remise à rapprocher.');
  const defaire = (ligne) => {
    if (ligne.ignoree) return ignorer(ligne, false);
    const f = ligne.documentId ? parId.get(ligne.documentId) : null;
    // Facture réglée par ce rapprochement : on demande si elle repart à régler.
    if (regleeParLigne(f, ligne)) { setFenetre({ type: 'defaire', ligne, facture: f }); return undefined; }
    return agir(() => defaireRapprochement(ligne, f), 'Vous avez annulé le rapprochement.');
  };
  const defaireEtFermer = async (remettreARegler) => {
    const { ligne, facture } = fenetre;
    const ok = await agir(
      () => defaireRapprochement(ligne, facture, { remettreARegler }),
      remettreARegler ? 'Vous avez annulé le rapprochement. La facture apparaît à nouveau comme étant à régler.' : 'Vous avez annulé le rapprochement.',
    );
    if (ok) fermer();
  };
  const lignesDuReleve = (r) => lignes.lignes.filter(l => l.releveId === r.id);
  const demanderSuppression = (r) => {
    const siennes = lignesDuReleve(r);
    if (siennes.some(l => l.documentId)) { notify('Des paiements de ce relevé sont déjà rapprochés. Annulez d’abord ces rapprochements.', 'warning'); return; }
    setFenetre({ type: 'supprimer', releve: r, n: siennes.length });
  };
  const supprimer = async () => {
    const ok = await agir(() => supprimerReleve(fenetre.releve.id, lignes.lignes), 'Votre relevé a été supprimé.');
    if (ok) fermer();
  };
  const relevesTries = React.useMemo(() => releves.lignes.slice()
    .sort((a, b) => String(b.dateFin || '').localeCompare(String(a.dateFin || ''))), [releves.lignes]);

  const basculer = (id) => setPlis(p => ({ ...p, [id]: !p[id] }));
  const importer = !absente && pret
    ? <Btn variant={paires.surs.length ? 'ghost' : 'primary'} onClick={() => inputRef.current?.click()}>Importer un relevé</Btn>
    : null;

  return (
    <EcranTache
      titre="Banque"
      etat={etatTitre}
      onRetour={onRetour}
      actions={importer}
    >
      <input
        ref={inputRef}
        type="file"
        accept=".xml,.053,.csv,.txt,text/xml,application/xml,text/csv"
        style={{ display: 'none' }}
        onChange={choisirFichier}
        data-import-releve=""
      />
      {absente ? <EtatAbsent />
        : releves.status === 'error' || lignes.status === 'error'
          ? <p className="phrase" data-ton="danger">Nous n’avons pas pu récupérer les relevés pour l’instant. Nouvel essai en cours.</p>
          : !pret ? <p className="phrase">Chargement…</p>
            : !etat.dernier ? (
              <p className="phrase">Importez votre relevé bancaire camt.053 ou CSV. Pour chaque paiement, vérifiez la facture proposée et confirmez.</p>
            ) : (
              <div className="pile" data-banque="">
                {etat.dernier.soldeFin != null && (
                  <BandeauMontant titre="Solde du compte" sous={<><span>au</span> <span>{dateCH(etat.dernier.dateFin)}</span></>} valeur={etat.dernier.soldeFin} data-solde="" />
                )}
                {!etat.aRapprocher && <p className="phrase">Tous les paiements sont rapprochés.</p>}

                {paires.surs.length > 0 && (
                  <GroupeListe
                    data-section-banque="surs"
                    titre={<Compte titre="Rapprochements sûrs" n={paires.surs.length} />}
                    outils={(
                      <Btn variant="primary" onClick={valider} disabled={enCours} data-valider-surs="">
                        {paires.surs.length > 1
                          ? <span><span>Valider les</span> <span>{paires.surs.length}</span> <span>rapprochements</span></span>
                          : 'Valider le rapprochement'}
                      </Btn>
                    )}
                  >
                    {paires.surs.map(({ ligne, facture }) => <Paiement key={ligne.id} ligne={ligne} detail={<DescFacture facture={facture} />} data-sur={ligne.id} />)}
                  </GroupeListe>
                )}

                {paires.aConfirmer.length > 0 && (
                  <GroupeListe data-section-banque="confirmer" titre={<Compte titre="À confirmer" n={paires.aConfirmer.length} />}>
                    {paires.aConfirmer.map(({ ligne, facture, raisons }) => (
                      <Paiement
                        key={ligne.id} ligne={ligne} texte data-a-confirmer={ligne.id}
                        detail={(
                          <>
                            <span>Facture proposée :</span> <DescFacture facture={facture} />
                            <span style={{ display: 'block', color: 'var(--warning-text)' }}>
                              {raisons.map((r, i) => <React.Fragment key={r}>{i ? ' ; ' : ''}<span>{r}</span></React.Fragment>)}
                            </span>
                          </>
                        )}
                        geste={(
                          <span className="rangee-gestes">
                            <BoutonActions
                              id={`compta-paiement-${ligne.id}`} label="Autre choix" style={fs.secondaire} disabled={enCours} titre="Paiement"
                              sections={[{
                                items: [
                                  { titre: 'Choisir une autre facture', detail: 'La facture proposée n’est pas la bonne.', onClick: () => setFenetre({ type: 'choix', ligne }) },
                                  { titre: 'Ignorer ce paiement', detail: 'Un salaire, des frais bancaires ou un autre paiement sans facture.', onClick: () => ignorer(ligne) },
                                ],
                              }]}
                            />
                            <Btn variant="success" onClick={() => confirmer(ligne, facture)} disabled={enCours}>Confirmer</Btn>
                          </span>
                        )}
                      />
                    ))}
                  </GroupeListe>
                )}

                {paires.aLaMain.length > 0 && (
                  <GroupeListe data-section-banque="main" titre={<Compte titre="À rapprocher à la main" n={paires.aLaMain.length} />}>
                    {paires.aLaMain.map(ligne => (
                      <Paiement
                        key={ligne.id} ligne={ligne} texte data-a-la-main={ligne.id}
                        geste={(
                          <span className="rangee-gestes">
                            <Btn onClick={() => ignorer(ligne)} disabled={enCours} title="Un salaire, des frais bancaires ou un autre paiement sans facture.">Ignorer</Btn>
                            <Btn onClick={() => setFenetre({ type: 'choix', ligne })} disabled={enCours}>Choisir la facture</Btn>
                          </span>
                        )}
                      />
                    ))}
                  </GroupeListe>
                )}

                <GroupeListe>
                  {paires.entrees.length > 0 && (
                    <Pli id="encaissements" titre="Encaissements" n={paires.entrees.length} ouvert={!plis.encaissements} onBasculer={() => basculer('encaissements')} phrase="Vous ne pouvez pas rapprocher un encaissement d’une facture d’achat.">
                      {paires.entrees.map(ligne => <Paiement key={ligne.id} ligne={ligne} texte className="compta-sous" data-entree={ligne.id} />)}
                    </Pli>
                  )}
                  {rapprochees.length > 0 && (
                    <Pli id="rapprochees" titre="Rapprochées" n={rapprochees.length} ouvert={!plis.rapprochees} onBasculer={() => basculer('rapprochees')}>
                      {rapprochees.map((ligne) => {
                        const f = ligne.documentId ? parId.get(ligne.documentId) : null;
                        return (
                          <Paiement
                            key={ligne.id} ligne={ligne} className="compta-sous" data-rapprochee={ligne.id}
                            detail={ligne.ignoree ? <span>ignorée</span> : f ? <DescFacture facture={f} /> : <span>Nous n’avons pas retrouvé cette facture.</span>}
                            geste={<Btn onClick={() => defaire(ligne)} disabled={enCours}>Défaire</Btn>}
                          />
                        );
                      })}
                    </Pli>
                  )}
                  <Pli id="releves" titre="Relevés importés" n={relevesTries.length} ouvert={!plis.releves} onBasculer={() => basculer('releves')}>
                    {relevesTries.map((r) => {
                      const n = lignesDuReleve(r).length;
                      return (
                        <Rangee
                          key={r.id} className="compta-sous" data-releve={r.id}
                          titre={<><span>Relevé du</span> <span>{dateCH(r.dateDebut)}</span> <span>au</span> <span>{dateCH(r.dateFin)}</span></>}
                          detail={(
                            <>
                              {r.iban ? <><span data-no-translate>{r.iban}</span>, </> : null}
                              <span>{n}</span> <span>{pluriel(n, 'ligne', 'lignes')}</span>
                              {r.nomFichier ? <>, <span data-no-translate>{r.nomFichier}</span></> : null}
                            </>
                          )}
                          droite={r.soldeFin != null ? <Chf v={r.soldeFin} /> : null}
                          geste={<Btn variant="danger" onClick={() => demanderSuppression(r)} disabled={enCours}>Supprimer</Btn>}
                        />
                      );
                    })}
                  </Pli>
                </GroupeListe>

                <Precisions titre="Effets du rapprochement">
                  <p>La facture rapprochée est marquée réglée, à la date du relevé.</p>
                  <p>Annulez le rapprochement pour rétablir « à régler ». Les paiements saisis dans Factures & achats restent inchangés.</p>
                </Precisions>
              </div>
            )}

      {fenetre?.type === 'releve' && (
        <FenetreReleve
          etabId={etabId}
          releve={fenetre.releve}
          nomFichier={fenetre.nomFichier}
          lignesExistantes={lignes.lignes}
          onClose={fermer}
          onImporte={onChange}
        />
      )}
      {fenetre?.type === 'defaire' && (
        <Fenetre
          id="compta-banque-defaire"
          titre="Remettre la facture à régler ?"
          onClose={fermer}
          pied={(
            <>
              <button type="button" style={fs.secondaire} onClick={() => defaireEtFermer(false)} disabled={enCours}>Garder réglée</button>
              <button type="button" style={{ ...fs.primaire, opacity: enCours ? 0.5 : 1 }} onClick={() => defaireEtFermer(true)} disabled={enCours}>Remettre à régler</button>
            </>
          )}
        >
          <p style={{ ...fs.apercu, margin: 0 }}><DescFacture facture={fenetre.facture} /></p>
          <p style={{ ...fs.apercu, margin: 0 }}>
            <span>La Banque l’a marquée réglée le</span> <span>{dateCH(fenetre.ligne.dateOperation)}</span> <span>avec ce paiement. En cas d’erreur, remettez-la à régler.</span>
          </p>
        </Fenetre>
      )}
      {fenetre?.type === 'supprimer' && (
        <Fenetre
          id="compta-banque-supprimer"
          // titre-libre : formulation validée par Jérémy, 24.12.2026.
          titre="Voulez-vous supprimer ce relevé ?"
          onClose={fermer}
          pied={(
            <>
              <button type="button" style={fs.secondaire} onClick={fermer} disabled={enCours}>Annuler</button>
              <Btn variant="danger" disabled={enCours} onClick={supprimer} style={{ minHeight: 44 }}>Supprimer</Btn>
            </>
          )}
        >
          <p style={{ ...fs.apercu, margin: 0 }}>
            <span>Relevé du</span> <span>{dateCH(fenetre.releve.dateDebut)}</span> <span>au</span> <span>{dateCH(fenetre.releve.dateFin)}</span>
            {fenetre.releve.iban ? <>, <span data-no-translate>{fenetre.releve.iban}</span></> : null}
          </p>
          <p style={{ ...fs.apercu, margin: 0 }}>
            <span>{fenetre.n}</span> <span>{pluriel(fenetre.n, 'ligne disparaît de la Banque. Les factures ne changent pas.', 'lignes disparaissent de la Banque. Les factures ne changent pas.')}</span>
          </p>
        </Fenetre>
      )}
      {fenetre?.type === 'choix' && (
        <FenetreChoixFacture
          ligne={fenetre.ligne}
          docs={docs}
          lignes={lignes.lignes}
          enCours={enCours}
          onClose={fermer}
          onChoisir={async (facture) => { if (await confirmer(fenetre.ligne, facture)) fermer(); }}
        />
      )}
    </EcranTache>
  );
}
