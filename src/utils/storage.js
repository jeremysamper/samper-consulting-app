export const DATA_VERSION = '4';

export const UI_STORAGE_KEYS = {
  page: 'sc_page',
  consultantToolsTab: 'sc_consultant_tools_tab',
  // Dernier onglet des Outils consultant (préférence locale).
  consultantToolsLastTab: 'sc_consultant_tools_last_tab',
  // Onglet de l'espace Compte à ouvrir (clé ponctuelle, lue puis effacée), et
  // dernier onglet visité.
  compteTab: 'sc_compte_tab',
  compteLastTab: 'sc_compte_last_tab',
  // Fiche à ouvrir dans l'éditeur de Cartes & Recettes (clé ponctuelle posée
  // par « Modifier la fiche » du Chiffrage, lue puis effacée à l'arrivée).
  recettesEditer: 'sc_recettes_editer',
  // Carte interactive ouverte depuis Réglages > QR codes et liens (03.12.2026).
  recettesCarteQr: 'sc_recettes_carte_qr',
  // Groupe dont ouvrir la fiche dans Groupes ({ id, date }, clé ponctuelle
  // posée par une réservation de groupe, lue puis effacée à l'arrivée).
  groupesOuvrir: 'sc_groupes_ouvrir',
  // Vue à ouvrir dans Statistiques ({ famille, mesures, periode }, clé
  // ponctuelle posée par ouvrirStatistiques, lue puis effacée à l'arrivée).
  statistiquesOuvrir: 'sc_statistiques_ouvrir',
  // Plan 15, lot 5 : clés ponctuelles, lues puis effacées à l'arrivée.
  // Fil d'équipe à ouvrir dans Messages ({ canal, texte, soir }), posé par
  // une alerte ou par « Écrire à l'équipe du soir ».
  messagesOuvrir: 'sc_messages_ouvrir',
  // Procédure à lancer ou à reprendre dans SOP ({ sopId, execId }), posée
  // par « À faire maintenant ».
  sopOuvrir: 'sc_sop_ouvrir',
  // Dossier à ouvrir dans Documents ({ nom }), posé par un module (HACCP,
  // contrats, fournisseurs).
  documentsOuvrir: 'sc_documents_ouvrir',
  // Factures à ouvrir à la vérification dans Factures & achats ({ ids }),
  // posées par un manque de la Comptabilité.
  achatsVerifier: 'sc_achats_verifier',
  theme: 'sc_theme',
  lang: 'sc_lang',
  // Rappel d'activation du code à usage unique (consultants sans facteur
  // vérifié) : instant ISO jusqu'auquel « Plus tard » le cache (lendemain
  // 06:00 à Zurich).
  totpRappelJusqua: 'sc_totp_rappel_jusqua',
  // Version d'icônes pour laquelle l'appareil a lu le rappel « rafraîchir la
  // vignette de l'écran d'accueil » (iOS uniquement).
  iconTipAck: 'sc_icon_tip_ack',
  // Ordre de la liste des réservations à côté du plan de salle : 'heure'
  // (d'origine) ou 'etat'. Préférence de l'appareil.
  resaListeOrdre: 'sc_resa_liste_ordre',
  // '1' : quelqu'un a déjà tapé une quantité dans une fiche recette sur cet
  // appareil ; la phrase qui le propose ne s'y affiche plus.
  recetteQuantite: 'sc_recette_quantite',
  // Page des réglages : les derniers réglages ouverts sur cet appareil (ids),
  // et les conseils masqués ({ établissement: [ids] }).
  reglagesRecents: 'sc_reglages_recents',
  reglagesMasques: 'sc_reglages_masques'
};

export function readJson(key, fallback = null) {
  if (typeof localStorage === 'undefined') return fallback;

  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

export function writeJson(key, value) {
  if (typeof localStorage === 'undefined') return;

  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage quota or privacy mode. UI should remain usable.
  }
}

export function readText(key, fallback = '') {
  if (typeof localStorage === 'undefined') return fallback;

  try {
    return localStorage.getItem(key) ?? fallback;
  } catch {
    return fallback;
  }
}

export function writeText(key, value) {
  if (typeof localStorage === 'undefined') return;

  try {
    localStorage.setItem(key, String(value));
  } catch {
    // Storage quota or privacy mode. UI should remain usable.
  }
}

export function removeStorageKeys(keys) {
  if (typeof localStorage === 'undefined') return;

  keys.forEach((key) => {
    try {
      localStorage.removeItem(key);
    } catch {
      // Best effort cleanup.
    }
  });
}
