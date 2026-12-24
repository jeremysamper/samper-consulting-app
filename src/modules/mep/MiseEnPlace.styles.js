// Styles de l'accueil de la Mise en place et mise en forme de ses dates. Les
// écrans d'une liste et de sa composition sont dans mep.css.

export const s = {
  listeCard: { color: 'var(--text)', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 16, textAlign: 'left', fontFamily: 'var(--font)', minWidth: 0 },
  listeNom: { display: 'block', fontSize: 'var(--t3)', fontWeight: 'var(--g3)', color: 'var(--text)', fontFamily: 'var(--font)', overflowWrap: 'anywhere' },
  listeDate: { display: 'block', fontSize: 'var(--t1)', color: 'var(--text2)', fontWeight: 'var(--g2)', marginTop: 4 },
  listeTexte: { minWidth: 0, flex: '1 1 auto' },
  progressLabel: { display: 'block', fontSize: 'var(--t1)', color: 'var(--text2)', fontWeight: 'var(--g2)', marginTop: 4 },
  empty: { padding: '28px 18px', textAlign: 'center', color: 'var(--text3)', fontSize: 'var(--t2)' },
  moduleActions: { display: 'flex', gap: 8, flexWrap: 'wrap' },
};

// Formatage date de service (date simple, sans fuseau).
export function formatDateService(d) {
  if (!d) return 'Sans date';
  const parts = String(d).slice(0, 10).split('-');
  if (parts.length !== 3) return String(d);
  const dt = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  return dt.toLocaleDateString('fr-CH', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' });
}

// « Mercredi 23 décembre » : le jour de l'écran, en tête des listes.
export function jourEnLettres(iso) {
  const texte = new Date(`${iso}T12:00:00`).toLocaleDateString('fr-CH', { weekday: 'long', day: 'numeric', month: 'long' });
  return texte.charAt(0).toUpperCase() + texte.slice(1);
}

// Formatage horodatage « fait » en Europe/Zurich (stocke en UTC).
export function formatFaitAt(ts) {
  if (!ts) return '';
  try {
    return new Date(ts).toLocaleString('fr-CH', {
      timeZone: 'Europe/Zurich', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
    });
  } catch (e) { return ''; }
}
