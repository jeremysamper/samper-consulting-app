import { Check } from 'lucide-react';
import { Btn, Etat } from '../../components/ui/index.jsx';
import { dateLongue, st } from './spaUi.jsx';

// ─────────────────────────────────────────────────────────────────────────────
// Un bon cadeau : ce qu'il offre en grand, son code, sa date limite et son
// geste. Même dessin dans l'onglet Bons (une case de la grille), sur la fiche du
// client et dans la fenêtre « Offrir un bon cadeau ».
// ─────────────────────────────────────────────────────────────────────────────

export function etatBon(b, aujourdhui) {
  if (b.utiliseAt) return { id: 'utilise', label: 'Utilisé', ton: 'neutre' };
  if (b.valableJusqu && b.valableJusqu < aujourdhui) return { id: 'expire', label: 'Expiré', ton: 'danger' };
  return { id: 'valable', label: 'Valable', ton: 'success' };
}

export default function BonCarte({ bon: b, aujourdhui, nomClient: nom, onClient, onBasculer, compact = false }) {
  const e = etatBon(b, aujourdhui);
  return (
    <article className="spa-bon" data-clos={e.id !== 'valable' ? '' : undefined}>
      <div className="spa-bon-tete">
        <span style={{ color: 'var(--text2)', fontSize: 'var(--t2)' }}>{b.motif === 'anniversaire' ? "Bon d'anniversaire" : 'Bon cadeau'}</span>
        <Etat ton={e.ton}>{e.label}</Etat>
      </div>
      <div className="spa-bon-valeur">{b.valeur}</div>
      {b.message && !compact && <div style={{ color: 'var(--text2)', fontSize: 'var(--t2)', lineHeight: 1.5 }}>{b.message}</div>}
      <div className="spa-bon-code" data-no-translate>{b.code}</div>
      <div className="spa-bon-pied">
        <span style={{ minWidth: 0 }}>
          {nom && onClient && <button type="button" onClick={onClient} style={{ ...st.lien, padding: 0 }} data-no-translate>{nom}</button>}
          <span style={{ display: 'block' }}>
            {b.utiliseAt && <><span>Utilisé le</span> <span data-no-translate>{dateLongue(String(b.utiliseAt).slice(0, 10))}</span></>}
            {!b.utiliseAt && (b.valableJusqu
              ? <><span>Valable jusqu’au</span> <span data-no-translate>{dateLongue(b.valableJusqu)}</span></>
              : <span>Sans date limite</span>)}
          </span>
        </span>
        {onBasculer && (
          <Btn onClick={onBasculer}>
            {b.utiliseAt
              ? <span>Annuler l’utilisation</span>
              : <><Check size={17} strokeWidth={1.75} aria-hidden="true" /> <span>Marquer utilisé</span></>}
          </Btn>
        )}
      </div>
    </article>
  );
}
