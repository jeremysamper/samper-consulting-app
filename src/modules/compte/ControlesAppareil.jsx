import Interrupteur from '../roles/Interrupteur.jsx';
import LanguageToggle from '../../components/LanguageToggle.jsx';
import { useTheme } from '../../hooks/useTheme.js';
import { ecrirePreference, usePreferences } from '../../services/preferencesAppareil.js';
import { EtatMiseAJour } from './sections/EtatMiseAJour.jsx';
import { ChoixPilules } from './sections/reglagesUi.jsx';

// ─────────────────────────────────────────────────────────────────────────────
// Les réglages de cet appareil qui se changent là où on les lit : thème, texte,
// densité, couleur, animations, contraste, langue. Chacun s'applique à la
// seconde et ne lit rien en base ; la page des réglages les pose à trois
// endroits (sa vue d'ensemble, la rubrique Apparence, un résultat de
// recherche) sans les écrire deux fois.
//
// Le thème garde son bouton dans la barre du haut : même état (useTheme). Le
// bouton bascule entre clair et sombre ; « Comme l'appareil » ne se choisit
// qu'ici.
// ─────────────────────────────────────────────────────────────────────────────

const THEMES = [
  { id: 'light', label: 'Clair' },
  { id: 'dark', label: 'Sombre' },
  { id: 'system', label: "Comme l'appareil" },
];
const TAILLES = [
  { id: 'petite', label: 'Petite' },
  { id: 'normale', label: 'Normale' },
  { id: 'grande', label: 'Grande' },
  { id: 'tres-grande', label: 'Très grande' },
];
const DENSITES = [
  { id: 'compacte', label: 'Compacte' },
  { id: 'normale', label: 'Normale' },
  { id: 'aeree', label: 'Aérée' },
];
const TEINTES = [
  { id: 'petrole', label: 'Pétrole' },
  { id: 'bleu', label: 'Bleu' },
  { id: 'vert', label: 'Vert sapin' },
  { id: 'brique', label: 'Brique' },
  { id: 'prune', label: 'Prune' },
  { id: 'graphite', label: 'Graphite' },
];

export function ChoixTheme() {
  const { preference, setTheme } = useTheme();
  return <ChoixPilules label="Thème" valeur={preference} options={THEMES} onChange={setTheme} />;
}

export function ChoixTexte() {
  const prefs = usePreferences();
  return <ChoixPilules label="Taille du texte" valeur={prefs.texte} options={TAILLES} onChange={(v) => ecrirePreference('texte', v)} />;
}

// Compacte descend sous la cible de 44 px : proposée à la souris seulement (la
// feuille ne l'applique qu'à un pointeur fin).
export function ChoixDensite({ shellMode = 'ordinateur' }) {
  const prefs = usePreferences();
  const densites = shellMode === 'ordinateur' || prefs.densite === 'compacte' ? DENSITES : DENSITES.filter((d) => d.id !== 'compacte');
  return <ChoixPilules label="Densité" valeur={prefs.densite} options={densites} onChange={(v) => ecrirePreference('densite', v)} />;
}

export function ChoixTeinte() {
  const prefs = usePreferences();
  const teinte = TEINTES.find((t) => t.id === prefs.accent) || TEINTES[0];
  return (
    <div className="regl-teintes">
      <div role="radiogroup" aria-label="Couleur des actions">
        {TEINTES.map((t) => (
          <button key={t.id} type="button" role="radio" aria-checked={t.id === prefs.accent} aria-label={t.label} title={t.label} onClick={() => ecrirePreference('accent', t.id)}>
            <span className="pref-teinte" data-teinte={t.id} aria-hidden="true" />
          </button>
        ))}
      </div>
      <span>{teinte.label}</span>
    </div>
  );
}

export function BasculeAnimations() {
  const prefs = usePreferences();
  return (
    <Interrupteur
      checked={prefs.mouvement === 'reduit'} label="Réduire les animations"
      onChange={() => ecrirePreference('mouvement', prefs.mouvement === 'reduit' ? 'normal' : 'reduit')}
    />
  );
}

export function BasculeContraste() {
  const prefs = usePreferences();
  return (
    <Interrupteur
      checked={prefs.contraste === 'renforce'} label="Contraste renforcé"
      onChange={() => ecrirePreference('contraste', prefs.contraste === 'renforce' ? 'normal' : 'renforce')}
    />
  );
}

export function ChoixLangue({ etablissement }) {
  return <LanguageToggle etablissementId={etablissement?.id || null} />;
}

// Ce qu'une recherche sait changer sur place : l'id de la destination
// (navigationReglages.js), son contrôle, et s'il tient au bout de la ligne.
export const CONTROLES = {
  apparence_theme: { Controle: ChoixTheme },
  apparence_texte: { Controle: ChoixTexte },
  apparence_densite: { Controle: ChoixDensite },
  apparence_couleur: { Controle: ChoixTeinte },
  apparence_animations: { Controle: BasculeAnimations, auBout: true, titre: 'Réduire les animations' },
  apparence_contraste: { Controle: BasculeContraste, auBout: true, titre: 'Contraste renforcé' },
  langue: { Controle: ChoixLangue },
  mise_a_jour: { Controle: EtatMiseAJour },
};
