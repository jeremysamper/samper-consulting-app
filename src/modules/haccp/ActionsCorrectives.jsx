import React from 'react';
import { encadreStyle, encadreTitreStyle } from '../../components/ui/index.jsx';
import { st as fst } from '../../components/ui/Fenetres.jsx';
import { ACTION_AUTRE } from './HACCP.constants.js';
import { actionsProposees, plageEnClair, verdictReleve } from './haccpJour.js';

// ─────────────────────────────────────────────────────────────────────────────
// Un chiffre hors plage, dit en mots, et ce qu'on fait ensuite.
//
// Partagé par le relevé guidé (ReleveGuide.jsx) et le relevé d'une seule zone
// (ZoneTile.jsx). Dès que le chiffre tapé sort de la plage, avant d'enregistrer :
// le verdict (« Trop chaud »...), la consigne, et des actions à cocher, au
// choix, plusieurs possibles. Rien n'est obligatoire : « ✓ » ou
// « Enregistrer » enregistre avec ou sans. Les actions choisies partent dans le
// commentaire du relevé, au même INSERT (commentaireActions, haccpJour.js).
//
//   choix = { choisies: ['Chef prévenu'], autre: 'texte libre' }
//
// Nombres et unités dans leurs propres nœuds data-no-translate (Mesure) : la
// phrase autour reste une entrée du glossaire.
// ─────────────────────────────────────────────────────────────────────────────

const NBSP = ' ';

// 3.5 devient « 3,5 » ; -18 reste « -18 ».
export function nombre(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return String(v ?? '');
  return String(Math.round(n * 10) / 10).replace('.', ',');
}

// Un nombre et son unité, jamais traduits.
export function Mesure({ valeur, unite, style }) {
  return <span data-no-translate="" style={style}>{nombre(valeur)}{unite ? NBSP + unite : ''}</span>;
}

// La plage d'un appareil. Sous son nom, elle est courte : « 0 à 4 °C », « 63 °C
// ou plus ». Dans une alerte (phrase), elle se dit en entier : « Doit être entre
// 0 et 4 °C ». L'unité a son propre nœud : le traducteur ne lit « à » comme une
// plage (« to », « bis ») qu'entre deux nombres seuls, sinon comme une heure.
export function PlageTexte({ zone, phrase = false }) {
  const p = plageEnClair(zone);
  if (!phrase) {
    if (p.cle === 'entre') return <><Mesure valeur={p.min} /> à <Mesure valeur={p.max} /><span data-no-translate="">{NBSP + p.unite}</span></>;
    if (p.cle === 'au_moins') return <><Mesure valeur={p.min} unite={p.unite} /> ou plus</>;
    if (p.cle === 'au_plus') return <><Mesure valeur={p.max} unite={p.unite} /> ou moins</>;
  }
  if (p.cle === 'entre') return <>Doit être entre <Mesure valeur={p.min} /> et <Mesure valeur={p.max} unite={p.unite} /></>;
  if (p.cle === 'au_moins') return <>Doit être à <Mesure valeur={p.min} unite={p.unite} /> ou plus</>;
  if (p.cle === 'au_plus') return <>Doit être à <Mesure valeur={p.max} unite={p.unite} /> ou moins</>;
  return <>Vous n’avez pas encore fixé de limite.</>;
}

export default function ActionsCorrectives({ zone, valeur, choix, onChoix, rappelPlage = false, desactive = false }) {
  const verdict = verdictReleve(zone, valeur);
  if (!verdict || verdict.ton !== 'danger') return null;
  const actions = actionsProposees(zone, verdict.sens);
  const choisies = choix?.choisies || [];
  const basculer = (a) => onChoix({
    ...choix,
    choisies: choisies.includes(a) ? choisies.filter(x => x !== a) : [...choisies, a],
  });
  return (
    <div data-haccp-hors-plage="" className="hr-suite" style={st.bloc}>
      <div style={st.verdict}>
        {verdict.mot}
        {rappelPlage && <span style={st.rappel}>. <PlageTexte zone={zone} phrase />.</span>}
      </div>
      <div style={st.consigne}>Prévenez le chef, puis cochez l’action faite.</div>
      <div className="cases">
        {actions.map(a => (
          <label key={a}>
            <input type="checkbox" checked={choisies.includes(a)} disabled={desactive} onChange={() => basculer(a)} />
            <span>{a}</span>
          </label>
        ))}
      </div>
      {choisies.includes(ACTION_AUTRE) && (
        <input
          type="text" value={choix?.autre || ''} disabled={desactive}
          placeholder="Autre action"
          onChange={e => onChoix({ ...choix, autre: e.target.value })}
          style={fst.champ}
        />
      )}
    </div>
  );
}
const st = {
  bloc: { ...encadreStyle('erreur'), display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 },
  verdict: { ...encadreTitreStyle('erreur'), fontSize: 'var(--t2)', lineHeight: 1.3 },
  rappel: { fontWeight: 'var(--g1)', color: 'var(--text)' },
  consigne: { fontSize: 'var(--t2)', color: 'var(--text)', lineHeight: 1.4 },
};
