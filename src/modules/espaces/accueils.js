// Calculs des accueils des quatre espaces, sans React ni réseau (testés par
// accueils.test.mjs). Chaque accueil lit les tables de ses modules et passe
// par ici : aucun total n'est compté deux fois.

import { serviceAffiche } from '../previsions/statutsReservation.js';
import { sejourMange } from '../hebergement/pension.js';
import { etatDevis } from '../groupes/facturation/calculs.js';
import { avancementMep } from '../mep/serieMep.js';

const REPAS_DU_SERVICE = { midi: 'dejeuner', soir: 'diner' };
const HORS_COMPTE = new Set(['annule', 'no_show']);

// ── Couverts d'un service ────────────────────────────────────────────────────

// Service d'un groupe sans réservation : la règle de la base (migration
// 20261028), avant 16:00 midi, sinon soir, et soir sans heure.
export const serviceDuGroupe = (heure) => (heure && String(heure).slice(0, 5) < '16:00' ? 'midi' : 'soir');

const champ = (ligne, camel, snake) => ligne?.[camel] ?? ligne?.[snake];
const nombre = (v) => Number(v) || 0;

// Couverts d'un service, chaque personne une seule fois.
//   pensions    hôtes dont la pension comprend ce repas, sauf ceux qu'une
//               réservation ou un groupe du même service compte déjà
//   individuels réservations qui ne viennent d'aucun groupe
//   groupes     effectif de chaque groupe du service. Sa réservation, tenue par
//               la base, n'est jamais ajoutée ; elle ne sert que si le groupe
//               lui-même n'est pas lu (rôle sans accès aux groupes).
// reservations : lignes de la base ; groupes : mapGroupeFromDB, ou null quand
// ils ne sont pas lus ; sejours et liens : lignes de la base ou mappées.
export function couvertsDuService({ jour, service, reservations = [], groupes = null, sejours = [], liens = [] }) {
  const duService = (r) => r.date_service === jour && serviceAffiche(r.service) === service && !HORS_COMPTE.has(r.statut);
  const resas = reservations.filter(duService);
  const resaDuGroupe = new Map();
  for (const r of reservations) if (r.groupe_evenement_id) resaDuGroupe.set(String(r.groupe_evenement_id), r);

  const presents = (groupes || []).filter((g) => {
    if (g.annule || g.dateEvenement !== jour) return false;
    const r = resaDuGroupe.get(String(g.id));
    return (r ? serviceAffiche(r.service) : serviceDuGroupe(g.heure)) === service;
  });
  const idsGroupes = new Set(presents.map((g) => String(g.id)));
  const connus = new Set((groupes || []).map((g) => String(g.id)));

  let individuels = 0;
  let nbGroupes = presents.length;
  let duGroupe = presents.reduce((s, g) => s + nombre(g.nbPax), 0);
  for (const r of resas) {
    const g = r.groupe_evenement_id ? String(r.groupe_evenement_id) : null;
    if (!g) individuels += nombre(r.nb_couverts);
    else if (!connus.has(g)) { duGroupe += nombre(r.nb_couverts); nbGroupes += 1; }
  }

  const idsResas = new Set(resas.map((r) => String(r.id)));
  const dejaComptes = new Set();
  for (const l of liens) {
    const cible = String(champ(l, 'cibleId', 'cible_id'));
    const compte = l.type === 'reservation' ? idsResas.has(cible) : (l.type === 'groupe' && idsGroupes.has(cible));
    if (compte) dejaComptes.add(String(champ(l, 'sejourId', 'sejour_id')));
  }
  const repas = REPAS_DU_SERVICE[service];
  const pensions = sejours
    .filter((s) => sejourMange(s, jour, repas) && !dejaComptes.has(String(s.id)))
    .reduce((s, x) => s + nombre(champ(x, 'nbAdultes', 'nb_adultes')) + nombre(champ(x, 'nbEnfants', 'nb_enfants')), 0);

  return {
    total: pensions + individuels + duGroupe, pensions, individuels, groupes: duGroupe, nbGroupes,
    listeGroupes: [...presents].sort((a, b) => String(a.heure || '99').localeCompare(String(b.heure || '99'))),
  };
}

// Devis encore en jeu dont l'effectif ne suit plus celui de leur groupe. Rien
// n'est corrigé ni envoyé : l'accueil le signale, la personne ouvre le groupe.
export function devisARevoir({ devis = [], groupes = [], aujourdhui }) {
  const parId = new Map(groupes.map((g) => [String(g.id), g]));
  return devis.flatMap((d) => {
    const g = d.groupeEvenementId ? parId.get(String(d.groupeEvenementId)) : null;
    if (!g || g.annule || (aujourdhui && g.dateEvenement < aujourdhui)) return [];
    if (!['brouillon', 'envoye', 'accepte'].includes(etatDevis(d, aujourdhui))) return [];
    const prevus = nombre(d.nbPax);
    if (!prevus || !g.nbPax || prevus === g.nbPax) return [];
    return [{ devis: d, groupe: g, prevus, actuels: g.nbPax }];
  }).sort((a, b) => a.groupe.dateEvenement.localeCompare(b.groupe.dateEvenement));
}

