// Section des réglages de la caisse à ouvrir d'emblée, demandée depuis une
// autre page (Connexions : « Relier un terminal »). Demande en mémoire, lue
// une fois au montage de la section Caisse des réglages, puis effacée.
let demande = null;

export function demanderSectionCaisse(section) { demande = section || null; }
export function lireSectionCaisseDemandee() { return demande; }
export function effacerSectionCaisseDemandee() { demande = null; }
