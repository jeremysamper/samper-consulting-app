import React from 'react';
import { Camera, FileText } from 'lucide-react';
import { Fenetre, st } from '../../components/ui/Fenetres.jsx';
import { Btn } from '../../components/ui/index.jsx';
import { notify } from '../../components/toast/index.js';
import { zurichToday } from '../../utils/zurichTime.js';
import { userDisplayName } from '../../utils/userDisplay.js';
import { STATUT_A_TRAITER, STATUT_TRAITE, chf, dateSuisse, droitsSurNote, lireMontant } from './regles.js';
import {
  TYPES_ACCEPTES, changerStatut, creerNote, estPdf, lienPhoto, messageNote, modifierNote, supprimerNote, verifierFichier,
} from './notesFraisService.js';

// ─────────────────────────────────────────────────────────────────────────────
// Fenêtre d'une note de frais : nouvelle note (photo du ticket, total, date,
// commerce), ou note existante (la lire, la corriger, la passer traitée, la
// retirer selon les droits).
//
// Pendant une écriture, « Enregistrer » est éteint mais la fenêtre se ferme
// toujours : le bouton du pied dit alors « Fermer », l'écriture continue et
// son issue arrive en message. Le parent relit seulement ; c'est la fenêtre
// qui se ferme après un enregistrement, si elle est encore ouverte.
// ─────────────────────────────────────────────────────────────────────────────

