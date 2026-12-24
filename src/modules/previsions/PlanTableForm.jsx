import { useState, useRef, useEffect } from 'react';
import { notify } from '../../components/toast/index.js';
import { Btn } from '../../components/ui/index.jsx';
import { BoutonActions, Fenetre, fen, st } from '../../components/ui/Fenetres.jsx';
import { LigneInterrupteur } from '../roles/Interrupteur.jsx';
import { tailleParDefaut } from '../../hooks/usePlanSalle.js';
import { echelleDeSalle, tailleChangeeDeSalle } from '../salle/planEchelle.js';
import { jouer } from '../../utils/mouvement.js';
import { GrilleCouverts } from './SaisieMobile.jsx';
import './reservations.css';

// ════════════════════════════════════════════════════════════════════════════
// Réglages d'une table du plan : nom, places, forme, salle, activité.
//
// Pas de poignées de redimensionnement sur le canevas : la taille découle de
// la forme et du nombre de places (une table de 8 est plus grande qu'un
// deux-couverts). Redimensionner à la main aurait ajouté un geste de plus au
// doigt pour un plan qui n'a pas à être à l'échelle du mètre : il doit être
// reconnaissable, pas exact.
// ════════════════════════════════════════════════════════════════════════════

const FORMES = [
  { id: 'ronde',     label: 'Ronde' },
  { id: 'carree',    label: 'Carrée' },
  { id: 'rectangle', label: 'Rectangle' },
  // Place de bar : un tabouret, petit, une place. Proposée seulement une fois
  // la migration 20261007_plan_salle_elements passée (la base la refuserait).
  { id: 'tabouret',  label: 'Place de bar' },
];

