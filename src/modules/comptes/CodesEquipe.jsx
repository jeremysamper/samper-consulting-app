import { useCallback, useEffect, useState } from 'react';
import { Btn, Compte, GroupeListe, Rangee } from '../../components/ui/index.jsx';
import { getRoleInfo } from '../../data/demoData.js';
import { zurichDateHeure } from '../../utils/zurichTime.js';
import FenetreCodePin, { raisonSansCodePin } from '../auth/FenetreCodePin.jsx';
import { messageRpcPin } from '../auth/messagesPin.js';
import { lireEquipePin, nomPersonne } from './equipePin.js';
import { useGestesPermis } from './useGestesPermis.js';

// Utilisateurs, pour un patron (Réglages > Comptes) : l'équipe de l'établissement
// ouvert et le code PIN de chacun. Les comptes et les droits restent au
// consultant (Roles.jsx). La base dit qui peut recevoir un code (peut_inviter).
export default function CodesEquipe({ user, etablissement }) {
  const etabId = etablissement?.id != null ? String(etablissement.id) : null;
  const { permis, sessionPin } = useGestesPermis(user);
  const [equipe, setEquipe] = useState(null);
  const [erreur, setErreur] = useState(null);
  const [choisie, setChoisie] = useState(null);

  const charger = useCallback(async () => {
    if (!etabId) return;
    try {
      setEquipe(await lireEquipePin(etabId));
      setErreur(null);
    } catch (err) {
      setErreur(messageRpcPin(err));
    }
  }, [etabId]);
  useEffect(() => { setEquipe(null); charger(); }, [charger]);

  if (!etabId) return <p className="phrase">Choisissez d’abord un établissement dans la barre du haut.</p>;

  const etatCode = (pin) => {
    if (pin?.a_un_pin) return <span>Code actif</span>;
    if (pin?.invitation_expire_le && Date.parse(pin.invitation_expire_le) > Date.now()) {
      const fin = zurichDateHeure(pin.invitation_expire_le);
      return <><span>Invitation valable jusqu’au</span> <span data-no-translate="">{`${fin.date}, ${fin.heure}`}</span></>;
    }
    return <span>Aucun code</span>;
  };

  return (
    <div className="pile">
      {sessionPin && <p className="phrase" data-ton="warning">Connectez-vous avec votre mot de passe pour créer un code.</p>}
      <GroupeListe titre={<Compte titre="Équipe" n={equipe ? equipe.length : ''} />} outils={erreur ? <Btn onClick={charger}>Réessayer</Btn> : null}>
        {erreur && <p role="alert" style={{ color: 'var(--danger-text)' }}>{erreur}</p>}
        {!erreur && equipe === null && <p role="status">Chargement…</p>}
        {equipe?.length === 0 && <p>Votre établissement ne compte encore aucun membre d’équipe.</p>}
        {equipe?.map((p) => {
          const invitable = !sessionPin && p.pin?.peut_inviter === true;
          return (
            <Rangee
              key={p.id} brut titre={nomPersonne(p)}
              detail={(
                <>
                  <span>{getRoleInfo(p.role).label}</span>, {etatCode(p.pin)}
                  {!invitable && !sessionPin && <span style={{ display: 'block' }}>{raisonSansCodePin(p, user)}</span>}
                </>
              )}
              geste={invitable ? <Btn onClick={() => setChoisie(p)}>Code PIN</Btn> : null}
            />
          );
        })}
      </GroupeListe>
      <p className="phrase">Chacun utilise le même code PIN pour entrer sur les appareils de l’établissement et pour pointer à la borne. Ce code reste valable tant que personne ne le change.</p>
      <p className="phrase">Vous pouvez gérer les comptes et les droits avec votre consultant.</p>
      {choisie && (
        <FenetreCodePin
          personne={choisie} etablissementId={etabId} aPin={Boolean(choisie.pin?.a_un_pin)} permis={permis} role={user?.role}
          onClose={() => setChoisie(null)} onCree={charger}
        />
      )}
    </div>
  );
}
