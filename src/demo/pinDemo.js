// ─────────────────────────────────────────────────────────────────────────────
// Doublure du mode PIN pour /demo (10.12.2026) : la fonction connexion-pin et
// les RPC des tablettes partagées, sur la base en mémoire de la démo. Le
// contrat suit le § 5 du document d'architecture : réponses { ok, erreur },
// refus des RPC par leur code dans le message et le SQLSTATE dans code.
// Écarts voulus avec la vraie base :
// - chaque personne de l'équipe a le code 1357 (PIN_DEMO), à la connexion comme
//   à la borne, tant qu'elle n'en a pas choisi un autre ou que la direction ne
//   l'a pas effacé ;
// - les plafonds par poste et par maison (POSTE_BLOQUE), et ceux de
//   l'identifiant d'établissement (ACCES_BLOQUE), ne sont pas simulés ;
// - une session coupée par le serveur ne se voit qu'au renouvellement de son
//   jeton (sessionPinCoupee) ; la purge de 4 h 05 n'est pas simulée ;
// - le jeton du poste, les codes et le mot de passe de l'établissement sont
//   gardés en clair (aucune empreinte).
// Fonctions pures sur la base : importables par Node (npm run lint:demo).
// Les tables sont créées à la demande : l'app ne les lit jamais directement.
// ─────────────────────────────────────────────────────────────────────────────

export const PIN_DEMO = '1357';
const MINUTE_MS = 60 * 1000;
const JOUR_MS = 24 * 60 * MINUTE_MS;
const ALPHABET_CODE = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const LISTE_NOIRE = new Set(['2580', '0852', '1212', '2121', '1122', '6969', '1004', '2000', '1010', '0101']);

const iso = (ms) => new Date(ms).toISOString();
const table = (db, nom) => {
  if (!Array.isArray(db[nom])) db[nom] = [];
  return db[nom];
};

function hasard(n) {
  const octets = new Uint8Array(n);
  if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(octets);
  else for (let i = 0; i < n; i += 1) octets[i] = Math.floor(Math.random() * 256);
  return octets;
}
const hex = (n) => [...hasard(n)].map((b) => b.toString(16).padStart(2, '0')).join('');
const idDemo = () => hex(16).replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
const codeInvitation = () => [...hasard(8)].map((b) => ALPHABET_CODE[b % ALPHABET_CODE.length]).join('');

// Liste noire : chiffres tous égaux, suites montantes ou descendantes, codes
// trop connus. 1357 reste permis : c'est le code de la démo.
export function pinTropSimple(pin) {
  const p = String(pin ?? '');
  if (!/^\d{4}$/.test(p)) return true;
  if (/^(\d)\1{3}$/.test(p)) return true;
  const d = [...p].map(Number);
  const pas = d[1] - d[0];
  if (Math.abs(pas) === 1 && d.every((x, i) => i === 0 || x - d[i - 1] === pas)) return true;
  return LISTE_NOIRE.has(p);
}

const profilDe = (db, uid) => (db.profiles || []).find((p) => String(p.id) === String(uid)) || null;
const deLaMaison = (p, etabId) => (p?.etablissement_ids || []).map(String).includes(String(etabId));
const compteDe = (db, uid) => table(db, 'demo_pin_comptes').find((c) => c.user_id === String(uid)) || null;
const aUnPin = (db, uid) => {
  const c = compteDe(db, uid);
  return c ? Boolean(c.pin) : true;
};
function compte(db, uid) {
  let c = compteDe(db, uid);
  if (!c) {
    c = { user_id: String(uid), pin: PIN_DEMO, echecs: 0, bloque_jusqua: null };
    table(db, 'demo_pin_comptes').push(c);
  }
  return c;
}
// Un patron entre par code comme le reste de l'équipe, sans double
// authentification (décision du 11.12.2026).
const peutAvoirPin = (p, etabId) => Boolean(p) && p.actif !== false && p.role !== 'consultant' && deLaMaison(p, etabId);
// Qui voit le code peut ouvrir la session de la personne dans toutes ses
// maisons : le patron invite qui ne travaille que dans ses maisons, pas un
// autre patron ; le code d'un patron vient du consultant ou de lui-même.
function peutInviter(appelant, cible, etabId) {
  if (!peutAvoirPin(cible, etabId) || !appelant) return false;
  if (appelant.role === 'consultant') return true;
  if (cible.role === 'patron') return String(cible.id) === String(appelant.id);
  const siennes = (appelant.etablissement_ids || []).map(String);
  return (cible.etablissement_ids || []).every((id) => siennes.includes(String(id)));
}
const estOtp = (claims) => (claims?.amr || []).some((m) => m?.method === 'otp');
const parMotDePasse = (claims) => (claims?.amr || []).some((m) => m?.method === 'password');

