// SAMPER CONSULTING - Brevo : règles pures, sans réseau, partagées par les
// Edge Functions connexions et spa-mailer. Testées par node
// (brevoLogique.test.mjs, à côté).
//
// La clé API d'une maison n'entre jamais dans un message, un journal ni une
// réponse : ces fonctions ne rendent que sa fin (quatre caractères).

const COURRIEL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const SMS_LETTRES = /^[A-Za-z0-9]{1,11}$/;
const SMS_CHIFFRES = /^[0-9]{1,15}$/;

// Clé collée par la personne : refusée avant tout appel à Brevo quand sa forme
// ne peut pas être celle d'une clé API.
export function verifierCle(brut) {
  const cle = String(brut ?? '').trim();
  if (!cle) return { erreur: 'Collez la clé API de votre compte Brevo.' };
  if (/\s/.test(cle)) return { erreur: "Retirez les espaces de votre clé." };
  if (cle.startsWith('xsmtpsib-')) {
    return { erreur: "Vous avez saisi une clé SMTP. Copiez la clé API depuis Brevo › SMTP et API › Clés API." };
  }
  if (cle.length < 20 || cle.length > 300) return { erreur: "Vérifiez que vous avez copié votre clé API Brevo en entier. Sa longueur ne correspond pas au format attendu." };
  return { cle };
}

// Les quatre derniers caractères, pour reconnaître la clé à l'écran. Rien
// quand la clé est trop courte pour qu'en montrer la fin reste sans risque.
export function cleFin(cle) {
  const s = String(cle ?? '');
  return s.length >= 16 ? s.slice(-4) : null;
}

// Les expéditeurs actifs du compte, adresses en minuscules, sans doublon.
export function expediteursActifs(liste) {
  const vus = new Set();
  const sortie = [];
  for (const s of Array.isArray(liste) ? liste : []) {
    const email = String(s?.email ?? '').trim().toLowerCase();
    if (!s?.active || !COURRIEL.test(email) || vus.has(email)) continue;
    vus.add(email);
    sortie.push({ email, nom: String(s?.name ?? '').trim().slice(0, 70) || null });
  }
  return sortie;
}

// L'adresse voulue si elle est un expéditeur actif, sinon le premier, sinon
// aucune.
export function choisirExpediteur(actifs, voulu) {
  const v = String(voulu ?? '').trim().toLowerCase();
  if (v && actifs.some((s) => s.email === v)) return v;
  return actifs[0]?.email ?? null;
}

export function nomPropre(brut, longueur = 70) {
  const s = String(brut ?? '').replace(/["<>\r\n]/g, '').trim();
  return s ? s.slice(0, longueur) : null;
}

// Réglages envoyés par l'écran : adresse parmi les expéditeurs actifs, nom
// affiché, nom des SMS au format accepté par Brevo.
export function verifierReglages(demande, actifs) {
  const email = String(demande?.expediteurEmail ?? '').trim().toLowerCase();
  if (email && !actifs.some((s) => s.email === email)) {
    return { erreur: "Choisissez une adresse d’expéditeur validée dans votre compte Brevo." };
  }
  const sms = String(demande?.smsExpediteur ?? '').trim();
  if (sms && !SMS_LETTRES.test(sms) && !SMS_CHIFFRES.test(sms)) {
    return { erreur: 'Pour le nom de vos SMS, utilisez jusqu’à 11 lettres ou chiffres, sans espace ni accent.' };
  }
  return {
    expediteurEmail: email || null,
    expediteurNom: nomPropre(demande?.expediteurNom),
    smsExpediteur: sms || null,
  };
}

// Numéro au format international (+41791234567) vers ce que Brevo attend :
// l'indicatif et le numéro, chiffres seulement.
export function numeroBrevo(mobile) {
  const s = String(mobile ?? '').trim();
  return /^\+\d{8,15}$/.test(s) ? s.slice(1) : null;
}

// Où un SMS Brevo peut partir : portables suisses et du Liechtenstein
// seulement. La réservation en ligne est publique et un SMS coûte des crédits
// à la maison : un numéro étranger ouvrirait la porte aux envois en série vers
// des numéros surtaxés. Les clients étrangers gardent leur e-mail.
export function mobileAdmisBrevo(numero) {
  const s = String(numero ?? '');
  return /^\+417[5-9]\d{7}$/.test(s) || /^\+423[67]\d{6}$/.test(s);
}

// Crédits SMS restants, lus dans le plan du compte (null quand le compte n'en
// a jamais eu).
export function creditsSms(plan) {
  const lignes = (Array.isArray(plan) ? plan : []).filter((p) => p?.type === 'sms');
  if (!lignes.length) return null;
  return lignes.reduce((total, p) => total + (Number(p?.credits) || 0), 0);
}

// Une phrase pour l'écran à partir du refus de Brevo. Le motif de Brevo est
// gardé : c'est lui qui dit quoi faire (compte non activé, adresse IP).
export function messageBrevo({ statut, code, motif }) {
  const m = String(motif ?? '').slice(0, 200);
  if (!statut) {
    return code === 'delai' ? "Brevo n’a pas répondu à temps. Vous pouvez réessayer." : "Nous n’arrivons pas à joindre Brevo pour le moment. Réessayez plus tard.";
  }
  if (statut === 401) return "Brevo n’a pas accepté votre clé. Vérifiez qu’elle est complète et toujours active.";
  if (statut === 402 || code === 'not_enough_credits') return 'Vous n’avez plus assez de crédits sur votre compte Brevo pour cet envoi.';
  if (statut === 403 && /\bip\b/i.test(m)) {
    return "Brevo bloque cette adresse IP inconnue. Vérifiez les autorisations dans Brevo › Sécurité › Adresses IP autorisées.";
  }
  if (statut === 403) return `Brevo a refusé l’envoi. ${m || 'Vous n’avez pas accès à cette fonction.'}`;
  if (statut === 400) return `Brevo a refusé votre demande. ${m || 'Vérifiez la demande.'}`;
  if (statut === 429) return 'Brevo a reçu trop de demandes en peu de temps. Réessayez dans une minute.';
  return `Brevo a répondu ${statut}${m ? ` : ${m}` : ''}.`;
}
