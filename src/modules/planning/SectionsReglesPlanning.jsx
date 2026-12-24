import React from 'react';
import { notify } from '../../components/toast/index.js';
import { Precisions } from '../../components/ui/index.jsx';
import { useReglagesMaison } from '../../hooks/useReglagesMaison.js';
import { EtatMaison } from '../compte/sections/reglagesMaisonUi.jsx';
import { ChoixPilules, Ligne, ui } from '../compte/sections/reglagesUi.jsx';

const ReglagesBornes = React.lazy(() => import('./borne/ReglagesBornes.jsx'));

// ─────────────────────────────────────────────────────────────────────────────
// Réglage du Planning (18.11.2026), table reglages_maison :
//   Pointage : comment les heures pointées se comptent (pointageRegles.js),
//     le pointage brut n'étant jamais réécrit ; et la clôture d'office d'un
//     départ oublié, faite par la base (clore_pointages_oublies, passage
//     horaire de alerts-evaluator).
//   Borne : pointer seulement à la borne, les bornes déclarées et les codes
//     personnels (borne/ReglagesBornes.jsx, lot L6).
// Écriture : consultant et patron (RLS de reglages_maison).
// ─────────────────────────────────────────────────────────────────────────────


function useBloc(etablissement, bloc) {
  const maison = useReglagesMaison(etablissement?.id || null);
  const enregistrer = async (valeur) => {
    const { error } = await maison.enregistrer(bloc, valeur);
    if (error) notify(error, 'error');
  };
  return { maison, valeur: maison[bloc], enregistrer };
}

export function SectionPointage({ etablissement }) {
  const { maison, valeur: p, enregistrer } = useBloc(etablissement, 'pointage');
  if (!etablissement?.id) return null;
  if (maison.status !== 'ready') return <EtatMaison status={maison.status} />;
  return (
    <div style={ui.liste} data-reglages-maison="pointage">
      <Ligne colonne titre="Arrivée en avance" aide="Un retard compte toujours dès le pointage.">
        <ChoixPilules
          label="Arrivée en avance"
          valeur={p.avance}
          options={[{ id: 'pointee', label: 'Comptée dès le pointage' }, { id: 'prevue', label: "Comptée dès l'heure prévue" }]}
          onChange={(v) => enregistrer({ ...p, avance: v })}
        />
      </Ligne>
      <Ligne colonne titre="Arrondi" aide="Au plus proche, vers le haut comme vers le bas.">
        <ChoixPilules
          label="Arrondi"
          valeur={String(p.arrondiMin)}
          options={[{ id: '0', label: 'À la minute' }, { id: '5', label: '5 minutes' }, { id: '15', label: '15 minutes' }]}
          onChange={(v) => enregistrer({ ...p, arrondiMin: Number(v) })}
        />
      </Ligne>
      <Ligne colonne titre="Clore un pointage oublié après" aide="Le départ prend alors l'heure de fin prévue.">
        <ChoixPilules
          label="Clore un pointage oublié après"
          valeur={p.clotureAutoH == null ? 'jamais' : String(p.clotureAutoH)}
          options={[{ id: 'jamais', label: 'Jamais' }, ...[8, 10, 12, 14, 16].map((h) => ({ id: String(h), label: `${h} h` }))]}
          onChange={(v) => enregistrer({ ...p, clotureAutoH: v === 'jamais' ? null : Number(v) })}
        />
      </Ligne>
      <Precisions titre="Heures concernées">
        <p>Soldes, relevé CCNT, salaires, Comptabilité et Statistiques. Les pointages ne changent pas.</p>
        <p>Un pointage oublié est clos automatiquement. Un départ pointé ensuite ou une correction remplace cette heure.</p>
      </Precisions>
      <React.Suspense fallback={null}>
        <ReglagesBornes etablissement={etablissement} pointage={p} enregistrer={enregistrer} />
      </React.Suspense>
    </div>
  );
}
