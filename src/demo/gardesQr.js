// Démo de l'app : les QR permanents (lot 1b, Q-20). Les tables du lot 1a
// (migration 20261216_qr_permanents.sql) dans le faux Supabase : un espace de
// démo, deux liens, leur historique et des passages, et ce que posent les
// déclencheurs et les politiques de la base :
//   - qr_liens_garde : code, maison et identifiant figés (42501), auteur et
//     dates posés par la base ;
//   - qr_liens_journal : une ligne d'historique par création et par
//     changement réel ;
//   - contraintes : destination https (qr_url_valide, 23514), nom de 1 à 80 ;
//     type url avec son adresse, ou carte_digitale sans adresse (lot 3, D-6) ;
//   - RLS : modifier pour consultant et patron de la maison, créer pour le
//     consultant ; aucune suppression (la ligne reste, rien n'est touché).
// Les passages ne doivent rien au hasard : la même date donne les mêmes
// chiffres. Testé dans gardesQr.test.mjs.

import { statutsDesVersions } from '../carteDigitale/statuts.js';
import { identiteValide } from '../carteDigitale/identite.js';

export const TABLES_QR = ['espaces_publics', 'qr_liens', 'qr_liens_historique', 'qr_passages'];
export const ESPACE_DEMO = 'demo-brasserie';

