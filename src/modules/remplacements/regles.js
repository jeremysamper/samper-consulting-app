// ─────────────────────────────────────────────────────────────────────────────
// Remplacer un absent (lot RH-R1) : règles pures, sans React ni base.
//
// La base décide (remplacement_evaluer, migration 20261205_rh_remplacement) et
// rend des codes ; ce fichier écrit les phrases de l'écran à partir de ces
// codes, et rejoue la même évaluation pour la démo publique (src/demo/rpc.js).
// Testé par regles.test.mjs.
//
// Règles des candidats, les mêmes qu'en base :
//   - même maison, compte actif, rôle non vide, ni consultant ni compte de
//     pointage partagé, pas la personne absente ;
//   - même groupe de planning que la personne absente ; sans groupe, même rôle ;
//   - écarté : pas de compte, absence acceptée ce jour, horaire qui chevauche,
//     repos de moins de 11 h avec un horaire d'un autre jour (le service coupé
//     du même jour reste permis) ;
//   - avertissement : heures de la semaine (lundi à dimanche) plus le créneau
//     au-delà du contrat, pas de contrat, demande de congé en attente.
// ─────────────────────────────────────────────────────────────────────────────

export const CLE_REMPLACEMENTS = 'remplacements';
export const DEMANDES_OUVERTES = ['ouverte', 'acceptee'];
export const REPOS_MIN_HEURES = 11;

const enMinutes = (t) => {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(t ?? ''));
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

// Jour ISO + n jours, sans fuseau (les dates sont déjà celles de Zurich).
export function ajouterJours(iso, n) {
  const [a, m, j] = iso.split('-').map(Number);
  const d = new Date(Date.UTC(a, m - 1, j + n));
  return d.toISOString().slice(0, 10);
}

const joursDepuisEpoque = (iso) => {
  const [a, m, j] = iso.split('-').map(Number);
  return Date.UTC(a, m - 1, j) / 86400000;
};

// Début et fin d'un horaire en minutes depuis l'époque : une fin avant le
// début tombe le lendemain, une fin égale au début vaut une durée nulle.
export function bornes(shift) {
  const d = enMinutes(shift.debut);
  const f = enMinutes(shift.fin);
  const base = joursDepuisEpoque(shift.date) * 1440;
  return { t0: base + d, t1: base + f + (f < d ? 1440 : 0) };
}

// Minutes travaillées, pause déduite (règle de dureeHoraire.js).
export function minutesTravaillees(shift) {
  const d = enMinutes(shift.debut);
  const f = enMinutes(shift.fin);
  if (d == null || f == null) return 0;
  const brut = f < d ? f + 1440 - d : f - d;
  return Math.max(0, brut - (Number(shift.pause) || 0));
}

// Lundi de la semaine d'un jour ISO.
export function lundiDe(iso) {
  const [a, m, j] = iso.split('-').map(Number);
  const dow = new Date(Date.UTC(a, m - 1, j)).getUTCDay();
  return ajouterJours(iso, -((dow + 6) % 7));
}

const arrondi = (x, pas = 100) => Math.round(x * pas) / pas;

/**
 * Évaluation des candidats d'un horaire, au format de remplacement_evaluer.
 * entree : { shift, profils, shifts, absences, contrats, groupeDe(userId),
 *            nomGroupe(groupeId), aCompte(userId), postes (ids des comptes de
 *            pointage partagés), candidat? }
 */