export default function PlanTableForm({
  table, salles = [], onClose, onSave, onDelete, onDuplicate, nbOccupants = 0,
  tabouretPossible = false,
}) {
  const formes = FORMES.filter((f) => f.id !== 'tabouret' || tabouretPossible || table.forme === 'tabouret');
  const [nom,     setNom]     = useState(table.nom || '');
  const [places,  setPlaces]  = useState(table.nb_places || 2);
  const [forme,   setForme]   = useState(table.forme || 'ronde');
  const [salleId, setSalleId] = useState(table.salle_id || (salles[0]?.id ?? ''));
  const [actif,   setActif]   = useState(table.actif !== false);
  // Une table pivotée est simplement une table plus haute que large : pas
  // besoin d'une colonne d'angle en base pour poser une rectangulaire le long
  // d'un mur. Le quart de tour suffit, le reste serait de la maquette 3D.
  const [pivotee, setPivotee] = useState(Number(table.hauteur) > Number(table.largeur));
  const [loading, setLoading] = useState(false);
  const [confirmSuppr, setConfirmSuppr] = useState(false);
  const nomRef = useRef(null);

  // Faux dès que le formulaire est fermé. Le bouton de pied (« Fermer » pendant
  // une écriture) et × restent actifs : l'écriture va à son terme (le plan se
  // met à jour), mais ne referme plus rien : ce serait le réglage d'une autre
  // table, ouvert entre-temps.
  const ouvertRef = useRef(true);
  useEffect(() => {
    ouvertRef.current = true;
    return () => { ouvertRef.current = false; };
  }, []);

  function tailleFinale() {
    // La taille suit la forme et le nombre de places, à l'échelle de la
    // salle, sauf si ni l'une ni l'autre n'a bougé : on garde alors ce qui
    // est en base, ramené à l'échelle de la salle d'arrivée si la table en
    // change.
    const formeChangee  = forme  !== (table.forme || 'ronde');
    const placesChangee = places !== (table.nb_places || 2);
    const echelleDe = (id) => echelleDeSalle(salles.find((s) => s.id === id));
    const base = (formeChangee || placesChangee)
      ? tailleParDefaut(forme, places, echelleDe(salleId))
      : tailleChangeeDeSalle(table, echelleDe(table.salle_id || salleId), echelleDe(salleId));
    // L'orientation survit au changement de couverts : une table dressée
    // contre un mur ne doit pas se recoucher parce qu'on lui ajoute deux
    // places.
    const estPivotee = pivotee && forme === 'rectangle';
    const l = Math.max(base.largeur, base.hauteur);
    const h = Math.min(base.largeur, base.hauteur);
    return estPivotee ? { largeur: h, hauteur: l } : { largeur: l, hauteur: h };
  }

  async function enregistrer() {
    if (!nom.trim()) {
      notify('Indiquez le nom de la table pour continuer.', 'error');
      jouer(nomRef.current, 'secousse');
      nomRef.current?.focus();
      return;
    }
    if (places < 1 || places > 40) { notify('Indiquez le nombre de places, entre 1 et 40.', 'error'); return; }
    if (salles.length > 0 && !salleId) { notify('Choisissez une salle.', 'error'); return; }

    setLoading(true);
    try {
      const taille = tailleFinale();
      const ok = await onSave(table.id, {
        nom: nom.trim(),
        nb_places: places,
        forme,
        salle_id: salleId || null,
        actif,
        largeur: taille.largeur,
        hauteur: taille.hauteur,
      });
      if (ok && ouvertRef.current) onClose();
    } finally {
      setLoading(false);
    }
  }

  async function dupliquer() {
    setLoading(true);
    try {
      const taille = tailleFinale();
      const ok = await onDuplicate({
        nom: nom.trim(), nb_places: places, forme,
        salle_id: salleId || null, actif,
        largeur: taille.largeur, hauteur: taille.hauteur,
        pos_x: Number(table.pos_x), pos_y: Number(table.pos_y),
      });
      if (ok && ouvertRef.current) onClose();
    } finally {
      setLoading(false);
    }
  }

  async function supprimer() {
    setLoading(true);
    try {
      const ok = await onDelete(table.id);
      if (ok) {
        notify(`La table ${table.nom} a été supprimée.`, 'info');
        if (ouvertRef.current) onClose();
      }
    } finally {
      setLoading(false);
    }
  }

  const libelle = { ...st.label, marginBottom: 5 };

  return (
    <Fenetre
      id="plan-table" onClose={onClose}
      titre={<><span>{table.forme === 'tabouret' ? 'Place de bar' : 'Table'}</span> <span data-no-translate="">{table.nom}</span></>}
      pied={confirmSuppr ? (
        <>
          <p className="phrase resa-pied-phrase" data-ton="danger" role="alert">
            {nbOccupants > 0 ? (
              <>
                <span>Vous avez placé</span>{' '}
                      <span data-no-translate="">{nbOccupants}</span>{' '}
                <span>{nbOccupants > 1 ? 'réservations sur cette table.' : 'réservation sur cette table.'}</span>{' '}
                <span>Voulez-vous tout de même supprimer la table ?</span>
              </>
            ) : 'Voulez-vous supprimer cette table du plan ?'}
          </p>
          <Btn onClick={() => setConfirmSuppr(false)}>Garder la table</Btn>
          <Btn variant="danger" disabled={loading} onClick={supprimer}>Supprimer la table</Btn>
        </>
      ) : (
        <>
          <BoutonActions
            id="plan-table-gerer" label="Gérer" style={{ ...st.secondaire, marginRight: 'auto' }} disabled={loading}
            titre="Gérer cette table"
            sections={[{
              items: [
                // Dresser une rangée de dix deux-couverts identiques se fait en
                // dix touchers, pas en dix formulaires.
                { titre: 'Dupliquer la table', detail: 'La même table, posée juste à côté.', onClick: dupliquer },
                { titre: 'Supprimer la table', detail: 'Retirée du plan, pour tous les services', danger: true, onClick: () => setConfirmSuppr(true) },
              ],
            }]}
          />
          {/* Jamais désactivé, même pendant une écriture (voir ouvertRef).
              L'écriture partie ne s'arrête pas : le bouton dit alors
              « Fermer », « Annuler » ferait croire les réglages abandonnés. */}
          <Btn onClick={onClose}>{loading ? 'Fermer' : 'Annuler'}</Btn>
          <Btn variant="primary" disabled={loading} onClick={enregistrer}>{loading ? 'Enregistrement…' : 'Enregistrer'}</Btn>
        </>
      )}
    >
      <div style={fen.colonne}>
        <label>
          <span style={st.label}>Nom</span>
          <input ref={nomRef} type="text" value={nom} onChange={(e) => setNom(e.target.value)} placeholder="12, T3, Bar 1…" style={{ ...st.champ, marginTop: 5 }} />
        </label>

        <div>
          <div style={libelle}>Nombre de places</div>
          <GrilleCouverts value={places} onChange={setPlaces} libelle="Nombre de places" autre="Autre nombre de places" />
        </div>

        <div>
          <div style={libelle}>Forme</div>
          <div className="touches resa-cases resa-statuts" style={{ '--n': formes.length }} role="group" aria-label="Forme">
            {formes.map((f) => (
              <button key={f.id} type="button" aria-pressed={forme === f.id} onClick={() => setForme(f.id)}>{f.label}</button>
            ))}
          </div>
          {forme === 'rectangle' && (
            <LigneInterrupteur checked={pivotee} onChange={() => setPivotee((p) => !p)} label="Dans le sens de la hauteur">
              Dans le sens de la hauteur
            </LigneInterrupteur>
          )}
        </div>

        {salles.length === 0 && <p className="phrase">Vous n’avez pas encore de salle. Pour créer la première, ouvrez « Salles ».</p>}
        {salles.length > 1 && (
          <label>
            <span style={st.label}>Salle</span>
            <select value={salleId} onChange={(e) => setSalleId(e.target.value)} style={{ ...st.champ, marginTop: 5 }}>
              {salles.map((s) => <option key={s.id} value={s.id} data-no-translate="">{s.nom}</option>)}
            </select>
          </label>
        )}

        <LigneInterrupteur
          checked={actif} onChange={() => setActif((a) => !a)} label="Table en service"
          detail={actif ? null : 'Visible sur le plan, mais jamais proposée.'}
        >
          Table en service
        </LigneInterrupteur>
      </div>
    </Fenetre>
  );
}