export default function FenetreNote({ note, etabId, userId, gere, onClose, onEcrit }) {
  const nouvelle = !note;
  const droits = nouvelle ? { modifier: true, supprimer: false, traiter: false } : droitsSurNote(note, { userId, gere });
  const lectureSeule = !droits.modifier;

  const [montant, setMontant] = React.useState(note ? note.montant.toFixed(2) : '');
  const [dateTicket, setDateTicket] = React.useState(note?.dateTicket || zurichToday());
  const [libelle, setLibelle] = React.useState(note?.libelle || '');
  const [fichier, setFichier] = React.useState(null);
  const [apercu, setApercu] = React.useState(null);
  const [sansPhoto, setSansPhoto] = React.useState(false);
  // Lien signé de la photo déjà envoyée : undefined pendant la lecture, null
  // s'il n'a pas pu être obtenu.
  const [lienExistant, setLienExistant] = React.useState(undefined);
  const [enCours, setEnCours] = React.useState(false);
  const [erreur, setErreur] = React.useState(null);
  const [confirmeSuppr, setConfirmeSuppr] = React.useState(false);
  const inputRef = React.useRef(null);
  const ouvertRef = React.useRef(true);
  React.useEffect(() => () => { ouvertRef.current = false; }, []);

  React.useEffect(() => {
    let vivant = true;
    setLienExistant(undefined);
    if (note?.photoPath) lienPhoto(note.photoPath).then((u) => { if (vivant) setLienExistant(u || null); });
    return () => { vivant = false; };
  }, [note?.photoPath]);

  // Aperçu du fichier choisi, libéré quand il change.
  React.useEffect(() => {
    if (!fichier || estPdf(fichier)) { setApercu(null); return undefined; }
    const url = URL.createObjectURL(fichier);
    setApercu(url);
    return () => URL.revokeObjectURL(url);
  }, [fichier]);

  const choisirFichier = (e) => {
    const f = e.target.files?.[0] || null;
    e.target.value = '';
    if (!f) return;
    const refus = verifierFichier(f);
    if (refus) { setErreur(refus); return; }
    setErreur(null);
    setFichier(f);
    setSansPhoto(false);
  };

  const enregistrer = async () => {
    if (enCours || lectureSeule) return;
    const valeur = lireMontant(montant);
    if (valeur == null) { setErreur('Indiquez le total du ticket, par exemple 24.50.'); return; }
    if (!dateTicket) { setErreur('Indiquez la date du ticket.'); return; }
    setErreur(null);
    setEnCours(true);
    const champs = { montant: valeur, dateTicket, libelle: libelle.trim(), fichier, sansPhoto };
    const { error } = nouvelle
      ? await creerNote({ etabId, ...champs })
      : await modifierNote(note, champs);
    onEcrit?.();
    if (!ouvertRef.current) {
      // Fenêtre fermée pendant l'écriture : son issue arrive en message, qui
      // nomme la note par son montant.
      if (error) notify(`La note de CHF ${chf(valeur)} n'a pas été enregistrée. ${messageNote(error)}`, 'error');
      else notify(`Note de CHF ${chf(valeur)} enregistrée.`, 'success');
      return;
    }
    setEnCours(false);
    if (error) { setErreur(messageNote(error)); return; }
    notify(nouvelle ? "Note enregistrée. Elle attend d'être traitée." : 'Note enregistrée.', 'success');
    onClose();
  };

  const basculer = async () => {
    if (enCours || !droits.traiter) return;
    setEnCours(true);
    setErreur(null);
    const versTraitee = note.statut !== STATUT_TRAITE;
    const { error } = await changerStatut(note, versTraitee ? STATUT_TRAITE : STATUT_A_TRAITER);
    onEcrit?.();
    if (!ouvertRef.current) {
      if (error) notify(`La note de CHF ${chf(note.montant)} n'a pas changé de section. ${messageNote(error)}`, 'error');
      return;
    }
    setEnCours(false);
    if (error) { setErreur(messageNote(error)); return; }
    notify(versTraitee ? 'La note est traitée.' : 'La note est de nouveau à traiter.', 'success');
    onClose();
  };

  const supprimer = async () => {
    if (enCours || !droits.supprimer) return;
    if (!confirmeSuppr) { setConfirmeSuppr(true); return; }
    setEnCours(true);
    setErreur(null);
    const { error } = await supprimerNote(note);
    onEcrit?.();
    if (!ouvertRef.current) {
      if (error) notify(`La note de CHF ${chf(note.montant)} n'a pas été supprimée. ${messageNote(error)}`, 'error');
      else notify(`Note de CHF ${chf(note.montant)} supprimée.`, 'success');
      return;
    }
    setEnCours(false);
    setConfirmeSuppr(false);
    if (error) { setErreur(messageNote(error)); return; }
    notify('Note supprimée.', 'success');
    onClose();
  };

  const photoVisible = Boolean(fichier || (!sansPhoto && note?.photoPath));
  const pdf = fichier ? estPdf(fichier) : estPdf(note?.photoPath);
  const image = fichier ? apercu : lienExistant;

  const pied = (
    <>
      {!nouvelle && droits.supprimer && (
        <Btn variant="danger" onClick={supprimer} disabled={enCours} style={{ marginRight: 'auto' }}>
          {confirmeSuppr ? 'Confirmer la suppression' : 'Supprimer'}
        </Btn>
      )}
      <button type="button" style={st.secondaire} onClick={onClose}>
        {enCours || lectureSeule ? 'Fermer' : 'Annuler'}
      </button>
      {!lectureSeule && (
        <button type="button" style={{ ...st.primaire, ...(enCours ? { opacity: 0.65, cursor: 'default' } : null) }} onClick={enregistrer} disabled={enCours}>
          {enCours ? 'Enregistrement…' : 'Enregistrer'}
        </button>
      )}
    </>
  );

  return (
    <Fenetre
      id="note-frais"
      titre={nouvelle ? 'Nouvelle note de frais' : 'Note de frais'}
      sousTitre={nouvelle ? 'Photographiez le ticket, puis notez son total.' : null}
      onClose={onClose}
      largeur={480}
      pied={pied}
    >
      <input ref={inputRef} type="file" accept={TYPES_ACCEPTES} onChange={choisirFichier} style={{ display: 'none' }} />

      {/* Photo du ticket */}
      {photoVisible ? (
        <div style={s.photoBloc}>
          {pdf ? (
            <a href={fichier ? undefined : (lienExistant || undefined)} target="_blank" rel="noreferrer" style={s.tuile}>
              <FileText size={22} strokeWidth={1.75} aria-hidden="true" />
              <span data-no-translate>{fichier ? fichier.name : 'PDF'}</span>
            </a>
          ) : image ? (
            <a href={fichier ? undefined : image} target="_blank" rel="noreferrer" style={s.photoLien}>
              <img src={image} alt="Photo du ticket" style={s.photo} />
            </a>
          ) : (
            <div style={s.tuile}>{image === undefined ? 'Chargement de la photo…' : "La photo n'a pas pu être affichée."}</div>
          )}
          {!lectureSeule && (
            <div style={s.photoActions}>
              <Btn small onClick={() => inputRef.current?.click()} disabled={enCours}>Changer la photo</Btn>
              <Btn small onClick={() => { setFichier(null); setSansPhoto(true); }} disabled={enCours}>Retirer la photo</Btn>
            </div>
          )}
        </div>
      ) : lectureSeule ? (
        <div style={s.tuile}>Aucune photo pour ce ticket.</div>
      ) : (
        <button type="button" style={s.prendre} onClick={() => inputRef.current?.click()} disabled={enCours}>
          <span style={s.prendreCercle} aria-hidden="true"><Camera size={22} strokeWidth={1.75} /></span>
          <span style={s.prendreTitre}>Photographier le ticket</span>
          <span style={s.prendreDetail}>ou choisir une photo, un PDF</span>
        </button>
      )}

      {lectureSeule ? (
        <div style={s.resume}>
          <Ligne libelle="Total du ticket" valeur={`CHF ${chf(note.montant)}`} fort />
          <Ligne libelle="Date du ticket" valeur={dateSuisse(note.dateTicket)} />
          {note.libelle ? <Ligne libelle="Commerce ou objet" valeur={note.libelle} /> : null}
        </div>
      ) : (
        <>
          <label style={s.champ}>
            <span style={st.label}>Total du ticket (CHF)</span>
            <input
              type="text"
              inputMode="decimal"
              value={montant}
              onChange={(e) => setMontant(e.target.value)}
              placeholder="0.00"
              style={{ ...st.champ, fontFamily: 'var(--font-num)', fontSize: 'var(--t4)' }}
            />
          </label>
          <div style={s.deuxChamps}>
            {/* Côte à côte dans la fenêtre de l'ordinateur, l'un sous l'autre au téléphone. */}
            <label style={{ ...s.champ, flex: '1 1 140px' }}>
              <span style={st.label}>Date du ticket</span>
              <input type="date" value={dateTicket || ''} max={zurichToday()} onChange={(e) => setDateTicket(e.target.value)} style={st.champ} />
            </label>
            <label style={{ ...s.champ, flex: '2 1 185px' }}>
              <span style={st.label}>Commerce ou objet (facultatif)</span>
              <input type="text" value={libelle} maxLength={160} onChange={(e) => setLibelle(e.target.value)} placeholder="Ex. Migros, fleurs de la salle" style={st.champ} />
            </label>
          </div>
        </>
      )}

      {/* Qui l'a saisie, et où elle en est */}
      {!nouvelle && (
        <div style={s.etat}>
          <div style={s.resume}>
            <Ligne libelle="Saisie par" valeur={userDisplayName(note.creePar)} />
            {note.statut === STATUT_TRAITE ? (
              <>
                <Ligne libelle="Traitée le" valeur={dateSuisse(note.traiteLe ? note.traiteLe.slice(0, 10) : '')} />
                {note.traitePar ? <Ligne libelle="Traitée par" valeur={userDisplayName(note.traitePar)} /> : null}
              </>
            ) : (
              <span style={s.attente}>Elle attend d'être traitée.</span>
            )}
          </div>
          {droits.traiter && (
            <Btn variant={note.statut === STATUT_TRAITE ? 'ghost' : 'success'} onClick={basculer} disabled={enCours}>
              {note.statut === STATUT_TRAITE ? 'Remettre à traiter' : 'Marquer traitée'}
            </Btn>
          )}
        </div>
      )}

      {erreur && <div role="alert" style={s.erreur}>{erreur}</div>}
    </Fenetre>
  );
}

