import { useEffect, useRef, useState } from 'react';
import { notify } from '../../components/toast/index.js';
import { Btn } from '../../components/ui/index.jsx';
import { Fenetre, st } from '../../components/ui/Fenetres.jsx';
import { effacerPin, inviterPin } from '../../services/postePartage.js';
import { zurichDateHeure } from '../../utils/zurichTime.js';
import { messageRpcPin, phraseGesteRefuse } from './messagesPin.js';

// Pourquoi « Code PIN » n'est pas proposé (peut_inviter faux) : la base
// décide, la phrase reprend ses règles (précisions du contrat, 11.12.2026). Le
// code d'un patron vient du consultant ou de lui-même ; un patron invite qui
// ne travaille que dans ses maisons. Un patron entre par code sans double
// authentification (décision du 11.12.2026).
export function raisonSansCodePin(personne, moi) {
  if (personne?.role === 'patron' && moi?.role !== 'consultant' && String(moi?.id) !== String(personne.id)) {
    return 'Seuls le consultant et ce patron peuvent créer son code.';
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
// remplace l'invitation précédente ; le code PIN en place reste valable jusqu'à
// ce que la personne en choisisse un autre. L'effacer tout de suite est un
// geste à part, qui se confirme.
// permis : la session peut créer un code (gestesPermis de postePartage.js) ;
// sinon, la phrase dit ce qui manque.
// La fenêtre se ferme toujours, même pendant la création : un code arrivé
// après sa fermeture n'a été vu par personne, un message le dit.
export default function FenetreCodePin({ personne, etablissementId, aPin = false, permis, role, onClose, onCree }) {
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
      notify(messageRpcPin(err, role), 'error');
    }
  };

  const effacer = async () => {
    if (etat !== 'effacer') return;
    setEtat('effacement');
    try {
      await effacerPin(personne.id, etablissementId);
      notify('Code PIN effacé.', 'success');
      onCree?.();
      if (ouvert.current) onClose();
    } catch (err) {
      if (ouvert.current) setEtat('effacer');
      notify(messageRpcPin(err, role), 'error');
    }
  };

  const fin = resultat?.expireLe ? zurichDateHeure(resultat.expireLe) : null;

  const pied = etat === 'code'
    ? <Btn variant="primary" onClick={onClose}>Fermer</Btn>
    : etat === 'effacer' || etat === 'effacement' ? (
      <>
        <Btn onClick={etat === 'effacement' ? onClose : () => setEtat('intro')}>{etat === 'effacement' ? 'Fermer' : 'Annuler'}</Btn>
        <Btn variant="danger" onClick={effacer} disabled={etat === 'effacement'}>{etat === 'effacement' ? 'Effacement…' : 'Effacer le code'}</Btn>
      </>
    ) : (
      <>
        <Btn onClick={onClose}>{etat === 'envoi' ? 'Fermer' : 'Annuler'}</Btn>
        {permis && (
          <Btn variant="primary" onClick={creer} disabled={etat === 'envoi'}>
            {etat === 'envoi' ? 'Création…' : 'Créer le code'}
          </Btn>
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
          <div style={st.remarque}>{aPin
            ? "Notez ce code, il ne s'affichera plus. Sur l'appareil, la personne touche son nom, « Code PIN oublié ? », puis « Code d'invitation »."
            : "Notez ce code, il ne s'affichera plus. Sur l'appareil, la personne touche son nom, puis saisit ce code."}</div>
        </>
      ) : etat === 'effacer' || etat === 'effacement' ? (
        <>
          <div style={s.ligne}>Cette personne ne pourra plus entrer ni pointer avec son code actuel. Ses sessions ouvertes par code se ferment.</div>
          <div style={st.remarque}>Son nom reste affiché. Elle choisira un nouveau code avec un code d&apos;invitation, ou dans Mon compte.</div>
        </>
      ) : (
        <>
          <div style={s.ligne}>Un code d&apos;invitation permet à cette personne de choisir son code à 4 chiffres. Le même code sert à entrer dans l&apos;app et à pointer à la borne.</div>
          <div style={st.remarque}>Il est valable 24 heures et ne sert qu&apos;une fois. Il remplace le code d&apos;invitation précédent.</div>
          {aPin && <div style={st.remarque}>Son code PIN actuel reste valable jusqu&apos;à ce qu&apos;elle en choisisse un autre.</div>}
          {aPin && permis && <Btn variant="danger" style={{ marginLeft: -8, justifySelf: 'start' }} disabled={etat === 'envoi'} onClick={() => setEtat('effacer')}>Effacer son code actuel</Btn>}
          {!permis && <p className="phrase" data-ton="warning" style={{ paddingBlock: 0 }}>{phraseGesteRefuse(role)}</p>}
        </>
      )}
    </Fenetre>
  );
}

const s = {
  code: { fontFamily: 'var(--font-num)', fontSize: 'var(--t6)', fontWeight: 'var(--g-chiffre)', letterSpacing: '0.12em', textAlign: 'center', color: 'var(--text)', padding: '8px 0' },
  ligne: { fontSize: 'var(--t2)', color: 'var(--text)', lineHeight: 1.5 },
};
