import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { formatDateCourte, formatJourSemaine } from '../../utils/dateHelpers.js';
import {
  joursAnticipation, joursAvant, libelleEcheance, metaStatut,
} from './typesGroupe.js';
import NomGroupe from './NomGroupe.jsx';

// ─────────────────────────────────────────────────────────────────────────────
// Alerte d'anticipation : les groupes des 14 prochains jours.
//
// Un groupe entre ici à J-14 et y reste jusqu'au jour J. C'est le moment où il
// faut passer les commandes de volume et lancer la grosse production : deux
// semaines plus tard il ne reste que l'urgence.
//
// Un seul bandeau pétrole porte le titre, sa phrase et les groupes, chacun avec
// le point de son état (demande de Jérémy du 24.12.2026 : voir l'essentiel tout
// de suite). Aucun groupe dans la fenêtre : rien du tout, un écran qui crie tout
// le temps n'alerte plus personne.
//
// Sur téléphone (`compact`) les groupes repousseraient le mois hors de l'écran :
// le bandeau s'y réduit à son titre et se déplie d'un toucher.
// ─────────────────────────────────────────────────────────────────────────────

export default function AlerteAnticipation({ groupes, aujourdhui, compact = false, onOuvrir }) {
  // null = l'utilisateur n'a rien choisi : déplié sur tablette, replié sur téléphone.
  const [choix, setChoix] = useState(null);
  if (!groupes || !groupes.length) return null;
  const ouvert = choix ?? !compact;

  const restants = groupes.filter((g) => g.statut !== 'pret').length;
  const n = groupes.length;

  return (
    <section className="bandeau ton-nuit grp-anticiper" role="status">
      <button type="button" className="grp-anticiper-tete" onClick={() => setChoix(!ouvert)} aria-expanded={ouvert}>
        <span>
          <strong><span data-no-translate="">{n}</span> <span>{n > 1 ? 'groupes dans les' : 'groupe dans les'}</span> <span data-no-translate="">{joursAnticipation()}</span> <span>jours à venir</span></strong>
          {restants === 0 ? 'Tout est prêt.' : <><span data-no-translate="">{restants}</span> <span>à préparer</span></>}
        </span>
        <ChevronDown size={22} strokeWidth={1.75} aria-hidden="true" />
      </button>

      {ouvert && (
        <div className="grp-anticiper-liste">
          {groupes.map((g) => {
            const m = metaStatut(g.statut);
            const jours = joursAvant(g.dateEvenement, aujourdhui);
            const presse = jours <= 3 && g.statut !== 'pret';
            return (
              <button key={g.id} type="button" className="grp-fiche" onClick={() => onOuvrir?.(g)} title={m.detail}>
                <span style={presse ? { color: 'var(--danger-text)', fontWeight: 'var(--g3)' } : undefined}>{libelleEcheance(jours)}</span>
                <span className="grp-fiche-nom" data-no-translate={g.nom ? '' : undefined}>{g.nom || <NomGroupe g={g} />}</span>
                <span>{formatJourSemaine(g.dateEvenement)} {formatDateCourte(g.dateEvenement)}, {g.nbPax} <span>{g.nbPax > 1 ? 'couverts' : 'couvert'}</span></span>
                <span className="grp-etat"><span className="grp-point" style={{ color: m.barre }} aria-hidden="true" />{m.label}</span>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
