// ─────────────────────────────────────────────────────────────────────────────
// Plans de duplication du Planning : ce qui sera créé, remplacé, gardé ou
// sauté, calculé avant d'écrire. Pur, sans React : la fenêtre Dupliquer, la
// fenêtre « Dupliquer vers… » et leurs tests appellent ces fonctions, et le
// résumé lu avant de valider vient du même plan que l'écriture.
//
// Règles tenues partout :
// - conflit = chevauchement horaire, jamais « même personne, même jour » : un
//   midi et un soir coexistent (service coupé) ; règle de nuit de l'app
//   (chevaucheHoraire) : un horaire de nuit recoupe le soir du même jour et le
//   matin du lendemain ; seul un horaire du même jour est remplacé, celui d'un
//   jour voisin qui recoupe la copie est gardé et la copie sautée (le serveur
//   tient la même règle, planning_appliquer, étapes 9 et 10) ;
// - un horaire déjà pointé n'est jamais effacé, et rien n'est posé par-dessus ;
// - une personne absente (congé, formation, absence) ce jour-là n'en reçoit pas ;
// - un jour déjà passé (avant `aPartirDu`, quand il est donné) n'est ni rempli
//   ni vidé : une copie y laisserait un horaire jamais pointé, lu comme une
//   absence dans la grille et le relevé ;
// - les pointages ne sont jamais recopiés ;
// - un horaire d'une personne qui n'est plus active dans la maison (compte
//   désactivé, ou maison retirée de ses établissements) n'est pas recopié : la
//   grille ne la montre plus, et la base refuse de lui attribuer un horaire
//   (P0-B-02, déclencheur trg_shifts_verif_affectation) ; il est compté à part
//   (horairesEcartes), et ses horaires de la semaine cible restent en place.
//
// Le plan est l'aperçu de l'écran et la proposition envoyée au serveur
// (planning_appliquer, P0-B-22) : chaque copie porte l'id de sa source, et le
// serveur revalide tout sous verrou. Le filtre estAffectable n'est pas une
// protection : une liste de personnes vide, absente ou en retard n'écarte
// rien ici, et c'est le serveur qui refuse alors l'opération entière.
// ─────────────────────────────────────────────────────────────────────────────
import { ajouterJours, chevaucheHoraire } from './planningModeles.js';
import { cleCase, estPointe } from './planningGlisser.js';

// Qui peut recevoir un horaire de la maison : la règle de la base (P0-B-02),
// compte actif et maison dans ses établissements. Rend un prédicat
// estAffectable(userId), ou null quand la liste des personnes est vide ou
// absente (rien n'est alors écarté : la base tranche).
export function personnesAffectables(utilisateurs, etablissementId) {
  const liste = (utilisateurs || []).filter(Boolean);
  if (!liste.length) return null;
  const ids = new Set(liste
    .filter(u => u.actif !== false && (u.etablissementIds || []).includes(etablissementId))
    .map(u => u.id));
  return (userId) => ids.has(userId);
}

const copieDe = (src, userId, date, etablissementId) => ({
  source: src.id,
  etablissementId,
  userId,
  date,
  debut: src.debut,
  fin: src.fin,
  pause: src.pause || 0,
  poste: src.poste || '',
  typeShift: src.typeShift || 'simple',
  statut: 'confirmé',
  note: src.note || null,
  pointageDebut: null,
  pointageFin: null,
});

