import React from 'react';
import { Btn } from '../../../components/ui/index.jsx';
import SamperMark from '../../../components/brand/SamperMark.jsx';
import { useShell } from '../../../layouts/ShellContext.js';

// ─────────────────────────────────────────────────────────────────────────────
// Réglage porté par la coque, à l'ordinateur, pour le consultant : le logo de
// l'établissement. Les gestes sont ceux de la coque (AppLayout, par
// ShellContext), les mêmes écritures qu'avant : changer ou retirer le logo,
// comme le menu du logo de la barre latérale (mêmes limites : une image,
// 500 Ko au plus). L'ordre du menu a sa propre section (SectionMenuEspaces.jsx).
// ─────────────────────────────────────────────────────────────────────────────

export function SectionLogo() {
  const shell = useShell();
  const logo = shell?.reglages?.logo;
  const fichierRef = React.useRef(null);
  if (!logo) return null;
  return (
    <div style={st.bloc}>
      <div style={st.rang}>
        <div style={st.apercu} aria-hidden="true">
          {logo.url
            ? <img src={logo.url} alt="" style={st.image} />
            : <SamperMark size={64} radius={0} title="Jouanet" style={{ width: '100%', height: '100%', display: 'block' }} />}
        </div>
        <p style={st.texte}>
          <span>Le logo de</span> <span data-no-translate="">{logo.nom || ''}</span> <span>s&apos;affiche dans le menu, sur la page d&apos;accueil et sur les factures.</span>
        </p>
      </div>
      <input ref={fichierRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={logo.onUpload} />
      <div style={st.actions}>
        <Btn variant="primary" onClick={() => fichierRef.current?.click()} style={st.btn44}>Changer le logo</Btn>
        {logo.url && <Btn variant="danger" onClick={logo.onRemove} style={st.btn44}>Retirer le logo</Btn>}
      </div>
      <p style={st.note}>Max 500 Ko. PNG, JPG ou SVG.</p>
    </div>
  );
}

const st = {
  bloc: { display: 'flex', flexDirection: 'column', gap: 14, maxWidth: 640 },
  rang: { display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' },
  apercu: { width: 64, height: 64, borderRadius: 'var(--r)', overflow: 'hidden', flexShrink: 0 },
  image: { width: '100%', height: '100%', objectFit: 'cover', display: 'block' },
  texte: { margin: 0, flex: '1 1 240px', fontSize: 'var(--t2)', color: 'var(--text)', lineHeight: 1.5 },
  actions: { display: 'flex', gap: 8, flexWrap: 'wrap' },
  note: { margin: 0, fontSize: 'var(--t1)', color: 'var(--text2)' },
  btn44: { minHeight: 44 },
};
