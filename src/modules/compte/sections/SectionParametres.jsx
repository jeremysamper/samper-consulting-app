import { Parametres } from '../../parametres/index.js';

// Section « Établissement » de l'entrée Comptes : le compte de chaque
// établissement (informations, identifiant, appareils connectés, modules).
// cible : l'établissement dont la fiche s'ouvre d'office (ouvrirFicheEtablissement).
export default function SectionParametres({ user, etablissement, cible = null }) {
  return <Parametres user={user} etablissement={etablissement} ouvrirId={cible} />;
}
