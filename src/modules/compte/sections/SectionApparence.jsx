import { Btn } from '../../../components/ui/index.jsx';
import { useTheme } from '../../../hooks/useTheme.js';
import { APPARENCE, reinitialiserPreferences } from '../../../services/preferencesAppareil.js';
import { BasculeAnimations, BasculeContraste, ChoixDensite, ChoixTeinte, ChoixTexte, ChoixTheme } from '../ControlesAppareil.jsx';
import { Ligne, ui } from './reglagesUi.jsx';

// ─────────────────────────────────────────────────────────────────────────────
// Section « Apparence » (Cet appareil) : thème, taille du texte, densité,
// couleur des actions, animations, contraste. Tout vaut pour cet appareil et
// s'applique tout de suite, à toute l'app (services/preferencesAppareil.js,
// règles « Préférences de l'appareil » d'app.css). Les contrôles vivent dans
// ControlesAppareil.jsx.
// ─────────────────────────────────────────────────────────────────────────────

export default function SectionApparence({ shellMode = 'ordinateur' }) {
  const { setTheme } = useTheme();
  const reinitialiser = () => {
    setTheme('system');
    reinitialiserPreferences(APPARENCE);
  };

  return (
    <div style={ui.liste}>
      <Ligne colonne ancre="theme" titre="Thème"><ChoixTheme /></Ligne>
      <Ligne colonne ancre="texte" titre="Taille du texte"><ChoixTexte /></Ligne>
      <Ligne colonne ancre="densite" titre="Densité" aide="La hauteur des lignes et des boutons."><ChoixDensite shellMode={shellMode} /></Ligne>
      <Ligne colonne ancre="couleur" titre="Couleur des actions" aide="Couleur du bouton principal et des choix."><ChoixTeinte /></Ligne>
      <Ligne ancre="animations" titre="Réduire les animations" aide="Les écrans changent d'un coup, sans glissement."><BasculeAnimations /></Ligne>
      <Ligne ancre="contraste" titre="Contraste renforcé" aide="Les petits textes et les contours sont plus marqués."><BasculeContraste /></Ligne>
      <div style={ui.pied}>
        <Btn variant="ghost" onClick={reinitialiser} style={ui.btn44}>Réinitialiser l'apparence</Btn>
      </div>
    </div>
  );
}
