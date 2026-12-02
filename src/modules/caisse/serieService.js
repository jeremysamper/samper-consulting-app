// ─────────────────────────────────────────────────────────────────────────────
// Préparation et service des plats de la caisse, par tranche (02.12.2026),
// pour le module Statistiques. Sans React ni service (serieService.test.mjs).
//
// Événements lus, tous posés par la base sur la ligne de caisse :
//   envoye_at  départ en cuisine (envoi du bon, ou réclamation de la suite)
//   pret_at    la cuisine a coché le plat au KDS (premier passage à « fait » ;
//              un double appel ne le déplace pas, un plat décoché le retire)
//   servi_at   la salle a confirmé « Servi » (facultatif, posé par la base à ce
//              geste, jamais avant la migration du 02.12.2026)
// Précision : la ligne. Une ligne de quantité 3 compte une fois, avec la seule
// heure de prêt que le KDS connaît pour elle.
//
// Définitions :
//   préparation : de envoye_at à pret_at, mesurée seulement si les deux heures
//     existent et se suivent. Éligible : toute ligne partie en cuisine.
//   attente avant service : de pret_at à servi_at, mesurée seulement si les
//     deux existent et se suivent. Éligible : toute ligne prête.
// Une durée inconnue reste inconnue : jamais remplacée par une estimation, ni
// par la clôture du ticket, ni par la réclamation de la suite. Chaque mesure
// dit combien de lignes ont été mesurées sur combien d'éligibles.
// Jour d'une ligne : le jour de Zurich de son départ en cuisine.
//   lignes : [{ id, envoye_at, pret_at, servi_at, statut }], tickets de test
//            déjà écartés par la lecture.
// ─────────────────────────────────────────────────────────────────────────────

import { zurichDateHeure } from '../../utils/zurichTime.js';

const ms = (iso) => { const t = Date.parse(iso || ''); return Number.isFinite(t) ? t : null; };
const moyenne = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);

// Durées d'une ligne, en minutes, ou null quand un événement manque.
export function dureesLigne(l) {
  const envoi = ms(l?.envoye_at);
  const pret = ms(l?.pret_at);
  const servi = ms(l?.servi_at);
  return {
    preparation: envoi != null && pret != null && pret >= envoi ? (pret - envoi) / 60000 : null,
    attente: pret != null && servi != null && servi >= pret ? (servi - pret) / 60000 : null,
  };
}

export function serieService(lignes, tranches) {
  // Une ligne compte une fois, même lue deux fois (pages qui se recouvrent).
  const vues = new Map();
  (lignes || []).forEach((l) => { if (l?.id != null && !vues.has(l.id)) vues.set(l.id, l); });
  const parties = [...vues.values()]
    .filter((l) => (l.statut === 'envoye' || l.statut === 'servi') && ms(l.envoye_at) != null)
    .map((l) => ({ jour: zurichDateHeure(l.envoye_at).jour, pret: ms(l.pret_at) != null, ...dureesLigne(l) }));
  return (tranches || []).map((t) => {
    const dedans = parties.filter((l) => l.jour >= t.debut && l.jour <= t.fin);
    const preparations = dedans.map((l) => l.preparation).filter((x) => x != null);
    const pretes = dedans.filter((l) => l.pret);
    const attentes = pretes.map((l) => l.attente).filter((x) => x != null);
    return {
      debut: t.debut,
      fin: t.fin,
      vide: dedans.length === 0,
      envoyees: dedans.length,
      preparationsMesurees: preparations.length,
      preparationMoyenne: moyenne(preparations),
      partPreparation: dedans.length ? preparations.length / dedans.length : null,
      pretes: pretes.length,
      attentesMesurees: attentes.length,
      attenteMoyenne: moyenne(attentes),
      partAttente: pretes.length ? attentes.length / pretes.length : null,
    };
  });
}
