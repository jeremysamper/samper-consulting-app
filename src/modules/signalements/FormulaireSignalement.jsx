import React from 'react';
import { Camera } from 'lucide-react';
import { st } from '../../components/ui/Fenetres.jsx';
import { Btn } from '../../components/ui/index.jsx';
import { notify } from '../../components/toast/index.js';
import { jouer } from '../../utils/mouvement.js';
import { LigneInterrupteur } from '../roles/Interrupteur.jsx';
import { GENRES, MESSAGE_MAX, MESSAGE_MIN, contexteAppareil, ecranDepart, peutBloquer } from './regles.js';
import { creerSignalement, messageSignalement, verifierPhoto } from './signalementsService.js';

// ─────────────────────────────────────────────────────────────────────────────
// Formulaire d'un signalement, posé dans la page pour l'équipe et dans une
// fenêtre pour le consultant. L'écran d'où vient la personne est déjà choisi ;
// l'appareil et la taille de l'écran partent avec le message, sans rien
// demander. Un envoi refusé garde tout ce qui a été écrit.
// ─────────────────────────────────────────────────────────────────────────────

const VIDE = { genre: 'bug', message: '', page: null, bloquant: false, fichier: null };

export function useFormulaire({ etabId, options, pageAvant, mode, onEnvoye }) {
  const [champs, setChamps] = React.useState(VIDE);
  const [enCours, setEnCours] = React.useState(false);
  const [erreur, setErreur] = React.useState(null);
  const messageRef = React.useRef(null);
  const monteRef = React.useRef(true);
  React.useEffect(() => { monteRef.current = true; return () => { monteRef.current = false; }; }, []);

  const page = champs.page ?? ecranDepart(pageAvant, options);
  const changer = (nouveaux) => { setErreur(null); setChamps((c) => ({ ...c, ...nouveaux })); };

  const envoyer = async () => {
    if (enCours) return;
    const message = champs.message.trim();
    if (message.length < MESSAGE_MIN) {
      setErreur('Écrivez votre message.');
      jouer(messageRef.current, 'secousse');
      messageRef.current?.focus();
      return;
    }
    setErreur(null);
    setEnCours(true);
    const { error } = await creerSignalement({
      etabId, genre: champs.genre, message, page, fichier: champs.fichier,
      bloquant: champs.bloquant && peutBloquer(champs.genre),
      contexte: contexteAppareil({ mode, langue: document.documentElement.lang || null }),
    });
    // Fenêtre fermée pendant l'envoi : l'issue arrive en message.
    if (!monteRef.current) {
      if (error) notify(messageSignalement(error), 'error');
      else { notify('Signalement envoyé.', 'success'); onEnvoye?.(); }
      return;
    }
    setEnCours(false);
    if (error) { setErreur(messageSignalement(error)); return; }
    setChamps(VIDE);
    notify('Signalement envoyé.', 'success');
    onEnvoye?.();
  };

  return { champs, page, options, changer, enCours, erreur, setErreur, envoyer, messageRef };
}

export function ChampsSignalement({ formulaire }) {
  const { champs, page, options, changer, enCours, erreur, setErreur, messageRef } = formulaire;
  const inputRef = React.useRef(null);
  const [apercu, setApercu] = React.useState(null);
  React.useEffect(() => {
    if (!champs.fichier) { setApercu(null); return undefined; }
    const url = URL.createObjectURL(champs.fichier);
    setApercu(url);
    return () => URL.revokeObjectURL(url);
  }, [champs.fichier]);

  const choisirPhoto = (e) => {
    const f = e.target.files?.[0] || null;
    e.target.value = '';
    if (!f) return;
    const refus = verifierPhoto(f);
    if (refus) setErreur(refus);
    else changer({ fichier: f });
  };

  const genre = GENRES.find((g) => g.id === champs.genre);
  return (
    <div className="sig-champs">
      <div className="sig-colonne">
        <div className="sig-champ">
          <span style={st.label}>Type</span>
          <div className="mots" role="group" aria-label="Type">
            {GENRES.map((g) => (
              <button key={g.id} type="button" aria-pressed={g.id === champs.genre} onClick={() => changer({ genre: g.id })}>{g.label}</button>
            ))}
          </div>
        </div>
        <label className="sig-champ">
          <span style={st.label}>Message</span>
          <textarea
            ref={messageRef} rows={5} maxLength={MESSAGE_MAX} value={champs.message} placeholder={genre.exemple}
            onChange={(e) => changer({ message: e.target.value })} style={{ ...st.champ, resize: 'vertical', lineHeight: 1.45 }}
          />
        </label>
      </div>
      <div className="sig-colonne">
        <label className="sig-champ">
          <span style={st.label}>Écran</span>
          <select value={page} onChange={(e) => changer({ page: e.target.value })} style={st.champ}>
            {options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
          </select>
        </label>
        <div className="sig-champ">
          <span style={st.label}>Photo ou capture d&apos;écran</span>
          <input ref={inputRef} type="file" accept="image/*" onChange={choisirPhoto} style={{ display: 'none' }} />
          <div className="sig-photo">
            {apercu && <img src={apercu} alt="" />}
            {champs.fichier ? (
              <span className="sig-photo-gestes">
                <Btn onClick={() => inputRef.current?.click()} disabled={enCours}>Changer la photo</Btn>
                <Btn onClick={() => changer({ fichier: null })} disabled={enCours}>Retirer la photo</Btn>
              </span>
            ) : (
              <Btn onClick={() => inputRef.current?.click()} disabled={enCours}><Camera size={18} strokeWidth={1.75} aria-hidden="true" /><span>Ajouter une photo</span></Btn>
            )}
          </div>
        </div>
        {peutBloquer(champs.genre) && (
          <LigneInterrupteur checked={champs.bloquant} onChange={() => changer({ bloquant: !champs.bloquant })} label="Bloque le travail">Bloque le travail</LigneInterrupteur>
        )}
      </div>
      {erreur && <p role="alert" className="phrase sig-erreur" data-ton="danger">{erreur}</p>}
    </div>
  );
}
