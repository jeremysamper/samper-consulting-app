import { useEffect, useState } from 'react';
import { notify } from '../../components/toast/index.js';
import { Btn, Input } from '../../components/ui/index.jsx';
import { Fenetre, st } from '../../components/ui/Fenetres.jsx';
import { definirComptesAffiches, renommerPoste, revoquerPoste } from '../../services/postePartage.js';
import { messageRpcPin } from '../auth/messagesPin.js';
import { lireEquipePin, nomPersonne } from './equipePin.js';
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

// Les prénoms proposés sur un appareil : « Tout le monde » par défaut (null), ou
// une liste choisie. La base ferme aussi l'entrée aux comptes non choisis.
export function FenetreComptes({ etablissementId, poste, onClose, onFait }) {
  const ouvert = useOuvert();
  const initiaux = Array.isArray(poste.comptes_affiches) ? poste.comptes_affiches.map(String) : null;
  const [equipe, setEquipe] = useState(null);
  const [tous, setTous] = useState(initiaux === null);
  const [choisis, setChoisis] = useState(() => new Set(initiaux || []));
  const [enCours, setEnCours] = useState(false);
  const [message, setMessage] = useState(null);

  useEffect(() => {
    let actif = true;
    lireEquipePin(etablissementId)
      .then((liste) => { if (actif) setEquipe(liste); })
      .catch((err) => { if (actif) { setEquipe([]); setMessage(messageRpcPin(err)); } });
    return () => { actif = false; };
  }, [etablissementId]);

  const basculer = (id) => {
    setMessage(null);
    setChoisis((avant) => {
      const suite = new Set(avant);
      if (suite.has(id)) suite.delete(id); else suite.add(id);
      return suite;
    });
  };

  const enregistrer = async () => {
    if (!tous && choisis.size === 0) {
      setMessage('Choisissez au moins une personne, ou « Tout le monde ».');
      return;
    }
    if (enCours) return;
    setEnCours(true);
    try {
      await definirComptesAffiches(poste.id, tous ? null : [...choisis]);
      notify('Les comptes affichés ont été enregistrés.', 'success');
      onFait();
      if (ouvert.current) onClose();
    } catch (err) {
      if (ouvert.current) setEnCours(false);
      notify(messageRpcPin(err), 'error');
    }
  };

  return (
    <Fenetre
      id="appareil-comptes" titre="Comptes affichés" sousTitre={<NomAppareil poste={poste} />} onClose={onClose} largeur={500}
      pied={(
        <>
          <Btn onClick={onClose}>{enCours ? 'Fermer' : 'Annuler'}</Btn>
          <Btn variant="primary" onClick={enregistrer} disabled={enCours}>{enCours ? 'Enregistrement…' : 'Enregistrer'}</Btn>
        </>
      )}
    >
      <div className="cases cases--une">
        <label>
          <input type="checkbox" checked={tous} onChange={(e) => { setTous(e.target.checked); setMessage(null); }} />
          <span>Tout le monde<span className="cases-aide">Chaque personne de l’établissement qui a un code PIN.</span></span>
        </label>
      </div>
      {!tous && equipe === null && <p className="phrase" role="status">Chargement…</p>}
      {!tous && equipe?.length > 0 && (
        <div className="cases">
          {equipe.map((p) => (
            <label key={p.id}>
              <input type="checkbox" checked={choisis.has(String(p.id))} onChange={() => basculer(String(p.id))} />
              <span>
                <span data-no-translate="">{nomPersonne(p)}</span>
                {!p.pin?.a_un_pin && <span className="cases-aide">Aucun code</span>}
              </span>
            </label>
          ))}
        </div>
      )}
      {message && <p className="phrase" data-ton="danger" role="alert">{message}</p>}
    </Fenetre>
  );
}
