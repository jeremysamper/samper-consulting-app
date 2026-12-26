import { useState } from 'react';
import { notify } from '../../components/toast/index.js';
import { Btn } from '../../components/ui/index.jsx';
import { Fenetre } from '../../components/ui/Fenetres.jsx';
import { getRoleInfo } from '../../data/demoData.js';
import { definirComptesMasques } from '../../services/postePartage.js';
import { messageRpcPin } from '../auth/messagesPin.js';
import { nomPersonne } from './equipePin.js';
import { useOuvert } from './useOuvert.js';

// Les comptes affichés d'un établissement, à la connexion et à la borne de
// pointage. Tous le sont d'office : la base ne garde que la liste des masqués,
// un compte neuf s'affiche donc seul. Elle refuse aussi l'entrée par code d'un
// compte masqué ; la personne garde son compte personnel et son code. Une
// personne masquée dans le Planning l'est ici aussi : elle se réaffiche là-bas.
export default function FenetreComptes({ etab, equipe, masques, auPlanning = [], onClose, onFait }) {
  const ouvert = useOuvert();
  const [caches, setCaches] = useState(() => new Set(masques));
  const [enCours, setEnCours] = useState(false);

  const basculer = (id) => setCaches((avant) => {
    const suite = new Set(avant);
    if (suite.has(id)) suite.delete(id); else suite.add(id);
    return suite;
  });

  const enregistrer = async () => {
    if (enCours) return;
    setEnCours(true);
    try {
      // Seules les personnes de la liste : un compte parti ne reste pas masqué.
      const suite = await definirComptesMasques(etab.id, equipe.map((p) => String(p.id)).filter((id) => caches.has(id)));
      notify('Les comptes affichés ont été enregistrés.', 'success');
      onFait(suite);
      if (ouvert.current) onClose();
    } catch (err) {
      if (ouvert.current) setEnCours(false);
      notify(messageRpcPin(err), 'error');
    }
  };

  return (
    <Fenetre
      id="comptes-affiches" titre="Comptes affichés" sousTitre={<span data-no-translate="">{etab.nom}</span>} onClose={onClose} largeur={500}
      pied={(
        <>
          <Btn onClick={onClose}>{enCours ? 'Fermer' : 'Annuler'}</Btn>
          <Btn variant="primary" onClick={enregistrer} disabled={enCours}>{enCours ? 'Enregistrement…' : 'Enregistrer'}</Btn>
        </>
      )}
    >
      <p className="phrase" style={{ paddingTop: 0 }}>Décochez une personne pour la masquer. Elle ne pourra plus entrer par code sur les appareils de l’établissement, ni pointer à la borne. Elle n’apparaîtra plus dans les messages privés.</p>
      <div className="cases">
        {equipe.map((p) => {
          const planning = auPlanning.includes(String(p.id));
          return (
            <label key={p.id} style={planning ? { cursor: 'default' } : undefined}>
              <input type="checkbox" checked={!planning && !caches.has(String(p.id))} disabled={planning} onChange={() => basculer(String(p.id))} />
              <span>
                <span data-no-translate="">{nomPersonne(p)}</span>
                <span className="cases-aide"><span>{getRoleInfo(p.role).label}</span>{planning ? <>, <span>masqué dans le Planning</span></> : !p.pin?.a_un_pin && <>, <span>sans code PIN</span></>}</span>
              </span>
            </label>
          );
        })}
      </div>
      {equipe.some((p) => auPlanning.includes(String(p.id))) && (
        <p className="phrase" style={{ paddingBottom: 0 }}>Pour afficher une personne masquée dans le Planning, ouvrez le Planning, puis « Gérer » et « Personnes masquées ».</p>
      )}
    </Fenetre>
  );
}
