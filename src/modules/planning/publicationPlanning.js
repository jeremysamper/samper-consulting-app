// ─────────────────────────────────────────────────────────────────────────────
// Publication du planning (lot C de l'audit) : ce que l'écran en montre.
//
// Pur, sans React ni base : testé par publicationPlanning.test.mjs (node
// --test). La règle des écarts vient du module partagé avec la base et la
// fonction notifications (supabase/functions/notifications/planningPublie.js) :
// un horaire ajouté, modifié ou retiré se lit ici comme le déclencheur
// planning_publication_preparer le calcule.
//
// Une publication vaut pour une maison et une semaine (son lundi). Elle ne
// cache rien : l'équipe voit chaque horaire, publié ou non (décision 9.2).
// ─────────────────────────────────────────────────────────────────────────────

import { ajouterJours, ecartsInstantanes, instantaneSemaine, lundiDe } from '../../../supabase/functions/notifications/planningPublie.js';
import { zurichDateHeure } from '../../utils/zurichTime.js';

// CCNT art. 21 ch. 1 : le planning se communique deux semaines à l'avance.
export const DELAI_CCNT_JOURS = 14;

const SANS_ECART = Object.freeze({ ajoutes: [], modifies: [], retires: [] });

// Jour de Zurich (AAAA-MM-JJ) d'un horodatage, ou null.
export function jourZurich(iso) {
  if (!iso || Number.isNaN(new Date(iso).getTime())) return null;
  return zurichDateHeure(iso).jour;
}

const enJours = (iso) => {
  const [y, m, d] = String(iso).slice(0, 10).split('-').map(Number);
  return Date.UTC(y, m - 1, d) / 86400000;
};

// Jours entre le jour de la publication (heure de Zurich) et le lundi de la
// semaine : 19 pour une semaine publiée 19 jours avant, 0 le lundi même,
// négatif pendant la semaine.
export function avanceJours(publieAt, semaine) {
  const jour = jourZurich(publieAt);
  return jour ? Math.round(enJours(semaine) - enJours(jour)) : null;
}

// Lundis des semaines que touchent des jours affichés, dans l'ordre.
export function semainesDes(jours) {
  return [...new Set((jours || []).filter(Boolean).map(lundiDe))].sort();
}

// Publications d'une maison, par semaine : la première (numero 1) et la
// dernière (numero le plus haut), contre laquelle les écarts se comptent.
export function publicationsParSemaine(lignes) {
  const parSemaine = new Map();
  for (const l of lignes || []) {
    if (!l || !l.semaine) continue;
    const semaine = String(l.semaine).slice(0, 10);
    const p = parSemaine.get(semaine);
    if (!p) { parSemaine.set(semaine, { premiere: l, derniere: l }); continue; }
    if (Number(l.numero) < Number(p.premiere.numero)) p.premiere = l;
    if (Number(l.numero) > Number(p.derniere.numero)) p.derniere = l;
  }
  return parSemaine;
}

// État d'une semaine. horaires : ceux de la maison (forme du front ou de la
// base), tous, comme l'instantané de la base.
export function etatSemaine({ semaine, publications, horaires, aujourdhui }) {
  const passee = ajouterJours(semaine, 6) < aujourdhui;
  const p = publications?.get(semaine) || null;
  if (!p) return { semaine, passee, publiee: false, ecarts: SANS_ECART, changements: 0 };
  const ecarts = ecartsInstantanes(p.derniere.instantane || [], instantaneSemaine(horaires, semaine));
  return {
    semaine,
    passee,
    publiee: true,
    premiere: p.premiere,
    derniere: p.derniere,
    avance: avanceJours(p.premiere.publie_at, semaine),
    ecarts,
    changements: ecarts.ajoutes.length + ecarts.modifies.length + ecarts.retires.length,
  };
}

// Ce que dit la barre de la semaine, pour les semaines affichées qui ne sont
// pas passées (une semaine passée ne se publie plus). null : rien à dire.
//   etat.type : 'pas_publiee' (nombre), 'en_partie' (publiees, total),
//               'changements' (nombre), 'publiee' (jour, avance), 'publiees'
//               (nombre) ;
//   action    : 'publier' tant qu'une semaine n'est pas publiée, sinon
//               'prevenir' quand une semaine publiée a changé, sinon null ;
//   cibles    : les semaines que le bouton publie, une ligne chacune.
//               « Publier » annonce aussi les semaines publiées qui ont
//               changé : un geste pour tout ce qui est affiché.
export function etatBarre(etats) {
  const actives = (etats || []).filter((e) => !e.passee);
  if (!actives.length) return null;
  const aPublier = actives.filter((e) => !e.publiee).map((e) => e.semaine);
  const aPrevenir = actives.filter((e) => e.publiee && e.changements > 0).map((e) => e.semaine);
  const changements = actives.reduce((t, e) => t + (e.publiee ? e.changements : 0), 0);
  let etat;
  if (aPublier.length === actives.length) etat = { type: 'pas_publiee', nombre: actives.length };
  else if (aPublier.length) etat = { type: 'en_partie', publiees: actives.length - aPublier.length, total: actives.length };
  else if (changements > 0) etat = { type: 'changements', nombre: changements };
  else if (actives.length === 1) etat = { type: 'publiee', jour: jourZurich(actives[0].premiere.publie_at), avance: actives[0].avance };
  else etat = { type: 'publiees', nombre: actives.length };
  const action = aPublier.length ? 'publier' : aPrevenir.length ? 'prevenir' : null;
  const cibles = action === 'publier' ? [...aPublier, ...aPrevenir].sort() : action === 'prevenir' ? aPrevenir : [];
  return { etat, action, cibles };
}