// Plan général. cibles(source) : les dates où recopier cet horaire, chez la
// même personne. Compteurs du résumé :
// - dejaPresents : horaires existants distincts qui ont bloqué une copie ;
// - joursAbsence : couples (personne, jour) distincts sautés (une coupure un
//   jour d'absence compte 1) ;
// - pointesGardes : horaires déjà pointés laissés en place en mode Remplacer ;
// - joursPasses : dates cibles distinctes sautées parce qu'antérieures à
//   aPartirDu (date du jour à Zurich, 'YYYY-MM-DD') ;
// - horairesEcartes : horaires source d'une personne qui n'est plus active dans
//   la maison (estAffectable faux), jamais recopiés.
export function planDuplication({ sources, cibles, existants, remplacer = false, remplacementLarge = null, estAbsent, etablissementId, aPartirDu = null, estAffectable = null }) {
  const recopiables = estAffectable ? sources.filter(s => estAffectable(s.userId)) : sources;
  const aCreer = [];
  const aSupprimer = new Set();
  const presents = new Set();
  const absences = new Set();
  const pointes = new Set();
  const passes = new Set();
  const estPasse = (date) => Boolean(aPartirDu) && date < aPartirDu;
  let doublons = 0;

  // Remplacement large (semaine) : la semaine cible de chaque personne concernée
  // repart de zéro, sauf ce qui est déjà pointé.
  if (remplacer && remplacementLarge) {
    remplacementLarge.forEach(({ userId, dates }) => {
      existants.forEach(e => {
        if (e.userId !== userId || !dates.has(e.date) || estPasse(e.date)) return;
        if (estPointe(e)) pointes.add(e.id); else aSupprimer.add(e.id);
      });
    });
  }

  recopiables.forEach(src => {
    cibles(src).forEach(date => {
      if (estPasse(date)) { passes.add(date); return; }
      if (estAbsent && estAbsent(src.userId, date)) { absences.add(cleCase(src.userId, date)); return; }
      const cible = { date, debut: src.debut, fin: src.fin };
      const recoupes = existants.filter(e => e.userId === src.userId && !aSupprimer.has(e.id) && chevaucheHoraire(e, cible));
      const voisins = recoupes.filter(e => e.date !== date);
      if (voisins.length) { voisins.forEach(e => presents.add(e.id)); return; }
      const enPlace = recoupes;
      if (enPlace.length) {
        if (!remplacer) { enPlace.forEach(e => presents.add(e.id)); return; }
        const bloquants = enPlace.filter(estPointe);
        if (bloquants.length) { bloquants.forEach(e => pointes.add(e.id)); return; }
        enPlace.forEach(e => aSupprimer.add(e.id));
      }
      if (aCreer.some(c => c.userId === src.userId && chevaucheHoraire(c, cible))) { doublons += 1; return; }
      aCreer.push(copieDe(src, src.userId, date, etablissementId));
    });
  });

  return { sources, aCreer, aSupprimer: [...aSupprimer], dejaPresents: presents.size, joursAbsence: absences.size, pointesGardes: pointes.size, joursPasses: passes.size, horairesEcartes: sources.length - recopiables.length, doublons };
}

// Semaines entières (ou celle d'une personne) recopiées `offsets` jours plus
// loin. En mode Remplacer, la semaine cible de chaque personne concernée repart
// de zéro (sauf le pointé et les jours passés). Une personne qui n'est plus
// active dans la maison n'est pas concernée : sa semaine cible reste telle quelle.
export function planSemaines({ debutSource, offsets, existants, personneId = null, remplacer = false, estAbsent, etablissementId, aPartirDu = null, estAffectable = null }) {
  // Fin de semaine calculée une fois : le filtre parcourt tout l'historique.
  const finSource = ajouterJours(debutSource, 6);
  const sources = existants.filter(s => s.date >= debutSource && s.date <= finSource && (!personneId || s.userId === personneId));
  const datesCibles = new Set();
  offsets.forEach(o => { for (let i = 0; i < 7; i += 1) datesCibles.add(ajouterJours(debutSource, o + i)); });
  const personnes = [...new Set(sources.map(s => s.userId))].filter(userId => !estAffectable || estAffectable(userId));
  return planDuplication({
    sources,
    cibles: (s) => offsets.map(o => ajouterJours(s.date, o)),
    existants,
    remplacer,
    remplacementLarge: personnes.map(userId => ({ userId, dates: datesCibles })),
    estAbsent,
    etablissementId,
    aPartirDu,
    estAffectable,
  });
}

// « Reprendre la semaine du … » : une semaine passée recopiée SUR la semaine
// affichée (qui commence à `semaine`). `recul` : combien de semaines en
// arrière, 1 (la précédente) par défaut. Toujours en mode garder. Ouverte sur
// la semaine en cours, elle ne remplit que les jours à partir d'aujourd'hui.
export const planReprendre = ({ semaine, recul = 1, existants, estAbsent, etablissementId, aPartirDu = null, estAffectable = null }) =>
  planSemaines({ debutSource: ajouterJours(semaine, -7 * recul), offsets: [7 * recul], existants, estAbsent, etablissementId, aPartirDu, estAffectable });