export function evaluerCandidats({
  shift, profils = [], shifts = [], absences = [], contrats = [], groupeDe = () => null,
  nomGroupe = () => null, aCompte = () => true, postes = [], candidat = null,
}) {
  if (!shift) return [];
  const etab = shift.etablissement_id;
  const absent = profils.find((p) => p.id === shift.user_id);
  const groupeAbsent = groupeDe(shift.user_id);
  const { t0, t1 } = bornes(shift);
  const minutesCreneau = minutesTravaillees(shift);
  const lundi = lundiDe(shift.date);
  const dimanche = ajouterJours(lundi, 6);
  const veille = ajouterJours(shift.date, -1);
  const lendemain = ajouterJours(shift.date, 1);
  const postesSet = new Set(postes);

  const membres = profils.filter((p) => (p.etablissement_ids || []).includes(etab)
    && p.id !== shift.user_id
    && p.actif !== false
    && !['', 'consultant'].includes(String(p.role || ''))
    && (!candidat || p.id === candidat)
    && !postesSet.has(p.id));
  const memeGroupe = membres.filter((p) => {
    const g = groupeDe(p.id);
    return groupeAbsent ? g === groupeAbsent : (!g && p.role === absent?.role);
  });

  return memeGroupe.map((p) => {
    const autres = shifts.filter((o) => o.user_id === p.id && o.id !== shift.id && o.date >= veille && o.date <= lendemain);
    const blocages = [];
    if (!aCompte(p.id)) blocages.push({ code: 'sans_compte' });
    const absences_ = absences.filter((a) => a.user_id === p.id && shift.date >= a.date_debut && shift.date <= a.date_fin);
    if (absences_.some((a) => a.statut === 'acceptee')) blocages.push({ code: 'absence' });
    const chevauchent = autres
      .map((o) => ({ o, b: bornes(o) }))
      .filter(({ b }) => b.t0 < t1 && t0 < b.t1)
      .sort((x, y) => x.b.t0 - y.b.t0);
    if (chevauchent.length) {
      blocages.push({ code: 'chevauchement', horaires: chevauchent.map(({ o }) => ({ debut: String(o.debut).slice(0, 5), fin: String(o.fin).slice(0, 5) })) });
    }
    const avant = autres.filter((o) => o.date !== shift.date).map(bornes).filter((b) => b.t1 <= t0);
    if (avant.length) {
      const h = (t0 - Math.max(...avant.map((b) => b.t1))) / 60;
      if (h < REPOS_MIN_HEURES) blocages.push({ code: 'repos_avant', heures: arrondi(h, 10) });
    }
    const apres = autres.filter((o) => o.date !== shift.date).map(bornes).filter((b) => b.t0 >= t1);
    if (apres.length) {
      const h = (Math.min(...apres.map((b) => b.t0)) - t1) / 60;
      if (h < REPOS_MIN_HEURES) blocages.push({ code: 'repos_apres', heures: arrondi(h, 10) });
    }

    const minutesSemaine = shifts
      .filter((o) => o.user_id === p.id && o.etablissement_id === etab && o.id !== shift.id && o.date >= lundi && o.date <= dimanche)
      .reduce((s, o) => s + minutesTravaillees(o), 0);
    const contrat = contrats
      .filter((c) => c.profile_id === p.id && c.etablissement_id === etab && c.debut <= shift.date && (!c.fin || c.fin >= shift.date))
      .sort((x, y) => (x.debut < y.debut ? 1 : -1))[0];
    const heuresContrat = contrat ? arrondi((Number(contrat.heures_semaine) * Number(contrat.taux)) / 100) : null;
    const heuresSemaine = arrondi(minutesSemaine / 60);
    const heuresApres = arrondi((minutesSemaine + minutesCreneau) / 60);

    const eligible = blocages.length === 0;
    const raisons = [groupeAbsent ? { code: 'meme_groupe', groupe: nomGroupe(groupeAbsent) } : { code: 'meme_role' }];
    if (eligible) raisons.push({ code: 'libre' }, { code: 'repos_ok' });
    raisons.push({ code: 'heures', heures: heuresSemaine, contrat: heuresContrat });

    const avertissements = [];
    if (absences_.some((a) => a.statut === 'demande')) avertissements.push({ code: 'demande_conge' });
    if (heuresContrat == null) avertissements.push({ code: 'sans_contrat' });
    else if (heuresApres > heuresContrat) avertissements.push({ code: 'heures_depassees', heures: heuresApres, contrat: heuresContrat });

    return {
      candidat_id: p.id, eligible, groupe: nomGroupe(groupeDe(p.id)), heures_semaine: heuresSemaine, heures_apres: heuresApres,
      heures_contrat: heuresContrat, raisons, blocages, avertissements,
    };
  });
}

