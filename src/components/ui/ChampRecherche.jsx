import React from 'react';
import { Search } from 'lucide-react';

// ─────────────────────────────────────────────────────────────────────────────
// ChampRecherche : le champ d'un écran où l'on cherche d'abord (une étiquette,
// un réglage). Toujours ouvert, la loupe dedans ; la croix qui efface est celle
// du navigateur (type="search"). Ailleurs, la recherche reste repliée en loupe
// (SearchToggle). Habillage dans app.css (.champ-recherche).
// ─────────────────────────────────────────────────────────────────────────────

const ChampRecherche = React.forwardRef(function ChampRecherche({ value, onChange, placeholder = 'Rechercher…', libelle, className = '', style, ...props }, ref) {
  return (
    <span className={`champ-recherche no-print${className ? ` ${className}` : ''}`} style={style}>
      <Search size={18} strokeWidth={1.75} aria-hidden="true" />
      <input
        ref={ref} type="search" enterKeyHint="search" autoComplete="off"
        value={value} onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder} aria-label={libelle || placeholder}
        {...props}
      />
    </span>
  );
});

export default ChampRecherche;
