// Déclencheur groupe_evenements_vers_reservation imité par la démo
// (src/demo/fauxSupabase.js). Reflet de groupe_vers_reservation en base,
// migrations 20261028_groupes_vers_reservations et 20261224_groupes_deroule : chaque groupe tient sa ligne
// dans Réservations, qui suit sa date, son heure, son nombre et son contact.

const TYPES = { mariage: 'Mariage', anniversaire: 'Anniversaire', seminaire: 'Séminaire', groupe: 'Groupe', apero_dinatoire: 'Apéro dînatoire' };
const pluriel = (n, mot) => (n > 0 ? `${n} ${mot}${n > 1 ? 's' : ''}` : '');

// Le contact est un seul texte : l'adresse d'un côté, le numéro de l'autre.
function contact(texte) {
  const brut = String(texte || '');
  const email = (brut.match(/[^\s@,;/<>()]+@[^\s@,;/<>()]+\.[^\s@,;/<>()]+/) || [null])[0];
  const reste = (email ? brut.replace(email, '') : brut).replace(/^[ ,;/:-]+|[ ,;/:-]+$/g, '');
  return { email, telephone: reste.replace(/\D/g, '').length >= 6 ? reste : null };
}

const menuDit = (g) => (g.menu_numero ? `, menu n°${g.menu_numero}` : g.menu_type_numero ? `, menu ${TYPES[g.menu_type]} n°${g.menu_type_numero}` : '');

export function champsReservation(g) {
  const dont = [pluriel(g.nb_vegetariens || 0, 'végétarien'), pluriel(g.nb_enfants || 0, 'enfant')].filter(Boolean).join(', ');
  const allergies = String(g.allergies_note || '').trim();
  return {
    date_service: g.date_evenement,
    service: g.heure && g.heure < '16:00' ? 'midi' : 'soir',
    heure_arrivee: g.heure || '19:00:00',
    nb_couverts: g.nb_pax,
    nom: g.nom,
    ...contact(g.contact),
    est_groupe: true,
    notes_libres: [
      `${String(g.occasion || '').trim() || TYPES[g.type_groupe] || g.type_groupe}${menuDit(g)}`,
      g.heure ? '' : 'Heure à définir',
      dont ? `Dont ${dont}` : '',
      allergies ? `Allergies : ${allergies}` : '',
    ].filter(Boolean).join('. '),
  };
}

export const reservationDuGroupe = (g, { id, uid, maintenant }) => ({
  id, etablissement_id: g.etablissement_id, ...champsReservation(g),
  statut: 'confirme', origine: 'equipe', client_id: null, created_by: uid, created_at: maintenant, updated_at: maintenant, groupe_evenement_id: g.id,
});

/** Après l'écriture d'un groupe : sa réservation est créée, suivie ou annulée. */
export function poserReservationDuGroupe(db, g, avant, contexte) {
  const resa = (db.reservations || []).find((r) => r.groupe_evenement_id === g.id);
  if (!resa) {
    if (!g.annule) db.reservations = [...(db.reservations || []), reservationDuGroupe(g, contexte)];
    return;
  }
  const deplace = Boolean(avant) && avant.date_evenement !== g.date_evenement;
  Object.assign(resa, champsReservation(g), {
    statut: g.annule ? 'annule' : (resa.statut === 'annule' || deplace ? 'confirme' : resa.statut),
    updated_at: contexte.maintenant,
  });
}