// ── Ventes sur deux périodes comparables ─────────────────────────────────────

const plusJours = (iso, n) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};

// Les sept jours finis hier et les sept d'avant, jour contre jour de semaine :
// un jour n'entre dans l'écart que s'il a un chiffre dans les deux semaines.
// Sans paire, ou sans vente avant, l'écart reste inconnu (null).
export function ventesComparees(parJour, aujourdhui, jours = 7) {
  const montant = new Map((parJour || []).map((x) => [x.jour, x.ttc]));
  const lignes = Array.from({ length: jours }, (_, i) => {
    const jour = plusJours(aujourdhui, i - jours);
    const avant = plusJours(jour, -jours);
    return { jour, avant, ttc: montant.get(jour) ?? null, ttcAvant: montant.get(avant) ?? null };
  });
  const paires = lignes.filter((l) => l.ttc != null && l.ttcAvant != null);
  const somme = (liste, cle) => Math.round(liste.reduce((s, l) => s + (l[cle] || 0), 0) * 100) / 100;
  const avant = somme(paires, 'ttcAvant');
  const connus = lignes.filter((l) => l.ttc != null);
  return {
    lignes,
    total: connus.length ? somme(connus, 'ttc') : null,
    comparables: paires.length,
    courant: somme(paires, 'ttc'),
    precedent: avant,
    ecart: paires.length && avant > 0 ? Math.round((somme(paires, 'ttc') / avant - 1) * 100) : null,
  };
}

// ── Mise en place ────────────────────────────────────────────────────────────

// Échéance d'une liste par rapport à aujourd'hui.
export function echeanceDeListe(dateService, aujourdhui) {
  if (!dateService) return 'sans_date';
  if (dateService < aujourdhui) return 'retard';
  if (dateService === aujourdhui) return 'aujourdhui';
  return dateService === plusJours(aujourdhui, 1) ? 'demain' : 'plus_tard';
}

// Les listes utiles au service d'un jour, par poste : celles de ce jour, et
// celles d'un jour passé qui ont encore quelque chose à faire. Un poste sans
// nom vient en dernier (« Toute la cuisine »).
//   listes : [{ id, nom, dateService, poste, items: [{ id, label, quantite, unite, fait }] }]
export function miseEnPlaceParPoste(listes, { jour, aujourdhui }) {
  const postes = new Map();
  for (const l of listes || []) {
    const { preparations, faites } = avancementMep(l.items);
    const echeance = echeanceDeListe(l.dateService, aujourdhui);
    const enRetard = echeance === 'retard' && faites < preparations;
    if (l.dateService !== jour && !(enRetard && jour === aujourdhui)) continue;
    const poste = String(l.poste || '').trim();
    if (!postes.has(poste)) postes.set(poste, { poste, listes: [], total: 0, faites: 0 });
    const p = postes.get(poste);
    p.listes.push({ ...l, echeance, total: preparations, faites });
    p.total += preparations;
    p.faites += faites;
  }
  return [...postes.values()]
    .map((p) => ({
      ...p, reste: p.total - p.faites,
      listes: p.listes.sort((a, b) => String(a.dateService).localeCompare(String(b.dateService)) || a.nom.localeCompare(b.nom, 'fr')),
    }))
    .sort((a, b) => (a.poste ? 0 : 1) - (b.poste ? 0 : 1) || a.poste.localeCompare(b.poste, 'fr'));
}

export const quantiteTexte = (i) => (i.quantite != null && i.quantite !== '' ? `${i.quantite}${i.unite ? ` ${i.unite}` : ''}` : '');

// La feuille imprimée : les couverts du service, puis chaque poste.
export function feuilleImprimee({ libelleJour, libelleService, couverts, postes }) {
  const detail = couverts
    ? [
      couverts.pensions ? `${couverts.pensions} en pension` : null,
      couverts.individuels ? `${couverts.individuels} sur réservation` : null,
      couverts.groupes ? `${couverts.groupes} en groupe` : null,
    ].filter(Boolean).join(', ')
    : '';
  const compte = couverts ? `${couverts.total} couvert${couverts.total > 1 ? 's' : ''}` : '';
  return {
    titre: `Feuille de service, ${libelleService}`,
    sousTitre: [libelleJour, [compte, detail].filter(Boolean).join(' : ')].filter(Boolean).join('. '),
    sections: (postes || []).map((p) => ({
      titre: p.poste || 'Toute la cuisine',
      items: p.listes.flatMap((l) => l.items.map((i) => ({ label: i.label || '', qtyText: quantiteTexte(i), fait: i.fait === true }))),
    })),
  };
}
