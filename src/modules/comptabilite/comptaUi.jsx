import React from 'react';
import './compta.css';

// ─────────────────────────────────────────────────────────────────────────────
// Petits morceaux d'affichage partagés par les écrans de la Comptabilité :
// montants, pourcentages, dates, styles communs. Francs entiers sur les
// grandes cartes, centimes dans les listes (D21) ; une valeur inconnue
// s'écrit « pas encore de chiffre », jamais 0 ni « n/a ». Nombres et dates dans leurs propres nœuds : la
// phrase autour reste une entrée du glossaire au lieu de partir à l'IA.
// ─────────────────────────────────────────────────────────────────────────────

const JOURS_COURTS = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'];

export const chf = (n) => (Number(n) || 0).toLocaleString('fr-CH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const chfEntier = (n) => Math.round(Number(n) || 0).toLocaleString('fr-CH', { maximumFractionDigits: 0 });
export const pctTexte = (p) => `${(Math.round(p * 10) / 10).toLocaleString('fr-CH', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}\u00a0%`;
export const tauxTexte = (t) => `${String(t).replace('.', ',')}\u00a0%`;
export const dateCH = (iso) => (iso ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : '');
// « ven. 30.10 »
export const jourCourt = (iso) => `${JOURS_COURTS[new Date(`${iso}T12:00:00Z`).getUTCDay()]} ${iso.slice(8, 10)}.${iso.slice(5, 7)}`;
export const pluriel = (n, un, plusieurs) => (n > 1 ? plusieurs : un);

// Montant saisi : « 2 650,50 », « 2'650.50 », « 2650 » → 2650.5 ; '' → null ;
// illisible, plus de deux décimales ou 10 millions et plus → NaN.
export function lireMontant(texte) {
  const s = String(texte ?? '').replace(/[\s  '’]/g, '').replace(',', '.');
  if (!s) return null;
  if (!/^\d+(\.\d{0,2})?$/.test(s)) return NaN;
  const n = Number(s);
  return n < 10000000 ? n : NaN;
}

// « CHF 1 234,50 » (ou entier), « pas encore de chiffre » sans valeur.
export function Chf({ v, entier = false }) {
  if (v == null) return <span>pas encore de chiffre</span>;
  return <span style={{ fontFamily: 'var(--font-num)', whiteSpace: 'nowrap' }}><span>CHF</span> <span>{entier ? chfEntier(v) : chf(v)}</span></span>;
}

// Montant seul, sans « CHF », aligné à droite dans un tableau.
export function Montant({ v }) {
  return <span style={{ fontFamily: 'var(--font-num)', whiteSpace: 'nowrap' }}>{v == null ? 'pas encore de chiffre' : chf(v)}</span>;
}

// Un montant qui compte, seul dans son bandeau : ce qu'il est, sa date, le
// chiffre en grand, et dessous ce qui le rend incertain.
export function BandeauMontant({ titre, sous = null, valeur, children, ...props }) {
  return (
    <section className="bandeau compta-montant" {...props}>
      <div style={{ minWidth: 0 }}>
        <h2 className="couleur-titre">{titre}</h2>
        {sous && <p className="couleur-sous" style={{ color: 'var(--text2)' }}>{sous}</p>}
      </div>
      <p className="couleur-chiffre">
        {valeur == null ? <span className="couleur-sous">pas encore de chiffre</span>
          : <><span className="couleur-valeur" data-no-translate="">{chf(valeur)}</span><span className="couleur-unite">CHF</span></>}
      </p>
      {children}
    </section>
  );
}

// Les listes, les titres et les lignes viennent des pièces communes (Rangee,
// GroupeListe, .tableau, .phrase) : il ne reste ici que ce qui est propre aux
// montants.
export const st = {
  page: { display: 'flex', flexDirection: 'column', gap: 16, minWidth: 0, maxWidth: '100%' },
  num: { fontFamily: 'var(--font-num)', fontSize: 'var(--t2)', color: 'var(--text)', whiteSpace: 'nowrap' },
  // Cible tactile de 44 px ; le texte du lien dans un seul <span> (une espace
  // entre deux enfants d'un inline-flex disparaîtrait).
  lien: {
    display: 'inline-flex', alignItems: 'center', background: 'none', border: 'none', padding: '0', minHeight: 44, color: 'var(--lien)',
    textDecoration: 'underline', textUnderlineOffset: 3, cursor: 'pointer', fontFamily: 'var(--font)', fontSize: 'inherit', textAlign: 'left',
  },
};
