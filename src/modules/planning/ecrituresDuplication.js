// ─────────────────────────────────────────────────────────────────────────────
// Écritures d'une duplication du Planning et de son annulation, sans React :
// useEcrituresHoraires.js les appelle, les tests de la base locale aussi
// (devenv/tests/planning-atomique.test.mjs), avec un vrai jeton.
//
// `db` : le pont (bridge.db) ou un objet qui en a les mêmes méthodes
// (createShifts, deleteShifts, mapShiftFromDB).
// ─────────────────────────────────────────────────────────────────────────────
import { chevauche } from './planningModeles.js';
import { estPointe } from './planningGlisser.js';

// Duplication : un effacement groupé (ce qui est remplacé) puis une création
// groupée. Si la création échoue après l'effacement, les horaires effacés
// sont remis ; err.compensation dit si la remise a réussi ('ok') ou non
// ('echec'). `operation` (id, maison, type, paramètres) décrit le geste.
export async function ecrireDuplication(db, { operation = null, plan, remplaces = [] }) {
  void operation;
  let efface = false;
  try {
    if (plan.aSupprimer.length) { await db.deleteShifts(plan.aSupprimer); efface = true; }
    const rows = await db.createShifts(plan.aCreer);
    return { crees: (rows || []).map(r => db.mapShiftFromDB(r)), supprimes: [...plan.aSupprimer] };
  } catch (err) {
    if (efface) {
      try { await db.createShifts(remplaces); err.compensation = 'ok'; } catch { err.compensation = 'echec'; }
    }
    throw err;
  }
}

// Annuler une duplication : les horaires créés s'en vont (sauf ceux pointés
// entre-temps), puis ceux qu'un « Remplacer » avait effacés reviennent avec
// leurs ids et leurs champs (Remplacer n'efface jamais un horaire pointé),
// sauf là où un autre horaire occupe désormais leur créneau. `existants` :
// l'état le plus récent de la grille. err.etape : 'retrait' ou 'remise'.
export async function annulerDuplicationEcrite(db, { operation = null, crees, remplaces, existants }) {
  void operation;
  const actuel = (id) => existants.find(s => s.id === id) || null;
  const partants = crees.map(c => actuel(c.id)).filter(c => c && !estPointe(c));
  const ids = partants.map(c => c.id);
  const restants = existants.filter(e => !ids.includes(e.id));
  const aRemettre = remplaces.filter(r => !restants.some(e => e.id !== r.id
    && e.userId === r.userId && e.date === r.date && chevauche(e.debut, e.fin, r.debut, r.fin)));
  try {
    if (ids.length) await db.deleteShifts(ids);
  } catch (err) {
    err.etape = 'retrait';
    throw Object.assign(err, { partants, retires: [], aRemettre });
  }
  let remis = [];
  if (aRemettre.length) {
    try {
      const rows = await db.createShifts(aRemettre);
      remis = (rows || []).map(r => db.mapShiftFromDB(r));
    } catch (err) {
      err.etape = 'remise';
      throw Object.assign(err, { partants, retires: ids, aRemettre });
    }
  }
  return { partants, retires: ids, aRemettre, remis, incomplet: aRemettre.length < remplaces.length };
}
