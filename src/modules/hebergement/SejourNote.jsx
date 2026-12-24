import React from 'react';
import { Trash2 } from 'lucide-react';
import { Btn, Rangee } from '../../components/ui/index.jsx';
import { Fenetre } from '../../components/ui/Fenetres.jsx';
import { notify } from '../../components/toast/index.js';
import { zurichToday } from '../../utils/zurichTime.js';
import { Champ, DuAu, h } from './hotelUi.jsx';
import { verifierReportsSejour } from '../../services/noteChambreService.js';
import { ligneDeLaCaisse } from '../caisse/noteChambre.js';
import {
  TYPES_AUTOMATIQUES, TYPES_LIGNE, chf, dateCourte, libelleDe, lignesAutomatiques, nuitsDe, personnes, totauxNote,
} from './hotelData.js';

// ─────────────────────────────────────────────────────────────────────────────
// Note de séjour (lot H4) : les lignes d'un séjour, leurs totaux, et les
// gestes de la réception : calculer nuitées et taxes, ajouter un extra ou une
// remise, encaisser, imprimer la note. Le montant d'une ligne est calculé en
// base (quantité fois prix) ; la suppression d'une ligne est réservée à la
// direction et se confirme sur la ligne, une correction passe par une remise
// ou un extra. Un geste ouvert (ajouter une ligne, encaisser) prend la place
// de la note et le pied de la fenêtre : « Revenir » à gauche, son action à
// droite.
// ─────────────────────────────────────────────────────────────────────────────

const MOYENS = ['Carte', 'Espèces', 'Twint', 'Virement', 'Facture'];

