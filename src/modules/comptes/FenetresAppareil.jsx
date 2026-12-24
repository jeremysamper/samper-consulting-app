import { useState } from 'react';
import { notify } from '../../components/toast/index.js';
import { Btn, Input } from '../../components/ui/index.jsx';
import { Fenetre, st } from '../../components/ui/Fenetres.jsx';
import { renommerPoste, revoquerPoste } from '../../services/postePartage.js';
import { messageRpcPin } from '../auth/messagesPin.js';
import { useOuvert } from './useOuvert.js';

// Les gestes d'un appareil connecté à l'établissement (en base, un poste).
// Chaque fenêtre se ferme toujours, même pendant son écriture.

const NomAppareil = ({ poste }) => <span data-no-translate="">{poste.nom || 'Tablette'}</span>;

export function FenetreDeconnecter({ poste, role, onClose, onFait }) {
  const ouvert = useOuvert();
  const [enCours, setEnCours] = useState(false);
  const deconnecter = async () => {
    if (enCours) return;
    setEnCours(true);
    try {
      await revoquerPoste(poste.id);
      notify('Appareil déconnecté.', 'success');
      onFait();
      if (ouvert.current) onClose();
    } catch (err) {
      if (ouvert.current) setEnCours(false);
      notify(messageRpcPin(err, role), 'error');
    }
  };
  return (
    <Fenetre
      // titre-libre : formulation validée par Jérémy, 24.12.2026.
      id="appareil-deconnecter" titre="Voulez-vous déconnecter l’appareil ?" sousTitre={<NomAppareil poste={poste} />} onClose={onClose}
      pied={(
        <>
          <Btn onClick={onClose}>{enCours ? 'Fermer' : 'Annuler'}</Btn>
          <Btn variant="danger" disabled={enCours} onClick={deconnecter}>{enCours ? 'Déconnexion…' : 'Déconnecter'}</Btn>
        </>
      )}
    >
      <div style={st.apercu}>Les prénoms ne s’y affichent plus et les sessions ouvertes par code s’y ferment.</div>
    </Fenetre>
  );
}

// 60 caractères au plus ; un nom vide devient « Tablette », comme en base.
export function FenetreRenommer({ poste, onClose, onFait }) {
  const ouvert = useOuvert();
  const [nom, setNom] = useState(poste.nom || '');
  const [enCours, setEnCours] = useState(false);
  const enregistrer = async (e) => {
    e.preventDefault();
    if (enCours) return;
    setEnCours(true);
    try {
      await renommerPoste(poste.id, nom);
      notify('Appareil renommé.', 'success');
      onFait();
      if (ouvert.current) onClose();
    } catch (err) {
      if (ouvert.current) setEnCours(false);
      notify(messageRpcPin(err), 'error');
    }
  };
  return (
    <Fenetre
      id="appareil-renommer" titre="Renommer l'appareil" sousTitre={<NomAppareil poste={poste} />} onClose={onClose}
      pied={(
        <>
          <Btn onClick={onClose}>{enCours ? 'Fermer' : 'Annuler'}</Btn>
          <Btn type="submit" form="appareil-renommer-form" variant="primary" disabled={enCours}>{enCours ? 'Enregistrement…' : 'Enregistrer'}</Btn>
        </>
      )}
    >
      <form id="appareil-renommer-form" style={{ display: 'grid', gap: 6, minWidth: 0 }} onSubmit={enregistrer}>
        <label style={st.label} htmlFor="appareil-nom">Nom de l&apos;appareil</label>
        <Input id="appareil-nom" value={nom} onChange={(e) => setNom(e.target.value.slice(0, 60))} placeholder="Tablette cuisine" style={{ minHeight: 44, fontSize: 'var(--t2)' }} />
      </form>
    </Fenetre>
  );
}
