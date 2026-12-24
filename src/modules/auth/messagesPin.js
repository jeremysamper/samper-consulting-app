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
      return { texte: "Vous êtes hors ligne. Pour vous connecter avec votre code, vous avez besoin d’une connexion Internet." };
    case 'RESEAU':
      return { texte: 'Le serveur ne répond pas pour le moment. Vérifiez votre connexion avant de réessayer.' };
    case 'PIN_FAUX':
      return typeof r.essais_restants === 'number'
        ?{ texte: 'Ce code est incorrect. Il vous reste ce nombre d’essais :', valeur: String(r.essais_restants) }
        : { texte: 'Ce code ne correspond pas. Vérifiez les chiffres saisis.' };
    case 'PIN_BLOQUE':
      return heure(r.jusqu_a)
        ? { texte: 'Vous avez atteint la limite d’essais. Vous pourrez réessayer à', valeur: heure(r.jusqu_a) }
        : { texte: "Vous avez atteint la limite d’essais. Demandez un nouveau code à votre responsable." };
    case 'POSTE_BLOQUE':
      return heure(r.jusqu_a)
        ? { texte: 'Vous avez atteint la limite d’essais sur cet appareil. Vous pourrez réessayer à', valeur: heure(r.jusqu_a) }
        : { texte: "Vous avez atteint la limite d’essais sur cet appareil. Réessayez plus tard." };
    case 'PERSONNE_REFUSEE':
      return { texte: 'Vous ne pouvez pas utiliser ce compte sur cet appareil. Contactez le support.' };
    case 'IDENTIFIANTS_FAUX':
      return { texte: 'Vérifiez votre identifiant et votre mot de passe, puis réessayez.' };
    case 'ACCES_BLOQUE':
      return heure(r.jusqu_a)
        ? { texte: 'Vous avez atteint la limite d’essais. Vous pourrez réessayer à', valeur: heure(r.jusqu_a) }
        : { texte: "Vous avez atteint la limite d’essais. Réessayez plus tard." };
    case 'POSTE_INCONNU':
      return { texte: "Cet appareil n’est plus reconnu. Connectez-vous de nouveau." };
    case 'POSTE_REVOQUE':
      return { texte: "L’établissement a été déconnecté de cet appareil. Connectez-vous de nouveau." };
    case 'POSTE_ECHU':
      return { texte: "Après 30 jours, reconnectez l’établissement avec son identifiant et son mot de passe." };
    case 'PIN_ETEINT':
      return { texte: 'La connexion par code est désactivée ici. Utilisez votre mot de passe.' };
    case 'CODE_INVALIDE':
      return { texte: "Code d’invitation inconnu. Vérifiez le code reçu." };
    case 'CODE_ECHU':
      return { texte: "Votre invitation a expiré. Demandez un nouveau code à votre responsable." };
    case 'PIN_REFUSE':
      return { texte: 'Ce code est trop simple. Choisissez-en un autre.' };
    case 'SESSION_REFUSEE':
    case 'SESSION_INCONNUE':
      return { texte: "Nous n’avons pas pu ouvrir votre session. Réessayez dans un instant." };
    default:
      return { texte: 'L’opération a échoué. Réessayez dans un instant.' };
  }
}

// Changement de son propre code, depuis Mon compte (session ouverte par mot de passe).
export function messageChangerPin(r = {}) {
  switch (r.erreur) {
    case 'SESSION_PIN':
      return { texte: 'Pour changer votre code, connectez-vous avec votre mot de passe.' };
    case 'PIN_REFUSE':
      return { texte: "Code refusé. Évitez les suites comme 1234. Sans code, demandez une invitation." };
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
    ? 'Activez la double authentification dans Mon compte, puis reconnectez-vous.'
    : PHRASE_MOT_DE_PASSE;
}

// Refus des RPC des accès, des appareils et des codes (err.code). role : celui de la
// personne connectée, pour dire ce qui lui manque.
export function messageRpcPin(err, role) {
  switch (err?.code) {
    case 'HORS_LIGNE':
      return 'Vous êtes hors ligne. Vous pourrez réessayer dès que la connexion reviendra.';
    case 'RESEAU':
      return 'Le serveur ne répond pas pour le moment. Vérifiez votre connexion avant de réessayer.';
    case 'DROIT_REFUSE':
      return "Votre profil ne vous permet pas de faire ce changement.";
    case 'AAL2_REQUIS':
      return phraseGesteRefuse(role);
    case 'SESSION_PIN':
      return PHRASE_MOT_DE_PASSE;
    case 'POSTE_INCONNU':
      return "Cet appareil ne figure plus dans la liste.";
    case 'POSTE_REVOQUE':
      return 'Vous êtes déjà déconnecté sur cet appareil.';
    case 'PERSONNE_REFUSEE':
      return 'Cette personne ne peut pas recevoir de code dans cet établissement.';
    case 'IDENTIFIANT_INVALIDE':
      return "Utilisez 3 à 40 caractères. Lettres sans accent, chiffres, points et traits d’union sont acceptés.";
    case 'IDENTIFIANT_PRIS':
      return 'Cet identifiant est déjà utilisé. Choisissez-en un autre.';
    case 'MOT_DE_PASSE_REQUIS':
      return 'Choisissez un mot de passe.';
    case 'MOT_DE_PASSE_COURT':
      return 'Choisissez un mot de passe d’au moins 10 caractères.';
    case 'MOT_DE_PASSE_LONG':
      return 'Raccourcissez votre mot de passe pour continuer.';
    case 'MOT_DE_PASSE_SIMPLE':
      return "Choisissez un mot de passe différent de votre identifiant.";
    default:
      return "Vos modifications n’ont pas été enregistrées. Réessayez dans un instant.";
  }
}