export default function SejourNote({ sejour: s, chambre, tarif, reglages, occupants, lignes, peutGerer, peutSupprimer, etablissement, onClose, onLignesCaisse }) {
  const mesLignes = lignes.rows.filter((l) => l.sejourId === s.id);
  const totaux = totauxNote(mesLignes);
  const [mode, setMode] = React.useState(null); // 'ligne' | 'encaisser'
  const [f, setF] = React.useState({ type: 'extra', libelle: '', quantite: 1, prix: '', jour: zurichToday(), moyen: 'Carte', montant: '' });
  const [erreur, setErreur] = React.useState('');
  const [enCours, setEnCours] = React.useState(false);
  const [aSupprimer, setASupprimer] = React.useState(null); // id de la ligne à confirmer
  const champ = (k) => (ev) => setF((p) => ({ ...p, [k]: ev.target.value }));
  const dejaCalcule = mesLignes.some((l) => TYPES_AUTOMATIQUES.includes(l.type));
  const nuits = nuitsDe(s);

  // Lot 05 du panel : à l'ouverture, une seule fois, la contre-ligne de chaque
  // ticket de caisse annulé depuis son report.
  const verifie = React.useRef(null);
  const surLignesCaisse = React.useRef(onLignesCaisse);
  surLignesCaisse.current = onLignesCaisse;
  React.useEffect(() => {
    if (!peutGerer || !s?.id || verifie.current === s.id) return;
    verifie.current = s.id;
    verifierReportsSejour(s.id).then(({ data }) => {
      if (data > 0) { notify('Un ticket annulé à la caisse est retiré de la note.', 'info'); surLignesCaisse.current?.(); }
    });
  }, [peutGerer, s?.id]);

  const lancer = async (travail) => {
    setErreur('');
    setEnCours(true);
    const res = await travail();
    setEnCours(false);
    if (res?.error) { setErreur(res.error); return false; }
    return true;
  };

  // Nuitées et taxes : une première fois par la réception ; recalcul par la
  // direction seulement (les lignes automatiques existantes sont remplacées).
  const calculer = () => lancer(async () => {
    if (dejaCalcule) {
      for (const l of mesLignes.filter((x) => TYPES_AUTOMATIQUES.includes(x.type))) {
        const r = await lignes.supprimer(l.id);
        if (r.error) return r;
      }
    }
    const auto = lignesAutomatiques(s, tarif, reglages, occupants);
    if (!auto.length) return { error: 'Sur le séjour, choisissez un tarif ou un prix par nuit. Dans Réglages, précisez les taxes.' };
    for (const l of auto) {
      const r = await lignes.inserer({ sejour_id: s.id, ...l });
      if (r.error) return r;
    }
    notify('Les nuitées et taxes ont été calculées.', 'success');
    return { error: null };
  });

  const ajouterLigne = () => lancer(async () => {
    const prix = Number(String(f.prix).replace(',', '.'));
    const quantite = Number(String(f.quantite).replace(',', '.'));
    if (!f.libelle.trim()) return { error: 'Indiquez le libellé pour continuer.' };
    if (!(quantite > 0)) return { error: 'Indiquez une quantité positive.' };
    if (!Number.isFinite(prix)) return { error: 'Indiquez le prix pour continuer.' };
    const signe = f.type === 'remise' ? -Math.abs(prix) : Math.abs(prix);
    const r = await lignes.inserer({ sejour_id: s.id, jour: f.jour || zurichToday(), type: f.type, libelle: f.libelle.trim(), quantite, prix_unitaire: signe, tva_taux: f.type === 'extra' ? (reglages?.tvaTaux ?? null) : null });
    if (r.error) return r;
    notify('La ligne a été ajoutée.', 'success');
    setMode(null);
    setF((p) => ({ ...p, libelle: '', prix: '', quantite: 1 }));
    return { error: null };
  });

  const encaisser = () => lancer(async () => {
    const montant = Number(String(f.montant).replace(',', '.'));
    if (!(montant > 0)) return { error: 'Saisissez un montant positif pour cet encaissement.' };
    const r = await lignes.inserer({ sejour_id: s.id, jour: f.jour || zurichToday(), type: 'paiement', libelle: `Encaissement, ${f.moyen}`, quantite: 1, prix_unitaire: -montant, tva_taux: null });
    if (r.error) return r;
    notify('L’encaissement a été enregistré.', 'success');
    setMode(null);
    setF((p) => ({ ...p, montant: '' }));
    return { error: null };
  });

  const supprimer = (l) => lancer(async () => {
    const r = await lignes.supprimer(l.id);
    if (!r.error) { notify('La ligne a été supprimée.', 'success'); setASupprimer(null); }
    return r;
  });

  const imprimer = async () => {
    setErreur('');
    try {
      const { pdfUtils } = await import('../../services/pdf.js');
      await pdfUtils.exportNoteSejourPdf({
        hote: s.nomHote, chambre: chambre?.numero || '', arrivee: s.arrivee, depart: s.depart, nuits,
        personnes: `${personnes(s)} personne${personnes(s) > 1 ? 's' : ''}`,
        lignes: mesLignes.map((l) => ({ jour: l.jour, libelle: l.libelle, quantite: l.quantite, prixUnitaire: l.prixUnitaire, montant: l.montant })),
        total: totaux.total, encaisse: totaux.encaisse, solde: totaux.solde, tva: totaux.tva, tvaTaux: reglages?.tvaTaux,
        mention: reglages?.mentionNote || '',
      }, { etablissement, filename: `note-${(s.nomHote || 'sejour').toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${s.arrivee}.pdf` });
    } catch (e) {
      setErreur(e?.message || 'Nous n’avons pas pu lancer l’impression.');
    }
  };

  const ouvrirGeste = (quoi) => { setErreur(''); setASupprimer(null); setMode(quoi); };
  const revenir = <Btn onClick={() => ouvrirGeste(null)} style={{ marginRight: 'auto' }}>Revenir</Btn>;
  // Une note vide attend d'abord ses nuitées : c'est alors la seule action pleine.
  const aCalculer = peutGerer && !dejaCalcule;
  const pied = {
    note: (
      <>
        {mesLignes.length > 0 && <Btn onClick={imprimer} disabled={enCours} style={{ marginRight: 'auto' }}>Imprimer</Btn>}
        {peutGerer && <Btn onClick={() => ouvrirGeste('ligne')} disabled={enCours}>Ajouter une ligne</Btn>}
        {peutGerer && <Btn variant={aCalculer ? 'ghost' : 'primary'} onClick={() => ouvrirGeste('encaisser')} disabled={enCours}>Encaisser</Btn>}
      </>
    ),
    ligne: <>{revenir}<Btn variant="primary" onClick={ajouterLigne} disabled={enCours}>Ajouter la ligne</Btn></>,
    encaisser: <>{revenir}<Btn variant="primary" onClick={encaisser} disabled={enCours}>Enregistrer l’encaissement</Btn></>,
  };
  // Le type d'une ligne ne se lit que s'il n'est pas déjà dans son libellé.
  const typeUtile = (l) => {
    const type = libelleDe(TYPES_LIGNE, l.type);
    return !String(l.libelle || '').toLowerCase().startsWith(type.toLowerCase());
  };

  return (
    <Fenetre
      id="sejour-note"
      titre="Note de séjour"
      sousTitre={(
        <>
          <span data-no-translate>{s.nomHote}</span>
          {chambre ? <>, <span>chambre</span> <span data-no-translate>{chambre.numero}</span></> : null}
          , <DuAu du={s.arrivee} au={s.depart} />
        </>
      )}
      onClose={onClose}
      largeur={620}
      pied={pied[mode || 'note']}
    >
      {!mode && (
        <>
          {peutGerer && (aCalculer || peutSupprimer) && (
            <div className="hotel-note-tarif">
              <p className="phrase">
                {tarif ? <><span>Tarif</span> <span data-no-translate>{tarif.nom}</span></> : s.prixNuit != null ? <span>Prix convenu</span> : <span>Vous n’avez pas encore choisi de tarif pour ce séjour.</span>}
                {s.prixNuit != null || tarif ? <>, <span data-no-translate>CHF {chf(s.prixNuit != null ? s.prixNuit : tarif.prixNuit)}</span> <span>par nuit</span></> : null}
              </p>
              <Btn variant={aCalculer ? 'primary' : 'ghost'} onClick={calculer} disabled={enCours} ariaLabel={dejaCalcule ? 'Recalculer nuitées et taxes' : undefined}>
                {dejaCalcule ? 'Recalculer' : 'Calculer nuitées et taxes'}
              </Btn>
            </div>
          )}
          {peutGerer && dejaCalcule && !peutSupprimer && <p className="phrase">Nuitées et taxes calculées. Ajoutez une remise ou un extra, ou demandez un nouveau calcul à la direction.</p>}
          {mesLignes.length === 0 && <p className="phrase">Vous n’avez aucune ligne sur cette note.</p>}
          {mesLignes.length > 0 && (
            <div className="fenetre-bandes">
              <div className="bandes">
                {mesLignes.map((l) => (
                  <Rangee
                    key={l.id} brut titre={l.libelle} data-ligne-note={l.id}
                    detail={(
                      <>
                        <span data-no-translate>{dateCourte(l.jour)}</span>
                        {typeUtile(l) && <>, <span>{libelleDe(TYPES_LIGNE, l.type)}</span></>}
                        {l.quantite !== 1 && <>, <span data-no-translate>{l.quantite} x {chf(l.prixUnitaire)}</span></>}
                        {ligneDeLaCaisse(l) && <>, <span data-ligne-caisse="">caisse</span></>}
                      </>
                    )}
                    droite={aSupprimer === l.id ? null : <span data-no-translate>{chf(l.montant)}</span>}
                    geste={!peutSupprimer ? null : aSupprimer === l.id ? (
                      <span className="rangee-gestes">
                        <Btn onClick={() => setASupprimer(null)} disabled={enCours}>Annuler</Btn>
                        <Btn variant="danger" onClick={() => supprimer(l)} disabled={enCours}>Supprimer</Btn>
                      </span>
                    ) : (
                      <button type="button" className="picto picto--danger" onClick={() => { setErreur(''); setASupprimer(l.id); }} disabled={enCours} aria-label="Supprimer la ligne" title="Supprimer la ligne">
                        <Trash2 size={18} strokeWidth={1.75} aria-hidden="true" />
                      </button>
                    )}
                  />
                ))}
              </div>
            </div>
          )}
          <dl className="hotel-note-totaux">
            <div><dt>Total de la note</dt><dd data-no-translate>CHF {chf(totaux.total)}</dd></div>
            <div><dt>Encaissé</dt><dd data-no-translate>CHF {chf(totaux.encaisse)}</dd></div>
            <div data-solde=""><dt>Solde dû</dt><dd data-no-translate>CHF {chf(totaux.solde)}</dd></div>
          </dl>
          {totaux.tva > 0 && <p className="phrase"><span>dont TVA</span> <span data-no-translate>{String(reglages?.tvaTaux ?? '').replace('.', ',')} %</span> <span>sur l’hébergement :</span> <span data-no-translate>CHF {chf(totaux.tva)}</span></p>}
        </>
      )}

      {mode === 'ligne' && (
        <div style={h.grille}>
          <Champ label="Type">
            <select style={h.saisie} value={f.type} onChange={champ('type')}>
              {TYPES_LIGNE.filter((t) => t.id !== 'paiement').map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
            </select>
          </Champ>
          <Champ label="Jour"><input type="date" style={h.saisie} value={f.jour} onChange={champ('jour')} /></Champ>
          <Champ label="Libellé" large><input style={h.saisie} value={f.libelle} onChange={champ('libelle')} placeholder="Minibar, parking, massage…" autoFocus /></Champ>
          <Champ label="Quantité"><input type="number" min="0.01" step="0.01" inputMode="decimal" style={h.saisie} value={f.quantite} onChange={champ('quantite')} /></Champ>
          <Champ label="Prix unitaire (CHF)"><input type="number" step="0.05" inputMode="decimal" style={h.saisie} value={f.prix} onChange={champ('prix')} /></Champ>
        </div>
      )}
      {mode === 'encaisser' && (
        <>
          <div className="hotel-note-tarif">
            <p className="phrase"><span>Solde dû</span> <span data-no-translate>CHF {chf(totaux.solde)}</span></p>
            {totaux.solde > 0 && <Btn onClick={() => setF((p) => ({ ...p, montant: String(totaux.solde) }))}>Tout le solde</Btn>}
          </div>
          <div style={h.grille}>
            <Champ label="Montant encaissé (CHF)"><input type="number" step="0.05" min="0" inputMode="decimal" style={h.saisie} value={f.montant} onChange={champ('montant')} autoFocus /></Champ>
            <Champ label="Jour"><input type="date" style={h.saisie} value={f.jour} onChange={champ('jour')} /></Champ>
          </div>
          <div role="group" aria-label="Moyen">
            <p style={{ ...h.champLabel, margin: 0 }}>Moyen</p>
            <div className="touches touches--libres" style={{ '--case': '104px', marginTop: 6 }}>
              {MOYENS.map((m) => <button key={m} type="button" aria-pressed={f.moyen === m} onClick={() => setF((p) => ({ ...p, moyen: m }))}>{m}</button>)}
            </div>
          </div>
        </>
      )}
      {erreur && <p className="phrase" data-ton="danger" role="alert">{erreur}</p>}
    </Fenetre>
  );
}
