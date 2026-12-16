import React from 'react';
import { analyserEquipe, constatsParCase, decaler as decalerCcnt, lundiDe as lundiCcnt, TEXTES_CCNT } from './conformiteCcnt.js';
import { constatsDelai, etatBarre, etatEmploye, etatSemaine, marquesChangement, semainesDes } from './publicationPlanning.js';

// Composition de la grille de la semaine (lot E : sortie de Planning.jsx) :
// lignes, horaires, coût, points CCNT et publication. Appelée à la même place,
// l'ordre des hooks ne change pas.
export function useCompositionGrille({
  absencesCcnt, canWrite, DAYS, employees, estMasque, filtreEffectif, groupesActifs, groupesEtab,
  isMobile, mobileDate, passeFiltre, planningEtab, publicationPrete, publicationsEtab, reglagesCcnt,
  selectedDate, todayStr
}) {
  // ─── Grille, lot L5 (composition de l'écran 11) ───
  // Lignes affichées (masques et filtre de groupe), leurs horaires, la ligne
  // « À pourvoir », les heures dues sous chaque nom et le total du jour en
  // pied. Le coût par jour vient de la carte du coût du personnel (direction
  // seule, onParJour) : la grille ne lit rien de la Comptabilité.
  const joursGrille = DAYS.map(d => d.date);
  const debutGrille = joursGrille[0];
  const finGrille = joursGrille[joursGrille.length - 1];
  const lignesGrille = employees.filter(e => passeFiltre(e.id));
  const cleLignesGrille = lignesGrille.map(e => e.id).join(',');
  const shiftsGrille = React.useMemo(() => {
    const ids = new Set(cleLignesGrille ? cleLignesGrille.split(',') : []);
    return planningEtab.filter(s => ids.has(s.userId));
  }, [planningEtab, cleLignesGrille]);
  const [coutJours, setCoutJours] = React.useState(null);
  // Ce que la carte du coût ne compte pas : un groupe filtré, des personnes
  // masquées qui ont des horaires sur la période.
  const masquesAvecHoraires = planningEtab.some(s => estMasque(s.userId) && s.date >= debutGrille && s.date <= finGrille);
  const porteeCout = [
    groupesActifs && filtreEffectif !== 'tous' && (filtreEffectif === 'sans'
      ? <span key="g">Personnes sans catégorie seulement.</span>
      : <React.Fragment key="g"><span>Catégorie affichée seulement :</span> <span data-no-translate>{groupesEtab.groupes.find(g => g.id === filtreEffectif)?.nom || ''}</span>.</React.Fragment>),
    masquesAvecHoraires && <span key="m">Sans les personnes masquées du planning.</span>,
  ].filter(Boolean);

  // Constats de conformité CCNT de la période affichée, pour qui écrit le
  // planning : la grille (semaines affichées) ou, au téléphone, la semaine du
  // jour lu. Marques par case et panneau « Conformité CCNT ».
  const periodeCcnt = isMobile
    ? { debut: lundiCcnt(mobileDate), fin: decalerCcnt(lundiCcnt(mobileDate), 6) }
    : { debut: DAYS[0]?.date, fin: DAYS[DAYS.length - 1]?.date };
  const constatsCcnt = React.useMemo(() => (canWrite && periodeCcnt.debut ? analyserEquipe({
    userIds: employees.map(e => e.id),
    shifts: planningEtab,
    absences: absencesCcnt,
    debut: periodeCcnt.debut,
    fin: periodeCcnt.fin,
    ...reglagesCcnt,
  }) : []), [canWrite, employees, planningEtab, absencesCcnt, periodeCcnt.debut, periodeCcnt.fin, reglagesCcnt.heuresSemaine, reglagesCcnt.saisonnier]);
  const constatsCcntCase = React.useMemo(() => constatsParCase(constatsCcnt), [constatsCcnt]);

  // Publication (lot C de l'audit), pour qui écrit le planning : les semaines
  // que touchent les jours affichés, ou au téléphone la semaine du jour lu.
  // L'état et le bouton de la barre, la marque des horaires changés depuis la
  // publication, le point CCNT du délai de deux semaines. Les écarts se
  // comptent sur tous les horaires de la maison, comme l'instantané de la base.
  const cleSemainesPub = (isMobile ? [lundiCcnt(mobileDate)] : semainesDes(joursGrille)).join(',');
  const etatsPub = React.useMemo(() => (canWrite && publicationPrete && cleSemainesPub
    ? cleSemainesPub.split(',').map(semaine => etatSemaine({ semaine, publications: publicationsEtab.publications, horaires: planningEtab, aujourdhui: todayStr }))
    : []), [canWrite, publicationPrete, cleSemainesPub, publicationsEtab.publications, planningEtab, todayStr]);
  const barrePub = etatBarre(etatsPub);
  const marquesPub = React.useMemo(() => marquesChangement(etatsPub), [etatsPub]);
  const pointsCcntPub = React.useMemo(() => constatsDelai(etatsPub, TEXTES_CCNT.delaiPublication), [etatsPub]);
  // Côté employé (« Mes horaires ») : l'état d'une semaine qu'il parcourt.
  const publicationEmploye = publicationPrete
    ? (semaine) => etatEmploye({ semaine, publications: publicationsEtab.publications, aPublie: publicationsEtab.aPublie, horaires: planningEtab, aujourdhui: todayStr })
    : null;

  // Mois courant en label fr (ex: "avril 2026")
  const currentMonthLabel = React.useMemo(() => {
    const ref = new Date(selectedDate + 'T12:00:00');
    return ref.toLocaleDateString('fr-CH', { month: 'long', year: 'numeric' });
  }, [selectedDate]);
  return {
    barrePub, constatsCcnt, constatsCcntCase, coutJours, currentMonthLabel, debutGrille, finGrille,
    joursGrille, lignesGrille, marquesPub, pointsCcntPub, porteeCout, publicationEmploye,
    setCoutJours, shiftsGrille
  };
}
