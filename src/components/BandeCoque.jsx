// Bande de la coque, au-dessus de l'écran : un rappel (code à usage unique,
// nouvelle adresse) ou un état de l'app (hors ligne, mise à jour prête,
// Lightspeed déconnecté). Un seul dessin pour toutes : une ligne de toute la
// largeur, son texte, puis ses gestes en mots. Le ton dit la gravité : neutre
// pour un rappel, sinon les jetons du statut (info, warning, danger).
export default function BandeCoque({ ton = 'neutre', role = 'status', className = '', gestes = null, children }) {
  return (
    <div role={role} className={`bande-coque ${className}`.trim()} data-ton={ton}>
      <span>{children}</span>
      {gestes && <span className="bande-coque-gestes">{gestes}</span>}
    </div>
  );
}
