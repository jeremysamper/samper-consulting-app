import CodesEquipe from '../../comptes/CodesEquipe.jsx';
import { Roles } from '../../roles/index.js';

// Section « Utilisateurs » de l'entrée Comptes. Le consultant règle les comptes
// et les droits ; un patron, les codes PIN de son équipe.
export default function SectionRoles({ user, etablissement }) {
  return user?.role === 'consultant'
    ? <Roles user={user} etablissement={etablissement} />
    : <CodesEquipe user={user} etablissement={etablissement} />;
}