// Un appareil ouvert pour 30 jours, avec l'identifiant de l'établissement.
function creerPoste(db, etabId, nom, creePar, maintenant) {
  const poste = {
    id: idDemo(), etablissement_id: etabId, nom: String(nom || '').trim().slice(0, 60) || 'Tablette',
    jeton: hex(32), cree_par: creePar, cree_le: iso(maintenant), expire_le: iso(maintenant + 30 * JOUR_MS),
    revoque_le: null, vu_le: null,
  };
  table(db, 'demo_pin_postes').push(poste);
  return poste;
}
const accesDe = (db, etabId) => table(db, 'demo_etab_acces').find((x) => x.etablissement_id === String(etabId)) || null;
const accesRendu = (a) => (a ? { identifiant: a.identifiant, maj_le: a.maj_le, derniere_ouverture_le: a.derniere_ouverture_le } : null);

// ── Fonction connexion-pin ──────────────────────────────────────────────────

const refus = (erreur, extra = {}) => ({ ok: false, erreur, ...extra });

// Tous les comptes de la maison, avec ou sans code, sauf ceux que la direction
// a masqués : la même liste à la connexion et à la borne.
const masquesDe = (db, etabId) => table(db, 'demo_connexion_masques').filter((m) => m.etablissement_id === String(etabId)).map((m) => m.user_id);
// Masquée dans Réglages, Comptes, ou dans le Planning.
const cachesDe = (db, etabId) => new Set([
  ...masquesDe(db, etabId),
  ...table(db, 'planning_masques').filter((m) => String(m.etablissement_id) === String(etabId)).map((m) => String(m.user_id)),
]);
export function personnesDeLaMaison(db, etabId) {
  const masques = cachesDe(db, etabId);
  return (db.profiles || [])
    .filter((p) => peutAvoirPin(p, etabId) && !masques.has(String(p.id)))
    .sort((a, b) => String(a.prenom || '').localeCompare(String(b.prenom || ''), 'fr'))
    .map((p) => ({ id: String(p.id), prenom: p.prenom || '', initiale: String(p.nom || '').trim().charAt(0).toUpperCase(), a_un_pin: aUnPin(db, p.id) }));
}

// Un essai du code d'une personne, d'où qu'il vienne (connexion ou borne) : les
// mêmes compteurs. Rend 'juste', 'sans_code', 'faux' (restants) ou 'bloque'
// (jusqu_a, null jusqu'à un nouveau code).
export function essayerPin(db, userId, pin, maintenant = Date.now()) {
  if (!aUnPin(db, userId)) return { issue: 'sans_code' };
  const c = compte(db, userId);
  if (c.echecs >= 10) return { issue: 'bloque', jusqu_a: null };
  if (c.bloque_jusqua && Date.parse(c.bloque_jusqua) > maintenant) return { issue: 'bloque', jusqu_a: c.bloque_jusqua };
  if (String(pin ?? '') === c.pin) {
    c.echecs = 0;
    c.bloque_jusqua = null;
    return { issue: 'juste' };
  }
  c.echecs += 1;
  if (c.echecs >= 10) return { issue: 'bloque', jusqu_a: null };
  if (c.echecs === 5) {
    c.bloque_jusqua = iso(maintenant + 15 * MINUTE_MS);
    return { issue: 'bloque', jusqu_a: c.bloque_jusqua };
  }
  return { issue: 'faux', restants: (c.echecs < 5 ? 5 : 10) - c.echecs };
}
const poserPin = (db, userId, pin, maintenant) => Object.assign(compte(db, userId), { pin, echecs: 0, bloque_jusqua: null, maj_le: iso(maintenant) });
const fermerSessionsPin = (db, userId) => table(db, 'demo_pin_sessions').forEach((x) => { if (x.user_id === String(userId)) x.coupee = true; });

