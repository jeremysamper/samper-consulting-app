import { useEffect, useRef, useState } from 'react';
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

// Pourquoi « Code PIN » n'est pas proposé (peut_inviter faux) : la base
// décide, la phrase reprend ses règles (précisions du contrat, 11.12.2026). Un
// patron entre par code seulement avec un facteur vérifié ; le code d'un
// patron vient du consultant ou de lui-même ; un patron invite qui ne
// travaille que dans ses maisons. La phrase du patron suit phraseDoubleAuth :
// les deux changent ensemble le jour où la double authentification s'ouvre aux
// patrons.
export function raisonSansCodePin(personne, moi) {
  if (personne?.role === 'patron') {
    return moi?.role === 'consultant' || String(moi?.id) === String(personne.id)
      ? "Pour un patron, le code PIN demande la double authentification, ouverte au consultant seul pour l'instant."
      : 'Seuls le consultant et ce patron peuvent créer son code.';
  }
  const miennes = (moi?.etablissementIds || []).map(String);
  if (moi?.role === 'patron' && (personne?.etablissementIds || []).some((id) => !miennes.includes(String(id)))) {
    return 'Cette personne travaille aussi dans une maison que vous ne dirigez pas. Son code vient du consultant.';
  }
  return 'Vous ne pouvez pas créer de code pour cette personne.';
}

function codeLisible(code) {
  const c = String(code || '');
  return c.length === 8 ? `${c.slice(0, 4)} ${c.slice(4)}` : c;
}

// Action « Code PIN » d'une personne : un code d'invitation à usage unique,
// valable 24 heures, montré une seule fois avec son heure d'expiration. Il
// remplace le précédent et efface le code PIN en cours de la personne.
// aal2 : la session porte la double authentification (sinon, la phrase).
// La fenêtre se ferme toujours, même pendant la création : un code arrivé
// après sa fermeture n'a été vu par personne, un message le dit.
export default function FenetreCodePin({ personne, etablissementId, aPin = false, aal2, role, onClose, onCree }) {
  const [etat, setEtat] = useState('intro');
  const [resultat, setResultat] = useState(null);
  const ouvert = useRef(true);
  useEffect(() => {
    ouvert.current = true;
    return () => { ouvert.current = false; };
  }, []);
  const nomComplet = [personne?.prenom, personne?.nom].filter(Boolean).join(' ');

  const creer = async () => {
    if (etat !== 'intro') return;
    setEtat('envoi');
    try {
      const r = await inviterPin(personne.id, etablissementId);
      onCree?.();
      if (!ouvert.current) {
        notify("Le code d'invitation a été créé, mais la fenêtre était fermée. Créez-en un nouveau pour l'afficher.", 'warning');
        return;
      }
      setResultat(r);
      setEtat('code');
    } catch (err) {
      if (ouvert.current) setEtat('intro');
      notify(messageRpcPin(err), 'error');
    }
  };

  const fin = resultat?.expireLe ? zurichDateHeure(resultat.expireLe) : null;

  const pied = etat === 'code'
    ? <button type="button" style={st.primaire} onClick={onClose}>Fermer</button>
    : (
      <>
        <button type="button" style={st.secondaire} onClick={onClose}>{etat === 'envoi' ? 'Fermer' : 'Annuler'}</button>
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