const URL_VALIDE = /^https:\/\/[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?(?::[0-9]{1,5})?(?:[/?#].*)?$/;
export const urlQrValide = (u) => typeof u === 'string' && u.length <= 500 && /^[!-~]+$/.test(u) && !u.includes('\\') && URL_VALIDE.test(u);

const refus = (message, code) => Object.assign(new Error(message), { code });
const profilDe = (db, uid) => (db.profiles || []).find((p) => p.id === uid) || null;
const accede = (profil, etab) => Boolean(profil && profil.actif !== false && (profil.etablissement_ids || []).includes(etab));

function graine(texte) {
  let h = 2166136261;
  for (let i = 0; i < texte.length; i += 1) {
    h ^= texte.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 1000) / 1000;
}

// jour(n) : le jour de Zurich décalé de n jours (donnees/base.js).
export function donneesQrDemo({ etab, jour, instant }) {
  const cree = instant(jour(-40), '09:12');
  const change = instant(jour(-6), '16:40');
  const liens = [
    { id: 'qr-demo-carte', etablissement_id: etab, code: 'carte', nom: 'Carte', type_cible: 'url', cible_url: 'https://jouanet.com/demo', actif: true, maintenance: false, created_at: cree, created_by: null, updated_at: change, updated_by: 'demo-patron' },
    { id: 'qr-demo-reservation', etablissement_id: etab, code: 'reservation', nom: 'Réservation', type_cible: 'url', cible_url: 'https://jouanet.com/demo', actif: true, maintenance: false, created_at: cree, created_by: null, updated_at: cree, updated_by: null },
  ];
  const historique = [
    { id: 'qrh-demo-1', lien_id: 'qr-demo-carte', etablissement_id: etab, action: 'creation', avant: null, apres: { nom: 'Carte', type_cible: 'url', cible_url: 'https://jeremysamper.ch/', actif: true }, par: null, created_at: cree },
    { id: 'qrh-demo-2', lien_id: 'qr-demo-reservation', etablissement_id: etab, action: 'creation', avant: null, apres: { nom: 'Réservation', type_cible: 'url', cible_url: 'https://jouanet.com/demo', actif: true }, par: null, created_at: cree },
    { id: 'qrh-demo-3', lien_id: 'qr-demo-carte', etablissement_id: etab, action: 'modification', avant: { nom: 'Carte', type_cible: 'url', cible_url: 'https://jeremysamper.ch/', actif: true }, apres: { nom: 'Carte', type_cible: 'url', cible_url: 'https://jouanet.com/demo', actif: true }, par: 'demo-patron', created_at: change },
  ];
  const passages = [];
  for (let d = 89; d >= 0; d -= 1) {
    const j = jour(-d);
    const weekEnd = [0, 6].includes(new Date(`${j}T12:00:00Z`).getUTCDay());
    [['qr-demo-carte', 14], ['qr-demo-reservation', 4]].forEach(([lien, base]) => {
      const n = Math.round(base * (weekEnd ? 1.7 : 1) * (0.5 + graine(`${lien}:${j}`)));
      if (n > 0) passages.push({ lien_id: lien, etablissement_id: etab, jour: j, source: 'qr', nombre: n });
    });
  }
  return {
    espaces_publics: [{ etablissement_id: etab, espace: ESPACE_DEMO, site_officiel: 'https://jeremysamper.ch/', created_at: cree, updated_at: cree }],
    qr_liens: liens,
    qr_liens_historique: historique,
    qr_passages: passages,
  };
}

// Politiques et gardes, avant toute écriture. Rend une erreur ou null.
export function refusQr(type, table, nouvelle, ancienne, { db, uid }) {
  if (!TABLES_QR.includes(table)) return null;
  if (table === 'qr_liens_historique' || table === 'qr_passages') return refus(`permission denied for table ${table}`, '42501');
  if (type === 'DELETE') return refus(`permission denied for table ${table}`, '42501');
  const profil = profilDe(db, uid);
  const etab = (nouvelle || ancienne)?.etablissement_id;
  const role = profil?.role;
  if (type === 'INSERT' && !(accede(profil, etab) && role === 'consultant')) {
    return refus(`new row violates row-level security policy for table "${table}"`, '42501');
  }
  if (type === 'UPDATE' && !(accede(profil, ancienne?.etablissement_id) && ['consultant', 'patron'].includes(role))) {
    return refus(`permission denied for table ${table}`, '42501');
  }
  if (table === 'espaces_publics') {
    if (type === 'UPDATE' && (nouvelle.espace !== ancienne.espace || nouvelle.etablissement_id !== ancienne.etablissement_id)) {
      return refus("Vous ne pouvez pas changer l’espace public de votre établissement.", '42501');
    }
    if (nouvelle.site_officiel != null && !urlQrValide(nouvelle.site_officiel)) return refus('espaces_publics_site_forme', '23514');
    if (nouvelle.identite != null && !identiteValide(nouvelle.identite)) return refus('carte_digitale_identite_valide', '23514');
    if (type === 'INSERT' && (db.espaces_publics || []).some((e) => e.espace === nouvelle.espace || e.etablissement_id === nouvelle.etablissement_id)) {
      return refus('duplicate key value violates unique constraint "espaces_publics_espace_unique"', '23505');
    }
    return null;
  }
  if (type === 'UPDATE' && (nouvelle.id !== ancienne.id || nouvelle.code !== ancienne.code || nouvelle.etablissement_id !== ancienne.etablissement_id)) {
    return refus("Vous ne pouvez pas changer le code ou l’établissement associés à un lien permanent.", '42501');
  }
  const nom = String(nouvelle.nom ?? '');
  if (!nom.trim() || nom.length > 80) return refus('qr_liens_nom_forme', '23514');
  const typeCible = nouvelle.type_cible ?? 'url';
  if (!['url', 'carte_digitale'].includes(typeCible)) return refus('qr_liens_type_cible', '23514');
  if (typeCible === 'url' ? !urlQrValide(nouvelle.cible_url) : (nouvelle.cible_url != null && !urlQrValide(nouvelle.cible_url))) return refus('qr_liens_cible_url', '23514');
  if (type === 'INSERT' && (db.qr_liens || []).some((l) => l.etablissement_id === nouvelle.etablissement_id && l.code === nouvelle.code)) {
    return refus('duplicate key value violates unique constraint "qr_liens_code_unique"', '23505');
  }
  return null;
}

// Ce que posent les déclencheurs de garde : auteur et dates.
export function poserQr(type, table, ligne, avant, { uid, maintenant }) {
  if (table === 'espaces_publics') {
    ligne.created_at = type === 'INSERT' ? maintenant : avant.created_at;
    ligne.updated_at = maintenant;
  }
  if (table === 'qr_liens') {
    ligne.created_at = type === 'INSERT' ? maintenant : avant.created_at;
    ligne.created_by = type === 'INSERT' ? uid || null : avant.created_by;
    ligne.updated_at = maintenant;
    ligne.updated_by = uid || null;
    if (type === 'INSERT') ligne.type_cible = ligne.type_cible || 'url';
  }
}

// qr_liens_journal : la ligne d'historique d'une création ou d'un changement.
export function journalQr(evt, { uid, maintenant, cle }) {
  if (evt.table !== 'qr_liens' || !['INSERT', 'UPDATE'].includes(evt.type) || !evt.record) return null;
  const champs = (l) => ({ nom: l.nom, type_cible: l.type_cible, cible_url: l.cible_url, actif: l.actif, maintenance: l.maintenance === true });
  const apres = champs(evt.record);
  const avant = evt.type === 'UPDATE' && evt.old_record ? champs(evt.old_record) : null;
  if (avant && JSON.stringify(avant) === JSON.stringify(apres)) return null;
  return {
    id: cle, lien_id: evt.record.id, etablissement_id: evt.record.etablissement_id,
    action: evt.type === 'INSERT' ? 'creation' : 'modification', avant, apres, par: uid || null, created_at: maintenant,
  };
}

// qr_resoudre, comme la base : statut, cible ou site, et +1 au passage.
// Un lien vers la carte digitale rend { statut: 'ok', menu } quand la maison a
// une version en ligne, sinon « inactif » (lot 3, D-6).
export function resoudreQrDemo(db, a, { jourZurich, maintenant = new Date() }) {
  if (!['qr', 'carte'].includes(a.p_source ?? 'qr')) throw refus('Nous ne reconnaissons pas l’origine de cette visite.', '22023');
  const espace = String(a.p_espace || '').toLowerCase();
  const code = String(a.p_code || '').toLowerCase();
  const mot = /^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/;
  if (!mot.test(espace) || !mot.test(code)) return { statut: 'introuvable' };
  const e = (db.espaces_publics || []).find((x) => x.espace === espace);
  if (!e) return { statut: 'introuvable' };
  const site = e.site_officiel ? { site: e.site_officiel } : {};
  const lien = (db.qr_liens || []).find((l) => l.etablissement_id === e.etablissement_id && l.code === code);
  if (!lien) return { statut: 'introuvable', ...site };
  const versCarte = lien.type_cible === 'carte_digitale';
  const enLigne = versCarte && statutsDesVersions((db.cartes_digitales || []).filter((v) => v.etablissement_id === e.etablissement_id), maintenant)
    .some((v) => v.statut === 'publiee');
  if (!lien.actif || (versCarte ? !enLigne : lien.type_cible !== 'url' || !lien.cible_url)) return { statut: 'inactif', ...site };
  // Maintenance : désactivé l'emporte (ci-dessus), aucun passage compté.
  if (lien.maintenance === true) return { statut: 'maintenance', ...site };
  if (a.p_compter ?? true) {
    db.qr_passages ||= [];
    const source = a.p_source ?? 'qr';
    const p = db.qr_passages.find((x) => x.lien_id === lien.id && x.jour === jourZurich && x.source === source);
    if (p) p.nombre += 1;
    else db.qr_passages.push({ lien_id: lien.id, etablissement_id: lien.etablissement_id, jour: jourZurich, source, nombre: 1 });
  }
  return versCarte ? { statut: 'ok', menu: e.espace } : { statut: 'ok', cible: lien.cible_url };
}
