import React from 'react';
import { ChevronDown } from 'lucide-react';

// ─────────────────────────────────────────────────────────────────────────────
// ChoixFiltre : une dimension de filtre trop longue pour une rangée de mots
// (huit motifs de perte, dix-huit catégories de produits) se choisit dans une
// liste déroulante. Un seul mot à l'écran au lieu de la rangée ; au doigt,
// la liste du système s'ouvre en grand (roue ou feuille sur iPad).
//
// Un mot et son chevron, sans case ; un filtre posé (valeur différente de
// `defaut`) porte le trait court des choix en cours, posé sur l'enveloppe : la
// liste, elle, suit les règles des champs d'app.css (--controle, 44 px au
// doigt, et un arrondi qui ferait remonter le trait à ses bouts).
//
// Props :
//   libelle  : nom accessible de la liste (« Motif », « Catégorie »)
//   valeur   : id de l'option choisie
//   options  : [{ id, label, brut }] ; brut : un nom saisi, jamais traduit
//   onChange : (id) => void
//   defaut   : id de l'option « tout » (le filtre n'est pas posé)
//   court    : sans filtre posé, le nom de la dimension (« Personne ») au lieu
//              de « Toutes les personnes » : trois filtres tiennent sur une
//              ligne au téléphone
//   affiche  : ce que dit la liste fermée quand l'option choisie en dit plus
//              (« 23.12.2026 » pour « 23.12.2026, en cours »)
// ─────────────────────────────────────────────────────────────────────────────

const styles = {
  enveloppe: { position: 'relative', display: 'inline-flex', alignItems: 'center', flex: '0 1 auto', minWidth: 0, maxWidth: '100%' },
  select: {
    appearance: 'none',
    WebkitAppearance: 'none',
    minWidth: 0,
    maxWidth: '100%',
    padding: '0 24px 0 0',
    borderRadius: 0,
    borderWidth: 0,
    background: 'transparent',
    color: 'var(--text)',
    fieldSizing: 'content',
    fontFamily: 'var(--font)',
    fontSize: 'var(--t2)',
    fontWeight: 'var(--g3)',
    textOverflow: 'ellipsis',
    cursor: 'pointer',
  },
  actif: { boxShadow: 'inset 0 -3px 0 var(--accent-encre)' },
  chevron: { position: 'absolute', right: 2, pointerEvents: 'none', color: 'var(--text2)' },
  court: { display: 'inline-flex', alignItems: 'center', minHeight: 'var(--controle)', paddingRight: 24, color: 'var(--text)', fontSize: 'var(--t2)', fontWeight: 'var(--g3)', whiteSpace: 'nowrap' },
  dessus: { position: 'absolute', inset: 0, width: '100%', height: '100%', opacity: 0 },
};

export default function ChoixFiltre({ libelle, valeur, options, onChange, defaut, court = false, affiche = null, style = {} }) {
  const pose = defaut !== undefined && valeur !== defaut;
  const enMot = Boolean(affiche) || (court && !pose);
  return (
    <span className="choix-filtre" data-filtre={libelle} style={{ ...styles.enveloppe, ...(pose ? styles.actif : null), ...style }}>
      {enMot && <span aria-hidden="true" style={styles.court}>{affiche || libelle}</span>}
      <select
        aria-label={libelle}
        title={libelle}
        value={valeur}
        onChange={(e) => onChange?.(e.target.value)}
        style={{ ...styles.select, ...(enMot ? styles.dessus : null) }}
      >
        {(options || []).map((o) => <option key={o.id} value={o.id} data-no-translate={o.brut ? '' : undefined}>{o.label}</option>)}
      </select>
      <ChevronDown size={16} strokeWidth={1.75} aria-hidden="true" style={styles.chevron} />
    </span>
  );
}