function emettreJeton(db, userId, poste, maintenant) {
  const jetons = table(db, 'demo_pin_jetons');
  for (let i = jetons.length - 1; i >= 0; i -= 1) if (jetons[i].utilise || jetons[i].expire < maintenant) jetons.splice(i, 1);
  const jeton = { token_hash: hex(24), user_id: String(userId), poste_id: poste.id, expire: maintenant + 5 * MINUTE_MS, utilise: false };
  jetons.push(jeton);
  return jeton.token_hash;
}

// /auth/v1/verify de la démo : un jeton sert une fois, cinq minutes au plus.
export function consommerJetonPin(db, tokenHash, maintenant = Date.now()) {
  const j = table(db, 'demo_pin_jetons').find((x) => x.token_hash === String(tokenHash || ''));
  if (!j || j.utilise || j.expire < maintenant) return null;
  j.utilise = true;
  noterSessionPin(db, j.user_id, j.poste_id);
  return j.user_id;
}

// Sessions ouvertes par code, relues au renouvellement du jeton. Le serveur
// coupe celles d'un poste révoqué ou échu, celles d'une personne qui n'est
// plus admise (balayage de 5 minutes) et celles d'une personne dont le code est
// effacé ou remplacé par une invitation : le renouvellement rend alors 403
// session_not_found (fauxSupabase.js), comme GoTrue après la coupure. Une
// session par personne suffit à la démo.
function noterSessionPin(db, userId, posteId) {
  const sessions = table(db, 'demo_pin_sessions');
  for (let i = sessions.length - 1; i >= 0; i -= 1) if (sessions[i].user_id === String(userId)) sessions.splice(i, 1);
  sessions.push({ user_id: String(userId), poste_id: String(posteId), coupee: false });
}

export function sessionPinCoupee(db, userId, maintenant = Date.now()) {
  const s = table(db, 'demo_pin_sessions').find((x) => x.user_id === String(userId));
  // Session ouverte avant cette doublure (base de démo plus ancienne) : rien à relire.
  if (!s) return false;
  if (s.coupee) return true;
  const poste = table(db, 'demo_pin_postes').find((p) => p.id === s.poste_id);
  if (!poste || poste.revoque_le || Date.parse(poste.expire_le) <= maintenant) return true;
  return !peutAvoirPin(profilDe(db, userId), poste.etablissement_id);
}

function entrer(db, poste, corps, maintenant) {
  const userId = String(corps?.user_id || '');
  if (!personnesDeLaMaison(db, poste.etablissement_id).some((p) => p.id === userId)) return refus('PERSONNE_REFUSEE');
  const essai = essayerPin(db, userId, corps?.pin, maintenant);
  if (essai.issue === 'sans_code') return refus('PERSONNE_REFUSEE', { sans_code: true });
  if (essai.issue === 'bloque') return refus('PIN_BLOQUE', { jusqu_a: essai.jusqu_a });
  if (essai.issue === 'faux') return refus('PIN_FAUX', { essais_restants: essai.restants });
  return { ok: true, token_hash: emettreJeton(db, userId, poste, maintenant) };
}

function inscrire(db, poste, corps, maintenant) {
  const code = String(corps?.code || '').toUpperCase().replace(/[\s-]/g, '');
  const inv = table(db, 'demo_pin_invitations').find((i) => i.code === code && !i.utilise_le && i.etablissement_id === poste.etablissement_id);
  if (!inv || !peutAvoirPin(profilDe(db, inv.user_id), poste.etablissement_id)) return refus('CODE_INVALIDE');
  if (Date.parse(inv.expire_le) <= maintenant) return refus('CODE_ECHU');
  if (cachesDe(db, poste.etablissement_id).has(inv.user_id)) return refus('PERSONNE_REFUSEE');
  const pin = String(corps?.pin ?? '');
  if (pinTropSimple(pin)) return refus('PIN_REFUSE');
  inv.utilise_le = iso(maintenant);
  // Le nouveau code remplace l'ancien et ferme les sessions qu'il avait ouvertes.
  fermerSessionsPin(db, inv.user_id);
  poserPin(db, inv.user_id, pin, maintenant);
  return { ok: true, token_hash: emettreJeton(db, inv.user_id, poste, maintenant) };
}

