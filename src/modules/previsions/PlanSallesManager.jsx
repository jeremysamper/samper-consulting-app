import { useState, useRef } from 'react';
import { notify } from '../../components/toast/index.js';
import { Btn, Rangee } from '../../components/ui/index.jsx';
import { Fenetre, fen, st } from '../../components/ui/Fenetres.jsx';
import ListeTriable from '../caisse/ListeTriable.jsx';
import { jouer } from '../../utils/mouvement.js';
import { echelleDeSalle, echelleDisponible, enPourcent } from '../salle/planEchelle.js';
import './reservations.css';

// ════════════════════════════════════════════════════════════════════════════
// Gestion des salles : ajouter, ranger dans l'ordre, et par salle renommer,
// régler la taille des tables ou supprimer.
//
// L'ordre est celui de la maison, pas celui de l'alphabet : on veut la salle
// principale en premier onglet, et l'alphabet mettrait « Bar » devant
// « Salle ». D'où la poignée plutôt qu'un tri automatique.
//
// Supprimer une salle emporte ses tables et donc leur placement : la
// confirmation annonce le nombre de tables perdues, sinon on efface une
// terrasse de douze tables sur un toucher malheureux.
//
// « Taille des tables » (onTaille) ferme la fenêtre et ouvre le curseur sur
// le plan de la salle : l'aperçu se voit sur la salle elle-même.
// ════════════════════════════════════════════════════════════════════════════

function NbTables({ salle, nb }) {
  const echelle = echelleDeSalle(salle);
  return (
    <>
      <span data-no-translate="">{nb}</span> <span>{nb > 1 ? 'tables' : 'table'}</span>
      {echelle < 1 && <>, <span>tables réduites à</span> <span data-no-translate="">{enPourcent(echelle)} %</span></>}
    </>
  );
}

// ── Une salle : son nom, la taille de ses tables, sa suppression ───────────
function FenetreSalle({ salle, nbSupprimees, onClose, onRename, onDelete, onTaille }) {
  const [nom, setNom] = useState(salle.nom || '');
  const [confirme, setConfirme] = useState(false);
  const [loading, setLoading] = useState(false);
  const nomRef = useRef(null);

  async function renommer(e) {
    e?.preventDefault();
    const suite = nom.trim();
    if (!suite) {
      notify('Indiquez le nom de la salle pour continuer.', 'error');
      jouer(nomRef.current, 'secousse');
      nomRef.current?.focus();
      return;
    }
    if (suite === salle.nom) { onClose(); return; }
    setLoading(true);
    try {
      if (await onRename(salle.id, suite)) onClose();
    } finally { setLoading(false); }
  }

  async function supprimer() {
    setLoading(true);
    try {
      if (await onDelete(salle.id)) onClose();
    } finally { setLoading(false); }
  }

  return (
    <Fenetre
      id="plan-salle-une" brut titre={salle.nom} largeur={420} onClose={onClose}
      pied={confirme ? (
        <>
          <p className="phrase resa-pied-phrase" data-ton="danger" role="alert">
            {nbSupprimees > 0 ? (
              <>
                <span>Cette salle sera supprimée avec</span>{' '}
                <span data-no-translate="">{nbSupprimees}</span>{' '}
                <span>{nbSupprimees > 1 ? 'tables.' : 'table.'}</span>
              </>
            ) : 'Voulez-vous supprimer cette salle ?'}
          </p>
          <Btn onClick={() => setConfirme(false)}>Garder la salle</Btn>
          <Btn variant="danger" disabled={loading} onClick={supprimer}>Supprimer la salle</Btn>
        </>
      ) : (
        <>
          <Btn variant="danger" style={{ marginRight: 'auto' }} disabled={loading} onClick={() => setConfirme(true)}>Supprimer</Btn>
          <Btn onClick={onClose}>{loading ? 'Fermer' : 'Annuler'}</Btn>
          <Btn variant="primary" type="submit" form="plan-salle-nom" disabled={loading}>{loading ? 'Enregistrement…' : 'Enregistrer'}</Btn>
        </>
      )}
    >
      <form id="plan-salle-nom" onSubmit={renommer} style={fen.colonne}>
        <label>
          <span style={st.label}>Nom de la salle</span>
          <input ref={nomRef} type="text" value={nom} onChange={(e) => setNom(e.target.value)} style={{ ...st.champ, marginTop: 5 }} />
        </label>
        {onTaille && echelleDisponible(salle) && (
          <div className="fenetre-bandes">
            <div className="bandes">
              <Rangee
                titre="Taille des tables" detail="Réduisez-les pour en faire tenir davantage dans cette salle."
                droite={<span data-no-translate="">{enPourcent(echelleDeSalle(salle))} %</span>}
                onClick={() => onTaille(salle.id)}
              />
            </div>
          </div>
        )}
      </form>
    </Fenetre>
  );
}

