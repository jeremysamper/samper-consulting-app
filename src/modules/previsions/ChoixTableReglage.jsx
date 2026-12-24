import { useEffect, useState } from 'react';
import { usePlanSalle } from '../../hooks/usePlanSalle.js';
import Interrupteur from '../roles/Interrupteur.jsx';
import { Ligne } from '../compte/sections/reglagesUi.jsx';

// ─────────────────────────────────────────────────────────────────────────────
// Réglage « Choix de la table » de la réservation en ligne (lot L9), dans la
// section des réglages (ReglagesTableEnLigne.jsx). Patron et consultant : la
// règle d'écriture de reservation_en_ligne_parametres le garde en base.
//
// Oui ou non (non par défaut), puis les salles ouvertes à ce choix. Le
// visiteur voit ensuite, après le jour et l'heure, le plan de ces salles avec
// les tables libres pour son nombre de personnes (RPC table_en_ligne_plan).
// ─────────────────────────────────────────────────────────────────────────────

export default function ChoixTableReglage({ etablissementId, actif, salles: choisies, onActif, onSalles }) {
  const plan = usePlanSalle(etablissementId);
  const [salles, setSalles] = useState(null);
  const [erreur, setErreur] = useState(false);

  useEffect(() => {
    let vivant = true;
    Promise.all([plan.listSalles(), plan.listTables()]).then(([rs, rt]) => {
      if (!vivant) return;
      if (rs.error || rt.error) { setErreur(true); return; }
      const parSalle = new Map();
      for (const t of rt.data || []) if (t.actif !== false && t.salle_id) parSalle.set(t.salle_id, (parSalle.get(t.salle_id) || 0) + 1);
      setSalles((rs.data || []).filter((s) => s.actif !== false).map((s) => ({ id: s.id, nom: s.nom, tables: parSalle.get(s.id) || 0 })));
    });
    return () => { vivant = false; };
  }, [plan]);

  const basculer = (id) => onSalles(choisies.includes(id) ? choisies.filter((x) => x !== id) : [...choisies, id]);
  const aucuneCochee = salles?.length > 0 && !salles.some((s) => choisies.includes(s.id));

  return (
    <>
      <Ligne
        titre="Laisser le client choisir sa table"
        aide="Le client voit les tables libres des salles cochées. Vous pouvez changer sa table ensuite."
      >
        <Interrupteur checked={actif} onChange={() => onActif(!actif)} label="Laisser le client choisir sa table" />
      </Ligne>
      {actif && (
        <Ligne
          colonne titre="Salles proposées"
          aide={aucuneCochee ? <span style={{ color: 'var(--warning-text)' }}>Cochez au moins une salle.</span> : null}
        >
          {erreur && <p className="phrase" data-ton="danger" style={{ paddingTop: 0 }}>Les salles n&apos;ont pas pu être lues. Réessayez dans un instant.</p>}
          {!erreur && salles === null && <p className="phrase" style={{ paddingTop: 0 }}>Chargement…</p>}
          {!erreur && salles?.length === 0 && <p className="phrase" style={{ paddingTop: 0 }}>Aucune salle n&apos;est encore dessinée sur le plan de salle.</p>}
          {!erreur && salles?.length > 0 && (
            <div className="cases" role="group" aria-label="Salles ouvertes au choix">
              {salles.map((s) => (
                <label key={s.id}>
                  <input type="checkbox" checked={choisies.includes(s.id)} onChange={() => basculer(s.id)} />
                  <span>
                    <span data-no-translate="">{s.nom}</span>
                    <span className="cases-aide"><span data-no-translate="">{s.tables}</span> <span>{s.tables > 1 ? 'tables' : 'table'}</span></span>
                  </span>
                </label>
              ))}
            </div>
          )}
        </Ligne>
      )}
    </>
  );
}