// Ordre de la fenêtre : disponibles d'abord, puis le moins d'heures.
export function trierCandidats(liste) {
  return [...liste].sort((a, b) => (Number(b.eligible) - Number(a.eligible))
    || (Number(a.heures_semaine) - Number(b.heures_semaine))
    || String(a.candidat_id).localeCompare(String(b.candidat_id)));
}

// ── Textes ───────────────────────────────────────────────────────────────────
// Chaque libellé est un texte fixe (entrée du glossaire) et, à part, une
// valeur qui ne se traduit pas (nombre, heure, nom de groupe).

export const nombreCH = (n) => {
  const x = Math.round(Number(n) * 10) / 10;
  return String(x).replace('.', ',');
};
export const heuresCH = (n) => `${nombreCH(n)} h`;
const plage = (h) => `${h.debut}-${h.fin}`;

const LIBELLES = {
  meme_groupe: (r) => ({ texte: 'Même catégorie', valeur: r.groupe || null }),
  meme_role: () => ({ texte: 'Même rôle', valeur: null }),
  libre: () => ({ texte: 'Libre à cette heure', valeur: null }),
  repos_ok: () => ({ texte: 'Repos de 11 h respecté', valeur: null }),
  sans_compte: () => ({ texte: 'Aucun compte Jouanet n’est associé à cette personne.', valeur: null }),
  absence: () => ({ texte: 'Absent ce jour', valeur: null }),
  chevauchement: (r) => ({ texte: 'Déjà au planning', valeur: (r.horaires || []).map(plage).join(', ') || null }),
  repos_avant: (r) => ({ texte: 'Repos trop court avant', valeur: heuresCH(r.heures) }),
  repos_apres: (r) => ({ texte: 'Repos trop court après', valeur: heuresCH(r.heures) }),
  demande_conge: () => ({ texte: 'Demande de congé en attente', valeur: null }),
  sans_contrat: () => ({ texte: 'Vous n’avez pas encore renseigné de contrat.', valeur: null }),
  heures_depassees: (r) => ({ texte: 'Dépasse son contrat', valeur: `${heuresCH(r.heures)} / ${heuresCH(r.contrat)}` }),
};

// { texte, valeur } d'un code ; null pour un code inconnu ou pour « heures »
// (montré à part, en chiffre).
export function libelle(item) {
  const f = item && LIBELLES[item.code];
  return f ? f(item) : null;
}

export const STATUT_PROPOSITION = {
  envoyee: 'En attente',
  acceptee: 'Accepté',
  refusee: 'Refusé',
  fermee: 'Fermée',
};

// Phrase de suivi d'une demande pour le chef.
export function suiviDemande(demande, propositions = []) {
  const miennes = propositions.filter((p) => p.demande_id === demande.id);
  const refus = miennes.filter((p) => p.statut === 'refusee').length;
  const attente = miennes.filter((p) => p.statut === 'envoyee').length;
  if (demande.statut === 'acceptee') return { cle: 'acceptee', remplacant: demande.remplacant_id };
  if (miennes.length && refus === miennes.length) return { cle: 'tous_refusent', total: miennes.length };
  return { cle: 'attente', total: miennes.length, attente, refus };
}

// « samedi 06.12, 09:00-17:00 »
const JOURS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
export function creneau(d) {
  const [a, m, j] = d.date.split('-').map(Number);
  const jour = JOURS[new Date(Date.UTC(a, m - 1, j)).getUTCDay()];
  return { jour, date: `${d.date.slice(8, 10)}.${d.date.slice(5, 7)}`, heures: `${String(d.debut).slice(0, 5)}-${String(d.fin).slice(0, 5)}` };
}

// Le bouton « Remplacer » d'un horaire : fonction cochée, droit Modifier du
// planning, horaire du jour ou à venir, pas encore pointé.
export function peutRemplacer({ actif, chef, shift, aujourdhui }) {
  return !!(actif && chef && shift && shift.date >= aujourdhui && !shift.pointageDebut);
}
