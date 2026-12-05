// ─────────────────────────────────────────────────────────────────────────────
// Écritures d'une duplication du Planning (et d'une saisie groupée) et de son
// annulation, sans React : useEcrituresHoraires.js et Planning.jsx les
// appellent, les tests de la base locale aussi
// (devenv/tests/planning-atomique.test.mjs), avec un vrai jeton.
//
// Depuis P0-B-22, une seule écriture par geste : planning_appliquer valide la
// proposition sous verrou et écrit tout ou rien, planning_annuler défait une
// opération à partir de la trace du serveur, tout ou rien. Plus d'effacement
// suivi d'une création, plus de remise côté écran. Sans ces fonctions en base,
// le geste est indisponible et n'écrit rien : aucun repli vers l'ancien
// chemin.
//
// `db` : le pont (bridge.db) ou un objet qui en a les mêmes méthodes
// (planningAppliquer, planningAnnuler, mapShiftFromDB). `operation` :
// { id, etablissementId, type, params }, l'id étant fabriqué une fois par
// geste validé (même id si la même validation est renvoyée).
// ─────────────────────────────────────────────────────────────────────────────

export const MESSAGE_INDISPONIBLE = 'Cette copie est indisponible : la base n\'est pas encore à jour. Rien n\'a été modifié.';

// Erreurs de réseau : la requête a pu arriver au serveur sans que sa réponse
// revienne.
const estReseau = (err) => Boolean(err) && !err.code && /fetch|network|réseau|load failed/i.test(String(err.message || err));
// Fonction absente de la base (PostgREST) : le geste est indisponible.
const estAbsente = (err) => Boolean(err) && (err.code === 'PGRST202' || err.code === '42883');

const indisponible = (err) => Object.assign(new Error(MESSAGE_INDISPONIBLE), { code: err?.code || 'INDISPONIBLE', details: 'PLANNING_INDISPONIBLE', cause: err });

// Id d'opération : un par plan. Le même plan validé deux fois (double toucher,
// nouvel essai après une erreur) garde le même id, et le serveur ne l'écrit
// qu'une fois ; un plan recalculé (le planning a bougé) en prend un neuf.
const IDS = new WeakMap();
const nouvelId = () => (globalThis.crypto?.randomUUID
  ? globalThis.crypto.randomUUID()
  : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16)));
export function idOperationDe(plan) {
  if (!plan || typeof plan !== 'object') return nouvelId();
  if (!IDS.has(plan)) IDS.set(plan, nouvelId());
  return IDS.get(plan);
}

// La proposition envoyée au serveur : chaque copie avec sa source, chaque
// horaire à effacer avec la version lue par l'écran.
export function propositionDe(plan, remplaces = []) {
  const versions = new Map(remplaces.map(r => [r.id, r.majLe || null]));
  return {
    creer: plan.aCreer.map(s => ({
      source: s.source || null,
      userId: s.userId,
      date: s.date,
      debut: s.debut,
      fin: s.fin,
      pause: s.pause ?? 0,
      poste: s.poste || null,
      typeShift: s.typeShift || 'simple',
      note: s.note || null,
    })),
    supprimer: plan.aSupprimer.map(id => ({ id, maj: versions.get(id) || null })),
  };
}

// Un appel, rejoué une seule fois avec le même id si la réponse s'est perdue :
// le serveur rend alors le résultat déjà enregistré, sans rien réécrire.
async function appeler(f, args) {
  try {
    return await f(args);
  } catch (err) {
    if (estAbsente(err)) throw indisponible(err);
    if (!estReseau(err)) throw err;
  }
  try {
    return await f(args);
  } catch (err) {
    if (estAbsente(err)) throw indisponible(err);
    throw err;
  }
}

// Duplication ou saisie groupée : rend { crees, supprimes, rejoue } ; une
// erreur n'a rien écrit (ou, réseau coupé deux fois, l'issue reste à relire).
export async function ecrireDuplication(db, { operation, plan, remplaces = [] }) {
  if (!operation?.id || !operation.etablissementId || !operation.type) throw new Error('Opération de planning incomplète.');
  if (typeof db.planningAppliquer !== 'function') throw indisponible(null);
  const res = await appeler((a) => db.planningAppliquer(a), {
    operationId: operation.id,
    etablissementId: operation.etablissementId,
    type: operation.type,
    params: operation.params || {},
    proposition: propositionDe(plan, remplaces),
  });
  // Même id rejoué après une annulation : rien n'est réécrit, le geste est à
  // refaire depuis l'écran.
  if (res?.statut === 'annulee') {
    throw Object.assign(new Error('Cette opération a déjà servi à un autre geste : relancez-la depuis l\'écran.'), { details: 'PLANNING_OPERATION_ID_REUTILISE' });
  }
  return {
    crees: (res?.crees || []).map(r => db.mapShiftFromDB(r)),
    supprimes: res?.supprimes || [],
    rejoue: res?.rejoue === true,
  };
}

// Annulation : rend { retires, remis } ; refus entier sinon (err.details
// PLANNING_ANNULATION_CONFLIT, raisons dans err.hint), rien n'est changé.
export async function annulerDuplicationEcrite(db, { operation }) {
  if (!operation?.id) throw Object.assign(new Error('Cette opération ne peut pas être annulée.'), { details: 'PLANNING_ANNULATION_REFUSEE' });
  if (typeof db.planningAnnuler !== 'function') throw indisponible(null);
  const res = await appeler((a) => db.planningAnnuler(a), { operationId: operation.id });
  return {
    retires: res?.retires || [],
    remis: (res?.remis || []).map(r => db.mapShiftFromDB(r)),
    rejoue: res?.rejoue === true,
  };
}

// Raisons d'un refus d'annulation, en phrase.
const RAISONS = {
  supprime: 'une copie a été supprimée',
  modifie: 'une copie a été modifiée',
  pointe: 'une copie a été pointée',
  id_reutilise: 'un horaire remplacé existe de nouveau',
  personne: 'une personne n\'est plus active dans l\'établissement',
  occupe: 'un autre horaire occupe un créneau',
};
export const raisonsAnnulation = (err) => String(err?.hint || '').split(',').map(r => RAISONS[r]).filter(Boolean);
