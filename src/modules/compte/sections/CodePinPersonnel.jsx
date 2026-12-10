import { useState } from 'react';
import { Btn, Input } from '../../../components/ui/index.jsx';
import { changerMonPin } from '../../../services/postePartage.js';
import { messageChangerPin } from '../../auth/messagesPin.js';
import { Ligne, ui } from './reglagesUi.jsx';

// ─────────────────────────────────────────────────────────────────────────────
// Réglages > Mon compte : le code PIN des tablettes partagées (mode PIN,
// 10.12.2026). Seulement dans une session ouverte par mot de passe : la base
// refuse le changement à une session ouverte par code (SESSION_PIN). Le
// premier code passe par un code d'invitation remis par la direction. Le code
// part dans la requête et n'est gardé nulle part sur l'appareil.
// ─────────────────────────────────────────────────────────────────────────────

const chiffres = (valeur) => String(valeur || '').replace(/\D/g, '').slice(0, 4);

export default function CodePinPersonnel() {
  const [ouvert, setOuvert] = useState(false);
  const [code, setCode] = useState('');
  const [encore, setEncore] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const [message, setMessage] = useState(null);

  const fermer = () => {
    setOuvert(false);
    setCode('');
    setEncore('');
  };

  const enregistrer = async () => {
    if (code.length !== 4) { setMessage({ ok: false, texte: 'Le code compte 4 chiffres.' }); return; }
    if (code !== encore) { setMessage({ ok: false, texte: 'Les deux codes ne sont pas les mêmes.' }); return; }
    setEnvoi(true);
    const r = await changerMonPin(code);
    setEnvoi(false);
    if (r.ok) {
      setMessage({ ok: true, texte: 'Votre code PIN est changé.' });
      fermer();
      return;
    }
    setMessage({ ok: false, texte: messageChangerPin(r).texte });
  };

  return (
    <div style={ui.liste} data-reglage-ancre="code-pin">
      <Ligne colonne derniere titre="Code PIN" aide="Votre code à 4 chiffres pour entrer sur les tablettes partagées de la maison. Il ne sert pas à la borne de pointage.">
        {ouvert ? (
          <div style={st.formulaire}>
            <Input
              type="password" inputMode="numeric" autoComplete="off" maxLength={4}
              value={code} onChange={(e) => setCode(chiffres(e.target.value))}
              placeholder="Nouveau code" aria-label="Nouveau code" style={champStyle(code)}
            />
            <Input
              type="password" inputMode="numeric" autoComplete="off" maxLength={4}
              value={encore} onChange={(e) => setEncore(chiffres(e.target.value))}
              placeholder="Le même code" aria-label="Confirmer le code" style={champStyle(encore)}
            />
            <div style={st.actions}>
              <Btn variant="primary" onClick={enregistrer} disabled={envoi}>{envoi ? 'Enregistrement…' : 'Enregistrer'}</Btn>
              <Btn onClick={() => { fermer(); setMessage(null); }} disabled={envoi}>Annuler</Btn>
            </div>
          </div>
        ) : (
          <div style={st.actions}>
            <Btn onClick={() => { setOuvert(true); setMessage(null); }}>Changer mon code PIN</Btn>
          </div>
        )}
        {message ? <p role="status" style={{ ...st.message, color: message.ok ? 'var(--success-text)' : 'var(--danger-text)' }}>{message.texte}</p> : null}
      </Ligne>
    </div>
  );
}

// L'espacement des points ne vaut que pour le code saisi : le texte indicatif
// garde l'écriture courante et tient dans le champ.
const champStyle = (valeur) => (valeur
  ? { width: 150, fontSize: 'var(--t3)', letterSpacing: '0.3em' }
  : { width: 150, fontSize: 'var(--t2)' });

const st = {
  formulaire: { display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', marginTop: 8 },
  actions: { display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 },
  message: { margin: '8px 0 0', fontSize: 'var(--t2)' },
};
