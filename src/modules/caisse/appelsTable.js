// ─────────────────────────────────────────────────────────────────────────────
// Appels des tables (lot 3 de la carte par QR) : règles pures pour l'accueil
// de la caisse. Un appel vient de la carte d'une table (carte_appeler) :
// « Appeler le serveur » (serveur) ou « Demander l'addition » (addition). Il
// reste ouvert jusqu'à « C'est fait » (caisse_appel_traiter), 30 minutes au
// plus. Aucune lecture ni écriture ici.
// ─────────────────────────────────────────────────────────────────────────────

export const APPEL_MAX_MS = 30 * 60 * 1000;

export const LIBELLES_APPEL = {
  serveur: 'Appelle le serveur',
  addition: "Demande l'addition",
};

// Libellé court, sur la pastille de la table.
export const COURTS_APPEL = {
  serveur: 'Serveur',
  addition: 'Addition',
};

const tempsDe = (a) => new Date(a?.created_at).getTime();

// Les appels encore ouverts à l'écran : moins de 30 minutes, les plus anciens
// d'abord. Un appel sans heure lisible sort.
export function appelsVisibles(appels, maintenant = Date.now()) {
  return (appels || [])
    .filter((a) => a && (a.type === 'serveur' || a.type === 'addition') && Number.isFinite(tempsDe(a))
      && maintenant - tempsDe(a) < APPEL_MAX_MS)
    .sort((a, b) => tempsDe(a) - tempsDe(b));
}

export function minutesDepuis(appel, maintenant = Date.now()) {
  return Math.max(0, Math.floor((maintenant - tempsDe(appel)) / 60000));
}

// Les appels rangés par tablée : un appel posé sur une table réunie revient à
// sa principale (principaleDe : id d'une table vers id de sa principale).
export function appelsParTablee(appels, principaleDe = (id) => id) {
  const m = new Map();
  (appels || []).forEach((a) => {
    const id = principaleDe(a.table_id) || a.table_id;
    if (!m.has(id)) m.set(id, []);
    m.get(id).push(a);
  });
  return m;
}

// Le libellé de la pastille d'une tablée : « Serveur », « Addition » ou les
// deux, dans cet ordre.
export function pastilleAppels(liste) {
  const types = new Set((liste || []).map((a) => a.type));
  return ['serveur', 'addition'].filter((t) => types.has(t)).map((t) => COURTS_APPEL[t]).join(', ');
}

// L'annonce d'un appel neuf, en toast : « Table 7 : appelle le serveur. »
export function annonceAppel(appel) {
  const nom = String(appel?.table_nom || '').trim();
  const table = /^table\b/i.test(nom) ? nom : `Table ${nom}`;
  return `${table} : ${(LIBELLES_APPEL[appel?.type] || 'appel').toLowerCase()}.`;
}

// Les appels arrivés depuis la dernière lecture (connus : Set d'ids, ou null
// à la première lecture, qui n'annonce rien).
export function appelsNeufs(connus, appels) {
  if (!connus) return [];
  return (appels || []).filter((a) => !connus.has(a.id));
}
