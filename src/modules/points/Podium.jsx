import { formatPoints } from './bareme.js';
import PhotoCadeau from './PhotoCadeau.jsx';

// ─────────────────────────────────────────────────────────────────────────────
// Pièces partagées par l'écran de l'employé (MesPoints) et la gestion
// (GestionPoints) : le nombre de points, la médaille, le podium et la case
// d'un cadeau.
// ─────────────────────────────────────────────────────────────────────────────

// Nombre de points dans son nœud, le mot à côté (traduction du DOM).
export function NombrePoints({ n, signe = false, style }) {
  const v = Number(n) || 0;
  const texte = (signe && v > 0 ? '+' : '') + formatPoints(v);
  return (
    <span style={{ whiteSpace: 'nowrap', ...style }}>
      <span data-no-translate style={{ fontFamily: 'var(--font-num)', fontVariantNumeric: 'tabular-nums' }}>{texte}</span>
      {' '}<span>{Math.abs(v) > 1 ? 'points' : 'point'}</span>
    </span>
  );
}

// Médaille : or, argent, bronze selon le rang (deux premiers à égalité : deux
// médailles d'or), le rang écrit dessus. Couleurs par jetons (--medaille-*).
const COULEURS_MEDAILLE = { 1: 'var(--medaille-or)', 2: 'var(--medaille-argent)', 3: 'var(--medaille-bronze)' };
export function Medaille({ rang }) {
  return (
    <svg className="points-medaille" viewBox="0 0 40 50" role="img" aria-label={String(rang)} focusable="false" data-no-translate>
      <path d="M9 0h9l5 17h-9z" style={{ fill: 'var(--medaille-ruban)' }} />
      <path d="M31 0h-9l-5 17h9z" style={{ fill: 'var(--medaille-ruban)', opacity: 0.8 }} />
      <circle cx="20" cy="33" r="16" style={{ fill: COULEURS_MEDAILLE[rang] || 'var(--medaille-bronze)' }} />
      <circle cx="20" cy="33" r="12.5" style={{ fill: 'none', stroke: 'var(--medaille-texte)', strokeOpacity: 0.25, strokeWidth: 1 }} />
      <text x="20" y="33" textAnchor="middle" dominantBaseline="central" style={{ fill: 'var(--medaille-texte)', fontFamily: 'var(--font-num)', fontSize: 15, fontWeight: 400 }}>{rang}</text>
    </svg>
  );
}

// Podium : trois places sur un bandeau de toute la largeur, le 1er au centre avec sa
// grande médaille, le 2e à gauche, le 3e à droite (placement par la feuille ;
// l'ordre de lecture reste 1, 2, 3).
// `onOuvrir` : la case devient un bouton (gestion) ; sans lui, elle se lit
// (équipe). `p.moi` ajoute « Vous » sous le prénom.
export function PodiumCartes({ podium, onOuvrir }) {
  if (!podium?.length) return null;
  return (
    <section className="groupe" aria-labelledby="points-podium-titre">
      <div className="groupe-tete"><h2 id="points-podium-titre" className="groupe-titre">Podium</h2></div>
      <div className="points-podium" data-places={podium.length}>
        {podium.map((p, i) => {
          const Case = onOuvrir ? 'button' : 'div';
          return (
            <Case
              key={p.userId} className="points-podium-place" data-place={i + 1}
              {...(onOuvrir ? { type: 'button', onClick: () => onOuvrir(p) } : null)}
            >
              <Medaille rang={p.rang} />
              <span className="points-podium-prenom" data-no-translate>{p.prenom || 'Personne sans nom'}</span>
              {p.moi && <span className="points-doux">Vous</span>}
              <NombrePoints n={p.solde} style={{ color: 'var(--text2)' }} />
            </Case>
          );
        })}
      </div>
    </section>
  );
}

// Les cadeaux de la boutique, en grille (.grille). La place des photos n'est
// gardée que si un cadeau de la liste en a une.
export function Vitrine({ cadeaux, detailDe, geste, onChoisir, ...props }) {
  const avecPhotos = cadeaux.some((c) => c.photoUrl);
  return (
    <div className="grille grille--serre points-vitrine" {...props}>
      {cadeaux.map((c) => {
        const choisir = onChoisir(c);
        const Case = choisir ? 'button' : 'div';
        return (
          <Case key={c.id} className="points-case" {...(choisir ? { type: 'button', onClick: choisir } : null)}>
            {avecPhotos && <PhotoCadeau url={c.photoUrl} style={{ borderRadius: 0 }} />}
            <span className="points-case-texte">
              <span className="points-case-nom" data-no-translate>{c.nom}</span>
              {detailDe(c)}
              <span className="points-case-pied">
                <NombrePoints n={c.cout} style={{ fontSize: 'var(--t3)' }} />
                {geste(c)}
              </span>
            </span>
          </Case>
        );
      })}
    </div>
  );
}
