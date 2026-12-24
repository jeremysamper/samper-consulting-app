import React from 'react';

// ─────────────────────────────────────────────────────────────────────────────
// Pastille « +N » d'un geste qui rapporte (lot P3) : un petit rond vert à côté
// du titre du geste. Sans points (n nul), rien n'est rendu : ni nœud, ni style.
//
// coin : 'titre' (défaut) dans le texte, collée au dernier mot d'un titre qui
// peut passer à la ligne ; 'ligne' au bout du libellé d'un bouton ; 'plein' de
// même, sur un bouton foncé : elle y garde son fond (data-cadre, sans quoi la
// règle « Pastilles en texte » d'app.css la rend illisible) ; 'haut' ou
// 'bas' en coin, en position absolue, pour un bouton qui a un fond ou un
// contour. Une tuile de l'accueil n'en a pas : en coin, la pastille y flotte
// entre deux tuiles et le bord de l'écran la coupe. En coin, le bouton porteur
// doit être positionné : passer `porteurPoints(n)` dans son style.
//
// Nom accessible « +N points » par aria-labelledby sur deux nœuds : le nombre
// (data-no-translate) et le mot (traduit), jamais une chaîne assemblée.
// `aide` : phrase courte en plus (« versés à la validation »), dite aussi au
// lecteur d'écran et en infobulle.
// ─────────────────────────────────────────────────────────────────────────────

export function porteurPoints(n) {
  return n == null ? null : { position: 'relative' };
}

export default function PastillePoints({ n, aide = null, coin = 'titre' }) {
  const id = React.useId();
  if (n == null) return null;
  const ids = [`${id}-n`, `${id}-m`, aide ? `${id}-a` : null].filter(Boolean).join(' ');
  return (
    <>
      {coin === 'titre' && <>&nbsp;</>}
      <span
        className="points-pastille"
        data-points-pastille={n}
        data-cadre={coin === 'plein' ? '' : undefined}
        role="img"
        aria-labelledby={ids}
        title={aide || undefined}
        style={{ ...st.rond, ...st[coin] }}
      >
        <span id={`${id}-n`} data-no-translate aria-hidden="false">+{n}</span>
        <span id={`${id}-m`} style={st.cache}>points</span>
        {aide && <span id={`${id}-a`} style={st.cache}>{aide}</span>}
      </span>
    </>
  );
}

const st = {
  // Encre --success-text sur --success-bg : contraste au-delà de 4,5 en clair
  // (#116530 sur #dcfce7) comme en sombre ; filet --success-bd.
  rond: {
    position: 'absolute', right: -6, zIndex: 1, minWidth: 26, height: 22, padding: '0 6px', boxSizing: 'border-box',
    display: 'inline-flex', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none',
    borderRadius: 'var(--r-full)', background: 'var(--success-bg)', color: 'var(--success-text)',
    borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--success-bd)',
    fontFamily: 'var(--font-num)', fontSize: 'var(--t1)', fontWeight: 'var(--g2)', lineHeight: 1, whiteSpace: 'nowrap',
  },
  // Texte en ligne et non bloc : l'espace insécable la tient au dernier mot, et
  // la ligne du titre garde sa hauteur.
  titre: { position: 'relative', right: 'auto', display: 'inline', marginLeft: 3 },
  haut: { top: -8 },
  bas: { bottom: -8 },
  // Au bout du libellé, dans le flux : pour un bouton posé dans une rangée qui
  // défile (un rond en coin y serait rogné).
  ligne: { position: 'relative', right: 'auto', marginLeft: 8, verticalAlign: 'middle' },
  plein: { position: 'relative', right: 'auto', marginLeft: 8, verticalAlign: 'middle' },
  cache: {
    position: 'absolute', width: 1, height: 1, padding: 0, margin: -1, overflow: 'hidden',
    clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap', borderWidth: 0,
  },
};
