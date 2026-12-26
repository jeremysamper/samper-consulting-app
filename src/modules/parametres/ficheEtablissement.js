import { estQrIban, formaterIban, ibanValide, nettoyerIban } from '../../services/qrFacture.js';
import { normaliserNumeroTva, numeroTvaValable } from '../../utils/numeroTva.js';

// ─────────────────────────────────────────────────────────────────────────────
// Fiche d'un établissement (Réglages > Comptes > Établissement) : ce qui passe
// de la base au formulaire, et retour (etablissement_fiche_lire et
// etablissement_fiche_enregistrer, migration 20261226b).
//
// L'adresse se saisit une fois. Elle s'écrit en une ligne dans
// etablissements.adresse, que lisent les documents, la météo et la facture du
// consultant, et en champs séparés pour la QR-facture. Une société dont le siège
// est ailleurs garde sa propre adresse.
// ─────────────────────────────────────────────────────────────────────────────

const VIDE = { rue: '', numero: '', npa: '', localite: '' };
const NPA_LOCALITE = /^(?:[A-Z]{1,2}\s*-\s*)?(\d{4,5})\s+(.{2,})$/i;
// « Route du Village 12 », « Rue du Lac 3bis », « Ch. des Prés 4-6 ».
const RUE_NUMERO = /^(.*?[^\s,])[\s,]+(\d+\s?[A-Za-z]{0,3}(?:\s?[-/]\s?\d+\s?[A-Za-z]{0,3})?)$/;
const net = (v) => String(v ?? '').trim();

// Une adresse en une ligne, rangée en champs. Ce qui ne se reconnaît pas reste
// dans la rue : rien ne se perd.
export function lireAdresse(texte) {
  const parties = String(texte ?? '').split(/[,\n]/).map(net).filter(Boolean);
  if (!parties.length) return { ...VIDE };
  const lieu = NPA_LOCALITE.exec(parties[parties.length - 1]);
  if (lieu) parties.pop();
  const voie = parties.join(', ');
  const rue = RUE_NUMERO.exec(voie);
  return {
    rue: rue ? rue[1] : voie,
    numero: rue ? rue[2] : '',
    npa: lieu ? lieu[1] : '',
    localite: lieu ? lieu[2] : '',
  };
}

export function ecrireAdresse(a) {
  return [[a?.rue, a?.numero], [a?.npa, a?.localite]]
    .map((paire) => paire.map(net).filter(Boolean).join(' ')).filter(Boolean).join(', ');
}

const champsAdresse = (f) => ({ rue: net(f?.rue), numero: net(f?.numero), npa: net(f?.npa), localite: net(f?.localite) });

// Durée de la semaine selon la CCNT (art. 15 ch. 1). La base n'en accepte pas
// d'autre.
export const SEMAINES = [
  { heures: 42, libelle: '42 heures, durée habituelle' },
  { heures: 43.5, libelle: '43,5 heures, établissement saisonnier' },
  { heures: 45, libelle: '45 heures, petit établissement' },
];

// L'adresse de la société, seulement quand elle diffère de celle de
// l'établissement ; null sinon.
export function adresseSociete(etab, fiche) {
  const siege = champsAdresse(fiche);
  const texte = ecrireAdresse(siege) || net(fiche?.adresse_caisse);
  const etranger = net(fiche?.pays) && fiche.pays !== 'CH';
  if (!texte) return null;
  const ici = ecrireAdresse(lireAdresse(etab?.adresse));
  // L'établissement n'a pas d'adresse : celle de la société vaut pour les deux.
  if (!ici && !etranger) return null;
  const meme = ecrireAdresse(ecrireAdresse(siege) ? siege : lireAdresse(texte)).toLowerCase() === ici.toLowerCase();
  return meme && !etranger ? null : `${texte}${etranger ? ` (${fiche.pays})` : ''}`;
}

export function formulaireDe(etab, fiche) {
  const ici = lireAdresse(etab?.adresse);
  const siege = ecrireAdresse(champsAdresse(fiche)) ? champsAdresse(fiche) : lireAdresse(fiche?.adresse_caisse);
  const autre = Boolean(adresseSociete(etab, fiche));
  return {
    nom: etab?.nom || '',
    type: etab?.type || 'Restaurant',
    couleur: etab?.couleur || '#003042',
    modulesActifs: etab?.modulesActifs ?? null,
    tel: etab?.tel || '',
    email: etab?.email || '',
    heures: Number(etab?.ccntHeuresSemaine) || 42,
    ici: ecrireAdresse(ici) || autre ? ici : siege,
    autre,
    societe: { ...(autre ? siege : VIDE), pays: net(fiche?.pays) || 'CH' },
    raisonSociale: fiche?.raison_sociale || '',
    numeroTva: fiche?.numero_tva || '',
    iban: fiche?.iban ? formaterIban(fiche.iban) : '',
    notes: fiche?.notes || '',
  };
}

export function messageIban(valeur) {
  const iban = nettoyerIban(valeur);
  if (!iban) return '';
  if (!ibanValide(iban)) return 'Vérifiez votre IBAN. Le compte doit être domicilié en Suisse ou au Liechtenstein.';
  return estQrIban(iban) ? 'Utilisez l’IBAN ordinaire du compte. Ce QR-IBAN exige une référence QR que Jouanet ne gère pas.' : '';
}

export const messageTva = (valeur) => (!net(valeur) || numeroTvaValable(valeur)
  ? '' : 'Vérifiez votre numéro de TVA. Il s’écrit comme ceci : CHE-123.456.788 TVA.');

// Ce que la base enregistre. Le patron n'envoie ni nom, ni type, ni couleur, ni
// modules, ni notes : elle les lui refuserait.
export function ficheDe(form, etab, { consultant = false, modulesReady = false } = {}) {
  const adresse = ecrireAdresse(form.ici);
  const societe = form.autre && ecrireAdresse(form.societe) ? form.societe : { ...form.ici, pays: 'CH' };
  const fiche = {
    // Une adresse que personne n'a touchée garde son écriture.
    adresse: adresse === ecrireAdresse(lireAdresse(etab?.adresse)) ? (etab?.adresse || null) : adresse,
    tel: net(form.tel),
    email: net(form.email),
    heures_semaine: Number(form.heures),
    raison_sociale: net(form.raisonSociale),
    ...champsAdresse(societe),
    pays: net(societe.pays).toUpperCase() || 'CH',
    iban: nettoyerIban(form.iban),
    numero_tva: normaliserNumeroTva(form.numeroTva) || net(form.numeroTva),
  };
  if (!consultant) return fiche;
  Object.assign(fiche, { nom: net(form.nom), type: form.type, couleur: form.couleur, notes: net(form.notes) });
  if (modulesReady && JSON.stringify(form.modulesActifs ?? null) !== JSON.stringify(etab?.modulesActifs ?? null)) {
    fiche.modules_actifs = form.modulesActifs ?? null;
  }
  return fiche;
}
