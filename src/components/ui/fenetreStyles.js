// Une fenêtre écrite dans son module (son voile, son cadre et son pied fixe) :
// les mêmes pièces que Fenetre, à étaler dans ses styles. Fichier sans JSX : une
// feuille de styles en .js et son essai sous Node peuvent le lire.
export const fen = {
  entete: { display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, padding: '18px 12px 8px 22px', flexShrink: 0 },
  titre: { fontSize: 'var(--t4)', fontWeight: 'var(--g2)', lineHeight: 1.25, color: 'var(--text)', fontFamily: 'var(--font)', overflowWrap: 'anywhere' },
  sousTitre: { fontSize: 'var(--t2)', color: 'var(--text2)', lineHeight: 1.45, marginTop: 3, overflowWrap: 'anywhere' },
  fermer: { flexShrink: 0, width: 44, height: 44, marginTop: -8, padding: 0, borderWidth: 0, background: 'transparent', color: 'var(--text2)', fontSize: 24, lineHeight: 1, cursor: 'pointer' },
  corps: { flex: '1 1 auto', minHeight: 0, overflowY: 'auto', padding: '10px 22px 18px' },
  colonne: { display: 'flex', flexDirection: 'column', gap: 20 },
  pied: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'flex-end', gap: '6px 18px', flexShrink: 0, padding: '12px 22px 18px' },
  rubrique: { margin: '0 0 6px', fontSize: 'var(--t3)', fontWeight: 'var(--g3)', lineHeight: 1.3, color: 'var(--text)', fontFamily: 'var(--font)' },
  texte: { fontSize: 'var(--t2)', color: 'var(--text)', lineHeight: 1.55, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' },
  // Le cadre ; la largeur reste à la fenêtre.
  cadre: { background: 'var(--surface)', borderRadius: 'var(--r-xl)', boxShadow: 'var(--sh-lg)', maxWidth: '100%', maxHeight: '90vh', display: 'flex', flexDirection: 'column', overflow: 'hidden' },
  // Un cadre qui défile en entier : son en-tête reste en haut, son corps suit.
  cadreDefilant: { background: 'var(--surface)', borderRadius: 'var(--r-xl)', boxShadow: 'var(--sh-lg)', maxWidth: '100%', maxHeight: '90vh', overflowY: 'auto' },
  enteteColle: { display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, padding: '18px 12px 8px 22px', position: 'sticky', top: 0, background: 'var(--surface)', zIndex: 2 },
  corpsSuivi: { padding: '10px 22px 22px' },
};