// Horaires ajoutés ou modifiés depuis la publication de leur semaine :
// Map(id → 'ajoute' | 'modifie'). Un horaire retiré n'est plus à l'écran.
export function marquesChangement(etats) {
  const marques = new Map();
  for (const e of etats || []) {
    if (!e.publiee) continue;
    e.ecarts.ajoutes.forEach((id) => marques.set(id, 'ajoute'));
    e.ecarts.modifies.forEach((id) => marques.set(id, 'modifie'));
  }
  return marques;
}

// Point du panneau CCNT : une semaine publiée moins de 14 jours avant son
// lundi. Un avertissement, jamais un blocage (art. 21 ch. 1 CCNT).
export function constatsDelai(etats, texte) {
  return (etats || [])
    .filter((e) => e.publiee && e.avance != null && e.avance < DELAI_CCNT_JOURS)
    .map((e) => ({
      cle: `delaiPublication|${e.semaine}`,
      regle: 'delaiPublication',
      niveau: 'attention',
      portee: 'semaine',
      date: e.semaine,
      valeur: null,
      texte,
    }));
}

// Côté employé (« Mes horaires ») : null tant que la maison n'a jamais publié
// et pour une semaine passée ; sinon { provisoire: true } pour une semaine non
// publiée, ou { provisoire: false, jour, marques } pour une semaine publiée
// (jour : celui de sa dernière publication, à Zurich).
export function etatEmploye({ semaine, publications, aPublie, horaires, aujourdhui }) {
  if (!aPublie || semaine < lundiDe(aujourdhui)) return null;
  const e = etatSemaine({ semaine, publications, horaires, aujourdhui });
  if (!e.publiee) return { provisoire: true };
  return { provisoire: false, jour: jourZurich(e.derniere.publie_at), marques: marquesChangement([e]) };
}

// Message de la confirmation (notify), une phrase fixe par cas : la
// traduction de l'écran reste sur le glossaire.
export const MESSAGES_PUBLICATION = {
  publiee: 'Planning publié. Une notification part aux personnes concernées.',
  publieeSansHoraire: 'Planning publié. Personne n\'a d\'horaire cette semaine.',
  annonce: 'Changements annoncés. Une notification part aux personnes concernées.',
};

// lignes : les publications que l'écran vient d'ajouter.
export function messageConfirmation(lignes) {
  const liste = lignes || [];
  const premiere = liste.some((l) => Number(l.numero) === 1);
  const prevenus = liste.some((l) => (l.destinataires || []).length > 0);
  if (!premiere) return MESSAGES_PUBLICATION.annonce;
  return prevenus ? MESSAGES_PUBLICATION.publiee : MESSAGES_PUBLICATION.publieeSansHoraire;
}

export const ERREURS_PUBLICATION = {
  droit: 'Seuls ceux qui gèrent le planning peuvent le publier.',
  sansChangement: 'Aucun changement depuis la dernière publication de cette semaine.',
  passee: 'Cette semaine est passée : elle ne se publie plus.',
  absente: 'La publication du planning n\'est pas encore activée sur la base de données.',
  autre: 'La publication n\'a pas abouti. Vérifiez la connexion puis réessayez.',
};

const RELATION_ABSENTE = new Set(['42P01', 'PGRST205', 'PGRST202']);

// Refus de la base (contrat du lot C) vers une phrase de l'écran.
export function messageErreurPublication(error) {
  const code = String(error?.code || '');
  const indice = String(error?.hint || '');
  if (code === '42501') return ERREURS_PUBLICATION.droit;
  if (indice === 'planning_publication_sans_changement') return ERREURS_PUBLICATION.sansChangement;
  if (indice === 'planning_publication_semaine_passee') return ERREURS_PUBLICATION.passee;
  if (RELATION_ABSENTE.has(code)) return ERREURS_PUBLICATION.absente;
  return ERREURS_PUBLICATION.autre;
}

export const estRelationAbsente = (error) => RELATION_ABSENTE.has(String(error?.code || ''));
