import React from 'react';
import { st } from '../../components/ui/Fenetres.jsx';
import { notify } from '../../components/toast/index.js';
import { aVerifier, raisonsAVerifier } from './pointageRegles.js';
import { PHRASE_PROPRE_POINTAGE, SUCCES_GARDE, garderPointage } from './gardePointage.js';

// ─────────────────────────────────────────────────────────────────────────────
// Pointage à vérifier (lot D de l'audit du planning, 16.12.2026) : les pièces
// d'écran partagées par la grille, la fenêtre d'un horaire, « À traiter » et
// « Mes horaires ». La règle est dans pointageRegles.js, la garde dans
// gardePointage.js. Pas de marque au tableau de bord.
// Une heure ne partage jamais le nœud de texte d'une phrase : la phrase reste
// une clé fixe des glossaires, l'heure a son nœud hors traduction.
// ─────────────────────────────────────────────────────────────────────────────

export const LIBELLE_A_VERIFIER = 'Pointage à vérifier';
export const PHRASE_MES_HORAIRES = "La direction va vérifier ce pointage. En attendant, votre solde compte l'horaire prévu.";

const point = {
  display: 'inline-block', width: 8, height: 8, borderRadius: 'var(--r-full)', background: 'var(--warning-strong)', flexShrink: 0,
};

// Point de la grille : une image nommée « Pointage à vérifier ». Posé dans le
// texte de l'horaire, il entre dans le nom que la case assemble par
// aria-labelledby, et se lit aussi quand la case n'est pas une commande.
export function PointAVerifier({ style = null }) {
  return <span className="no-print" role="img" aria-label={LIBELLE_A_VERIFIER} title={LIBELLE_A_VERIFIER} data-pointage-a-verifier="" style={{ ...point, ...style }} />;
}

// Marque lisible (listes) : le point et sa phrase.
export function MarqueAVerifier({ style = null }) {
  return (
    <span data-pointage-a-verifier="" style={{ ...s.marque, ...style }}>
      <span aria-hidden="true" style={point} />
      <span>{LIBELLE_A_VERIFIER}</span>
    </span>
  );
}

// « Mes horaires » : la phrase sous l'horaire de la personne.
export function PhraseAVerifier({ style = null }) {
  return (
    <span data-pointage-a-verifier="" style={{ ...s.marque, ...s.phrase, ...style }}>
      <span aria-hidden="true" style={{ ...point, marginTop: 6 }} />
      <span>{PHRASE_MES_HORAIRES}</span>
    </span>
  );
}

// Une raison, sans sa ponctuation de liste : la phrase, puis les heures dans
// leurs nœuds.
export function TexteRaison({ r }) {
  if (r.type === 'court') return <span>moins de 15 minutes pointées</span>;
  const [pointe, prevu] = r.type === 'arrivee' ? ['arrivée pointée à', 'prévue à'] : ['départ pointé à', 'prévu à'];
  return (
    <>
      <span>{pointe}</span>{' '}<span data-no-translate>{r.pointe},</span>{' '}
      <span>{prevu}</span>{' '}<span data-no-translate>{r.prevu}</span>
    </>
  );
}

// La raison, dans la fenêtre d'un horaire ; rien si l'horaire n'est pas à
// vérifier.
export function DetailAVerifier({ shift }) {
  const raisons = raisonsAVerifier(shift);
  if (!raisons.length) return null;
  return (
    <div data-pointage-a-verifier="" style={s.detail}>
      <p style={s.detailTitre}>Ce pointage est à vérifier :</p>
      <ul style={s.liste}>{raisons.map((r) => <li key={r.type}><TexteRaison r={r} /></li>)}</ul>
      <p style={s.detailTexte}>Le solde compte l'horaire prévu tant que le pointage n'est pas gardé ou corrigé.</p>
    </div>
  );
}

// « Garder le pointage », en un toucher. Sur sa propre ligne : la phrase à la
// place du bouton. L'appelant décide de l'afficher (même condition que la
// correction manuelle) ; rien si l'horaire n'est pas à vérifier.
// onGarde(shift) reçoit l'horaire rendu par la base. Un geste à la fois.
export function GarderPointage({ shift, moi, onGarde = null, boutonStyle = null }) {
  const [enCours, setEnCours] = React.useState(false);
  const verrou = React.useRef(false);
  if (!aVerifier(shift)) return null;
  if (shift.userId === moi) return <p style={s.propre}>{PHRASE_PROPRE_POINTAGE}</p>;
  const garder = async (e) => {
    e?.stopPropagation?.();
    if (verrou.current) return;
    verrou.current = true;
    setEnCours(true);
    try {
      const { shift: garde, error } = await garderPointage(shift.id);
      if (error) { notify(error, 'error'); return; }
      notify(SUCCES_GARDE, 'success');
      onGarde?.(garde);
    } finally {
      verrou.current = false;
      setEnCours(false);
    }
  };
  return (
    <button type="button" onClick={garder} disabled={enCours} aria-busy={enCours || undefined} data-garder-pointage="" style={boutonStyle || st.secondaire}>
      Garder le pointage
    </button>
  );
}

const s = {
  marque: { display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 'var(--t1)', color: 'var(--warning-text)' },
  phrase: { alignItems: 'flex-start', fontSize: 'var(--t2)', lineHeight: 1.45 },
  detail: {
    padding: '12px 14px', borderRadius: 'var(--r)', background: 'var(--warning-bg)', color: 'var(--warning-text)',
    fontSize: 'var(--t2)', lineHeight: 1.5,
  },
  detailTitre: { margin: 0, fontWeight: 'var(--g3)' },
  liste: { margin: '4px 0 0', paddingLeft: 20 },
  detailTexte: { margin: '6px 0 0' },
  // Dans une rangée de boutons : sur sa propre ligne, après eux.
  propre: { margin: 0, flexBasis: '100%', order: 1, fontSize: 'var(--t2)', lineHeight: 1.5, color: 'var(--text2)' },
};