// Un libellé et sa valeur : le libellé se traduit, la valeur (nom, date,
// montant, commerce) reste telle quelle.
function Ligne({ libelle, valeur, fort = false }) {
  return (
    <div style={s.ligne}>
      <span style={s.ligneLibelle}>{libelle}</span>
      <span data-no-translate style={fort ? s.ligneFort : s.ligneValeur}>{valeur}</span>
    </div>
  );
}

const s = {
  photoBloc: { display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'stretch' },
  photoLien: { display: 'block', borderRadius: 'var(--r)', overflow: 'hidden', background: 'var(--piste)' },
  photo: { display: 'block', width: '100%', maxHeight: 280, objectFit: 'contain' },
  photoActions: { display: 'flex', gap: 8, flexWrap: 'wrap' },
  tuile: { display: 'flex', alignItems: 'center', gap: 10, minHeight: 52, padding: '12px 16px', borderRadius: 'var(--r)', background: 'var(--piste)', color: 'var(--text2)', textDecoration: 'none', fontSize: 'var(--t2)', overflowWrap: 'anywhere', boxSizing: 'border-box' },
  prendre: {
    display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, width: '100%', padding: '22px 16px',
    borderRadius: 'var(--r-lg)', borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--rule-soft)',
    background: 'var(--piste)', color: 'var(--text)', cursor: 'pointer', fontFamily: 'var(--font)',
  },
  prendreCercle: { width: 48, height: 48, borderRadius: '50%', background: 'var(--surface)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text)' },
  prendreTitre: { fontSize: 'var(--t2)', fontWeight: 'var(--g3)' },
  prendreDetail: { fontSize: 'var(--t1)', color: 'var(--text2)' },
  champ: { display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0, flex: 1 },
  deuxChamps: { display: 'flex', gap: 12, flexWrap: 'wrap' },
  resume: { display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 },
  ligne: { display: 'flex', gap: 8, alignItems: 'baseline', flexWrap: 'wrap', fontSize: 'var(--t2)' },
  ligneLibelle: { color: 'var(--text2)', fontSize: 'var(--t1)', minWidth: 110 },
  ligneValeur: { color: 'var(--text)', overflowWrap: 'anywhere' },
  ligneFort: { color: 'var(--text)', fontFamily: 'var(--font-num)', fontSize: 'var(--t4)' },
  etat: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', padding: '12px 14px', borderRadius: 'var(--r)', background: 'var(--piste)' },
  attente: { fontSize: 'var(--t1)', color: 'var(--text2)' },
  erreur: { fontSize: 'var(--t1)', color: 'var(--danger-text)', lineHeight: 1.4 },
};
