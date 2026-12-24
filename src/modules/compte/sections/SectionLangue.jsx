import { ChoixLangue } from '../ControlesAppareil.jsx';
import { Ligne, ui } from './reglagesUi.jsx';

// ─────────────────────────────────────────────────────────────────────────────
// Section « Langue » (Cet appareil) : la langue d'affichage. Le sélecteur de la
// barre du haut reste, comme raccourci : même valeur stockée (sc_lang), même
// état (useLanguage), les deux endroits sont toujours d'accord.
// ─────────────────────────────────────────────────────────────────────────────

export default function SectionLangue({ etablissement }) {
  return (
    <div style={ui.liste}>
      <Ligne colonne titre="Langue d’affichage" aide="« Original » affiche le français. La traduction ne modifie pas vos données.">
        <ChoixLangue etablissement={etablissement} />
      </Ligne>
    </div>
  );
}