// Le compte de l'établissement ouvre l'appareil, sans session.
function ouvrir(db, corps, maintenant) {
  const identifiant = String(corps?.identifiant || '').trim().toLowerCase();
  const acces = table(db, 'demo_etab_acces').find((x) => x.identifiant === identifiant);
  const etab = acces && (db.etablissements || []).find((e) => String(e.id) === acces.etablissement_id && e.actif !== false);
  if (!etab || acces.mot_de_passe !== String(corps?.mot_de_passe ?? '')) return refus('IDENTIFIANTS_FAUX');
  const poste = creerPoste(db, acces.etablissement_id, corps?.nom, `etablissement:${acces.etablissement_id}`, maintenant);
  acces.derniere_ouverture_le = iso(maintenant);
  return {
    ok: true, jeton: poste.jeton,
    poste: { id: poste.id, nom: poste.nom, etablissement_id: poste.etablissement_id, etablissement_nom: etab.nom, expire_le: poste.expire_le },
  };
}

// Choisir ou changer son code depuis son compte : le premier code se choisit
// aussi par là.
function changerPin(db, corps, claims, maintenant) {
  if (!claims?.sub) return refus('SESSION_INCONNUE');
  if (estOtp(claims)) return refus('SESSION_PIN');
  const p = profilDe(db, claims.sub);
  if (!p || p.actif === false || p.role === 'consultant') return refus('PIN_REFUSE');
  const pin = String(corps?.nouveau_pin ?? '');
  if (pinTropSimple(pin)) return refus('PIN_REFUSE');
  poserPin(db, claims.sub, pin, maintenant);
  return { ok: true };
}

// corps : la requête ({ action, ... }) ; claims : le jeton de la session
// appelante, lu dans l'en-tête Authorization (null pour la tablette anonyme).
export function fonctionConnexionPin(db, corps, claims, maintenant = Date.now()) {
  const action = corps?.action;
  if (action === 'changer_pin') return changerPin(db, corps, claims, maintenant);
  if (action === 'ouvrir') return ouvrir(db, corps, maintenant);
  if (!['personnes', 'entrer', 'inscrire', 'confirmer'].includes(action)) return refus('REQUETE_INVALIDE');
  const poste = table(db, 'demo_pin_postes').find((p) => p.jeton === String(corps?.jeton_poste || ''));
  if (!poste) return refus('POSTE_INCONNU');
  if (poste.revoque_le) return refus('POSTE_REVOQUE');
  if (Date.parse(poste.expire_le) <= maintenant) return refus('POSTE_ECHU');
  if (action === 'entrer') return entrer(db, poste, corps, maintenant);
  if (action === 'inscrire') return inscrire(db, poste, corps, maintenant);
  if (action === 'confirmer') {
    if (!claims?.sub || !estOtp(claims)) return refus('SESSION_INCONNUE');
    return { ok: true, expire_le: iso(maintenant + 4 * 60 * MINUTE_MS) };
  }
  poste.vu_le = iso(maintenant);
  return {
    ok: true,
    poste: { id: poste.id, nom: poste.nom, etablissement_id: poste.etablissement_id, expire_le: poste.expire_le },
    personnes: personnesDeLaMaison(db, poste.etablissement_id),
  };
}

// ── RPC des tablettes partagées et des codes ────────────────────────────────

