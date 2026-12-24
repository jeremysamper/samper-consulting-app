import { Parametres } from '../../parametres/index.js';

// Section « Établissement » de l'entrée Comptes : le compte de chaque
// établissement (informations, identifiant, appareils connectés, modules).
export default function SectionParametres({ user, etablissement }) {
  return <Parametres user={user} etablissement={etablissement} />;
}
