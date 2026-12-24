import React from 'react';
import { dbService } from '../../services/dbService.js';
import { notifyLegacy } from '../../legacy/legacyApi.js';
import { Btn } from '../../components/ui/index.jsx';
import { Fenetre, st } from '../../components/ui/Fenetres.jsx';
import { jouer } from '../../utils/mouvement.js';
import { messageErreur } from '../../utils/messageErreur.js';
import { zurichToday } from '../../utils/zurichTime.js';

// Le nom et le jour d'une liste : à sa création (sans `liste`), ou pour les
// corriger. onEnregistree reçoit la liste telle que la base l'a gardée.
export default function FenetreListe({ liste = null, etabId, user, onClose, onEnregistree }) {
  const [nom, setNom] = React.useState(liste?.nom || '');
  const [jour, setJour] = React.useState(() => (liste ? String(liste.dateService || '').slice(0, 10) : zurichToday()));
  const [enCours, setEnCours] = React.useState(false);
  const champ = React.useRef(null);

  const enregistrer = async (e) => {
    e.preventDefault();
    if (!nom.trim()) {
      notifyLegacy('Donnez un nom à la liste.', 'warning');
      jouer(champ.current, 'secousse');
      champ.current?.focus();
      return;
    }
    setEnCours(true);
    try {
      onEnregistree(await dbService.getBridge().db.upsertMepListe({
        id: liste?.id, etablissementId: etabId, nom: nom.trim(), dateService: jour || null, createdBy: user?.id || null,
      }));
    } catch (erreur) {
      notifyLegacy(messageErreur(erreur, 'mise en place', 'Vos modifications n’ont pas été enregistrées.'), 'error');
      setEnCours(false);
    }
  };

  return (
    <Fenetre
      id="mep-liste" titre={liste ? 'Nom et date' : 'Nouvelle liste'} onClose={onClose}
      pied={<Btn variant="primary" type="submit" form="mep-liste-champs" disabled={enCours}>{liste ? 'Enregistrer' : 'Créer la liste'}</Btn>}
    >
      <form id="mep-liste-champs" style={st.corps} onSubmit={enregistrer}>
        <label>
          <span style={st.label}>Nom de la liste</span>
          <input ref={champ} style={st.champ} value={nom} onChange={(e) => setNom(e.target.value)} placeholder="Ex : Production week-end" autoFocus={!liste} />
        </label>
        <label>
          <span style={st.label}>Date de service</span>
          <input type="date" style={st.champ} value={jour} onChange={(e) => setJour(e.target.value)} />
        </label>
      </form>
    </Fenetre>
  );
}