export default function PlanSallesManager({
  salles, nbTablesParSalle, nbTablesReellesParSalle,
  onClose, onCreate, onRename, onReorder, onDelete, onTaille = null,
}) {
  const [nouveau,  setNouveau]  = useState('');
  const [ouverte,  setOuverte]  = useState(null);
  const [loading,  setLoading]  = useState(false);
  const nouveauRef = useRef(null);
  const salle = salles.find((s) => s.id === ouverte) || null;

  async function ajouter(e) {
    e?.preventDefault();
    const nom = nouveau.trim();
    if (!nom) {
      notify('Donnez un nom à la salle.', 'error');
      jouer(nouveauRef.current, 'secousse');
      nouveauRef.current?.focus();
      return;
    }
    setLoading(true);
    try {
      // Une écriture lente se termine peut-être après qu'on a tapé un autre
      // nom : elle n'efface que le sien.
      if (await onCreate(nom)) setNouveau((cur) => (cur.trim() === nom ? '' : cur));
    } finally { setLoading(false); }
  }

  return (
    <>
      <Fenetre
        id="plan-salles" titre="Salles" onClose={onClose}
        sousTitre={salles.length > 1 ? 'Glissez une salle pour changer l’ordre des onglets.' : null}
        pied={<Btn variant="primary" onClick={onClose}>Terminé</Btn>}
      >
        {salles.length === 0
          ? <p className="phrase">Vous n’avez pas encore de salle. Vous pouvez créer la première ci-dessous.</p>
          : (
            <div className="fenetre-bandes">
              <ListeTriable
                items={salles} cle={(s) => s.id} onOrdonner={onReorder} desactive={salles.length < 2}
                rendu={(s) => (
                  <Rangee
                    brut titre={s.nom} detail={<NbTables salle={s} nb={nbTablesParSalle.get(s.id) || 0} />}
                    onClick={() => setOuverte(s.id)}
                  />
                )}
              />
            </div>
          )}
        <form onSubmit={ajouter}>
          <label htmlFor="plan-salle-nouvelle" style={st.label}>Nouvelle salle</label>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 5 }}>
            <input
              id="plan-salle-nouvelle" ref={nouveauRef} type="text" value={nouveau} placeholder="Terrasse, Véranda, Carnotzet…"
              onChange={(e) => setNouveau(e.target.value)} style={{ ...st.champ, flex: '1 1 0', minWidth: 0 }}
            />
            <Btn type="submit" disabled={loading}>Ajouter</Btn>
          </div>
        </form>
      </Fenetre>

      {salle && (
        <FenetreSalle
          key={salle.id} salle={salle}
          // Ce qui partira vraiment à la suppression (cf. commentaire du
          // compte strict côté PlanSalle).
          nbSupprimees={nbTablesReellesParSalle?.get(salle.id) ?? (nbTablesParSalle.get(salle.id) || 0)}
          onClose={() => setOuverte(null)} onRename={onRename} onDelete={onDelete} onTaille={onTaille}
        />
      )}
    </>
  );
}
