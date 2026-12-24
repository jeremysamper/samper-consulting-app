// Ouvrir un classeur Excel ou un fichier CSV avec SheetJS.
// Un CSV enregistré en UTF-8 sans marque d'encodage (Google Sheets, Numbers)
// était lu en latin : les accents arrivaient cassés, et une colonne
// « Ingrédient » n'était plus reconnue. Un texte se décode donc avant d'être
// donné à SheetJS : en UTF-8 d'abord, sinon en Windows-1252 (Excel sous Windows).

// Un classeur porte toujours des octets nuls dès ses premiers blocs, un CSV jamais.
const estTexte = (octets) => octets.length > 0 && !octets.subarray(0, 4096).includes(0);

export function decoderTexte(octets) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(octets);
  } catch {
    return new TextDecoder('windows-1252').decode(octets);
  }
}

// XLSX : la bibliothèque, chargée à la demande par l'appelant.
export function lireClasseur(XLSX, donnees, options = {}) {
  const octets = donnees instanceof Uint8Array ? donnees : new Uint8Array(donnees);
  return estTexte(octets)
    ? XLSX.read(decoderTexte(octets), { ...options, type: 'string' })
    : XLSX.read(octets, { ...options, type: 'array' });
}
