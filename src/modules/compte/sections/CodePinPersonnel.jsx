import { useEffect, useState } from 'react';
import { Btn, Input } from '../../../components/ui/index.jsx';
import { changerMonPin, etatDeMonPin } from '../../../services/postePartage.js';
import { zurichDateHeure } from '../../../utils/zurichTime.js';
import { messageChangerPin } from '../../auth/messagesPin.js';
import { Ligne } from './reglagesUi.jsx';

// ─────────────────────────────────────────────────────────────────────────────
// Réglages > Mon compte : le code PIN, un seul pour entrer sur les appareils de
// l'établissement et pour pointer à la borne (24.12.2026). Il vaut dans toutes
// les maisons de la personne et ne change que par un geste voulu : ici, ou avec
// un code d'invitation remis par la direction. Le premier se choisit ici aussi.
// Une session ouverte par code ne le change pas : la base la refuse
// (SESSION_PIN). Le code part dans la requête et n'est gardé nulle part sur
// l'appareil.
// ─────────────────────────────────────────────────────────────────────────────

const chiffres = (valeur) => String(valeur || '').replace(/\D/g, '').slice(0, 4);

export default function CodePinPersonnel({ sessionPin = false }) {
  const [etat, setEtat] = useState(null); // null : pas lu
  const [ouvert, setOuvert] = useState(false);
  const [code, setCode] = useState('');
  const [encore, setEncore] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const [message, setMessage] = useState(null);

  useEffect(() => {
    let actif = true;
    etatDeMonPin()
      .then((e) => { if (actif) setEtat(e); })
      .catch(() => { if (actif) setEtat({ illisible: true }); });
    return () => { actif = false; };
  }, []);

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
      setMessage({ ok: true, texte: 'Votre code PIN est enregistré.' });
      setEtat({ defini: true, maj_le: new Date().toISOString() });
      fermer();
      return;
    }
    const m = messageChangerPin(r);
    setMessage({ ok: false, texte: m.texte, valeur: m.valeur });
  };

  return (
    <div data-code-pin="">
      <Ligne colonne ancre="code-pin" titre="Code PIN" aide="Ce PIN à 4 chiffres sert à entrer sur les appareils de l’établissement et à pointer à la borne. Ne le partagez pas.">
        {!etat?.illisible && (
          <div style={st.etat}>
            {etat === null ? 'Chargement…' : etat.defini
              ? (etat.maj_le ? <><span>Code choisi le</span> <span data-no-translate="">{zurichDateHeure(etat.maj_le).date}</span></> : 'Code actif')
              : 'Vous n’avez pas encore de code.'}
          </div>
        )}
        {sessionPin ? (
          <p style={{ ...st.message, color: 'var(--text2)' }}>Pour changer votre code, connectez-vous avec votre mot de passe.</p>
        ) : ouvert ? (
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
            <Btn onClick={() => { setOuvert(true); setMessage(null); }} disabled={etat === null}>
              {etat && !etat.defini && !etat.illisible ? 'Choisir mon code PIN' : 'Changer mon code PIN'}
            </Btn>
          </div>
        )}
        {message ? (
          <p role="status" style={{ ...st.message, color: message.ok ? 'var(--success-text)' : 'var(--danger-text)' }}>
            <span>{message.texte}</span>{message.valeur ? <span data-no-translate=""> {message.valeur}</span> : null}
          </p>
        ) : null}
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
  etat: { fontSize: 'var(--t2)', color: 'var(--text)', lineHeight: 1.5 },
  formulaire: { display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', marginTop: 8 },
  actions: { display: 'flex', gap: '4px 18px', flexWrap: 'wrap' },
  message: { margin: '8px 0 0', fontSize: 'var(--t2)' },
};
