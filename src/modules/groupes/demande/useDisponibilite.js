import { useCallback, useEffect, useMemo, useState } from 'react';
import { useReglagesMaison } from '../../../hooks/useReglagesMaison.js';
import { zurichAjouterJours } from '../../../utils/zurichTime.js';
import { datesDeLaPeriode, etatDuJour, sansSaPlace, serviceDe } from './disponibilite.js';
import { useCapacite, useCouverts } from './useLecturesDemande.js';

// ─────────────────────────────────────────────────────────────────────────────
// La réponse à une date, pour une demande comme pour un groupe que l'on déplace :
// le mois montré, et l'état de chaque jour.
//   options : les demandes qui gardent une date
//   sesPlaces : [{ date, service, nb }], le groupe déjà compté que l'on déplace
// ─────────────────────────────────────────────────────────────────────────────

export function useDisponibilite(d, { etabId, aujourdhui, groupes, options, sesPlaces = null }) {
  const { fermetures } = useReglagesMaison(etabId);
  const capacite = useCapacite(etabId);
  const possibles = datesDeLaPeriode(d.periode, aujourdhui);
  // « En septembre » montre septembre, sans dire quel jour.
  const premiere = d.dates[0]?.date || possibles[0] || (d.periode?.mois?.length ? `${d.periode.mois[0]}-28` : '');
  const [mois, setMois] = useState((premiere >= aujourdhui ? premiere : aujourdhui).slice(0, 7));
  const moisDit = premiere >= aujourdhui ? premiere.slice(0, 7) : '';
  useEffect(() => { if (moisDit) setMois(moisDit); }, [moisDit]);

  const moisVoulus = [
    mois, ...possibles, ...d.dates.flatMap((x) => [zurichAjouterJours(x.date, -14), x.date, x.fin || x.date, zurichAjouterJours(x.date, 28)]),
  ].map((x) => x.slice(0, 7)).filter((m) => m >= aujourdhui.slice(0, 7));
  const { couverts: tous, lu } = useCouverts(etabId, moisVoulus);
  const couverts = useMemo(() => (sesPlaces || []).reduce(sansSaPlace, tous), [tous, sesPlaces]);

  const service = serviceDe(d.heure, d.moment);
  const nb = d.nbMax || 0;
  const etatDe = useCallback((jour) => etatDuJour({
    date: jour, service, nb, aujourdhui, groupes, options, couverts: lu(jour.slice(0, 7)) ? couverts : null, capacite, fermetures,
  }), [service, nb, aujourdhui, groupes, options, lu, couverts, capacite, fermetures]);

  return { mois, setMois, etatDe, possibles };
}
