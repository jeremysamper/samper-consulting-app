import FondPersonnel from './FondPersonnel.jsx';
import { ui } from './reglagesUi.jsx';
import AccountModal from '../../auth/AccountModal.jsx';
import { useShell } from '../../../layouts/ShellContext.js';
import CodePointage from '../../planning/borne/CodePointage.jsx';
import CodePinPersonnel from './CodePinPersonnel.jsx';
import { estSessionPin } from '../../../services/sessionAppareil.js';

// ─────────────────────────────────────────────────────────────────────────────
// Section « Mon compte » : l'écran d'origine (prénom, nom, téléphone, mot de
// passe, double authentification du consultant, déconnexion), posé dans la
// page. La coque (AppLayout, par ShellContext) fournit ce qu'elle fournissait
// à la fenêtre : le nom affiché tout de suite après un enregistrement, la
// fenêtre du mot de passe, le rangement du menu, la déconnexion.
// Dessous, le code personnel de pointage à la borne (lot L6), puis le code
// PIN des tablettes partagées, dans une session ouverte par mot de passe
// (mode PIN, 10.12.2026 ; le consultant n'a pas de code PIN).
// ─────────────────────────────────────────────────────────────────────────────

export default function SectionMonCompte({ user, etablissement }) {
  const shell = useShell();
  const coque = shell?.reglages?.compte;
  if (!coque) return null;
  const sessionPin = estSessionPin(user?.id);
  return (
    <>
      <AccountModal
        user={shell.accountUser || user}
        onSaved={coque.onSaved}
        onChangePassword={coque.onChangePassword}
        onOrganize={shell.reglages.organiserMenu}
        onLogout={coque.onLogout}
        sessionPin={sessionPin}
      />
      <div style={ui.liste}><FondPersonnel /></div>
      <div data-reglage-ancre="code-pointage">
        <CodePointage etablissement={etablissement} />
      </div>
      {!sessionPin && user?.role !== 'consultant' && <CodePinPersonnel />}
    </>
  );
}