// Semaines proposées à « Reprendre » : les `nb` semaines avant la semaine
// affichée, de la plus proche à la plus lointaine, chacune avec son nombre
// d'horaires. Une ou deux semaines sans horaires (fermeture, vacances) ne
// bloquent plus la reprise : la semaine choisie d'office est la plus proche
// qui en a, sinon la précédente. Seuls comptent les horaires recopiables
// (estAffectable) : une semaine qui n'a que ceux de personnes parties est vide.
export function semainesAReprendre({ semaine, existants, nb = 8, estAffectable = null }) {
  const semaines = Array.from({ length: nb }, (_, i) => {
    const debut = ajouterJours(semaine, -7 * (i + 1));
    const fin = ajouterJours(debut, 6);
    return { recul: i + 1, debut, n: existants.filter(s => s.date >= debut && s.date <= fin && (!estAffectable || estAffectable(s.userId))).length };
  });
  return { semaines, recul: (semaines.find(w => w.n > 0) || semaines[0]).recul };
}

// « Copier cette semaine sur la suivante » : la semaine affichée recopiée sur
// celle d'après. Toujours en mode garder, jours passés sautés.
export const planVersSuivante = ({ semaine, existants, estAbsent, etablissementId, aPartirDu = null, estAffectable = null }) =>
  planSemaines({ debutSource: semaine, offsets: [7], existants, estAbsent, etablissementId, aPartirDu, estAffectable });

// « Dupliquer vers… » (mode sélection) : chaque horaire choisi recopié chez
// chaque personne et chaque jour cochés. Un horaire qui chevauche la copie est
// remplacé, SAUF s'il est déjà pointé : la copie sur ce créneau est alors
// sautée (le pointage, ce sont des heures de salaire). Un horaire qui ne
// chevauche pas est gardé ; un jour d'absence est sauté ; une case d'origine ne
// reçoit jamais de copie d'elle-même.
export function planCopieVers({ sources, userIds, dates, existants, estAbsent, etablissementId }) {
  const aCreer = [];
  const aSupprimer = new Set();
  const presents = new Set();
  const absences = new Set();
  const pointes = new Set();
  let doublons = 0;
  let cases = 0;

  [...userIds].forEach(userId => {
    [...dates].forEach(date => {
      if (sources.some(s => s.userId === userId && s.date === date)) return;
      if (estAbsent && estAbsent(userId, date)) { absences.add(cleCase(userId, date)); return; }
      cases += 1;
      sources.forEach(src => {
        const cible = { date, debut: src.debut, fin: src.fin };
        const recoupes = existants.filter(e => e.userId === userId && !aSupprimer.has(e.id) && chevaucheHoraire(e, cible));
        const voisins = recoupes.filter(e => e.date !== date);
        if (voisins.length) { voisins.forEach(e => presents.add(e.id)); return; }
        const enPlace = recoupes;
        const bloquants = enPlace.filter(estPointe);
        if (bloquants.length) { bloquants.forEach(e => pointes.add(e.id)); return; }
        if (aCreer.some(c => c.userId === userId && chevaucheHoraire(c, cible))) { doublons += 1; return; }
        enPlace.forEach(e => aSupprimer.add(e.id));
        aCreer.push(copieDe(src, userId, date, etablissementId));
      });
    });
  });

  return { sources, aCreer, aSupprimer: [...aSupprimer], dejaPresents: presents.size, joursAbsence: absences.size, pointesGardes: pointes.size, doublons, cases };
}

// Accord d'une phrase du résumé : 0 et 1 au singulier.
export const accord = (n, un, plusieurs) => (n > 1 ? plusieurs : un);

// Le résumé lu avant de valider, en morceaux { cle, n, texte } : la fenêtre
// écrit chaque nombre dans son propre nœud, la phrase autour reste une entrée
// du glossaire. Les compteurs nuls sont omis, sauf le premier.
export function resumeDuplication(plan, {
  copies = ['horaire sera copié', 'horaires seront copiés'],
  remplaces = ['remplacé', 'remplacés'],
} = {}) {
  const parts = [{ cle: 'copies', n: plan.aCreer.length, texte: accord(plan.aCreer.length, ...copies) }];
  const ajouter = (cle, n, un, plusieurs) => { if (n > 0) parts.push({ cle, n, texte: accord(n, un, plusieurs) }); };
  ajouter('remplaces', plan.aSupprimer.length, ...remplaces);
  ajouter('presents', plan.dejaPresents || 0, 'déjà présent gardé', 'déjà présents gardés');
  ajouter('pointes', plan.pointesGardes || 0, 'déjà pointé gardé', 'déjà pointés gardés');
  ajouter('absences', plan.joursAbsence || 0, 'jour d\'absence sauté', 'jours d\'absence sautés');
  ajouter('passes', plan.joursPasses || 0, 'jour passé sauté', 'jours passés sautés');
  ajouter('ecartes', plan.horairesEcartes || 0, 'horaire hors équipe non copié', 'horaires hors équipe non copiés');
  return parts;
}
