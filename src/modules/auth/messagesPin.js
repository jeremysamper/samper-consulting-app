import { zurichDateHeure } from '../../utils/zurichTime.js';

// Messages du mode PIN, au vous, en phrases courtes. Un nombre ou une heure
// part dans `valeur`, rendu à part dans un nœud data-no-translate : la phrase
// reste une clé fixe des glossaires.

function heure(iso) {
  if (!iso) return null;
  try { return zurichDateHeure(iso).heure; } catch { return null; }
}

export function messageConnexionPin(r = {}) {
  switch (r.erreur) {
    case 'HORS_LIGNE':
      return { texte: "Pas de réseau. L'entrée par code demande une connexion." };
    case 'RESEAU':
      return { texte: 'Le serveur ne répond pas. Vérifiez la connexion, puis réessayez.' };
    case 'PIN_FAUX':
      return typeof r.essais_restants === 'number'
        ?{ texte: 'Code incorrect. Essais restants :', valeur: String(r.essais_restants) }
        : { texte: 'Code incorrect.' };
    case 'PIN_BLOQUE':
      return heure(r.jusqu_a)
        ? { texte: "Trop d'essais. Prochain essai possible à", valeur: heure(r.jusqu_a) }
        : { texte: "Trop d'essais. Demandez un nouveau code à votre responsable." };
    case 'POSTE_BLOQUE':
      return heure(r.jusqu_a)
        ? { texte: "Trop d'essais sur cet appareil. Prochain essai possible à", valeur: heure(r.jusqu_a) }
        : { texte: "Trop d'essais sur cet appareil. Réessayez plus tard." };
    case 'PERSONNE_REFUSEE':
      return { texte: 'Ce compte ne peut pas entrer sur cet appareil.' };
    case 'IDENTIFIANTS_FAUX':
      return { texte: 'Identifiant ou mot de passe incorrect.' };
    case 'ACCES_BLOQUE':
      return heure(r.jusqu_a)
        ? { texte: "Trop d'essais. Prochain essai possible à", valeur: heure(r.jusqu_a) }
        : { texte: "Trop d'essais. Réessayez plus tard." };
    case 'POSTE_INCONNU':
      return { texte: "Cet appareil n'est plus reconnu. Connectez-vous de nouveau." };
    case 'POSTE_REVOQUE':
      return { texte: "L'établissement a été déconnecté de cet appareil. Connectez-vous de nouveau." };
    case 'POSTE_ECHU':
      return { texte: "La connexion de l'établissement a pris fin après 30 jours. Saisissez de nouveau son identifiant et son mot de passe." };
    case 'PIN_ETEINT':
      return { texte: 'La connexion par code est coupée dans cette maison. Connectez-vous avec votre mot de passe.' };
    case 'CODE_INVALIDE':
      return { texte: "Ce code d'invitation n'est pas reconnu." };
    case 'CODE_ECHU':
      return { texte: "Ce code d'invitation a expiré. Demandez-en un nouveau." };
    case 'PIN_REFUSE':
      return { texte: 'Ce code est trop simple. Choisissez-en un autre.' };
    case 'SESSION_REFUSEE':
    case 'SESSION_INCONNUE':
      return { texte: "La session n'a pas pu s'ouvrir. Réessayez." };
    default:
      return { texte: 'Une erreur est survenue. Réessayez.' };
  }
}

// Changement de son propre code, depuis Mon compte (session ouverte par mot de passe).
export function messageChangerPin(r = {}) {
  switch (r.erreur) {
    case 'SESSION_PIN':
      return { texte: 'Votre code se change depuis une session ouverte avec votre mot de passe.' };
    case 'PIN_REFUSE':
      return { texte: "Ce code n'est pas accepté. Évitez les suites simples comme 1234. Sans code, demandez d'abord un code d'invitation." };
    default:
      return messageConnexionPin(r);
  }
}

// Geste gardé refusé (accès de l'établissement, appareils, création d'un code) : il
// manque au consultant la double authentification (AAL2_REQUIS), et à tout
// autre une session ouverte par mot de passe (SESSION_PIN), décision du
// 11.12.2026.
const PHRASE_MOT_DE_PASSE = 'Pour cette action, connectez-vous avec votre mot de passe.';
export function phraseGesteRefuse(role) {
  return role === 'consultant'
    ? 'Cette action demande la double authentification. Activez-la dans Mon compte, puis reconnectez-vous.'
    : PHRASE_MOT_DE_PASSE;
}

// Refus des RPC des accès, des appareils et des codes (err.code). role : celui de la
// personne connectée, pour dire ce qui lui manque.
export function messageRpcPin(err, role) {
  switch (err?.code) {
    case 'HORS_LIGNE':
      return 'Pas de réseau. Réessayez quand le réseau revient.';
    case 'RESEAU':
      return 'Le serveur ne répond pas. Vérifiez la connexion, puis réessayez.';
    case 'DROIT_REFUSE':
      return "Vous n'avez pas le droit de faire ce changement.";
    case 'AAL2_REQUIS':
      return phraseGesteRefuse(role);
    case 'SESSION_PIN':
      return PHRASE_MOT_DE_PASSE;
    case 'POSTE_INCONNU':
      return "Cet appareil n'existe plus.";
    case 'POSTE_REVOQUE':
      return 'Cet appareil est déjà déconnecté.';
    case 'PERSONNE_REFUSEE':
      return 'Cette personne ne peut pas recevoir de code dans cette maison.';
    case 'IDENTIFIANT_INVALIDE':
      return "L'identifiant compte 3 à 40 caractères : des lettres sans accent, des chiffres, des points ou des traits d'union.";
    case 'IDENTIFIANT_PRIS':
      return 'Cet identifiant est déjà utilisé. Choisissez-en un autre.';
    case 'MOT_DE_PASSE_REQUIS':
      return 'Choisissez un mot de passe.';
    case 'MOT_DE_PASSE_COURT':
      return 'Le mot de passe compte au moins 10 caractères.';
    case 'MOT_DE_PASSE_LONG':
      return 'Ce mot de passe est trop long.';
    case 'MOT_DE_PASSE_SIMPLE':
      return "Le mot de passe doit être différent de l'identifiant.";
    default:
      return "L'enregistrement a échoué. Réessayez.";
  }
}
