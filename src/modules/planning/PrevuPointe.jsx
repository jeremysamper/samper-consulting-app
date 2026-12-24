import React from 'react';
import { calcHeures } from './soldesHeures.js';
import { formatDuree, typeHoraire } from './planningModeles.js';
import { aVerifier } from './pointageRegles.js';
import { etatPointage, sansHorairePrevu } from './prevuPointe.js';
import { LIBELLE_A_VERIFIER } from './PointageAVerifier.jsx';

// ─────────────────────────────────────────────────────────────────────────────
// Prévu et pointé, les deux pièces d'écran communes au module (planning.css) :
//   BlocPrevu     l'horaire prévu, sur le fond de son service, comme dans la
//                 grille ;
//   LignePointe   ce qui a été pointé, sans fond, nommé par son mot ; rien tant
//                 que personne n'a pointé.
// Un fond teinté veut dire « prévu », partout ; une heure pointée n'en a jamais.
// Le mot et les heures ont chacun leur nœud : le mot reste une clé du
// glossaire.
// ─────────────────────────────────────────────────────────────────────────────

const MOTS = { enPoste: 'En poste depuis', clos: "Clos d'office", pointe: 'Pointé' };

// court : dans une case de la grille, « 11:03-15:08 » et « En poste 18:25 ».
// duree : la durée pointée, écrite après les heures. dejaDit : l'écran dit à
// côté que le pointage est à vérifier ; sinon le mot de la ligne le dit.
export function LignePointe({ shift, id, court = false, duree = null, dejaDit = false }) {
  const etat = etatPointage(shift);
  if (!etat) return null;
  const verifier = !dejaDit && aVerifier(shift);
  const entre = court ? '-' : ' à ';
  return (
    <span id={id} className="pl-pointe" data-pointe={etat}>
      {verifier
        ? <span className="pl-pointe-mot" title={LIBELLE_A_VERIFIER} data-pointage-a-verifier=""><span className="pg-point" aria-hidden="true" />À vérifier</span>
        : <span className="pl-pointe-mot">{etat === 'enPoste' && court ? 'En poste' : MOTS[etat]}</span>}{' '}
      <span className="pl-pointe-heures">{shift.pointageDebut}{etat !== 'enPoste' && <>{entre}{shift.pointageFin}</>}</span>
      {duree != null && <>{' '}<span data-no-translate>{duree}</span></>}
    </span>
  );
}

export function BlocPrevu({ shift, poste = false }) {
  if (sansHorairePrevu(shift)) return <span className="pl-sans-prevu">Hors planning</span>;
  const t = typeHoraire(shift.typeShift);
  const heures = calcHeures(shift.debut, shift.fin, shift.pause);
  return (
    <span className="pl-prevu" style={{ '--bloc': t.bloc, '--teinte': t.teinte }}>
      <span className="pl-prevu-heures">{shift.debut} à {shift.fin}</span>
      <span className="pl-prevu-detail">
        <span className="pg-type">{t.label}</span>
        {heures > 0 && <>, <span className="pg-duree" data-no-translate>{formatDuree(heures)}</span></>}
        {poste && shift.poste && <>, <span>{shift.poste}</span></>}
      </span>
    </span>
  );
}