// ctx : { db, uid, jwt } (jwt : le jeton de la session, lu par fauxSupabase.js).
export function creerRpcPin({ ErreurRpc }) {
  // geste : verrouiller, renouveler, révoquer, créer un code (point « Gestes
  // sensibles » des précisions de la base, 11.12.2026). Le consultant : aal2,
  // sinon AAL2_REQUIS ; il n'entre jamais par code. Le patron : aal1 suffit,
  // dans une session ouverte par mot de passe, sinon SESSION_PIN, même passée
  // en aal2. La base lit aussi pin_sessions ; dans la démo, une session sans
  // la méthode password est une session PIN.
  const garderDirection = (ctx, etabId, { geste = false } = {}) => {
    const p = profilDe(ctx.db, ctx.uid);
    const direction = p && p.actif !== false && (p.role === 'consultant' || (p.role === 'patron' && deLaMaison(p, etabId)));
    if (!direction) throw new ErreurRpc('DROIT_REFUSE', '42501');
    if (!geste) return;
    if (p.role === 'consultant') {
      if (ctx.jwt?.aal !== 'aal2') throw new ErreurRpc('AAL2_REQUIS', '42501');
    } else if (!parMotDePasse(ctx.jwt)) {
      throw new ErreurRpc('SESSION_PIN', '42501');
    }
  };
  const posteParId = (ctx, id) => {
    const poste = table(ctx.db, 'demo_pin_postes').find((x) => x.id === String(id || ''));
    if (!poste) throw new ErreurRpc('POSTE_INCONNU', 'P0002');
    return poste;
  };
  const posteActif = (ctx, id, gardes) => {
    const poste = posteParId(ctx, id);
    garderDirection(ctx, poste.etablissement_id, gardes);
    if (poste.revoque_le) throw new ErreurRpc('POSTE_REVOQUE', '22023');
    return poste;
  };

  return {
    etablissement_acces_lire(ctx, a) {
      garderDirection(ctx, a.p_etablissement_id);
      return accesRendu(accesDe(ctx.db, a.p_etablissement_id));
    },
    etablissement_acces_definir(ctx, a) {
      const etabId = String(a.p_etablissement_id || '');
      garderDirection(ctx, etabId, { geste: true });
      const non = (code, sqlstate = '22023') => { throw new ErreurRpc(code, sqlstate); };
      const identifiant = String(a.p_identifiant || '').trim().toLowerCase();
      const mot = String(a.p_mot_de_passe || '');
      if (!/^[a-z0-9]([a-z0-9.-]{1,38})[a-z0-9]$/.test(identifiant)) non('IDENTIFIANT_INVALIDE');
      if (mot && mot.length < 10) non('MOT_DE_PASSE_COURT');
      if (new TextEncoder().encode(mot).length > 72) non('MOT_DE_PASSE_LONG');
      if (mot && mot.trim().toLowerCase() === identifiant) non('MOT_DE_PASSE_SIMPLE');
      const acces = accesDe(ctx.db, etabId);
      if (!acces && !mot) non('MOT_DE_PASSE_REQUIS');
      const tous = table(ctx.db, 'demo_etab_acces');
      if (tous.some((x) => x.identifiant === identifiant && x !== acces)) non('IDENTIFIANT_PRIS', '23505');
      const suite = { identifiant, mot_de_passe: mot || acces.mot_de_passe, maj_le: iso(Date.now()) };
      if (acces) Object.assign(acces, suite); else tous.push({ etablissement_id: etabId, derniere_ouverture_le: null, ...suite });
      return accesRendu(accesDe(ctx.db, etabId));
    },
    etablissement_acces_retirer(ctx, a) {
      garderDirection(ctx, a.p_etablissement_id, { geste: true });
      const tous = table(ctx.db, 'demo_etab_acces');
      const rang = tous.findIndex((x) => x.etablissement_id === String(a.p_etablissement_id));
      if (rang >= 0) tous.splice(rang, 1);
      return null;
    },
    poste_verrouiller(ctx, a) {
      const etabId = String(a.p_etablissement_id || '');
      garderDirection(ctx, etabId, { geste: true });
      const poste = creerPoste(ctx.db, etabId, a.p_nom, ctx.uid, Date.now());
      return { poste_id: poste.id, jeton: poste.jeton, expire_le: poste.expire_le };
    },
    poste_renouveler(ctx, a) {
      const poste = posteActif(ctx, a.p_poste_id, { geste: true });
      poste.expire_le = iso(Date.now() + 30 * JOUR_MS);
      return { expire_le: poste.expire_le };
    },
    poste_renommer(ctx, a) {
      const poste = posteActif(ctx, a.p_poste_id);
      poste.nom = String(a.p_nom || '').trim().slice(0, 60) || 'Tablette';
      return null;
    },
    poste_revoquer(ctx, a) {
      const poste = posteParId(ctx, a.p_poste_id);
      garderDirection(ctx, poste.etablissement_id, { geste: true });
      if (!poste.revoque_le) poste.revoque_le = iso(Date.now());
      return null;
    },
    postes_lister(ctx, a) {
      const etabId = String(a.p_etablissement_id || '');
      garderDirection(ctx, etabId);
      return table(ctx.db, 'demo_pin_postes')
        .filter((p) => p.etablissement_id === etabId)
        .sort((x, y) => String(y.cree_le).localeCompare(String(x.cree_le)))
        .map(({ id, nom, cree_le, expire_le, revoque_le, vu_le }) => ({ id, nom, cree_le, expire_le, revoque_le, vu_le, comptes_affiches: null }));
    },
    connexion_masques_lire(ctx, a) {
      garderDirection(ctx, a.p_etablissement_id);
      return masquesDe(ctx.db, a.p_etablissement_id).sort();
    },
    connexion_masques_definir(ctx, a) {
      const etabId = String(a.p_etablissement_id || '');
      garderDirection(ctx, etabId);
      const retenus = [...new Set((a.p_user_ids || []).map(String))].filter((id) => deLaMaison(profilDe(ctx.db, id), etabId));
      ctx.db.demo_connexion_masques = table(ctx.db, 'demo_connexion_masques').filter((m) => m.etablissement_id !== etabId)
        .concat(retenus.map((id) => ({ etablissement_id: etabId, user_id: id })));
      return masquesDe(ctx.db, etabId).sort();
    },
    pin_inviter(ctx, a) {
      const etabId = String(a.p_etablissement_id || '');
      garderDirection(ctx, etabId, { geste: true });
      const userId = String(a.p_user_id || '');
      if (!peutInviter(profilDe(ctx.db, ctx.uid), profilDe(ctx.db, userId), etabId)) throw new ErreurRpc('PERSONNE_REFUSEE', '22023');
      const invitations = table(ctx.db, 'demo_pin_invitations');
      for (let i = invitations.length - 1; i >= 0; i -= 1) {
        if (invitations[i].user_id === userId && !invitations[i].utilise_le) invitations.splice(i, 1);
      }
      const maintenant = Date.now();
      const inv = { id: idDemo(), user_id: userId, etablissement_id: etabId, code: codeInvitation(), expire_le: iso(maintenant + JOUR_MS), utilise_le: null, cree_par: ctx.uid };
      // Le code PIN en place reste valable jusqu'au choix du nouveau (inscrire).
      invitations.push(inv);
      return { code: inv.code, expire_le: inv.expire_le };
    },
    pin_effacer(ctx, a) {
      const etabId = String(a.p_etablissement_id || '');
      garderDirection(ctx, etabId, { geste: true });
      const userId = String(a.p_user_id || '');
      if (!peutInviter(profilDe(ctx.db, ctx.uid), profilDe(ctx.db, userId), etabId)) throw new ErreurRpc('PERSONNE_REFUSEE', '22023');
      ctx.db.demo_pin_invitations = table(ctx.db, 'demo_pin_invitations').filter((i) => i.user_id !== userId || i.utilise_le);
      Object.assign(compte(ctx.db, userId), { pin: null, echecs: 0, bloque_jusqua: null, maj_le: null });
      fermerSessionsPin(ctx.db, userId);
      return null;
    },
    pin_mon_etat(ctx) {
      const p = profilDe(ctx.db, ctx.uid);
      const defini = Boolean(p) && p.role !== 'consultant' && aUnPin(ctx.db, ctx.uid);
      return { defini, maj_le: (defini && compteDe(ctx.db, ctx.uid)?.maj_le) || null };
    },
    pin_personnes_maison(ctx, a) {
      const etabId = String(a.p_etablissement_id || '');
      garderDirection(ctx, etabId);
      const maintenant = Date.now();
      const invitations = table(ctx.db, 'demo_pin_invitations');
      const appelant = profilDe(ctx.db, ctx.uid);
      return (ctx.db.profiles || [])
        .filter((p) => peutAvoirPin(p, etabId))
        .map((p) => {
          const inv = invitations.find((i) => i.user_id === String(p.id) && i.etablissement_id === etabId && !i.utilise_le && Date.parse(i.expire_le) > maintenant);
          return { user_id: String(p.id), a_un_pin: aUnPin(ctx.db, p.id), invitation_expire_le: inv?.expire_le || null, peut_inviter: peutInviter(appelant, p, etabId) };
        });
    },
  };
}
