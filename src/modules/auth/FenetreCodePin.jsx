import { useState } from 'react';
import { notify } from '../../components/toast/index.js';
import { Fenetre, st } from '../../components/ui/Fenetres.jsx';
import { inviterPin } from '../../services/postePartage.js';
import { zurichDateHeure } from '../../utils/zurichTime.js';
import { messageRpcPin } from './messagesPin.js';

// La double authentification n'est ouverte qu'au consultant (décision du
// 29.10.2026, TotpRappel.jsx) : la phrase dit à chacun ce qu'il peut faire.
export function phraseDoubleAuth(role) {
  return role === 'consultant'
    ? 'Cette action demande la double authentification. Activez-la dans Mon compte, puis reconnectez-vous.'
    : "Cette action demande la double authentification, ouverte au consultant seul pour l'instant. Demandez-lui de la faire.";
}

function codeLisible(code) {
  const c = String(code || '');
  return c.length === 8 ? `${c.slice(0, 4)} ${c.slice(4)}` : c;
}

// Action « Code PIN » d'une personne : un code d'invitation à usage unique,
// valable 24 heures, montré une seule fois avec son heure d'expiration. Il
// remplace le précédent et efface le code PIN en cours de la personne.
// aal2 : la session porte la double authentification (sinon, la phrase).
export default function FenetreCodePin({ personne, etablissementId, aPin = false, aal2, role, onClose, onCree }) {
  const [etat, setEtat] = useState('intro');
  const [resultat, setResultat] = useState(null);
  const nomComplet = [personne?.prenom, personne?.nom].filter(Boolean).join(' ');

  const creer = async () => {
    if (etat !== 'intro') return;
    setEtat('envoi');
    try {
      const r = await inviterPin(personne.id, etablissementId);
      setResultat(r);
      setEtat('code');
      onCree?.();
    } catch (err) {
      setEtat('intro');
      notify(messageRpcPin(err), 'error');
    }
  };

  const fin = resultat?.expireLe ? zurichDateHeure(resultat.expireLe) : null;

  const pied = etat === 'code'
    ? <button type="button" style={st.primaire} onClick={onClose}>Fermer</button>
    : (
      <>
        <button type="button" style={st.secondaire} onClick={onClose}>Annuler</button>
        {aal2 && (
          <button type="button" style={st.primaire} onClick={creer} disabled={etat === 'envoi'}>
            {etat === 'envoi' ? 'Création…' : 'Créer le code'}
          </button>
        )}
      </>
    );

  return (
    <Fenetre id="code-pin" titre="Code PIN" sousTitre={<span data-no-translate="">{nomComplet}</span>} onClose={onClose} pied={pied}>
      {etat === 'code' ? (
        <>
          <div style={s.code} data-no-translate="">{codeLisible(resultat.code)}</div>
          {fin && (
            <div style={s.ligne}>
              <span>Valable jusqu&apos;au</span> <span data-no-translate="">{`${fin.date}, ${fin.heure}`}</span>
            </div>
          )}
          <div style={st.remarque}>Ce code ne s&apos;affichera plus. Donnez-le maintenant à la personne. Sur la tablette, elle touche « J&apos;ai un code d&apos;invitation ».</div>
        </>
      ) : (
        <>
          <div style={s.ligne}>Un code d&apos;invitation permet à cette personne de choisir son code à 4 chiffres sur la tablette.</div>
          <div style={st.remarque}>Il est valable 24 heures et ne sert qu&apos;une fois. Il remplace le code d&apos;invitation précédent.</div>
          {aPin && <div style={st.remarque}>Son code PIN actuel sera effacé, et ses sessions ouvertes par code se fermeront.</div>}
          {!aal2 && <div style={s.alerte}>{phraseDoubleAuth(role)}</div>}
        </>
      )}
    </Fenetre>
  );
}

const s = {
  code: { fontFamily: 'var(--font-num)', fontSize: 'var(--t6)', fontWeight: 'var(--g-chiffre)', letterSpacing: '0.12em', textAlign: 'center', color: 'var(--text)', padding: '8px 0' },
  ligne: { fontSize: 'var(--t2)', color: 'var(--text)', lineHeight: 1.5 },
  alerte: { borderLeftWidth: 2, borderLeftStyle: 'solid', borderLeftColor: 'var(--warning-bd)', paddingLeft: 12, fontSize: 'var(--t2)', color: 'var(--text)', lineHeight: 1.5 },
};
