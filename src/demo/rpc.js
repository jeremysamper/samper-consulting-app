// Mode démo : fonctions RPC de la base, rejouées sur la base en mémoire.
// Chaque fonction rend la forme que l'app attend ; ce qui n'a pas de sens
// hors production rend une erreur claire au lieu d'un faux succès.
import { uuid } from './postgrest.js';
import { planEnLigne } from '../reservation/choixTable.js';
import { nettoyerQuestions } from '../reservation/questionsEnLigne.js';
import { repartirFormule } from '../modules/caisse/formules.js';
import { portionRendue } from '../modules/caisse/rupture.js';
import { creerRpcControles, refusChambrePrete } from './gardesControles.js';
import { evaluerCandidats, trierCandidats } from '../modules/remplacements/regles.js';
import { creerRpcInventaire } from './rpcInventaire.js';
import { creerRpcPin } from './pinDemo.js';
import { resoudreQrDemo } from './gardesQr.js';
import { creerRpcCarteDigitale } from './gardesCarteDigitale.js';
import { refusGarderPointage } from './gardesPlanning.js';

const heureZurich = () => new Intl.DateTimeFormat('fr-CH', { timeZone: 'Europe/Zurich', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).format(new Date());
const jourZurich = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Zurich', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const maintenant = () => new Date().toISOString();

// Lot 01 : compteur des numéros de retrait, en mémoire, par établissement et
// par jour de Zurich. Il ne repart jamais sous le plus grand numéro déjà posé
// aujourd'hui (la base de démo survit à un rechargement, la mémoire non).
const retraitsJour = new Map();
function retraitSuivant(ctx, etab) {
  const jour = jourZurich();
  const cle = `${etab}|${jour}`;
  const dejaPoses = ctx.db.caisse_tickets
    .filter((x) => x.etablissement_id === etab && x.retrait_numero != null
      && new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Zurich' }).format(new Date(x.created_at)) === jour)
    .reduce((m, x) => Math.max(m, Number(x.retrait_numero)), 0);
  const n = Math.max(retraitsJour.get(cle) || 0, dejaPoses) + 1;
  retraitsJour.set(cle, n);
  return n;
}

export class ErreurRpc extends Error {
  constructor(message, code = 'P0001') { super(message); this.code = code; }
}

// ── Lot 12 du panel : compteur de portions du jour ──────────────────────────
// Même règle que le déclencheur trg_caisse_ligne_portions : une unité de
// ligne vaut une portion (une demi-quantité en prend une), un ticket de test
// ne compte pas, un compteur d'un autre jour non plus. Un manque refuse tout
// (rien n'est posé à moitié), avec le message de la base. À zéro, le produit
// passe en rupture du jour ; une portion rendue lève cette rupture.
// Partagée par fauxSupabase.js (lignes posées, changées, retirées),
// commande_qr_accepter et caisse_poser_formule.
export const portionsDeLigne = (q) => Math.ceil(Number(q) || 0);

export function decompterPortions(db, mouvements, maj) {
  const jour = jourZurich();
  const parPlat = new Map();
  for (const m of mouvements) {
    if (!m.plat_id || !m.delta) continue;
    const t = (db.caisse_tickets || []).find((x) => x.id === m.ticket_id);
    if (!t || t.test) continue;
    // Lot 20 : une portion n'est rendue que pour une ligne créée le jour du
    // compteur et après sa dernière pose (portionRendue, rupture.js).
    if (m.delta < 0) {
      const b = (db.caisse_boutons || []).find((x) => x.plat_id === m.plat_id && String(x.portions_le || '').slice(0, 10) === jour);
      if (!b || !portionRendue(m.created_at, b, jour)) continue;
    }
    parPlat.set(m.plat_id, (parPlat.get(m.plat_id) || 0) + m.delta);
  }
  const plan = [];
  for (const [platId, delta] of parPlat) {
    if (!delta) continue;
    const b = (db.caisse_boutons || []).find((x) => x.plat_id === platId && String(x.portions_le || '').slice(0, 10) === jour);
    if (!b || b.portions_restantes === null || b.portions_restantes === undefined) continue;
    const reste = Number(b.portions_restantes);
    if (delta > 0 && reste < delta) {
      if (reste <= 0) throw new ErreurRpc('caisse: il ne reste plus de portion de ce produit');
      if (reste === 1) throw new ErreurRpc("caisse: il ne reste qu'une portion de ce produit");
      throw new ErreurRpc(`caisse: il ne reste que ${reste} portions de ce produit`);
    }
    plan.push([b, delta, reste]);
  }
  for (const [b, delta, reste] of plan) {
    const n = delta > 0 ? reste - delta : Math.min(999, reste - delta);
    maj(b, { portions_restantes: n, rupture_le: delta > 0 ? (n === 0 ? jour : b.rupture_le) : null, updated_at: maintenant() });
  }
}

const ETATS_DISPONIBILITE = ['en_vente', 'rupture_jour', 'epuise', 'portions'];

function profilDe(ctx, id = ctx.uid) {
  return ctx.db.profiles.find((p) => p.id === id) || null;
}

const gere = (ctx) => ['consultant', 'patron', 'resp_cuisine'].includes(profilDe(ctx)?.role);
// Droit Modifier du planning : la gouvernante en plus depuis la revue des rôles
// hôtel (migration 20261127_roles_hotel_droits).
const gerePlanning = (ctx) => gere(ctx) || profilDe(ctx)?.role === 'gouvernante';

// ── Caisse vers KDS, et retour « prêt » (02.12.2026) ─────────────────────────
// Même forme que la base (caisse_bon_interne, kds_item_pret_caisse,
// caisse_ligne_pret_avis, caisse_ticket_cloture_kds et la migration
// 20261202) :
//   - un envoi ou une réclamation pose un bon au passe, crée ou libère les
//     plats de la suite, fait suivre les annonces encore tenues et annonce,
//     tenus, ceux des suites supérieures ; les lignes passent « envoyées » ;
//     un double tap ne fait rien de plus ;
//   - un plat coché ou décoché au KDS pose ou retire pret_at sur sa ligne,
//     seulement quand l'état change (un appel rejoué ne déplace rien), jamais
//     pour un plat encore tenu, seulement sur un ticket ouvert ;
//   - de null à une heure, un avis « plats prêts » attend son envoi ; décoché,
//     l'avis encore à envoyer est annulé ;
//   - à la clôture définitive du ticket, les plats annoncés jamais réclamés
//     sont barrés et les avis encore à envoyer annulés. Aucune heure de
//     service n'est écrite.
const RE_CLE_CAISSE = /^caisse:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;
const ROLES_KDS = ['consultant', 'resp_cuisine', 'cuisinier'];

function gardeKds(ctx, nom) {
  if (!ROLES_KDS.includes(profilDe(ctx)?.role)) throw new ErreurRpc(`${nom}: acces refuse`, '42501');
}

function itemDeLigne(ctx, ligne) {
  return (ctx.db.kds_order_items || []).find((i) => i.ls_line_key === 'caisse:' + ligne.id) || null;
}

// Même règle que caisse_modifiers_kds : une précision par option, puis la note.
export function precisionsDuPlat(options, note) {
  const choix = (Array.isArray(options) ? options : []).filter((o) => String(o?.valeur ?? '').trim()).map((o) => {
    if (o.type === 'sans') return `sans ${o.valeur}`;
    return o.type === 'message' && o.cible === 'bar' ? `bar : ${o.valeur}` : String(o.valeur);
  });
  return [...choix, ...(String(note ?? '').trim() ? [note] : [])].map((name) => ({ name, quantity: 1 }));
}

// Migration 20261222 (trg_caisse_ticket_transfert_kds) : les bons encore
// ouverts d'un ticket déplacé prennent le numéro de sa nouvelle table.
export function suivreTransfert(ctx, ticket) {
  if (ticket.statut !== 'ouvert') return;
  const table = ctx.db.salle_tables?.find((x) => x.id === ticket.table_id);
  const libelle = (ticket.test ? 'TEST ' : '') + (table?.nom || 'Direct');
  (ctx.db.kds_orders || []).filter((o) => String(o.ls_check_uuid || '').startsWith(`caisse:${ticket.id}:`)
    && o.status === 'open' && !o.completed_at && o.table_no !== libelle)
    .forEach((o) => ctx.maj('kds_orders', o, { table_no: libelle }));
}

function bonDemo(ctx, ticketId, suite) {
  const t = ctx.db.caisse_tickets.find((x) => x.id === ticketId);
  if (!t || t.statut !== 'ouvert') throw new ErreurRpc('caisse: ticket deja encaisse ou introuvable');
  const lignes = ctx.db.caisse_lignes.filter((l) => l.ticket_id === ticketId);
  const aEnvoyer = lignes.filter((l) => Number(l.suite) === Number(suite) && l.statut === 'en_attente');
  if (!aEnvoyer.length) return 0;
  const quand = maintenant();
  const reglage = ctx.db.caisse_reglages?.find((r) => r.etablissement_id === t.etablissement_id);
  if (!t.test || reglage?.config?.tests_en_cuisine === true) {
    if (!ctx.db.kds_orders) ctx.db.kds_orders = [];
    if (!ctx.db.kds_order_items) ctx.db.kds_order_items = [];
    const besoin = aEnvoyer.some((l) => { const i = itemDeLigne(ctx, l); return !i || i.a_suivre; });
    let bon = besoin ? null : ctx.db.kds_orders
      .filter((o) => String(o.ls_check_uuid || '').startsWith(`caisse:${ticketId}:`) && o.status === 'open' && !o.completed_at)
      .sort((a, b) => String(b.opened_at).localeCompare(String(a.opened_at)))[0] || null;
    if (!bon) {
      const table = ctx.db.salle_tables?.find((x) => x.id === t.table_id);
      bon = ctx.inserer('kds_orders', {
        etablissement_id: t.etablissement_id, ls_check_uuid: `caisse:${ticketId}:${suite}:${uuid().slice(0, 8)}`,
        table_no: (t.test ? 'TEST ' : '') + (table?.nom || 'Direct'), couverts: t.couverts ?? null, opened_at: quand, status: 'open',
      });
    }
    const plat = (l, tenu) => ({ kds_order_id: bon.id, ls_line_key: 'caisse:' + l.id, nom: l.libelle, qty: l.quantite, modifiers: precisionsDuPlat(l.options, l.note), fired_at: quand, a_suivre: tenu, active: true, bump_status: 'pending', bumped_at: null, bumped_by: null });
    aEnvoyer.forEach((l) => {
      const i = itemDeLigne(ctx, l);
      if (!i) ctx.inserer('kds_order_items', plat(l, false));
      else if (i.a_suivre) ctx.maj('kds_order_items', i, plat(l, false));
    });
    lignes.filter((l) => Number(l.suite) !== Number(suite) && l.statut === 'en_attente' && l.annonce_at).forEach((l) => {
      const i = itemDeLigne(ctx, l);
      if (i && i.a_suivre && i.kds_order_id !== bon.id) ctx.maj('kds_order_items', i, { kds_order_id: bon.id });
    });
    lignes.filter((l) => Number(l.suite) > Number(suite) && l.statut === 'en_attente' && !l.annonce_at).forEach((l) => {
      if (!itemDeLigne(ctx, l)) ctx.inserer('kds_order_items', plat(l, true));
      ctx.maj('caisse_lignes', l, { annonce_at: quand });
    });
  }
  aEnvoyer.forEach((l) => ctx.maj('caisse_lignes', l, {
    statut: 'envoye', envoye_at: quand, envoye_par: ctx.uid, reclame_at: l.annonce_at ? quand : (l.reclame_at ?? null),
  }));
  return aEnvoyer.length;
}

function pretDepuisKds(ctx, item) {
  const m = RE_CLE_CAISSE.exec(item.ls_line_key || '');
  if (!m) return;
  if (item.a_suivre && item.bump_status === 'bumped') return;
  const l = ctx.db.caisse_lignes.find((x) => x.id === m[1]);
  const t = l && ctx.db.caisse_tickets.find((x) => x.id === l.ticket_id);
  if (!t || t.statut !== 'ouvert') return;
  const avant = l.pret_at || null;
  const pret = item.bump_status === 'bumped' ? (item.bumped_at || maintenant()) : null;
  if (avant === pret) return;
  ctx.maj('caisse_lignes', l, { pret_at: pret });
  if (!ctx.db.caisse_prets_avis) ctx.db.caisse_prets_avis = [];
  if (avant && !pret) {
    ctx.db.caisse_prets_avis.filter((x) => x.ligne_id === l.id && x.etat === 'a_envoyer')
      .forEach((x) => ctx.maj('caisse_prets_avis', x, { etat: 'annule', traite_at: maintenant() }));
  } else if (!avant && pret && l.statut === 'envoye') {
    const dest = l.envoye_par || t.ouvert_par;
    if (dest) {
      ctx.inserer('caisse_prets_avis', {
        ligne_id: l.id, ticket_id: t.id, etablissement_id: t.etablissement_id, suite: l.suite, destinataire: dest, pret_at: pret, etat: 'a_envoyer', traite_at: null,
      });
    }
  }
}

function clotureDemo(ctx, t) {
  const lignes = ctx.db.caisse_lignes.filter((l) => l.ticket_id === t.id);
  lignes.filter((l) => l.statut === 'en_attente' && l.annonce_at).forEach((l) => {
    const i = itemDeLigne(ctx, l);
    if (i && i.active && (i.a_suivre || i.bump_status !== 'bumped')) ctx.maj('kds_order_items', i, { active: false, a_suivre: false });
  });
  (ctx.db.caisse_prets_avis || []).filter((x) => x.ticket_id === t.id && x.etat === 'a_envoyer')
    .forEach((x) => ctx.maj('caisse_prets_avis', x, { etat: 'annule', traite_at: maintenant() }));
}

// ── Points ───────────────────────────────────────────────────────────────────

function soldeDe(ctx, userId, etab) {
  const credits = ctx.db.points_mouvements.filter((m) => m.user_id === userId && m.etablissement_id === etab)
    .reduce((s, m) => s + (m.sens === 'debit' ? -m.points : m.points), 0);
  const engages = ctx.db.points_commandes.filter((c) => c.user_id === userId && c.etablissement_id === etab && ['demandee', 'validee'].includes(c.statut))
    .reduce((s, c) => s + c.cout, 0);
  return credits - engages;
}

function gagneMois(ctx, userId, etab) {
  const mois = jourZurich().slice(0, 7);
  return ctx.db.points_mouvements.filter((m) => m.user_id === userId && m.etablissement_id === etab && m.sens !== 'debit' && String(m.created_at).slice(0, 7) === mois)
    .reduce((s, m) => s + m.points, 0);
}

// ── Caisse ───────────────────────────────────────────────────────────────────

function totalTicket(ctx, ticketId) {
  return ctx.db.caisse_lignes.filter((l) => l.ticket_id === ticketId && l.statut !== 'annule')
    .reduce((s, l) => s + (l.offert ? 0 : Number(l.prix_unitaire) * Number(l.quantite) - Number(l.remise_montant || 0)), 0);
}

const arrondi5 = (n) => Math.round(n * 20) / 20;

// ── Note de la chambre (lot 05 du panel) ────────────────────────────────────
// Mêmes refus que sejour_porter_ticket, sejour_tickets_a_porter et
// sejour_reports_verifier. Les rôles sont ceux des défauts de la base
// (caisse_peut_utiliser, user_peut_gerer('hebergement', ...)).
const peutCaisseDemo = (ctx) => ['consultant', 'patron', 'resp_cuisine', 'serveur'].includes(profilDe(ctx)?.role);
const peutHotelDemo = (ctx) => ['consultant', 'patron', 'receptionniste'].includes(profilDe(ctx)?.role);
function compteNote(ctx) {
  if (!ctx.uid) throw new ErreurRpc('note: connexion requise', '42501');
  if (!profilDe(ctx)?.role) throw new ErreurRpc('note: compte sans rôle', '42501');
}
// Un paiement par bon cadeau débite le bon et l'inscrit à son registre. Rend
// l'identifiant du bon, ou null pour les autres moyens.
function bonDuPaiement(ctx, ticket, p, montant) {
  if (!p.bon_cadeau) return null;
  const b = ctx.db.caisse_bons_cadeaux.find((x) => x.code === p.bon_cadeau && x.etablissement_id === ticket.etablissement_id);
  if (!b || b.statut !== 'actif') throw new ErreurRpc('caisse: bon cadeau introuvable');
  const reste = Math.round((Number(b.solde) - montant) * 100) / 100;
  if (reste < 0) throw new ErreurRpc('caisse: bon cadeau, solde insuffisant');
  ctx.maj('caisse_bons_cadeaux', b, { solde: reste, statut: reste === 0 ? 'epuise' : 'actif' });
  ctx.inserer('caisse_bons_cadeaux_mouvements', {
    bon_id: b.id, etablissement_id: b.etablissement_id, genre: 'utilisation', montant, moyen: null, libelle: null, externe: false, ref_externe: null,
    origine_id: null, jour_exploitation: ticket.jour_exploitation, ticket_id: ticket.id, detail: null, par: ctx.uid,
  });
  return b.id;
}
const estChambre = (p) => p.moyen === 'autre' && !p.bon_cadeau_id && String(p.libelle || '').trim().toLowerCase().startsWith('chambre');
const montantChambre = (ctx, ticketId) => Math.round(ctx.db.caisse_paiements
  .filter((p) => p.ticket_id === ticketId && estChambre(p)).reduce((s, p) => s + Number(p.montant || 0), 0) * 100) / 100;
const numeroNote = (t) => `${t.annee}-${String(t.numero).padStart(6, '0')}`;
const ligneOrigine = (ctx, origine, id) => ctx.db.sejour_lignes.find((l) => l.origine === origine && l.origine_id === id);

// ── Borne de pointage (lot L6) ───────────────────────────────────────────────
// Même contrat que les fonctions de la base (pointer_borne, borne_etat...).
// Empreinte de démonstration (FNV-1a) : la démo n'a rien à protéger, seule la
// forme compte (le jeton et le code ne sont jamais gardés en clair).

export const MESSAGE_BORNE_DEMO = "Vous pouvez pointer sur la borne de votre établissement.";

export function empreinteDemo(texte) {
  let h = 0x811c9dc5;
  for (const c of String(texte)) { h ^= c.codePointAt(0); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0');
}

const tablesBorne = (ctx) => {
  ctx.db.bornes_pointage ||= [];
  ctx.db.bornes_pointage_essais ||= [];
  ctx.db.pointage_codes ||= [];
  return ctx.db;
};

const estDirection = (ctx) => ['consultant', 'patron'].includes(profilDe(ctx)?.role);

// Lot 2 de la carte par QR : rôles par défaut de Réservations (previsions),
// ceux qui modifient le plan de salle.
const ROLES_PLAN_SALLE = ['consultant', 'patron', 'resp_cuisine', 'hote'];

// Lot 23 : rôles par défaut de la policy chambres_update (Hébergement ou
// Étages) et du droit Inspecter les chambres.
const STATUTS_CHAMBRE = ['a_faire', 'en_cours', 'propre', 'inspectee', 'hors_service'];
const ROLES_ETAGES = ['consultant', 'patron', 'gouvernante', 'femme_de_chambre', 'receptionniste'];
// Lot 3 de la refonte : états de départ de chaque geste d'intervention, et
// statut de ménage dérivé des interventions du jour (hotel_menage_derive).
const SOURCES_GESTE = {
  commencer: ['a_faire'], pause: ['en_cours'], reprendre: ['pause'], terminer: ['en_cours', 'pause'],
  valider: ['a_controler'], refuser: ['a_controler'], annuler: ['a_faire', 'en_cours', 'pause', 'a_controler'],
};
const TYPES_REMISE_EN_ETAT = ['recouche', 'depart', 'preparation_arrivee', 'a_blanc'];
function deriverMenageDemo(ctx, chambreId, jourIv) {
  const ivs = (ctx.db.interventions || []).filter((i) => i.chambre_id === chambreId && i.jour === jourIv
    && TYPES_REMISE_EN_ETAT.includes(i.type) && i.statut !== 'annulee');
  const c = (ctx.db.chambres || []).find((x) => x.id === chambreId);
  if (!ivs.length || !c || c.statut_menage === 'hors_service') return;
  const statut = ivs.some((i) => i.statut === 'en_cours' || i.statut === 'pause') ? 'en_cours'
    : ivs.some((i) => i.statut === 'a_faire') ? 'a_faire'
      : ivs.some((i) => i.statut === 'a_controler') ? 'propre'
        : ivs.some((i) => i.controle_requis) ? 'inspectee' : 'propre';
  if (c.statut_menage === statut) return;
  const ancien = c.statut_menage;
  ctx.maj('chambres', c, { statut_menage: statut, statut_menage_at: maintenant(), updated_at: maintenant() });
  ctx.inserer('chambres_statut_journal', { etablissement_id: c.etablissement_id, chambre_id: c.id, ancien, nouveau: statut, par: ctx.uid, at: maintenant() });
}
const ROLES_INSPECTION = ['consultant', 'patron', 'gouvernante'];
// Remise en service d'une chambre (migration 20261127_roles_hotel_droits) :
// Technique, Étages ou Hébergement.
const ROLES_REMISE = [...new Set([...ROLES_ETAGES, 'technicien', 'gouvernante'])];

function borneSeulement(ctx, etab) {
  const r = (ctx.db.reglages_maison || []).find((x) => x.etablissement_id === etab);
  return r?.pointage?.borne_seulement === true;
}

const enMinutes = (t) => { const [h, m] = String(t || '0:0').split(':').map(Number); return h * 60 + m; };

function jetonDemo() {
  const octets = new Uint8Array(32);
  globalThis.crypto.getRandomValues(octets);
  return Array.from(octets, (o) => o.toString(16).padStart(2, '0')).join('');
}

const heureDe = (iso) => new Intl.DateTimeFormat('fr-CH', { timeZone: 'Europe/Zurich', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));

// ── Table des fonctions ─────────────────────────────────────────────────────

// ── Marchandise (lot 4a) ─────────────────────────────────────────────────────
// Même contrat que pertes_frequentes et recettes_relier_ingredients (migration
// 20261122b_lot4a_commande_base, et 20261222_relier_ingredients_allergenes pour
// les allergènes ajoutés à la fiche).

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const arrondiA = (n, d) => Math.round(n * 10 ** d) / 10 ** d;

function jourMoins(jours) {
  const d = new Date(jourZurich() + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() - jours);
  return d.toISOString().slice(0, 10);
}

function pertesFrequentes(ctx, a) {
  const jours = Math.min(Math.max(Number(a.p_jours ?? 60) || 60, 1), 365);
  const limite = Math.min(Math.max(Number(a.p_limite ?? 12) || 12, 1), 50);
  const depuis = jourMoins(jours);
  const groupes = new Map();
  (ctx.db.pertes || [])
    .filter((p) => p.etablissement_id === a.p_etablissement_id && p.date >= depuis && String(p.produit || '').trim())
    .forEach((p) => {
      const cle = p.produit_id ? 'p:' + p.produit_id : p.recette_id ? 'r:' + p.recette_id : 'n:' + String(p.produit).trim().toLowerCase();
      const g = groupes.get(cle);
      const plusRecente = !g || p.date > g.derniere.date || (p.date === g.derniere.date && String(p.created_at || '') > String(g.derniere.created_at || ''));
      groupes.set(cle, { nb: (g?.nb || 0) + 1, derniere: plusRecente ? p : g.derniere });
    });
  return [...groupes.entries()]
    .sort(([, x], [, y]) => (y.nb - x.nb) || (y.derniere.date > x.derniere.date ? 1 : y.derniere.date < x.derniere.date ? -1 : 0)
      || String(x.derniere.produit).localeCompare(String(y.derniere.produit)))
    .slice(0, limite)
    .map(([cle, { nb, derniere: d }]) => ({
      cle, produit_id: d.produit_id ?? null, recette_id: d.recette_id ?? null, produit: d.produit, categorie: d.categorie ?? null,
      unite: d.unite ?? null, quantite: d.quantite ?? null, valeur_unit: d.valeur_unit ?? null, motif: d.motif ?? null, nb, derniere: d.date,
    }));
}

function relierIngredients(ctx, a) {
  const liens = a.p_liens;
  if (!Array.isArray(liens) || liens.length > 5000) throw new ErreurRpc('Vérifiez les liens indiqués.', '22023');
  if (liens.some((e) => !e || typeof e !== 'object' || !e.recette_id || !e.ingredient_id
    || (e.prix_unit != null && typeof e.prix_unit !== 'number') || (e.unite != null && typeof e.unite !== 'string') || (e.nom != null && typeof e.nom !== 'string'))) {
    throw new ErreurRpc('Chaque lien donne recette_id et ingredient_id ; prix_unit est un nombre, unite et nom des textes.', '22023');
  }
  const produit = (ctx.db.produits || []).find((p) => p.id === a.p_produit_id);
  if (!produit) throw new ErreurRpc('Nous n’avons pas retrouvé ce produit.', 'P0002');
  const attendus = new Set(liens.map((e) => `${e.recette_id}|${e.ingredient_id}`)).size;
  const parRecette = new Map();
  liens.forEach((e) => {
    if (!parRecette.has(e.recette_id)) parRecette.set(e.recette_id, new Map());
    parRecette.get(e.recette_id).set(String(e.ingredient_id), e);
  });
  const allergenes = [...new Set(produit.allergenes || [])].filter((x) => String(x).trim());
  let relies = 0;
  for (const r of ctx.db.recettes || []) {
    const m = parRecette.get(r.id);
    if (!m || r.etablissement_id !== produit.etablissement_id || !Array.isArray(r.ingredients)) continue;
    let n = 0;
    const ingredients = r.ingredients.map((x) => {
      if (!x || typeof x !== 'object' || !m.has(String(x.id))) return x;
      const l = m.get(String(x.id));
      if (l.nom != null && l.nom.trim() !== String(x.nom || '').trim()) return x;
      n += 1;
      const { needsReview: _revoir, matchSuggestions: _suggestions, ...reste } = x;
      return { ...reste, produitId: produit.id, ...(typeof l.prix_unit === 'number' ? { prixUnit: l.prix_unit } : {}), ...(typeof l.unite === 'string' ? { unite: l.unite } : {}) };
    });
    if (n) {
      const coches = r.allergenes_ids || [];
      ctx.maj('recettes', r, { ingredients, allergenes_ids: [...coches, ...allergenes.filter((x) => !coches.includes(x))], updated_at: maintenant() });
      relies += n;
    }
  }
  return { relies, attendus };
}

// Refonte Hôtel, lot 5 : gestes des contrôles stricts (H13), et leurs effets
// sur les interventions de ménage.
const CONTROLES = creerRpcControles({ uuid, maintenant, deriver: deriverMenageDemo });
const INVENTAIRE = creerRpcInventaire({ ErreurRpc });
// Mode PIN (10.12.2026) : tablettes partagées et codes d'invitation, pinDemo.js.
const PIN = creerRpcPin({ ErreurRpc });
// Carte digitale (lot 2) : publier, programmer, dupliquer, restaurer, état du jour.
const CARTE_DIGITALE = creerRpcCarteDigitale({ ErreurRpc, uuid });

const RPC = {
  // QR permanents (migration 20261216_qr_permanents) : la résolution d'une
  // adresse permanente, comme la base. La route api/q.ts l'appelle, jamais le
  // front ; elle sert ici aux essais de la démo.
  qr_resoudre: (ctx, a) => resoudreQrDemo(ctx.db, a, { jourZurich: new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Zurich' }).format(new Date()) }),
  // Catégories de l'équipe (migration 20261211_categories_equipe_schema) :
  // supprime une catégorie et, avec une catégorie d'accueil, y fait passer
  // les personnes affectées, les rôles d'office et (consultant, patron) les
  // comptes de pointage partagés. Sans accueil, ce qui était rattaché part
  // avec elle, comme la cascade de la base.
  planning_groupe_supprimer: (ctx, a) => {
    const g = (ctx.db.planning_groupes || []).find((x) => x.id === a.p_groupe);
    if (!g) throw new ErreurRpc('Nous n’avons pas retrouvé cette catégorie.', 'P0002');
    if (!gereCategories(ctx)) throw new ErreurRpc('Votre profil ne vous permet pas de gérer les catégories.', '42501');
    const etab = g.etablissement_id;
    const accueil = a.p_accueil || null;
    if (accueil && (accueil === g.id || !(ctx.db.planning_groupes || []).some((x) => x.id === accueil && x.etablissement_id === etab))) {
      throw new ErreurRpc('Vérifiez la catégorie d’accueil choisie.', '22023');
    }
    const rattaches = (t) => (ctx.db[t] || []).filter((x) => x.groupe_id === g.id);
    const postesAvant = rattaches('pointage_postes').length;
    let membres = 0;
    let roles = 0;
    let postes = 0;
    if (accueil) {
      const quand = maintenant();
      rattaches('planning_groupe_membres').forEach((m) => { ctx.maj('planning_groupe_membres', m, { groupe_id: accueil, updated_at: quand }); membres += 1; });
      rattaches('planning_groupe_roles').forEach((r) => { ctx.maj('planning_groupe_roles', r, { groupe_id: accueil, updated_at: quand }); roles += 1; });
      if (['consultant', 'patron'].includes(profilDe(ctx)?.role)) {
        rattaches('pointage_postes').forEach((p) => {
          if ((ctx.db.pointage_postes || []).some((x) => x.user_id === p.user_id && x.groupe_id === accueil)) return;
          ctx.maj('pointage_postes', p, { groupe_id: accueil });
          postes += 1;
        });
      }
    }
    ['planning_groupe_membres', 'planning_groupe_roles', 'pointage_postes'].forEach((t) => rattaches(t).forEach((x) => ctx.supprimer(t, x)));
    ctx.supprimer('planning_groupes', g);
    return { nom: g.nom, accueil, membres, roles, postes, postes_detaches: Math.max(postesAvant - postes, 0) };
  },
  ...CONTROLES.rpc,
  pertes_frequentes: pertesFrequentes,
  recettes_relier_ingredients: relierIngredients,
  // Pointage : l'heure est celle de Zurich, comme la vraie fonction.
  pointer_arrivee(ctx, a) {
    const s = ctx.db.shifts.find((x) => x.id === (a.shift_id || a.p_shift_id));
    if (borneSeulement(ctx, s?.etablissement_id)) throw new ErreurRpc(MESSAGE_BORNE_DEMO);
    if (!s || s.pointage_debut) throw new ErreurRpc('Nous n’avons pas retrouvé cet horaire. Vous n’y avez peut-être pas accès ou vous avez déjà pointé.');
    ctx.maj('shifts', s, { pointage_debut: heureZurich() });
    return { ...s };
  },
  pointer_depart(ctx, a) {
    const s = ctx.db.shifts.find((x) => x.id === (a.shift_id || a.p_shift_id));
    if (borneSeulement(ctx, s?.etablissement_id)) throw new ErreurRpc(MESSAGE_BORNE_DEMO);
    if (!s || !s.pointage_debut || s.pointage_fin) throw new ErreurRpc('Shift introuvable, non autorisé, pas d\'arrivée ou départ déjà pointé');
    ctx.maj('shifts', s, { pointage_fin: heureZurich() });
    return { ...s };
  },
  pointer_hors_planning(ctx, a) {
    if (borneSeulement(ctx, a.p_etablissement_id)) throw new ErreurRpc(MESSAGE_BORNE_DEMO);
    const ex = ctx.db.shifts.find((x) => x.id === a.p_shift_id);
    if (ex) return { ...ex };
    const h = heureZurich();
    return ctx.inserer('shifts', {
      id: a.p_shift_id || uuid(), etablissement_id: a.p_etablissement_id, user_id: ctx.uid, date: jourZurich(), debut: h, fin: h,
      pause: 0, poste: null, type_shift: 'simple', statut: 'confirmé', pointage_debut: h, pointage_fin: null, note: 'Pointage hors planning',
    });
  },
  pointer_offline(ctx, a) {
    const s = ctx.db.shifts.find((x) => x.id === a.p_shift_id);
    if (borneSeulement(ctx, s?.etablissement_id || a.p_etablissement_id)) throw new ErreurRpc(MESSAGE_BORNE_DEMO);
    return { applique: true };
  },
  // Planning, lot D : garder un pointage à vérifier (gardesPlanning.js).
  pointage_garder(ctx, a) {
    const s = ctx.db.shifts.find((x) => x.id === a.p_shift_id) || null;
    const refus = refusGarderPointage(ctx.db, ctx.uid, s);
    if (refus) throw new ErreurRpc(refus);
    if (!s.pointage_garde_le) ctx.maj('shifts', s, { pointage_garde_par: ctx.uid, pointage_garde_le: new Date().toISOString() });
    return { ...s };
  },

  borne_declarer(ctx, a) {
    tablesBorne(ctx);
    if (!estDirection(ctx)) throw new ErreurRpc('Pour déclarer une borne, adressez-vous à la direction.');
    const nom = String(a.p_nom || '').trim();
    if (!nom || nom.length > 60) throw new ErreurRpc('Donnez un nom de 60 caractères au maximum à la borne.');
    const jeton = jetonDemo();
    const b = ctx.inserer('bornes_pointage', {
      id: uuid(), etablissement_id: a.p_etablissement_id, nom, jeton_empreinte: empreinteDemo(jeton), creee_par: ctx.uid,
      creee_le: maintenant(), revoquee_le: null, dernier_usage_le: null,
    });
    return { id: b.id, nom: b.nom, etablissement_id: b.etablissement_id, creee_le: b.creee_le, jeton };
  },
  borne_revoquer(ctx, a) {
    const db = tablesBorne(ctx);
    if (!estDirection(ctx)) throw new ErreurRpc('Seule la direction peut révoquer une borne.');
    const b = db.bornes_pointage.find((x) => x.id === a.p_borne_id);
    if (!b || b.revoquee_le) return false;
    ctx.maj('bornes_pointage', b, { revoquee_le: maintenant() });
    return true;
  },
  borne_etat(ctx, a) {
    const db = tablesBorne(ctx);
    const b = String(a.p_jeton || '').length === 64 ? db.bornes_pointage.find((x) => x.jeton_empreinte === empreinteDemo(a.p_jeton)) : null;
    if (!b) return { valide: false, raison: 'borne_inconnue' };
    if (b.revoquee_le) return { valide: false, raison: 'revoquee' };
    const e = (ctx.db.etablissements || []).find((x) => x.id === b.etablissement_id);
    return { valide: true, nom: b.nom, etablissement_id: b.etablissement_id, etablissement_nom: e?.nom || '' };
  },
  pointer_borne(ctx, a) {
    const db = tablesBorne(ctx);
    const b = String(a.p_jeton || '').length === 64 ? db.bornes_pointage.find((x) => x.jeton_empreinte === empreinteDemo(a.p_jeton)) : null;
    if (!b) return { ok: false, raison: 'borne_inconnue' };
    if (a.p_client_uuid) {
      const prec = db.bornes_pointage_essais.find((e) => e.client_uuid === a.p_client_uuid);
      if (prec) return { ok: ['arrivee', 'depart', 'deja'].includes(prec.resultat), raison: prec.resultat, doublon: true };
    }
    const quand = a.p_event_at || maintenant();
    const journal = (resultat, extra = {}) => ctx.inserer('bornes_pointage_essais', {
      id: uuid(), borne_id: b.id, etablissement_id: b.etablissement_id, user_id: null, resultat, client_uuid: a.p_client_uuid || null, event_at: quand, created_at: maintenant(), ...extra,
    });
    if (b.revoquee_le) { journal('revoquee'); return { ok: false, raison: 'revoquee' }; }
    // 5 codes faux en 5 minutes : attente jusqu'à 5 minutes après le dernier.
    const derniers = db.bornes_pointage_essais.filter((e) => e.borne_id === b.id && e.resultat === 'code_faux')
      .map((e) => Date.parse(e.created_at)).sort((x, y) => y - x).slice(0, 5);
    if (derniers.length === 5 && derniers[0] - derniers[4] <= 300000 && Date.now() < derniers[0] + 300000) {
      return { ok: false, raison: 'attente', secondes: Math.max(1, Math.ceil((derniers[0] + 300000 - Date.now()) / 1000)) };
    }
    const echecs = db.bornes_pointage_essais.filter((e) => e.borne_id === b.id && e.resultat === 'code_faux' && Date.now() - Date.parse(e.created_at) < 300000);
    const code = String(a.p_code || '');
    const c = /^[0-9]{4}$/.test(code)
      ? db.pointage_codes.find((x) => x.etablissement_id === b.etablissement_id && x.code_empreinte === empreinteDemo(b.etablissement_id + ':' + code))
      : null;
    const p = c ? profilDe(ctx, c.user_id) : null;
    if (!p || p.actif === false || !(p.etablissement_ids || []).includes(b.etablissement_id)) {
      journal('code_faux');
      return { ok: false, raison: 'code_faux', restants: Math.max(0, 4 - echecs.length) };
    }
    const h = heureZurich().slice(0, 5);
    const j = jourZurich();
    const fiche = { prenom: p.prenom || '', nom: p.nom || '' };
    const recent = db.bornes_pointage_essais
      .filter((e) => e.user_id === p.id && ['arrivee', 'depart'].includes(e.resultat) && Date.now() - Date.parse(e.event_at) < 120000)
      .sort((x, y) => Date.parse(y.event_at) - Date.parse(x.event_at))[0];
    if (recent) {
      journal('deja', { user_id: p.id });
      return { ok: true, raison: 'deja', type: recent.resultat, heure: heureDe(recent.event_at), ...fiche };
    }
    const duJour = ctx.db.shifts.filter((s) => s.user_id === p.id && s.etablissement_id === b.etablissement_id && s.date === j);
    const ouvert = duJour.find((s) => s.pointage_debut && !s.pointage_fin);
    let type = 'arrivee';
    let hors = false;
    if (ouvert) {
      ctx.maj('shifts', ouvert, { pointage_fin: h, pointage_fin_auto: false });
      type = 'depart';
    } else {
      const prochain = duJour.filter((s) => !s.pointage_debut)
        .sort((x, y) => Math.abs(enMinutes(x.debut) - enMinutes(h)) - Math.abs(enMinutes(y.debut) - enMinutes(h)))[0];
      if (prochain) ctx.maj('shifts', prochain, { pointage_debut: h });
      else {
        ctx.inserer('shifts', {
          id: uuid(), etablissement_id: b.etablissement_id, user_id: p.id, date: j, debut: h, fin: h, pause: 0, poste: null,
          type_shift: 'simple', statut: 'confirmé', pointage_debut: h, pointage_fin: null, note: 'Pointage hors planning',
        });
        hors = true;
      }
    }
    journal(type, { user_id: p.id });
    ctx.maj('bornes_pointage', b, { dernier_usage_le: maintenant() });
    return { ok: true, raison: type, type, heure: h, ...fiche, hors_planning: hors };
  },
  pointage_code_definir(ctx, a) {
    const db = tablesBorne(ctx);
    const code = String(a.p_code || '');
    if (!/^[0-9]{4}$/.test(code)) return { ok: false, raison: 'format' };
    if (/^(.)\1{3}$/.test(code) || '0123456789'.includes(code) || '9876543210'.includes(code)) return { ok: false, raison: 'trop_simple' };
    const emp = empreinteDemo(a.p_etablissement_id + ':' + code);
    if (db.pointage_codes.some((x) => x.etablissement_id === a.p_etablissement_id && x.code_empreinte === emp && x.user_id !== ctx.uid)) return { ok: false, raison: 'indisponible' };
    const mien = db.pointage_codes.find((x) => x.user_id === ctx.uid && x.etablissement_id === a.p_etablissement_id);
    if (mien) ctx.maj('pointage_codes', mien, { code_empreinte: emp, maj_le: maintenant() });
    else ctx.inserer('pointage_codes', { user_id: ctx.uid, etablissement_id: a.p_etablissement_id, code_empreinte: emp, maj_le: maintenant() });
    return { ok: true };
  },
  pointage_code_etat(ctx, a) {
    const c = tablesBorne(ctx).pointage_codes.find((x) => x.user_id === ctx.uid && x.etablissement_id === a.p_etablissement_id);
    return { defini: Boolean(c), maj_le: c?.maj_le || null };
  },
  pointage_codes_equipe(ctx, a) {
    if (!estDirection(ctx)) throw new ErreurRpc('Réservé à la direction.');
    return tablesBorne(ctx).pointage_codes.filter((x) => x.etablissement_id === a.p_etablissement_id).map((x) => ({ user_id: x.user_id, maj_le: x.maj_le }));
  },
  pointage_code_reinitialiser(ctx, a) {
    if (!estDirection(ctx)) throw new ErreurRpc('Seule la direction peut réinitialiser votre code.');
    const db = tablesBorne(ctx);
    const avant = db.pointage_codes.length;
    db.pointage_codes = db.pointage_codes.filter((x) => !(x.user_id === a.p_user_id && x.etablissement_id === a.p_etablissement_id));
    return db.pointage_codes.length < avant;
  },

  // Mêmes refus que la fonction de base (migrations 20261010 et 20261219),
  // avant tout effacement : heures HH:MM, fin différente du début (une fin
  // avant le début est un service de nuit), type connu, pause entière, un ou
  // deux créneaux, vingt modèles au plus. Le droit n'est pas rejoué ici.
  planning_modeles_remplacer(ctx, a) {
    const etab = a.p_etablissement_id || a.p_etab;
    const heure = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;
    const creneauValide = (s) => heure.test(s?.debut ?? '') && heure.test(s?.fin ?? '') && s.fin !== s.debut
      && ['midi', 'soir', 'longue', 'simple'].includes(s?.typeShift) && /^[0-9]{1,3}$/.test(String(s?.pause ?? '0'));
    if (!Array.isArray(a.p_modeles)) throw new ErreurRpc('Vérifiez la liste des modèles.', '22023');
    if (a.p_modeles.length > 20) throw new ErreurRpc('Vous pouvez créer jusqu’à vingt modèles.', '22023');
    a.p_modeles.forEach((m) => {
      if (!Array.isArray(m?.segments) || m.segments.length < 1 || m.segments.length > 2) throw new ErreurRpc('Prévoyez un ou deux créneaux par modèle.', '22023');
      if (!m.segments.every(creneauValide)) throw new ErreurRpc(`Vérifiez le créneau indiqué dans « ${m.nom ?? ''} ».`, '22023');
    });
    ctx.db.planning_modeles = ctx.db.planning_modeles.filter((m) => m.etablissement_id !== etab);
    (a.p_modeles || []).forEach((m, i) => ctx.inserer('planning_modeles', { ...m, etablissement_id: etab, ordre: i }));
    return ctx.db.planning_modeles.filter((m) => m.etablissement_id === etab);
  },

  // Inventaire : les trois fonctions de comptage, avec les règles du lot A
  // (statuts, refus sur un inventaire validé, date posée, unités) : rpcInventaire.js.
  ...INVENTAIRE,
  ...PIN,
  ...CARTE_DIGITALE,

  // KDS : la démo n'est reliée à aucune caisse Lightspeed.
  kds_lightspeed_actif() { return false; },
  // Les bons de la caisse de la démo (bonDemo) ; gardes des trois rôles cuisine.
  kds_bump_item(ctx, a) {
    gardeKds(ctx, 'kds_bump_item');
    const i = (ctx.db.kds_order_items || []).find((x) => x.id === a.p_item_id);
    if (!i) throw new ErreurRpc('kds_bump_item: ligne introuvable');
    const avant = i.bump_status;
    // Comme la base : bumped_at repris à chaque appel, même rejoué ; pret_at
    // ne suit que le changement d'état.
    ctx.maj('kds_order_items', i, {
      bump_status: a.p_bumped ? 'bumped' : 'pending', bumped_at: a.p_bumped ? maintenant() : null, bumped_by: a.p_bumped ? ctx.uid : null,
    });
    if (i.bump_status !== avant) pretDepuisKds(ctx, i);
    return null;
  },
  kds_complete_order(ctx, a) {
    gardeKds(ctx, 'kds_complete_order');
    const o = (ctx.db.kds_orders || []).find((x) => x.id === a.p_order_id);
    if (!o) throw new ErreurRpc('kds_complete_order: commande introuvable');
    ctx.maj('kds_orders', o, { completed_at: a.p_done ? maintenant() : null, completed_by: a.p_done ? ctx.uid : null });
    return null;
  },
  kds_set_suite(ctx, a) {
    gardeKds(ctx, 'kds_set_suite');
    const i = (ctx.db.kds_order_items || []).find((x) => x.id === a.p_item_id);
    if (!i) throw new ErreurRpc('kds_set_suite: ligne introuvable');
    ctx.maj('kds_order_items', i, { a_suivre: Boolean(a.p_a_suivre) });
    return null;
  },

  // Points et boutique.
  points_etat(ctx, a) {
    const reg = ctx.db.points_reglages.find((r) => r.etablissement_id === a.p_etab);
    const role = profilDe(ctx)?.role;
    const gere = ['consultant', 'patron'].includes(role);
    // Les mêmes champs que la base : les participants et les exclus pour qui gère.
    return {
      actif: Boolean(reg?.actif), participant: Boolean(reg?.actif && reg.roles_participants?.includes(role)), gere,
      bareme: reg?.bareme ?? null, plafond_jour_total: reg?.plafond_jour_total ?? 40, plafond_mois_total: reg?.plafond_mois_total ?? 400,
      roles_participants: gere ? reg?.roles_participants ?? null : null, exclus: gere ? reg?.exclus ?? [] : null,
    };
  },
  points_solde(ctx, a) { return soldeDe(ctx, ctx.uid, a.p_etab); },
  points_soldes(ctx, a) {
    const reg = ctx.db.points_reglages.find((r) => r.etablissement_id === a.p_etab);
    return ctx.db.profiles.filter((p) => p.etablissement_ids?.includes(a.p_etab)).map((p) => ({
      user_id: p.id, prenom: p.prenom, nom: p.nom, role: p.role, actif: p.actif,
      participant: Boolean(reg?.roles_participants?.includes(p.role)), exclu: Boolean(reg?.exclus?.includes(p.id)),
      solde: soldeDe(ctx, p.id, a.p_etab), gagne_mois: gagneMois(ctx, p.id, a.p_etab),
    }));
  },
  points_classement(ctx, a) {
    return RPC.points_soldes(ctx, a).filter((r) => r.participant && r.solde > 0)
      .sort((x, y) => y.solde - x.solde)
      .map((r) => ({ prenom: r.prenom, nom_initiale: r.nom?.[0] || '', solde: r.solde, moi: r.user_id === ctx.uid }));
  },
  points_indicateurs(ctx, a) {
    const mvts = ctx.db.points_mouvements.filter((m) => m.etablissement_id === a.p_etab);
    return { actif: true, mouvements: mvts.length, points: mvts.reduce((s, m) => s + m.points, 0) };
  },
  points_commander(ctx, a) {
    const cadeau = ctx.db.points_cadeaux.find((c) => c.id === a.p_cadeau_id);
    if (!cadeau) throw new ErreurRpc('Nous n’avons pas retrouvé ce cadeau.');
    if (soldeDe(ctx, ctx.uid, cadeau.etablissement_id) < cadeau.cout) throw new ErreurRpc('points: solde insuffisant');
    return ctx.inserer('points_commandes', { etablissement_id: cadeau.etablissement_id, user_id: ctx.uid, cadeau_id: cadeau.id, cout: cadeau.cout, statut: 'demandee', note: null, traitee_par: null, traitee_le: null });
  },
  points_annuler_commande(ctx, a) {
    const c = ctx.db.points_commandes.find((x) => x.id === a.p_commande_id);
    if (c) ctx.maj('points_commandes', c, { statut: 'annulee' });
    return c ? { ...c } : null;
  },
  points_traiter_commande(ctx, a) {
    const c = ctx.db.points_commandes.find((x) => x.id === a.p_commande_id);
    if (c) ctx.maj('points_commandes', c, { statut: a.p_statut || 'remise', traitee_par: ctx.uid, traitee_le: maintenant(), note: a.p_note ?? c.note });
    return c ? { ...c } : null;
  },
  points_regler(ctx, a) {
    const reg = ctx.db.points_reglages.find((r) => r.etablissement_id === a.p_etab);
    if (reg) ctx.maj('points_reglages', reg, { actif: a.p_actif ?? reg.actif, roles_participants: a.p_roles ?? reg.roles_participants, exclus: a.p_exclus ?? reg.exclus, bareme: a.p_bareme ?? reg.bareme });
    return reg ? { ...reg } : null;
  },
  points_regler_plafonds(ctx, a) {
    const reg = ctx.db.points_reglages.find((r) => r.etablissement_id === a.p_etab);
    if (reg) ctx.maj('points_reglages', reg, { plafond_jour_total: a.p_jour, plafond_mois_total: a.p_mois });
    return reg ? { ...reg } : null;
  },
  points_ajuster(ctx, a) {
    const m = ctx.inserer('points_mouvements', { etablissement_id: a.p_etab, user_id: a.p_user_id, points: Math.abs(Number(a.p_points) || 0), action: 'ajustement', source_table: null, source_id: null, sens: Number(a.p_points) < 0 ? 'debit' : 'credit', libelle: a.p_motif || 'Ajustement', created_by: ctx.uid, evenement: null });
    return soldeDe(ctx, m.user_id, a.p_etab);
  },

  // Caisse.
  caisse_ouvrir_ticket(ctx, a) {
    const ouvert = a.p_table_id ? ctx.db.caisse_tickets.find((t) => t.etablissement_id === a.p_etablissement_id && t.table_id === a.p_table_id && t.statut === 'ouvert' && Boolean(t.test) === Boolean(a.p_test)) : null;
    if (ouvert) return { ticket_id: ouvert.id, reservation_id: ouvert.reservation_id, deja_ouvert: true };
    let reservationId = a.p_reservation_id || null;
    if (a.p_qui === 'reservation' && reservationId) {
      const r = ctx.db.reservations.find((x) => x.id === reservationId);
      if (r && r.statut !== 'arrive') ctx.maj('reservations', r, { statut: 'arrive' });
    }
    const heure = heureZurich().slice(0, 5);
    const t = ctx.inserer('caisse_tickets', {
      etablissement_id: a.p_etablissement_id, table_id: a.p_table_id || null, statut: 'ouvert', ouvert_par: ctx.uid, note: null, closed_at: null,
      reservation_id: reservationId, client_id: a.p_client_id || null, couverts: a.p_couverts || null, qui: a.p_qui || null, test: Boolean(a.p_test),
      numero: null, annee: null, service: heure < '16:00' ? 'midi' : 'soir', jour_exploitation: jourZurich(), a_emporter: false, total_ttc: null,
    });
    return { ticket_id: t.id, reservation_id: reservationId, deja_ouvert: false, ...(a.p_test ? { test: true } : {}) };
  },
  caisse_envoyer_bon(ctx, a) {
    const lignes = ctx.db.caisse_lignes.filter((l) => l.ticket_id === a.p_ticket_id && Number(l.suite) === Number(a.p_suite) && l.statut === 'en_attente');
    // Lot 01 : au premier envoi d'un ticket sans table, hors test et hors
    // commande par QR, le numéro de retrait du jour (caisse_bon_interne).
    const t = ctx.db.caisse_tickets.find((x) => x.id === a.p_ticket_id);
    if (lignes.length && t && !t.table_id && !t.test && t.retrait_numero == null
      && !String(t.note || '').startsWith('Commande QR de')) {
      ctx.maj('caisse_tickets', t, { retrait_numero: retraitSuivant(ctx, t.etablissement_id) });
    }
    return { envoyees: bonDemo(ctx, a.p_ticket_id, a.p_suite), suite: a.p_suite };
  },
  // Comme la base : réclamer une suite, c'est l'envoyer (caisse_bon_interne).
  caisse_reclamer_suite(ctx, a) {
    return { reclamees: bonDemo(ctx, a.p_ticket_id, a.p_suite), suite: a.p_suite };
  },
  // Rupture d'un produit (lot L2) : comme la vraie fonction, n'écrit que
  // rupture_le, au jour de Zurich, pour l'habillage et le serveur.
  // Lot 12 : devenue un cas particulier de caisse_poser_disponibilite (vrai :
  // rupture du jour ; faux : en vente, épuisé et compteur effacés).
  caisse_poser_rupture(ctx, a) {
    const r = RPC.caisse_poser_disponibilite(ctx, {
      p_etablissement_id: a.p_etablissement_id, p_plat_id: a.p_plat_id, p_etat: a.p_rupture ? 'rupture_jour' : 'en_vente',
    });
    return r.rupture_le;
  },
  // Lot 12 du panel : les quatre états d'un produit, comme la vraie fonction.
  caisse_poser_disponibilite(ctx, a) {
    if (!ctx.uid) throw new ErreurRpc('caisse: connexion requise', '42501');
    if (!['consultant', 'patron', 'resp_cuisine', 'serveur'].includes(profilDe(ctx)?.role)) {
      throw new ErreurRpc('caisse: rupture reservee', '42501');
    }
    if (!ctx.db.plats.some((p) => p.id === a.p_plat_id && p.etablissement_id === a.p_etablissement_id)) {
      throw new ErreurRpc('caisse: plat inconnu pour cet etablissement');
    }
    if (!ETATS_DISPONIBILITE.includes(a.p_etat)) throw new ErreurRpc('caisse: etat de disponibilite inconnu', '22023');
    const n = Number(a.p_portions);
    if (a.p_etat === 'portions' && (!Number.isInteger(n) || n < 1 || n > 999)) {
      throw new ErreurRpc('caisse: nombre de portions invalide', '22023');
    }
    const jour = jourZurich();
    const valeurs = {
      rupture_le: a.p_etat === 'rupture_jour' || a.p_etat === 'epuise' ? jour : null,
      epuise_durable: a.p_etat === 'epuise',
      portions_le: a.p_etat === 'portions' ? jour : null,
      portions_restantes: a.p_etat === 'portions' ? n : null,
      portions_posees_a: a.p_etat === 'portions' ? maintenant() : null,
    };
    const b = ctx.db.caisse_boutons.find((x) => x.plat_id === a.p_plat_id);
    if (b && b.etablissement_id !== a.p_etablissement_id) throw new ErreurRpc('caisse: plat inconnu pour cet etablissement');
    if (b) ctx.maj('caisse_boutons', b, { ...valeurs, updated_at: maintenant() });
    else ctx.inserer('caisse_boutons', { etablissement_id: a.p_etablissement_id, plat_id: a.p_plat_id, ...valeurs });
    // Même retour que la vraie fonction : l'instant de la pose n'en sort pas.
    return {
      etat: a.p_etat, rupture_le: valeurs.rupture_le, epuise_durable: valeurs.epuise_durable,
      portions_le: valeurs.portions_le, portions_restantes: valeurs.portions_restantes,
    };
  },
  // Formules à prix fixe (lot 09) : mêmes refus que la vraie fonction, et
  // la même répartition du prix (repartirFormule, D3). La démo ne rejoue pas
  // les déclencheurs : c'est l'écran qui y tient les règles de D9 (D18).
  caisse_poser_formule(ctx, a) {
    if (!ctx.uid) throw new ErreurRpc('caisse: connexion requise', '42501');
    const t = ctx.db.caisse_tickets.find((x) => x.id === a.p_ticket_id);
    if (!t) throw new ErreurRpc('caisse: ticket introuvable');
    if (!peutCaisseDemo(ctx)) throw new ErreurRpc('caisse: acces refuse', '42501');
    const deja = ctx.db.caisse_lignes.filter((l) => l.formule_groupe === a.p_groupe);
    if (deja.some((l) => l.ticket_id !== t.id)) throw new ErreurRpc('caisse: groupe de formule deja pris');
    if (deja.length) return { groupe: a.p_groupe, lignes: deja.length, deja: true };
    if (t.statut !== 'ouvert') throw new ErreurRpc("caisse: le ticket n'est pas ouvert");
    const f = (ctx.db.caisse_formules || []).find((x) => x.id === a.p_formule_id && x.etablissement_id === t.etablissement_id);
    if (!f || !f.actif || f.archivee) throw new ErreurRpc('caisse: formule indisponible');
    const choix = Array.isArray(a.p_choix) ? a.p_choix : [];
    if (choix.length !== f.etapes.length) throw new ErreurRpc('caisse: un produit par etape');
    const jour = jourZurich();
    const plats = f.etapes.map((e, i) => {
      if (typeof choix[i] !== 'string') throw new ErreurRpc('caisse: un produit par etape');
      if (!e.plat_ids.includes(choix[i])) throw new ErreurRpc("caisse: produit hors de l'etape");
      const p = ctx.db.plats.find((x) => x.id === choix[i] && x.etablissement_id === t.etablissement_id);
      if (!p || p.actif === false) throw new ErreurRpc('caisse: produit indisponible');
      const b = ctx.db.caisse_boutons.find((x) => x.plat_id === p.id && x.etablissement_id === t.etablissement_id);
      if (b && String(b.rupture_le || '').slice(0, 10) === jour) throw new ErreurRpc('caisse: produit en rupture');
      return { p, suite: e.suite };
    });
    // Lot 12 : le déclencheur du compteur voit aussi les lignes de formule.
    decompterPortions(ctx.db, plats.map(({ p }) => ({ plat_id: p.id, ticket_id: t.id, delta: 1 })), (b, v) => ctx.maj('caisse_boutons', b, v));
    const parts = repartirFormule(Math.round(Number(f.prix) * 100), plats.map(({ p }) => Math.round(Number(p.prix_vente || 0) * 100)));
    const base = Date.now();
    plats.forEach(({ p, suite }, i) => ctx.inserer('caisse_lignes', {
      ticket_id: t.id, plat_id: p.id, libelle: p.nom, quantite: 1, prix_unitaire: parts[i] / 100, suite,
      formule_id: f.id, formule_groupe: a.p_groupe, formule_nom: String(f.nom).slice(0, 40),
      created_at: new Date(base + i + 1).toISOString(),
    }));
    return { groupe: a.p_groupe, lignes: plats.length, total: Number(f.prix), deja: false };
  },
  caisse_retirer_formule(ctx, a) {
    if (!ctx.uid) throw new ErreurRpc('caisse: connexion requise', '42501');
    const t = ctx.db.caisse_tickets.find((x) => x.id === a.p_ticket_id);
    if (!t) throw new ErreurRpc('caisse: ticket introuvable');
    if (!peutCaisseDemo(ctx)) throw new ErreurRpc('caisse: acces refuse', '42501');
    if (t.statut !== 'ouvert') throw new ErreurRpc('caisse: ticket fige, lignes comprises');
    const groupe = ctx.db.caisse_lignes.filter((l) => l.formule_groupe === a.p_groupe);
    if (groupe.some((l) => l.ticket_id !== t.id)) throw new ErreurRpc('caisse: formule partagee entre deux tickets');
    if (groupe.some((l) => l.statut !== 'en_attente') && !estDirection(ctx)) {
      throw new ErreurRpc('caisse: ligne deja envoyee (retrait par la direction seulement)');
    }
    groupe.forEach((l) => ctx.supprimer('caisse_lignes', l));
    return groupe.length;
  },
  caisse_remise(ctx, a) {
    const t = ctx.db.caisse_tickets.find((x) => x.id === a.p_ticket_id);
    if (!t) throw new ErreurRpc('caisse: ticket introuvable');
    const cibles = ctx.db.caisse_lignes.filter((l) => l.ticket_id === t.id && (!a.p_ligne_id || l.id === a.p_ligne_id));
    for (const l of cibles) {
      const brut = Number(l.prix_unitaire) * Number(l.quantite);
      if (a.p_genre === 'offert') ctx.maj('caisse_lignes', l, { offert: true, remise_motif: a.p_motif, remise_par: ctx.uid, remise_at: maintenant() });
      else if (a.p_genre === 'pourcent') ctx.maj('caisse_lignes', l, { remise_montant: Math.round(brut * Number(a.p_valeur || 0)) / 100, remise_motif: a.p_motif, remise_par: ctx.uid, remise_at: maintenant() });
      else if (a.p_genre === 'retirer') ctx.maj('caisse_lignes', l, { remise_montant: 0, offert: false, remise_motif: null, remise_par: null, remise_at: null });
      else ctx.maj('caisse_lignes', l, { remise_montant: Math.min(brut, Number(a.p_valeur || 0) / (a.p_ligne_id ? 1 : cibles.length)), remise_motif: a.p_motif, remise_par: ctx.uid, remise_at: maintenant() });
    }
    return { ticket_id: t.id, total: Math.round(totalTicket(ctx, t.id) * 100) / 100 };
  },
  caisse_encaisser(ctx, a) {
    const t = ctx.db.caisse_tickets.find((x) => x.id === a.p_ticket_id);
    if (!t || t.statut !== 'ouvert') throw new ErreurRpc('caisse: ticket deja encaisse ou introuvable');
    const total = Math.round(totalTicket(ctx, t.id) * 100) / 100;
    const especes = (a.p_paiements || []).some((p) => p.moyen === 'especes');
    const totalArrondi = especes ? arrondi5(total) : total;
    let paye = 0;
    let rendu = 0;
    let pourboire = 0;
    for (const p of a.p_paiements || []) {
      const montant = Number(p.montant) || 0;
      paye += montant;
      pourboire += Number(p.pourboire) || 0;
      if (p.moyen === 'especes' && p.recu != null) rendu += Math.max(0, Number(p.recu) - montant);
      ctx.inserer('caisse_paiements', { ticket_id: t.id, moyen: p.moyen, montant, encaisse_par: ctx.uid, libelle: p.libelle || null, pourboire: Number(p.pourboire) || 0, rendu: 0, arrondi: 0, tpe_transaction_id: null, bon_cadeau_id: bonDuPaiement(ctx, t, p, montant) });
    }
    if (Math.abs(paye - totalArrondi) > 0.051) throw new ErreurRpc('caisse: les paiements ne font pas le total du ticket');
    const compteur = ctx.db.caisse_tickets.reduce((m, x) => Math.max(m, Number(x.numero) || 0), 1000) + 1;
    ctx.maj('caisse_tickets', t, { statut: 'encaisse', closed_at: maintenant(), total_ttc: total, numero: t.test ? null : compteur, annee: Number(jourZurich().slice(0, 4)), a_emporter: a.p_a_emporter ?? t.a_emporter });
    clotureDemo(ctx, t);
    ctx.db.caisse_lignes.filter((l) => l.ticket_id === t.id && l.statut === 'en_attente').forEach((l) => ctx.maj('caisse_lignes', l, { statut: 'envoye', envoye_at: maintenant() }));
    return { ticket_id: t.id, test: Boolean(t.test), numero: t.numero, annee: t.annee, jour_exploitation: t.jour_exploitation, total, rendu: Math.round(rendu * 100) / 100, arrondi: Math.round((totalArrondi - total) * 100) / 100, pourboire };
  },
  // Lot 07 du panel : rejeu d'une vente en espèces gardée sans réseau. Mêmes
  // statuts que la base (rejoue, deja_encaisse, refuse), idempotent par
  // p_client_uuid ; le journal vit dans caisse_encaissements_hors_ligne.
  caisse_encaisser_hors_ligne(ctx, a) {
    if (!ctx.uid || !a.p_client_uuid || !a.p_geste_at || !peutCaisseDemo(ctx)) throw new ErreurRpc('caisse: acces refuse', '42501');
    const journal = ctx.db.caisse_encaissements_hors_ligne || (ctx.db.caisse_encaissements_hors_ligne = []);
    const deja = journal.find((j) => j.client_uuid === a.p_client_uuid);
    if (deja) {
      if (deja.par !== ctx.uid || deja.etablissement_id !== a.p_etablissement_id) throw new ErreurRpc('caisse: acces refuse', '42501');
      return { ...deja.reponse, doublon: true };
    }
    const paiements = Array.isArray(a.p_paiements) ? a.p_paiements : [];
    if (paiements.length < 1 || paiements.length > 8 || paiements.some((p) => p?.moyen !== 'especes' || 'tpe' in p || 'bon_cadeau' in p)) {
      throw new ErreurRpc('caisse: hors ligne, especes seulement');
    }
    const t = ctx.db.caisse_tickets.find((x) => x.id === a.p_ticket_id && x.etablissement_id === a.p_etablissement_id);
    const noter = (statut, reponse, motif = null) => {
      journal.push({
        client_uuid: a.p_client_uuid, etablissement_id: a.p_etablissement_id, ticket_id: t ? t.id : null, statut, motif,
        montant: Math.round(paiements.reduce((s, p) => s + (Number(p.montant) || 0), 0) * 100) / 100,
        geste_at: a.p_geste_at < maintenant() ? a.p_geste_at : maintenant(), rejoue_at: maintenant(),
        par: ctx.uid, poste: a.p_poste ? String(a.p_poste).slice(0, 60) : null, reponse,
      });
      return reponse;
    };
    const refus = (motif) => noter('refuse', { statut: 'refuse', motif, ticket_id: t ? t.id : null }, motif);
    if (!t) return refus('caisse: ticket introuvable');
    if (t.test) return refus('caisse: hors ligne, pas de ticket de test');
    if (t.statut === 'encaisse') return noter('deja_encaisse', { statut: 'deja_encaisse', ticket_id: t.id, numero: t.numero, annee: t.annee });
    // Le sous-bloc de la base défait tout ce que caisse_encaisser a commencé :
    // ici, les paiements posés avant le refus sont retirés.
    const avant = ctx.db.caisse_paiements.length;
    try {
      const rep = RPC.caisse_encaisser(ctx, { p_ticket_id: t.id, p_paiements: paiements, p_a_emporter: a.p_a_emporter });
      return noter('rejoue', { ...rep, statut: 'rejoue', geste_at: a.p_geste_at });
    } catch (e) {
      if (!(e instanceof ErreurRpc) || !String(e.message).startsWith('caisse:')) throw e;
      ctx.db.caisse_paiements.length = avant;
      return refus(e.message);
    }
  },
  caisse_annuler_ticket(ctx, a) {
    const t = ctx.db.caisse_tickets.find((x) => x.id === a.p_ticket_id);
    if (!t) throw new ErreurRpc('caisse: ticket introuvable');
    ctx.maj('caisse_tickets', t, { statut: 'annule', annule_motif: a.p_motif, annule_par: ctx.uid, annule_at: maintenant(), annule_jour: jourZurich() });
    clotureDemo(ctx, t);
    return { ticket_id: t.id, statut: 'annule' };
  },
  caisse_journee(ctx, a) {
    const jour = jourZurich();
    const tickets = ctx.db.caisse_tickets.filter((t) => t.etablissement_id === a.p_etablissement_id && !t.test);
    const clotures = new Set(ctx.db.caisse_clotures.filter((c) => c.etablissement_id === a.p_etablissement_id).map((c) => c.jour_exploitation));
    const aCloturer = {};
    tickets.filter((t) => t.statut === 'encaisse' && t.jour_exploitation < jour && !clotures.has(t.jour_exploitation))
      .forEach((t) => { aCloturer[t.jour_exploitation] = (aCloturer[t.jour_exploitation] || 0) + 1; });
    return {
      jour,
      cloture: clotures.has(jour),
      tickets_du_jour: tickets.filter((t) => t.jour_exploitation === jour && t.statut === 'encaisse').length,
      a_cloturer: Object.entries(aCloturer).map(([j, n]) => ({ jour: j, tickets: n })),
      ouverts: tickets.filter((t) => t.statut === 'ouvert').length,
    };
  },
  caisse_cloturer_jour(ctx, a) {
    const jour = a.p_jour || jourZurich();
    const tickets = ctx.db.caisse_tickets.filter((t) => t.etablissement_id === a.p_etablissement_id && t.jour_exploitation === jour && t.statut === 'encaisse' && !t.test);
    const total = Math.round(tickets.reduce((s, t) => s + Number(t.total_ttc || 0), 0) * 100) / 100;
    const profil = profilDe(ctx);
    return ctx.inserer('caisse_clotures', {
      etablissement_id: a.p_etablissement_id, jour_exploitation: jour, numero: ctx.db.caisse_clotures.length + 1,
      totaux: { total_ttc: total, tickets: tickets.length }, fond_caisse: a.p_fond_caisse || 0, especes_comptees: a.p_especes_comptees ?? null,
      ecart: 0, motif: a.p_motif || null, cloture_par: ctx.uid, cloture_par_nom: profil ? `${profil.prenom} ${profil.nom}` : null,
      cloture_at: maintenant(), empreinte: null, empreinte_precedente: null, complement_de: null,
    });
  },
  caisse_verifier_chaine() { return { ok: true, rompue: false, verifie: 0 }; },
  sejour_porter_ticket(ctx, a) {
    compteNote(ctx);
    if (!a.p_ticket_id || !a.p_sejour_id) throw new ErreurRpc('note: ticket ou séjour manquant', '22023');
    const t = ctx.db.caisse_tickets.find((x) => x.id === a.p_ticket_id);
    if (!t) throw new ErreurRpc('note: ticket introuvable', 'P0002');
    const hotel = peutHotelDemo(ctx);
    if (!peutCaisseDemo(ctx) && !hotel) throw new ErreurRpc('note: accès refusé', '42501');
    const deja = ligneOrigine(ctx, 'caisse_ticket', t.id);
    if (deja) {
      if (deja.sejour_id === a.p_sejour_id) return { ligne_id: deja.id, sejour_id: deja.sejour_id, montant: deja.montant, deja: true };
      throw new ErreurRpc('note: ticket déjà porté sur une autre note', '23505');
    }
    if (t.test) throw new ErreurRpc('note: ticket de test', '22023');
    if (t.statut !== 'encaisse' || t.numero == null) throw new ErreurRpc('note: ticket non encaissé', '22023');
    if (!t.closed_at || new Date(t.closed_at).getTime() < Date.now() - 14 * 86400000) throw new ErreurRpc('note: ticket trop ancien', '22023');
    const s = ctx.db.sejours.find((x) => x.id === a.p_sejour_id);
    if (!s || s.etablissement_id !== t.etablissement_id) throw new ErreurRpc('note: séjour introuvable', 'P0002');
    const limiteDepart = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Zurich' }).format(new Date(Date.now() - 14 * 86400000));
    if (!(s.statut === 'en_maison' || (s.statut === 'parti' && hotel && String(s.depart) >= limiteDepart))) throw new ErreurRpc('note: séjour pas en maison', '22023');
    const montant = montantChambre(ctx, t.id);
    if (!(montant > 0)) throw new ErreurRpc('note: aucun paiement sur la chambre', '22023');
    const l = ctx.inserer('sejour_lignes', {
      etablissement_id: t.etablissement_id, sejour_id: s.id, jour: t.jour_exploitation || jourZurich(), type: 'extra',
      libelle: `Restaurant, ticket n° ${numeroNote(t)}`, quantite: 1, prix_unitaire: montant, tva_taux: null,
      origine: 'caisse_ticket', origine_id: t.id, note: null,
    });
    return { ligne_id: l.id, sejour_id: s.id, montant, deja: false };
  },
  sejour_tickets_a_porter(ctx, a) {
    compteNote(ctx);
    if (!a.p_etablissement_id || !peutHotelDemo(ctx)) throw new ErreurRpc('note: accès refusé', '42501');
    const limite = Date.now() - 14 * 86400000;
    const tables = new Map((ctx.db.salle_tables || []).map((x) => [x.id, x.nom]));
    return ctx.db.caisse_tickets
      .filter((t) => t.etablissement_id === a.p_etablissement_id && t.statut === 'encaisse' && !t.test && t.numero != null
        && t.closed_at && new Date(t.closed_at).getTime() >= limite && !ligneOrigine(ctx, 'caisse_ticket', t.id))
      .map((t) => {
        const ps = ctx.db.caisse_paiements.filter((p) => p.ticket_id === t.id && estChambre(p));
        return { t, ps, montant: montantChambre(ctx, t.id) };
      })
      .filter((x) => x.montant > 0)
      .sort((x, y) => String(y.t.closed_at).localeCompare(String(x.t.closed_at)))
      .slice(0, 200)
      .map(({ t, ps, montant }) => ({
        ticket_id: t.id, numero: t.numero, annee: t.annee, jour: t.jour_exploitation, closed_at: t.closed_at, montant,
        libelle: ps.map((p) => p.libelle).sort()[0] || null, table_nom: tables.get(t.table_id) || null,
        encaisse_par: ps.map((p) => p.encaisse_par).sort()[0] || null,
      }));
  },
  sejour_reports_verifier(ctx, a) {
    compteNote(ctx);
    const s = ctx.db.sejours.find((x) => x.id === a.p_sejour_id);
    if (!s) throw new ErreurRpc('note: séjour introuvable', 'P0002');
    if (!peutHotelDemo(ctx)) throw new ErreurRpc('note: accès refusé', '42501');
    let n = 0;
    ctx.db.sejour_lignes.filter((l) => l.sejour_id === s.id && l.origine === 'caisse_ticket').forEach((l) => {
      const t = ctx.db.caisse_tickets.find((x) => x.id === l.origine_id);
      if (!t || t.statut !== 'annule' || ligneOrigine(ctx, 'caisse_annulation', t.id)) return;
      ctx.inserer('sejour_lignes', {
        etablissement_id: s.etablissement_id, sejour_id: s.id, jour: t.annule_jour || jourZurich(), type: 'remise',
        libelle: `Annulation du ticket n° ${numeroNote(t)}`, quantite: 1, prix_unitaire: -Number(l.prix_unitaire), tva_taux: null,
        origine: 'caisse_annulation', origine_id: t.id, note: null,
      });
      n += 1;
    });
    return n;
  },
  caisse_test_etat(ctx, a) {
    const formation = a.p_cle === 'formation' && ctx.db.caisse_formation.some((f) => f.etablissement_id === a.p_etablissement_id);
    return { actif: formation };
  },
  caisse_test_entrer() { throw new ErreurRpc('Le mode test de la caisse n\'est pas ouvert dans la démo.'); },
  caisse_test_sortir() { return { actif: false }; },
  caisse_vider_tests() { return { supprimes: 0 }; },
  caisse_formation_regler() { throw new ErreurRpc('La formation de la caisse ne s\'ouvre pas dans la démo.'); },
  caisse_corriger_reservation(ctx, a) {
    const r = ctx.db.reservations.find((x) => x.id === a.p_reservation_id);
    // Libérer la table (20261126_caisse_liberer_table.sql) : depuis arrive,
    // sans ticket, quand plus aucun ticket ouvert ne porte la réservation.
    if (r && a.p_statut === 'parti') {
      if (a.p_ticket_id) throw new ErreurRpc('caisse: une table se libere sans ticket ouvert');
      if (r.statut === 'parti') return { modifie: false, reservation_id: r.id, statut: r.statut };
      if (r.statut !== 'arrive') throw new ErreurRpc('caisse: le statut de cette reservation ne se change pas ici');
      if (ctx.db.caisse_tickets.some((t) => t.reservation_id === r.id && t.statut === 'ouvert')) {
        throw new ErreurRpc('caisse: un ticket ouvert porte encore cette reservation');
      }
    }
    // Un ticket nommé s'attache à cette réservation : elle devient arrivée, le
    // ticket prend son client et ses couverts.
    const ticket = a.p_ticket_id ? ctx.db.caisse_tickets.find((t) => t.id === a.p_ticket_id) : null;
    const rattache = Boolean(r && ticket && ticket.reservation_id !== r.id);
    if (rattache && !['confirme', 'arrive'].includes(r.statut)) throw new ErreurRpc("caisse: cette reservation n'est pas attendue");
    const statut = a.p_statut || (rattache ? 'arrive' : null);
    if (r) ctx.maj('reservations', r, { ...(a.p_nom ? { nom: a.p_nom } : {}), ...(a.p_couverts ? { nb_couverts: a.p_couverts } : {}), ...(statut ? { statut } : {}) });
    if (rattache) {
      ctx.maj('caisse_tickets', ticket, {
        reservation_id: r.id, client_id: r.client_id || null, couverts: Math.min(Number(r.nb_couverts) || 0, 99) || null,
        qui: r.origine !== 'passage' ? 'reservation' : (r.client_id ? 'compte' : 'passage'),
      });
    } else if (ticket && a.p_couverts) ctx.maj('caisse_tickets', ticket, { couverts: a.p_couverts });
    return r ? { ...r } : null;
  },
  // Même forme que la fonction de la base (20261110_caisse_v8.sql, reprise
  // par 20261123_carte_boissons_droits.sql), alignée au lot 11 du panel :
  // refus hors gestionnaires, niveau par le rôle (direction : tout ; cuisine :
  // ni paiements, ni personnes, ni auteurs), jour d'exploitation sous la clé
  // jour (tickets et clôtures), tickets annulés dans la période, jour_courant,
  // premier_jour et noms des personnes. Options réduites à l'élément format
  // (lot C).
  caisse_rapport_donnees(ctx, a) {
    if (!gere(ctx)) throw new ErreurRpc('caisse: acces refuse', '42501');
    const etab = a.p_etablissement_id;
    const direction = estDirection(ctx);
    const dans = (j) => j && j >= a.p_debut && j <= a.p_fin;
    const pieces = ctx.db.caisse_tickets.filter((t) => t.etablissement_id === etab && !t.test && t.numero != null
      && (dans(t.jour_exploitation) || dans(t.annule_jour)));
    const ids = new Set(pieces.map((t) => t.id));
    const lignes = ctx.db.caisse_lignes.filter((l) => ids.has(l.ticket_id));
    const paiements = direction ? ctx.db.caisse_paiements.filter((p) => ids.has(p.ticket_id)) : [];
    const abandons = direction
      ? ctx.db.caisse_tickets.filter((t) => t.etablissement_id === etab && !t.test && t.numero == null && t.statut === 'annule' && dans(t.jour_exploitation))
      : [];
    const acteurs = new Set([
      ...pieces.flatMap((t) => [t.ouvert_par, t.annule_par]), ...lignes.map((l) => l.remise_par),
      ...paiements.map((p) => p.encaisse_par), ...abandons.map((t) => t.ouvert_par),
    ].filter(Boolean));
    const nomDe = (p) => [p.prenom, p.nom].filter((x) => String(x || '').trim()).join(' ').trim() || 'Sans nom';
    // Jour d'exploitation courant : la veille avant la fin de journée réglée.
    const fin = String(ctx.db.caisse_reglages.find((r) => r.etablissement_id === etab)?.config?.fin_journee || '04:00');
    let jourCourant = jourZurich();
    if (heureZurich().slice(0, 5) < fin) {
      const d = new Date(`${jourCourant}T12:00:00Z`);
      d.setUTCDate(d.getUTCDate() - 1);
      jourCourant = d.toISOString().slice(0, 10);
    }
    const premiers = ctx.db.caisse_tickets.filter((t) => t.etablissement_id === etab && !t.test && t.numero != null).map((t) => t.jour_exploitation).filter(Boolean).sort();
    return {
      niveau: direction ? 'direction' : 'cuisine',
      etablissement_id: etab,
      debut: a.p_debut,
      fin: a.p_fin,
      jour_courant: jourCourant,
      premier_jour: premiers[0] || null,
      tickets: pieces.map((t) => ({
        ...t,
        jour: t.jour_exploitation,
        annule_motif: direction ? t.annule_motif : null,
        annule_par: direction ? t.annule_par : null,
        ouvert_par: direction ? t.ouvert_par : null,
        sur_table: t.table_id != null,
        origine: t.reservation_id ? 'reservation' : (t.table_id ? 'passage' : 'direct'),
        compte_client: t.client_id != null,
      })),
      lignes: lignes.map((l) => ({
        ...l,
        remise_motif: direction ? l.remise_motif : null,
        remise_par: direction ? l.remise_par : null,
        options: (Array.isArray(l.options) ? l.options : []).filter((o) => o?.type === 'format'),
      })),
      paiements,
      clotures: ctx.db.caisse_clotures.filter((c) => c.etablissement_id === etab && dans(c.jour_exploitation))
        .map((c) => (direction ? { ...c, jour: c.jour_exploitation } : {
          id: c.id, jour: c.jour_exploitation, numero: c.numero, complement_de: c.complement_de, cloture_at: c.cloture_at,
        })),
      ventes_jour: [],
      personnes: direction
        ? Object.fromEntries(ctx.db.profiles.filter((p) => acteurs.has(p.id)).map((p) => [p.id, nomDe(p)]))
        : {},
      abandons: abandons.map((t) => ({ id: t.id, jour: t.jour_exploitation, closed_at: t.closed_at, ouvert_par: t.ouvert_par, montant: totalTicket(ctx, t.id) })),
      corrections: [],
      tests: [],
      bons: [],
      tpe: [],
    };
  },
  // Réservation de table en ligne (lot L9) : plan des salles ouvertes au
  // choix, même calcul et même forme que la fonction de la base.
  table_en_ligne_plan(ctx, a) {
    const params = (ctx.db.reservation_en_ligne_parametres || [])
      .find((p) => p.slug === String(a.p_adresse || '').trim().toLowerCase() && p.en_ligne_actif);
    if (!params || !a.p_jour || !a.p_heure || a.p_personnes == null) return { ouvert: false, raison: params ? 'parametres' : 'ferme' };
    const [h, m] = heureZurich().split(':').map(Number);
    return planEnLigne({
      params, salles: ctx.db.salles, tables: ctx.db.salle_tables, elements: ctx.db.salle_elements || [],
      reservations: ctx.db.reservations, liens: ctx.db.reservation_tables || [], ajustements: ctx.db.salle_tables_service || [],
      jour: a.p_jour, heure: String(a.p_heure).slice(0, 5), personnes: a.p_personnes, service: a.p_service || null,
      aujourdhui: jourZurich(), maintenant: h * 60 + m,
    });
  },
  // Questions à choix de la maison (lot 18) : celles d'une adresse ouverte,
  // nettoyées comme le fait la fonction de la base.
  table_en_ligne_questions(ctx, a) {
    const params = (ctx.db.reservation_en_ligne_parametres || [])
      .find((p) => p.slug === String(a.p_adresse || '').trim().toLowerCase() && p.en_ligne_actif);
    return params ? nettoyerQuestions(params.questions_en_ligne) : [];
  },
  caisse_tpe_rapport() { return { transactions: [], bouclements: [] }; },
  caisse_tpe_bouclement_poser() { throw new ErreurRpc('Aucun terminal de paiement n\'est relié dans la démo.'); },
  caisse_bon_cadeau_emettre(ctx, a) {
    const bon = ctx.inserer('caisse_bons_cadeaux', {
      etablissement_id: a.p_etablissement_id, code: codeBonDemo(ctx), montant_initial: a.p_montant, solde: a.p_montant, nom: a.p_nom || null, telephone: a.p_telephone || null,
      message: a.p_message || null, valable_jusqu_au: a.p_valable_jusqu_au || null, statut: 'actif', emis_par: ctx.uid, emis_at: maintenant(),
    });
    // La vente s'inscrit au registre, au jour d'exploitation, comme en base.
    ctx.inserer('caisse_bons_cadeaux_mouvements', {
      bon_id: bon.id, etablissement_id: bon.etablissement_id, genre: 'emission', montant: Number(a.p_montant), moyen: a.p_moyen || 'especes', libelle: a.p_libelle || null,
      externe: false, ref_externe: null, origine_id: null, jour_exploitation: jourZurich(), ticket_id: null, detail: null, par: ctx.uid,
    });
    return { ...bon, bon_id: bon.id };
  },
  caisse_bon_cadeau_annuler(ctx, a) {
    const b = ctx.db.caisse_bons_cadeaux.find((x) => x.id === a.p_bon_id);
    if (b) ctx.maj('caisse_bons_cadeaux', b, { statut: 'annule', solde: 0, annule_par: ctx.uid, annule_at: maintenant(), annule_motif: a.p_motif || null });
    // Bon vendu hors caisse (20261206) : le rendu s'inscrit hors caisse, sans jour.
    const vente = b && ctx.db.caisse_bons_cadeaux_mouvements.find((m) => m.bon_id === b.id && m.genre === 'emission');
    if (vente?.externe) {
      ctx.inserer('caisse_bons_cadeaux_mouvements', {
        bon_id: b.id, etablissement_id: b.etablissement_id, genre: 'annulation', montant: b.montant_initial, moyen: 'autre',
        libelle: 'Caisse de la maison', detail: a.p_motif || null, externe: true, ref_externe: null, origine_id: null, jour_exploitation: null, par: ctx.uid,
      });
    } else if (vente) {
      ctx.inserer('caisse_bons_cadeaux_mouvements', {
        bon_id: b.id, etablissement_id: b.etablissement_id, genre: 'annulation', montant: b.montant_initial, moyen: a.p_moyen || vente.moyen,
        libelle: a.p_moyen ? (a.p_libelle || null) : vente.libelle, detail: a.p_motif || null, externe: false, ref_externe: null, origine_id: null,
        jour_exploitation: jourZurich(), ticket_id: null, par: ctx.uid,
      });
    }
    return b ? { ...b } : null;
  },
  caisse_bon_cadeau_prolonger(ctx, a) {
    const b = ctx.db.caisse_bons_cadeaux.find((x) => x.id === a.p_bon_id);
    if (b) {
      const ecrit = (j) => (j ? String(j).slice(0, 10).split('-').reverse().join('.') : 'sans limite');
      const detail = `${ecrit(b.valable_jusqu_au)} > ${ecrit(a.p_valable_jusqu_au)}`;
      ctx.maj('caisse_bons_cadeaux', b, { valable_jusqu_au: a.p_valable_jusqu_au });
      ctx.inserer('caisse_bons_cadeaux_mouvements', {
        bon_id: b.id, etablissement_id: b.etablissement_id, genre: 'prolongation', montant: 0, moyen: null, libelle: null, externe: false, ref_externe: null,
        origine_id: null, jour_exploitation: jourZurich(), ticket_id: null, detail, par: ctx.uid,
      });
    }
    return b ? { ...b } : null;
  },
  // Bons cadeaux hors caisse (migration 20261206_bons_cadeaux_hors_caisse) :
  // mêmes refus que la base ; les lignes du registre portent externe, la
  // référence du ticket de la maison et aucun jour d'exploitation.
  bon_cadeau_vendre_hors_caisse(ctx, a) {
    gardeBonsHorsCaisse(ctx, a.p_etablissement_id);
    const c = Math.round(Number(a.p_montant || 0) * 100);
    if (!(c > 0 && c <= 500000 && c % 5 === 0)) throw new ErreurRpc('caisse: bon cadeau, montant invalide');
    const nom = String(a.p_nom || '').replace(/\s+/g, ' ').trim();
    if (!nom || nom.length > 80) throw new ErreurRpc('caisse: bon cadeau, nom invalide');
    const tel = String(a.p_telephone || '').replace(/\s+/g, ' ').trim();
    if (!/^\+?[0-9][0-9 ]{5,22}$/.test(tel) || tel.replace(/[^0-9]/g, '').length < 6) throw new ErreurRpc('caisse: bon cadeau, telephone invalide');
    const ref = refTicketDemo(a.p_ref_externe);
    const message = String(a.p_message || '').trim() || null;
    if (message && message.length > 160) throw new ErreurRpc('caisse: bon cadeau, message trop long');
    if (a.p_valable_jusqu_au && a.p_valable_jusqu_au < jourZurich()) throw new ErreurRpc('caisse: bon cadeau, validite invalide');
    const bon = ctx.inserer('caisse_bons_cadeaux', {
      etablissement_id: a.p_etablissement_id, code: codeBonDemo(ctx), montant_initial: c / 100, solde: c / 100, nom, telephone: tel,
      message, valable_jusqu_au: a.p_valable_jusqu_au || null, statut: 'actif', emis_par: ctx.uid, emis_at: maintenant(),
      annule_par: null, annule_at: null, annule_motif: null,
    });
    const mvt = ctx.inserer('caisse_bons_cadeaux_mouvements', {
      bon_id: bon.id, etablissement_id: bon.etablissement_id, genre: 'emission', montant: c / 100, moyen: 'autre', libelle: 'Caisse de la maison',
      externe: true, ref_externe: ref, origine_id: null, jour_exploitation: null, ticket_id: null, detail: null, par: ctx.uid,
    });
    return { ...bon, mouvement_id: mvt.id, externe: true };
  },
  bon_cadeau_utiliser_hors_caisse(ctx, a) {
    const b = ctx.db.caisse_bons_cadeaux.find((x) => x.id === a.p_bon_id);
    gardeBonsHorsCaisse(ctx, b?.etablissement_id);
    const ref = refTicketDemo(a.p_ref_externe);
    if (!ref) throw new ErreurRpc('bons: reference du ticket obligatoire');
    if (b.statut === 'annule') throw new ErreurRpc('caisse: bon cadeau annule');
    if (b.statut === 'epuise' || Number(b.solde) <= 0) throw new ErreurRpc('caisse: bon cadeau epuise');
    if (b.valable_jusqu_au && b.valable_jusqu_au < jourZurich()) throw new ErreurRpc('caisse: bon cadeau echu');
    const c = Math.round(Number(a.p_montant || 0) * 100);
    const solde = Math.round(Number(b.solde) * 100);
    if (c <= 0 || c > solde) throw new ErreurRpc('caisse: bon cadeau, solde insuffisant');
    ctx.maj('caisse_bons_cadeaux', b, { solde: (solde - c) / 100, statut: solde - c === 0 ? 'epuise' : b.statut });
    const mvt = ctx.inserer('caisse_bons_cadeaux_mouvements', {
      bon_id: b.id, etablissement_id: b.etablissement_id, genre: 'utilisation', montant: c / 100, moyen: null, libelle: null,
      externe: true, ref_externe: ref, origine_id: null, jour_exploitation: null, ticket_id: null, detail: null, par: ctx.uid,
    });
    return { ...b, mouvement_id: mvt.id, montant: c / 100 };
  },
  bon_cadeau_annuler_utilisation(ctx, a) {
    const u = ctx.db.caisse_bons_cadeaux_mouvements.find((m) => m.id === a.p_mouvement_id);
    if (!u || !accesEtab(ctx, u.etablissement_id) || !['consultant', 'patron'].includes(profilDe(ctx)?.role)) {
      throw new ErreurRpc('caisse: acces refuse', '42501');
    }
    if (u.genre !== 'utilisation' || !u.externe || u.ticket_id) throw new ErreurRpc("bons: seule une utilisation hors caisse s'annule ici");
    const motif = String(a.p_motif || '').trim();
    if (motif.length < 3 || motif.length > 300) throw new ErreurRpc('caisse: motif invalide (3 a 300 caracteres)');
    const b = ctx.db.caisse_bons_cadeaux.find((x) => x.id === u.bon_id);
    if (!b) throw new ErreurRpc('caisse: bon cadeau introuvable');
    if (b.statut === 'annule') throw new ErreurRpc('caisse: bon cadeau annule');
    if (ctx.db.caisse_bons_cadeaux_mouvements.some((m) => m.origine_id === u.id)) throw new ErreurRpc('bons: utilisation deja annulee');
    ctx.maj('caisse_bons_cadeaux', b, { solde: (Math.round(Number(b.solde) * 100) + Math.round(Number(u.montant) * 100)) / 100, statut: b.statut === 'epuise' ? 'actif' : b.statut });
    const mvt = ctx.inserer('caisse_bons_cadeaux_mouvements', {
      bon_id: b.id, etablissement_id: b.etablissement_id, genre: 'recredit', montant: u.montant, moyen: null, libelle: null,
      externe: true, ref_externe: u.ref_externe, origine_id: u.id, jour_exploitation: null, ticket_id: null, detail: motif, par: ctx.uid,
    });
    return { ...b, mouvement_id: mvt.id, montant: u.montant };
  },

  // Carte par QR, lot 2 (migration 20261202_carte_qr_tables) : même règle que
  // salle_table_changer_qr, qui écrit sous la policy salle_tables_update
  // (user_peut_gerer('previsions', ...)) : rôles par défaut de Réservations.
  salle_table_changer_qr(ctx, a) {
    const t = (ctx.db.salle_tables || []).find((x) => x.id === a.p_table_id);
    if (!t || !accesEtab(ctx, t.etablissement_id) || !ROLES_PLAN_SALLE.includes(profilDe(ctx)?.role)) {
      throw new ErreurRpc('table introuvable ou modification refusee', '42501');
    }
    const jeton = jetonTableDemo();
    ctx.maj('salle_tables', t, { jeton_qr: jeton, updated_at: maintenant() });
    return jeton;
  },

  // Commande par QR (lot L3) : mêmes réponses que commande_qr_accepter et
  // commande_qr_refuser. Le bon de cuisine n'est pas simulé : les lignes
  // passent « envoyées », comme caisse_envoyer_bon de la démo. Une ligne qui
  // nomme un format (Carte des boissons, lot A) est posée au prix du format
  // à cet instant, avec son option ; un format disparu refuse la commande.
  commande_qr_accepter(ctx, a) {
    const c = (ctx.db.caisse_commandes_qr || []).find((x) => x.id === a.p_commande_id);
    if (!c) throw new ErreurRpc('commande_qr: commande introuvable');
    if (c.statut !== 'a_valider') return { deja: c.statut, ticket_id: c.ticket_id };
    if (Date.now() - new Date(c.created_at).getTime() > 3 * 3600000) {
      ctx.maj('caisse_commandes_qr', c, { statut: 'refusee', motif_refus: 'Commande expirée', traitee_par: ctx.uid, traitee_at: maintenant() });
      return { deja: 'refusee', expiree: true };
    }
    const plats = new Map(ctx.db.plats.map((p) => [p.id, p]));
    const formats = new Map((ctx.db.plat_formats || []).map((f) => [f.id, f]));
    const aPoser = (c.lignes || []).flatMap((l) => {
      const p = plats.get(l.plat_id);
      if (!p) return [];
      if (!l.format_id) return [{ plat_id: p.id, libelle: p.nom, quantite: l.quantite, prix_unitaire: p.prix_vente, options: [] }];
      const f = formats.get(l.format_id);
      if (!f || f.plat_id !== p.id) throw new ErreurRpc('commande_qr: un produit a disparu, commande a refuser');
      return [{ plat_id: p.id, libelle: `${p.nom}, ${f.libelle}`, quantite: l.quantite, prix_unitaire: f.prix,
        options: [{ type: 'format', id: f.id, valeur: f.libelle }] }];
    });
    // Lot 12 (D14) : un compteur du jour insuffisant refuse l'acceptation
    // avant toute écriture ; la commande reste « à valider ». Le ticket n'est
    // pas encore ouvert : le contrôle porte sur un ticket réel (jamais de test).
    const reel = { id: '__commande_qr__', test: false };
    decompterPortions({ ...ctx.db, caisse_tickets: [reel] }, aPoser.map((l) => ({ plat_id: l.plat_id, ticket_id: reel.id, delta: portionsDeLigne(l.quantite) })), () => {});
    let ticketId;
    if (!c.au_bar) {
      ticketId = RPC.caisse_ouvrir_ticket(ctx, { p_etablissement_id: c.etablissement_id, p_table_id: c.table_id, p_qui: 'passage', p_couverts: 1 }).ticket_id;
    } else {
      const heure = heureZurich().slice(0, 5);
      ticketId = ctx.inserer('caisse_tickets', {
        etablissement_id: c.etablissement_id, table_id: null, statut: 'ouvert', ouvert_par: ctx.uid, note: `Commande QR de ${c.prenom}`, closed_at: null,
        reservation_id: null, client_id: null, couverts: null, qui: null, test: false, numero: null, annee: null,
        service: heure < '16:00' ? 'midi' : 'soir', jour_exploitation: jourZurich(), a_emporter: false, total_ttc: null,
      }).id;
    }
    decompterPortions(ctx.db, aPoser.map((l) => ({ plat_id: l.plat_id, ticket_id: ticketId, delta: portionsDeLigne(l.quantite) })), (b, v) => ctx.maj('caisse_boutons', b, v));
    aPoser.forEach((l) => {
      ctx.inserer('caisse_lignes', {
        ticket_id: ticketId, ...l, suite: 1, statut: 'envoye', envoye_at: maintenant(), envoye_par: ctx.uid,
      });
    });
    ctx.maj('caisse_commandes_qr', c, { statut: 'acceptee', ticket_id: ticketId, traitee_par: ctx.uid, traitee_at: maintenant() });
    return { ticket_id: ticketId, lignes: (c.lignes || []).length, bon_id: null };
  },
  commande_qr_refuser(ctx, a) {
    const c = (ctx.db.caisse_commandes_qr || []).find((x) => x.id === a.p_commande_id);
    if (!c) throw new ErreurRpc('commande_qr: commande introuvable');
    if (c.statut !== 'a_valider') return { deja: c.statut };
    const motif = String(a.p_motif || '').trim();
    if (motif.length < 3 || motif.length > 200) throw new ErreurRpc('commande_qr: motif de 3 a 200 signes');
    ctx.maj('caisse_commandes_qr', c, { statut: 'refusee', motif_refus: motif, traitee_par: ctx.uid, traitee_at: maintenant() });
    return { ok: true };
  },

  // Lot 3 de la carte par QR : « Fait » sur un appel de table, mêmes
  // réponses que caisse_appel_traiter.
  caisse_appel_traiter(ctx, a) {
    if (!ctx.uid) throw new ErreurRpc('caisse: acces refuse', '42501');
    const ap = (ctx.db.caisse_appels_table || []).find((x) => x.id === a.p_appel_id);
    if (!ap) throw new ErreurRpc('appel: introuvable');
    if (!peutCaisseDemo(ctx)) throw new ErreurRpc('caisse: acces refuse', '42501');
    if (ap.traite_at) return { deja: true, expire: Boolean(ap.expire) };
    ctx.maj('caisse_appels_table', ap, { traite_at: maintenant(), traite_par: ctx.uid });
    return { ok: true };
  },

  // Lot 17 du panel : jetons des QR de chambre, mêmes réponses que
  // demandes_qr_preparer et demandes_qr_renouveler (direction seule).
  demandes_qr_preparer(ctx, a) {
    if (!estDirection(ctx)) throw new ErreurRpc('DEMANDES_QR_REFUSE: réservé à la direction de l\'établissement', '42501');
    const lignes = (ctx.db.demandes_qr_chambres ||= []);
    const manquantes = (ctx.db.chambres || []).filter((c) => c.etablissement_id === a.p_etablissement_id && c.actif !== false
      && !lignes.some((q) => q.chambre_id === c.id));
    manquantes.forEach((c) => ctx.inserer('demandes_qr_chambres', {
      chambre_id: c.id, etablissement_id: c.etablissement_id, jeton: jetonChambreDemo(), created_at: maintenant(), renouvele_at: null,
    }));
    return { crees: manquantes.length };
  },
  // Lot 23 du panel : statut d'une chambre par geste (chambre_statut_geste,
  // migration 20261126_lot23). Le plus récent gagne ; même clé, une seule
  // écriture ; heure du geste bornée (+5 min, -48 h).
  chambre_statut_geste(ctx, a) {
    if (!a.p_cle || !a.p_chambre_id) throw new ErreurRpc('GESTE_INCOMPLET: clé et chambre requises', '22023');
    if (!STATUTS_CHAMBRE.includes(a.p_statut)) throw new ErreurRpc('STATUT_INCONNU: statut de chambre inconnu', '23514');
    const now = Date.now();
    const geste = a.p_geste_at ? Date.parse(a.p_geste_at) : now;
    if (!Number.isFinite(geste) || geste > now + 5 * 60000) throw new ErreurRpc('GESTE_HEURE_REFUSEE: heure du geste dans le futur', '22007');
    if (geste < now - 48 * 3600000) throw new ErreurRpc('GESTE_HEURE_REFUSEE: geste de plus de 48 heures', '22007');
    const gestes = (ctx.db.chambres_statut_gestes ||= []);
    if (gestes.some((g) => g.cle === a.p_cle)) return 'deja_recu';
    const c = (ctx.db.chambres || []).find((x) => x.id === a.p_chambre_id);
    if (!c) throw new ErreurRpc('CHAMBRE_INCONNUE: chambre introuvable', 'P0002');
    const role = profilDe(ctx)?.role;
    if (!ROLES_ETAGES.includes(role)) throw new ErreurRpc('ETAGES_RESERVE: changer le statut d\'une chambre demande le droit Modifier d\'Étages', '42501');
    if (a.p_statut === 'inspectee' && c.statut_menage !== 'inspectee' && !ROLES_INSPECTION.includes(role)) {
      throw new ErreurRpc('INSPECTION_RESERVEE: passer une chambre « inspectée » demande le droit Inspecter les chambres', '42501');
    }
    // Lot 5 (chambres_controle_bloquant) : la base annule le geste, rien n'est noté.
    const bloque = refusChambrePrete(ctx.db, c, a.p_statut);
    if (bloque) throw bloque;
    const at = Math.min(geste, now);
    // Le journal de démo est semé à heures fixes du jour : une heure encore à
    // venir ne compte pas (en base, aucune heure de statut n'est dans le futur).
    const dernierJournal = (ctx.db.chambres_statut_journal || []).filter((j) => j.chambre_id === c.id)
      .map((j) => Date.parse(j.at) || 0).filter((t) => t <= now)
      .reduce((m, t) => Math.max(m, t), 0);
    const actuel = c.statut_menage_at ? Date.parse(c.statut_menage_at) : (dernierJournal || Date.parse(c.created_at) || 0);
    const resultat = actuel && at <= actuel ? 'ignore' : 'applique';
    gestes.push({ cle: a.p_cle, etablissement_id: c.etablissement_id, chambre_id: c.id, statut: a.p_statut, geste_at: new Date(geste).toISOString(), resultat, par: ctx.uid, recu_at: maintenant() });
    if (resultat === 'ignore') return 'ignore';
    const ancien = c.statut_menage;
    const motif = a.p_statut === 'hors_service' ? (String(a.p_motif || '').trim() || null) : null;
    ctx.maj('chambres', c, { statut_menage: a.p_statut, hors_service_motif: motif, statut_menage_at: new Date(at).toISOString(), updated_at: maintenant() });
    if (ancien !== a.p_statut) {
      ctx.inserer('chambres_statut_journal', { etablissement_id: c.etablissement_id, chambre_id: c.id, ancien, nouveau: a.p_statut, par: ctx.uid, at: maintenant() });
    }
    return 'applique';
  },
  // Refonte Hôtel, lot 3 : un geste du circuit d'une intervention de ménage
  // (intervention_geste, migration H11b). Compare-and-set sur l'état attendu,
  // une clé ne compte qu'une fois, statut de ménage de la chambre dérivé.
  intervention_geste(ctx, a) {
    if (!a.p_cle || !a.p_intervention_id) throw new ErreurRpc('GESTE_INCOMPLET: clé et intervention requises', '22023');
    const sources = SOURCES_GESTE[a.p_action];
    if (!sources) throw new ErreurRpc('GESTE_INCONNU: geste d\'intervention inconnu', '22023');
    const motif = String(a.p_motif || '').trim() || null;
    if ((a.p_action === 'refuser' || a.p_action === 'annuler') && !motif) throw new ErreurRpc('MOTIF_REQUIS: un motif est demandé pour reprendre ou annuler', '22023');
    const now = Date.now();
    const geste = a.p_geste_at ? Date.parse(a.p_geste_at) : now;
    if (!Number.isFinite(geste) || geste > now + 5 * 60000 || geste < now - 48 * 3600000) throw new ErreurRpc('GESTE_HEURE_REFUSEE: heure du geste refusée', '22007');
    const gestes = (ctx.db.interventions_gestes ||= []);
    const iv = (ctx.db.interventions || []).find((x) => x.id === a.p_intervention_id);
    if (gestes.some((g) => g.cle === a.p_cle)) return { resultat: 'deja_recu', statut: iv?.statut || null };
    const role = profilDe(ctx)?.role;
    if ((a.p_action === 'valider' || a.p_action === 'refuser') && !ROLES_INSPECTION.includes(role)) {
      throw new ErreurRpc('INSPECTION_RESERVEE: valider ou reprendre une chambre demande le droit Inspecter les chambres', '42501');
    }
    if (a.p_action === 'annuler' && !['consultant', 'patron', 'gouvernante', 'receptionniste'].includes(role)) {
      throw new ErreurRpc('ANNULATION_RESERVEE: annuler une intervention demande la gouvernance des étages', '42501');
    }
    if (!iv || !accesEtab(ctx, iv.etablissement_id)) throw new ErreurRpc('INTERVENTION_INCONNUE: intervention introuvable', 'P0002');
    if (!ROLES_ETAGES.includes(role)) throw new ErreurRpc('ETAGES_RESERVE: faire avancer une intervention demande le droit Modifier d\'Étages', '42501');
    const at = new Date(Math.min(geste, now)).toISOString();
    if (!sources.includes(iv.statut) || (a.p_etat_attendu && iv.statut !== a.p_etat_attendu)) {
      gestes.push({ cle: a.p_cle, etablissement_id: iv.etablissement_id, intervention_id: iv.id, action: a.p_action, geste_at: at, resultat: 'conflit', par: ctx.uid, recu_at: maintenant() });
      return { resultat: 'conflit', statut: iv.statut, par: iv.statut_par };
    }
    // Lot 5 (interventions_controles) : un contrôle qui bloque la chambre
    // refuse le passage conforme, et la base annule tout le geste.
    const versConforme = a.p_action === 'valider' || (a.p_action === 'terminer' && !iv.controle_requis);
    const bloque = CONTROLES.refusIntervention(ctx, iv, versConforme ? 'conforme' : null);
    if (bloque) throw bloque;
    gestes.push({ cle: a.p_cle, etablissement_id: iv.etablissement_id, intervention_id: iv.id, action: a.p_action, geste_at: at, resultat: 'applique', par: ctx.uid, recu_at: maintenant() });
    const pause = iv.statut === 'pause' && iv.pause_depuis && (a.p_action === 'reprendre' || a.p_action === 'terminer')
      ? Math.max(0, Math.floor((Date.parse(at) - Date.parse(iv.pause_depuis)) / 1000)) : 0;
    const cible = {
      commencer: 'en_cours', pause: 'pause', reprendre: 'en_cours', terminer: iv.controle_requis ? 'a_controler' : 'conforme',
      valider: 'conforme', refuser: 'a_faire', annuler: 'annulee',
    }[a.p_action];
    const ancien = iv.statut;
    ctx.maj('interventions', iv, {
      statut: cible, statut_par: ctx.uid, statut_at: at, updated_at: maintenant(),
      debut_at: a.p_action === 'commencer' || a.p_action === 'terminer' ? (iv.debut_at || at) : iv.debut_at,
      fin_at: a.p_action === 'terminer' ? at : a.p_action === 'refuser' ? null : iv.fin_at,
      pause_depuis: a.p_action === 'pause' ? at : null, pause_cumulee_s: (iv.pause_cumulee_s || 0) + pause,
      reprises: (iv.reprises || 0) + (a.p_action === 'refuser' ? 1 : 0), motif: motif || iv.motif,
      assignee: a.p_action === 'commencer' ? (iv.assignee || ctx.uid) : iv.assignee,
    });
    ctx.inserer('interventions_journal', { etablissement_id: iv.etablissement_id, intervention_id: iv.id, chambre_id: iv.chambre_id, action: a.p_action, ancien, nouveau: cible, par: ctx.uid, at: maintenant(), geste_at: at, motif });
    CONTROLES.apresIntervention(ctx, iv, ancien);
    deriverMenageDemo(ctx, iv.chambre_id, iv.jour);
    return { resultat: 'applique', statut: cible, par: ctx.uid };
  },
  // Revue des rôles hôtel (27.11.2026) : une chambre hors service repasse à
  // « à faire », motif effacé, comme chambre_remettre_en_service en base.
  chambre_remettre_en_service(ctx, a) {
    if (!a.p_chambre_id) throw new ErreurRpc('CHAMBRE_INCONNUE: chambre requise', '22023');
    const c = (ctx.db.chambres || []).find((x) => x.id === a.p_chambre_id);
    if (!c || !accesEtab(ctx, c.etablissement_id)) throw new ErreurRpc('CHAMBRE_INCONNUE: chambre introuvable', 'P0002');
    if (!ROLES_REMISE.includes(profilDe(ctx)?.role)) {
      throw new ErreurRpc("REMISE_RESERVEE: remettre une chambre en service demande le droit Modifier de Technique, d'Étages ou d'Hébergement", '42501');
    }
    if (c.statut_menage !== 'hors_service') return 'deja_en_service';
    ctx.maj('chambres', c, { statut_menage: 'a_faire', hors_service_motif: null, statut_menage_at: maintenant(), updated_at: maintenant() });
    ctx.inserer('chambres_statut_journal', { etablissement_id: c.etablissement_id, chambre_id: c.id, ancien: 'hors_service', nouveau: 'a_faire', par: ctx.uid, at: maintenant() });
    return 'remise';
  },
  demandes_qr_renouveler(ctx, a) {
    const c = (ctx.db.chambres || []).find((x) => x.id === a.p_chambre_id);
    if (!c || !estDirection(ctx)) throw new ErreurRpc('DEMANDES_QR_REFUSE: réservé à la direction de l\'établissement', '42501');
    const q = (ctx.db.demandes_qr_chambres ||= []).find((x) => x.chambre_id === c.id);
    if (q) ctx.maj('demandes_qr_chambres', q, { jeton: jetonChambreDemo(), renouvele_at: maintenant() });
    else ctx.inserer('demandes_qr_chambres', { chambre_id: c.id, etablissement_id: c.etablissement_id, jeton: jetonChambreDemo(), created_at: maintenant(), renouvele_at: null });
    return { ok: true };
  },

  // Échanges de services (lot C2, migration 20261119_echanges_horaires) :
  // mêmes gardes et mêmes messages que les fonctions de la base.
  echange_proposer(ctx, a) {
    const s = ctx.db.shifts.find((x) => x.id === a.p_shift_id);
    if (!s) throw new ErreurRpc('Nous n’avons pas retrouvé cet horaire.', 'P0002');
    if (s.user_id !== ctx.uid) throw new ErreurRpc('Vous ne pouvez proposer que votre propre horaire.', '42501');
    if (!accesEtab(ctx, s.etablissement_id)) throw new ErreurRpc('Vous n’avez pas accès à cette page.', '42501');
    if (s.date < jourZurich()) throw new ErreurRpc('Cet horaire est déjà passé.', '22023');
    if ((ctx.db.echanges_horaires || []).some((e) => e.shift_id === s.id && OUVERTS.includes(e.statut))) {
      throw new ErreurRpc('duplicate key value violates unique constraint "echanges_horaires_un_ouvert_par_horaire"', '23505');
    }
    const e = ctx.inserer('echanges_horaires', {
      id: uuid(), etablissement_id: s.etablissement_id, shift_id: s.id, demandeur: ctx.uid, repreneur: null, statut: 'propose',
      message: String(a.p_message || '').trim() || null, decide_par: null, decide_le: null, created_at: maintenant(), updated_at: maintenant(),
    });
    return e.id;
  },
  echange_reprendre(ctx, a) {
    const e = echangeDe(ctx, a.p_id);
    if (!accesEtab(ctx, e.etablissement_id)) throw new ErreurRpc('Vous n’avez pas accès à cette page.', '42501');
    if (e.demandeur === ctx.uid) throw new ErreurRpc('Vous ne pouvez pas reprendre votre propre service.', '42501');
    if (e.statut !== 'propose') throw new ErreurRpc('Quelqu’un a déjà repris cet horaire.', '22023');
    ctx.maj('echanges_horaires', e, { repreneur: ctx.uid, statut: 'repris', updated_at: maintenant() });
    return null;
  },
  echange_retirer(ctx, a) {
    const e = echangeDe(ctx, a.p_id);
    if (!OUVERTS.includes(e.statut)) throw new ErreurRpc('Une décision a déjà été prise pour cet échange.', '22023');
    if (e.demandeur === ctx.uid) ctx.maj('echanges_horaires', e, { statut: 'annule', updated_at: maintenant() });
    else if (e.repreneur === ctx.uid) ctx.maj('echanges_horaires', e, { statut: 'propose', repreneur: null, updated_at: maintenant() });
    else throw new ErreurRpc('Vous n’avez pas accès à cette page.', '42501');
    return null;
  },
  echange_decider(ctx, a) {
    const e = echangeDe(ctx, a.p_id);
    if (!accesEtab(ctx, e.etablissement_id) || !gerePlanning(ctx)) throw new ErreurRpc('Seules les personnes qui gèrent le planning peuvent valider l’échange.', '42501');
    if (e.statut !== 'repris' || !e.repreneur) throw new ErreurRpc('Un collègue doit encore se proposer pour cet échange.', '22023');
    if (a.p_accepter) {
      const s = ctx.db.shifts.find((x) => x.id === e.shift_id && x.user_id === e.demandeur);
      if (!s) throw new ErreurRpc('L’horaire a changé depuis votre proposition.', '22023');
      ctx.maj('shifts', s, { user_id: e.repreneur, updated_at: maintenant() });
    }
    ctx.maj('echanges_horaires', e, { statut: a.p_accepter ? 'valide' : 'refuse', decide_par: ctx.uid, decide_le: maintenant(), updated_at: maintenant() });
    return null;
  },

  // Remplacer un absent (lot RH-R1, migration 20261205_rh_remplacement) :
  // mêmes gardes, mêmes messages et même évaluation des candidats (regles.js)
  // que les fonctions de la base. Les messages internes partent aussi.
  remplacement_candidats(ctx, a) {
    const s = shiftRemplacement(ctx, a.p_shift_id);
    gardeChefRemplacement(ctx, s.etablissement_id);
    const d = demandeOuverteDe(ctx, s.id);
    return {
      shift: { id: s.id, date: s.date, debut: hhmm(s.debut), fin: hhmm(s.fin), poste: s.poste || null, absent_id: s.user_id, passe: s.date < jourZurich(), pointe: !!s.pointage_debut },
      demande: d,
      propositions: d ? propositionsDe(ctx, d.id).map((p) => ({ id: p.id, candidat_id: p.candidat_id, statut: p.statut, repondu_le: p.repondu_le })) : [],
      candidats: trierCandidats(evaluerRemplacement(ctx, s)),
    };
  },
  remplacement_proposer(ctx, a) {
    const s = shiftRemplacement(ctx, a.p_shift_id);
    gardeChefRemplacement(ctx, s.etablissement_id);
    if (s.date < jourZurich()) throw new ErreurRpc('Cet horaire est déjà passé.', '22023');
    if (s.pointage_debut) throw new ErreurRpc('Un pointage existe déjà pour cet horaire.', '22023');
    const note = String(a.p_message || '').trim() || null;
    if (note && note.length > 300) throw new ErreurRpc('Raccourcissez votre message à 300 caractères maximum.', '22023');
    const ids = [...new Set((a.p_candidats || []).filter(Boolean))];
    if (!ids.length) throw new ErreurRpc('Choisissez au moins une personne pour continuer.', '22023');
    if (ids.length > 20) throw new ErreurRpc('Choisissez jusqu’à vingt personnes par envoi.', '22023');
    const evals = new Map(evaluerRemplacement(ctx, s).map((e) => [e.candidat_id, e]));
    for (const id of ids) {
      if (!evals.get(id)?.eligible) throw new ErreurRpc(`${nomRemplacement(ctx, id)} ne peut pas assurer ce remplacement.`, '22023');
    }
    let d = demandeOuverteDe(ctx, s.id);
    if (d && d.statut === 'acceptee') throw new ErreurRpc('Une personne a déjà accepté. Vous pouvez valider ou annuler la demande.', '22023');
    if (!d) {
      d = ctx.inserer('remplacement_demandes', {
        id: uuid(), etablissement_id: s.etablissement_id, shift_id: s.id, absent_id: s.user_id, jour: s.date, debut: hhmm(s.debut), fin: hhmm(s.fin),
        poste: s.poste || null, statut: 'ouverte', remplacant_id: null, message: note, cree_par: ctx.uid, accepte_le: null, valide_par: null,
        valide_le: null, annule_par: null, annule_le: null, created_at: maintenant(), updated_at: maintenant(),
      });
    }
    const poste = String(s.poste || '').trim();
    const texte = `Pouvez-vous remplacer ${nomRemplacement(ctx, s.user_id)} ${creneauRemplacement(s.date, s.debut, s.fin)}${poste ? ` (${poste})` : ''} ? Répondez dans le Planning : Accepter ou Refuser.${note ? `\n${note}` : ''}`;
    const deja = new Set(propositionsDe(ctx, d.id).map((p) => p.candidat_id));
    for (const id of ids) {
      if (deja.has(id)) continue;
      const e = evals.get(id);
      ctx.inserer('remplacement_propositions', {
        id: uuid(), demande_id: d.id, etablissement_id: s.etablissement_id, candidat_id: id, statut: 'envoyee',
        raisons: { raisons: e.raisons, avertissements: e.avertissements, heures_semaine: e.heures_semaine, heures_contrat: e.heures_contrat },
        repondu_le: null, created_at: maintenant(), updated_at: maintenant(),
      });
      messageRemplacement(ctx, ctx.uid, id, texte);
    }
    ctx.maj('remplacement_demandes', d, { updated_at: maintenant() });
    return d.id;
  },
  remplacement_repondre(ctx, a) {
    if (!ctx.uid) throw new ErreurRpc('Vous n’avez pas accès à cette page.', '42501');
    const p = (ctx.db.remplacement_propositions || []).find((x) => x.id === a.p_proposition_id);
    const d = p && (ctx.db.remplacement_demandes || []).find((x) => x.id === p.demande_id);
    if (!p || !d) throw new ErreurRpc('Nous n’avons pas retrouvé cette proposition.', 'P0002');
    if (p.candidat_id !== ctx.uid) throw new ErreurRpc('Cette proposition est destinée à une autre personne.', '42501');
    const moi = profilDe(ctx);
    if (!moi || moi.actif === false || !accesEtab(ctx, d.etablissement_id)) throw new ErreurRpc('Vous n’avez pas accès à cette page.', '42501');
    if (d.statut === 'annulee') throw new ErreurRpc('La demande a été annulée.', '22023');
    if (['acceptee', 'validee'].includes(d.statut)) throw new ErreurRpc('Merci, un collègue a déjà accepté ce remplacement.', '22023');
    if (p.statut !== 'envoyee') throw new ErreurRpc('Vous avez déjà donné votre réponse.', '22023');
    const cr = creneauRemplacement(d.jour, d.debut, d.fin);
    if (!a.p_accepter) {
      ctx.maj('remplacement_propositions', p, { statut: 'refusee', repondu_le: maintenant(), updated_at: maintenant() });
      messageRemplacement(ctx, ctx.uid, d.cree_par, `Je ne peux pas remplacer ${nomRemplacement(ctx, d.absent_id)} ${cr}.`);
      return 'refusee';
    }
    const s = horaireInchange(ctx, d);
    if (!s) throw new ErreurRpc('L’horaire a changé. Votre demande n’est donc plus valable.', '22023');
    if (!evaluerRemplacement(ctx, s, ctx.uid)[0]?.eligible) throw new ErreurRpc('Vous n’êtes plus disponible à cette heure.', '22023');
    ctx.maj('remplacement_propositions', p, { statut: 'acceptee', repondu_le: maintenant(), updated_at: maintenant() });
    ctx.maj('remplacement_demandes', d, { statut: 'acceptee', remplacant_id: ctx.uid, accepte_le: maintenant(), updated_at: maintenant() });
    for (const autre of propositionsDe(ctx, d.id).filter((x) => x.id !== p.id && x.statut === 'envoyee')) {
      ctx.maj('remplacement_propositions', autre, { statut: 'fermee', updated_at: maintenant() });
      messageRemplacement(ctx, d.cree_par, autre.candidat_id, `Le remplacement ${cr} est pourvu. Merci.`);
    }
    messageRemplacement(ctx, ctx.uid, d.cree_par, `J'accepte de remplacer ${nomRemplacement(ctx, d.absent_id)} ${cr}. À valider dans le Planning.`);
    return 'acceptee';
  },
  remplacement_valider(ctx, a) {
    const d = demandeRemplacement(ctx, a.p_demande_id);
    gardeChefRemplacement(ctx, d.etablissement_id);
    if (d.statut !== 'acceptee' || !d.remplacant_id) throw new ErreurRpc('Vous n’avez pas encore de réponse positive pour ce remplacement.', '22023');
    const s = horaireInchange(ctx, d);
    if (!s) throw new ErreurRpc('L’horaire a changé depuis votre demande. Annulez celle-ci, puis faites une nouvelle demande.', '22023');
    if (s.pointage_debut) throw new ErreurRpc('Un pointage existe déjà pour cet horaire.', '22023');
    if (!evaluerRemplacement(ctx, s, d.remplacant_id)[0]?.eligible) {
      throw new ErreurRpc(`${nomRemplacement(ctx, d.remplacant_id)} n’est plus disponible à cette heure.`, '22023');
    }
    ctx.maj('shifts', s, { user_id: d.remplacant_id, updated_at: maintenant() });
    ctx.maj('remplacement_demandes', d, { statut: 'validee', valide_par: ctx.uid, valide_le: maintenant(), updated_at: maintenant() });
    const cr = creneauRemplacement(d.jour, d.debut, d.fin);
    messageRemplacement(ctx, ctx.uid, d.remplacant_id, `C'est validé : vous travaillez ${cr} à la place de ${nomRemplacement(ctx, d.absent_id)}.`);
    messageRemplacement(ctx, ctx.uid, d.absent_id, `Votre service ${cr} est repris par ${nomRemplacement(ctx, d.remplacant_id)}.`);
    return null;
  },
  remplacement_annuler(ctx, a) {
    const d = demandeRemplacement(ctx, a.p_demande_id);
    gardeChefRemplacement(ctx, d.etablissement_id);
    if (!['ouverte', 'acceptee'].includes(d.statut)) throw new ErreurRpc('Cette demande est déjà terminée.', '22023');
    ctx.maj('remplacement_demandes', d, { statut: 'annulee', annule_par: ctx.uid, annule_le: maintenant(), updated_at: maintenant() });
    const cr = creneauRemplacement(d.jour, d.debut, d.fin);
    for (const p of propositionsDe(ctx, d.id).filter((x) => ['envoyee', 'acceptee'].includes(x.statut))) {
      messageRemplacement(ctx, ctx.uid, p.candidat_id, `La demande de remplacement ${cr} est annulée.`);
      if (p.statut === 'envoyee') ctx.maj('remplacement_propositions', p, { statut: 'fermee', updated_at: maintenant() });
    }
    return null;
  },

  // Export et effacement des données d'une personne (lot SI3, migration
  // 20261104_export_effacement_personne_2) : consultant et patron actifs de
  // l'établissement du client ; l'effacement anonymise, les lignes restent.
  export_personne(ctx, a) {
    const c = clientDe(ctx, a);
    const de = (table, ...cles) => trier((ctx.db[table] || []).filter((x) => x.client_id === c.id), cles);
    const client = { ...c };
    delete client.desinscription_token;
    if (a.p_type === 'spa') {
      return {
        type: 'client_spa', exporte_le: maintenant(), client,
        rendez_vous: de('spa_reservations', 'date_rdv', 'heure_debut'), seances: de('spa_seances', 'date_seance'),
        bons: de('spa_bons', 'created_at'), envois: de('spa_envois', 'created_at'),
      };
    }
    delete client.email_cle;
    delete client.telephone_cle;
    const tags = ctx.db.reservation_tags || [];
    return {
      type: 'client_reservation', exporte_le: maintenant(), client,
      reservations: de('reservations', 'date_service', 'heure_arrivee').map((r) => ({
        ...r, tags: tags.filter((t) => t.reservation_id === r.id).map((t) => ({ type: t.type_tag, valeur: t.valeur, libre: t.libre })),
      })),
      sejours: de('sejours', 'arrivee'),
    };
  },
  effacer_personne(ctx, a) {
    const c = clientDe(ctx, a);
    const h = maintenant();
    const vider = (table, champs, valeurs) => {
      const lignes = (ctx.db[table] || []).filter((x) => x.client_id === c.id && (!champs || champs.some((k) => x[k] != null)));
      for (const l of lignes) ctx.maj(table, l, { ...valeurs });
      return lignes.length;
    };
    if (a.p_type === 'spa') {
      ctx.maj('spa_clients', c, {
        prenom: '', nom: 'Client effacé', email: null, telephone: null, date_naissance: null, adresse: null, notes_sante: null,
        preferences: null, notes: null, consentement_marketing: false, consentement_at: null, archive: true, updated_at: h,
      });
      return {
        type: 'client_spa', client: 1,
        rendez_vous: vider('spa_reservations', ['notes'], { notes: null, updated_at: h }),
        seances: vider('spa_seances', ['observations', 'ressenti', 'recommandations'], { observations: null, ressenti: null, recommandations: null, updated_at: h }),
        bons: vider('spa_bons', ['message'], { message: null }),
        envois: vider('spa_envois', ['email', 'erreur'], { email: null, erreur: null }),
      };
    }
    ctx.maj('resa_clients', c, {
      prenom: '', nom: 'Client effacé', email: null, telephone: null, date_naissance: null, allergies: null, preferences: null,
      notes: null, consentement_marketing: false, consentement_at: null, consentement_source: null, desinscrit_at: null,
      desinscription_token: uuid(), lightspeed_customer_id: null, archive: true, updated_at: h,
    });
    const ids = new Set((ctx.db.reservations || []).filter((r) => r.client_id === c.id).map((r) => r.id));
    const reservations = vider('reservations', null, { nom: 'Client effacé', telephone: null, email: null, notes_libres: null, updated_at: h });
    const tags = (ctx.db.reservation_tags || []).filter((t) => ids.has(t.reservation_id) && !(t.type_tag === 'occasion' && !t.libre));
    for (const t of tags) ctx.supprimer('reservation_tags', t);
    const sejours = vider('sejours', null, { nom_hote: 'Client effacé', notes: null, demandes_speciales: null, updated_at: h });
    return { type: 'client_reservation', client: 1, reservations, tags: tags.length, sejours };
  },
  // Lot 4 de la refonte Hôtel (H17) : même forme et mêmes gardes que
  // cuisine_recap en base (donnée minimale, âges sans dates de naissance,
  // vigilances de la cuisine et de la salle filtrées par service).
  cuisine_recap(ctx, a) {
    const p = profilDe(ctx);
    const etab = a.p_etab;
    const jourR = a.p_jour;
    if (!p || !etab || !jourR || !accesEtab(ctx, etab)) throw new ErreurRpc('CUISINE_RECAP_RESERVE: connexion requise', '42501');
    const pole = poleDemo(p.role);
    if (!['cuisine', 'restaurant', 'reception', 'direction'].includes(pole)) {
      throw new ErreurRpc('CUISINE_RECAP_RESERVE: le récapitulatif est lu par la cuisine, la salle, la réception et la direction', '42501');
    }
    const db = ctx.db;
    const ageAuJour = (naissance) => {
      const [y, m, d] = String(naissance).split('-').map(Number);
      const [Y, M, D] = jourR.split('-').map(Number);
      return Y - y - (M < m || (M === m && D < d) ? 1 : 0);
    };
    const sejours = (db.sejours || []).filter((s) => s.etablissement_id === etab && ['prevu', 'en_maison'].includes(s.statut) && s.arrivee <= jourR && s.depart >= jourR);
    const occupants = (db.sejour_occupants || []).filter((o) => o.etablissement_id === etab);
    const hoteDe = (id) => (db.hotes || []).find((h) => h.id === id && h.etablissement_id === etab) || null;
    const sortie = sejours.map((s) => {
      const h = hoteDe(s.hote_id);
      const siens = occupants.filter((o) => o.sejour_id === s.id);
      const liens = (db.sejour_liens || []).filter((l) => l.sejour_id === s.id && l.type === 'reservation');
      return {
        id: s.id, chambre_id: s.chambre_id, numero: (db.chambres || []).find((c) => c.id === s.chambre_id)?.numero || null,
        nom_hote: s.nom_hote, nb_adultes: s.nb_adultes, nb_enfants: s.nb_enfants, arrivee: s.arrivee, depart: s.depart, statut: s.statut,
        pension: s.pension, demandes_speciales: s.demandes_speciales, allergies_etat: s.allergies_etat ?? null,
        hote: h ? { id: h.id, prenom: h.prenom, nom: h.nom, allergies: h.allergies, preferences: h.preferences, occasions: h.occasions, vip: h.vip } : null,
        ages_enfants: siens.filter((o) => o.date_naissance).map((o) => ageAuJour(o.date_naissance)).filter((x) => x < 16).sort((x, y) => x - y),
        personnes: siens.filter((o) => o.hote_id && o.hote_id !== s.hote_id).map((o) => ({ o, h: hoteDe(o.hote_id) })).filter((x) => x.h)
          .map(({ o, h: f }) => ({ hote_id: f.id, prenom: o.prenom || f.prenom, nom: o.nom || f.nom, allergies: f.allergies })),
        tables: liens.map((l) => (db.reservations || []).find((r) => String(r.id) === l.cible_id && r.etablissement_id === etab && r.date_service === jourR)).filter(Boolean)
          .map((r) => ({ id: r.id, service: r.service, heure_arrivee: r.heure_arrivee, nb_couverts: r.nb_couverts, statut: r.statut, date_service: r.date_service })),
      };
    });
    const idsSejours = new Set(sortie.map((s) => s.id));
    const idsChambres = new Set(sortie.map((s) => s.chambre_id).filter(Boolean));
    const idsHotes = new Set(sortie.flatMap((s) => [s.hote?.id, ...s.personnes.map((x) => x.hote_id)]).filter(Boolean));
    const occupantsLies = new Map(occupants.filter((o) => idsSejours.has(o.sejour_id)).map((o) => [o.id, o.sejour_id]));
    const vigilances = (db.vigilances || []).filter((v) => v.etablissement_id === etab && v.statut === 'active'
      && (!v.debut || v.debut <= jourR) && (!v.fin || v.fin >= jourR)
      && (v.services || []).some((x) => x === 'cuisine' || x === 'restaurant')
      && (pole === 'reception' || pole === 'direction' || (v.services || []).includes(pole))
      && (idsSejours.has(v.sejour_id) || occupantsLies.has(v.occupant_id) || idsHotes.has(v.hote_id) || idsChambres.has(v.chambre_id)))
      .map((v) => ({
        id: v.id, niveau: v.niveau, nature: v.nature, cible_type: v.cible_type, sejour_id: v.sejour_id || occupantsLies.get(v.occupant_id) || null,
        occupant_id: v.occupant_id, hote_id: v.hote_id, chambre_id: v.chambre_id, personne: v.personne, allergenes: v.allergenes || [],
        libelle: v.libelle, consignes: v.consignes, services: v.services || [], created_at: v.created_at,
      }));
    const idsVig = new Set(vigilances.map((v) => v.id));
    const lectures = (db.vigilance_lectures || []).filter((l) => l.etablissement_id === etab && idsVig.has(l.vigilance_id)
      && ['cuisine', 'restaurant'].includes(l.pole) && (pole === 'reception' || pole === 'direction' || l.pole === pole))
      .map((l) => ({ vigilance_id: l.vigilance_id, pole: l.pole, lu_par: l.lu_par, lu_at: l.lu_at }));
    return { jour: jourR, lu_at: maintenant(), sejours: sortie, vigilances, lectures };
  },
};

// Miroir de pole_du_role() en base (H12).
function poleDemo(role) {
  return ({
    receptionniste: 'reception', hote: 'reception', gouvernante: 'etages', femme_de_chambre: 'etages', technicien: 'technique',
    cuisinier: 'cuisine', resp_cuisine: 'cuisine', serveur: 'restaurant', praticien_spa: 'spa', consultant: 'direction', patron: 'direction',
  })[role] || null;
}

const OUVERTS = ['propose', 'repris'];
const accesEtab = (ctx, etab) => (profilDe(ctx)?.etablissement_ids || []).includes(etab);

// Bons cadeaux hors caisse : droit bons_cadeaux (défauts du code), module
// coché dans la maison, Caisse Jouanet absente (bons_cadeaux_hors_caisse).
function gardeBonsHorsCaisse(ctx, etab) {
  const etabRow = (ctx.db.etablissements || []).find((e) => e.id === etab);
  const modules = etabRow?.modules_actifs;
  const role = profilDe(ctx)?.role;
  if (!etabRow || !accesEtab(ctx, etab) || !['consultant', 'patron', 'resp_cuisine', 'serveur'].includes(role)
      || !Array.isArray(modules) || !modules.includes('bons_cadeaux')) {
    throw new ErreurRpc('caisse: acces refuse', '42501');
  }
  if (modules.includes('caisse')) throw new ErreurRpc('bons: la maison encaisse avec la caisse Jouanet');
}
function refTicketDemo(v) {
  const r = String(v ?? '').replace(/\s+/g, ' ').trim();
  if (r.length > 40) throw new ErreurRpc('bons: reference du ticket trop longue');
  return r || null;
}
// Code de huit signes de l'alphabet des bons (codeBon.js), unique dans la base.
function codeBonDemo(ctx) {
  const A = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  for (;;) {
    let c = '';
    for (let i = 0; i < 8; i += 1) c += A[Math.floor(Math.random() * A.length)];
    const code = `${c.slice(0, 4)}-${c.slice(4)}`;
    if (!ctx.db.caisse_bons_cadeaux.some((b) => b.code === code)) return code;
  }
}

// ── Remplacer un absent (lot RH-R1) ─────────────────────────────────────────
const hhmm = (t) => String(t || '').slice(0, 5);
const JOURS_REMPLACEMENT = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
function creneauRemplacement(jour, debut, fin) {
  const [y, m, j] = String(jour).split('-').map(Number);
  const nom = JOURS_REMPLACEMENT[new Date(Date.UTC(y, m - 1, j)).getUTCDay()];
  return `${nom} ${String(jour).slice(8, 10)}.${String(jour).slice(5, 7)} de ${hhmm(debut)} à ${hhmm(fin)}`;
}
function nomRemplacement(ctx, id) {
  const p = profilDe(ctx, id);
  return (p && `${p.prenom || ''} ${p.nom || ''}`.trim()) || 'un collègue';
}
function shiftRemplacement(ctx, id) {
  const s = ctx.db.shifts.find((x) => x.id === id);
  if (!s) throw new ErreurRpc('Nous n’avons pas retrouvé cet horaire.', 'P0002');
  return s;
}
function demandeRemplacement(ctx, id) {
  const d = (ctx.db.remplacement_demandes || []).find((x) => x.id === id);
  if (!d) throw new ErreurRpc('Nous n’avons pas retrouvé cette demande.', 'P0002');
  return d;
}
const demandeOuverteDe = (ctx, shiftId) => (ctx.db.remplacement_demandes || []).find((d) => d.shift_id === shiftId && ['ouverte', 'acceptee'].includes(d.statut)) || null;
const propositionsDe = (ctx, demandeId) => (ctx.db.remplacement_propositions || []).filter((p) => p.demande_id === demandeId);
function gardeChefRemplacement(ctx, etab) {
  const p = profilDe(ctx);
  if (!p || p.actif === false || !accesEtab(ctx, etab) || !gerePlanning(ctx)) {
    throw new ErreurRpc('Pour remplacer une personne absente, adressez-vous à un responsable du planning.', '42501');
  }
  const e = (ctx.db.etablissements || []).find((x) => x.id === etab);
  if (!Array.isArray(e?.modules_actifs) || !e.modules_actifs.includes('remplacements')) {
    throw new ErreurRpc('Votre établissement n’a pas activé le remplacement des absents.', '42501');
  }
}
// L'horaire de la demande, s'il n'a pas changé depuis (personne, jour, heures).
function horaireInchange(ctx, d) {
  const s = ctx.db.shifts.find((x) => x.id === d.shift_id);
  if (!s || s.user_id !== d.absent_id || s.date !== d.jour || hhmm(s.debut) !== hhmm(d.debut) || hhmm(s.fin) !== hhmm(d.fin)) return null;
  return s;
}
// Catégorie de l'équipe d'une personne : son affectation, sinon la catégorie
// de son rôle (rôles d'office), sinon aucune. Même règle que
// planning_groupe_de en base (migration 20261211_categories_equipe_bascule)
// et que categorieDe (src/modules/planning/categoriesEquipe.js).
function groupePlanningDe(ctx, userId, etab) {
  const existe = (id) => (ctx.db.planning_groupes || []).some((g) => g.id === id && g.etablissement_id === etab);
  const m = (ctx.db.planning_groupe_membres || []).find((x) => x.etablissement_id === etab && x.user_id === userId);
  if (m && existe(m.groupe_id)) return m.groupe_id;
  const role = profilDe(ctx, userId)?.role;
  const r = (ctx.db.planning_groupe_roles || []).find((x) => x.etablissement_id === etab && x.role === role);
  return r && existe(r.groupe_id) ? r.groupe_id : null;
}
// Gérer les catégories (peut_gerer_categories_equipe) : « Modifier » du
// planning et le droit categories_equipe, rôles par défaut.
const gereCategories = (ctx) => gerePlanning(ctx) && ['consultant', 'patron'].includes(profilDe(ctx)?.role);
function evaluerRemplacement(ctx, s, candidat = null) {
  const etab = s.etablissement_id;
  return evaluerCandidats({
    shift: { ...s, debut: hhmm(s.debut), fin: hhmm(s.fin) },
    profils: ctx.db.profiles,
    shifts: ctx.db.shifts,
    absences: (ctx.db.absences || []).filter((x) => x.etablissement_id === etab),
    contrats: ctx.db.contrats_travail || [],
    groupeDe: (id) => groupePlanningDe(ctx, id, etab),
    nomGroupe: (g) => (ctx.db.planning_groupes || []).find((x) => x.id === g)?.nom || null,
    postes: (ctx.db.pointage_postes || []).filter((x) => x.etablissement_id === etab).map((x) => x.user_id),
    candidat,
  });
}
// Message interne, mêmes conditions que la base : destinataire différent et actif.
function messageRemplacement(ctx, de, a, texte) {
  if (!de || !a || de === a) return;
  const r = profilDe(ctx, a);
  if (!r || r.actif === false) return;
  ctx.inserer('private_messages', { id: uuid(), sender_id: de, recipient_id: a, message: String(texte).slice(0, 4000), created_at: maintenant(), read_at: null });
}

function echangeDe(ctx, id) {
  const e = (ctx.db.echanges_horaires || []).find((x) => x.id === id);
  if (!e) throw new ErreurRpc('Nous n’avons pas retrouvé cet échange.', 'P0002');
  return e;
}

function clientDe(ctx, a) {
  const p = profilDe(ctx);
  if (!p || p.actif === false || !['consultant', 'patron'].includes(p.role)) throw new ErreurRpc('ACCES_REFUSE');
  const table = { spa: 'spa_clients', resa: 'resa_clients' }[a.p_type];
  if (!table) throw new ErreurRpc('TYPE_INCONNU');
  const c = (ctx.db[table] || []).find((x) => x.id === a.p_client_id);
  if (!c || !(p.etablissement_ids || []).includes(c.etablissement_id)) throw new ErreurRpc('CLIENT_INTROUVABLE');
  return c;
}

function trier(lignes, cles) {
  const cle = (l) => cles.map((k) => String(l[k] ?? '')).join('|');
  return [...lignes].sort((x, y) => (cle(x) < cle(y) ? -1 : cle(x) > cle(y) ? 1 : 0));
}

// Jeton d'une chambre : 32 signes hexadécimaux, comme
// replace(gen_random_uuid()::text, '-', '') en base.
// Jeton du QR d'une table : 18 octets tirés au hasard en base64url, 24 signes,
// comme salle_table_jeton_neuf(). Lu aussi par fauxSupabase.js (défaut posé
// à l'insertion d'une table, comme la base).
const ALPHABET_JETON = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
export function jetonTableDemo() {
  const o = new Uint8Array(18);
  if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(o);
  else for (let i = 0; i < o.length; i += 1) o[i] = Math.floor(Math.random() * 256);
  let s = '';
  for (let i = 0; i < o.length; i += 3) {
    const n = (o[i] << 16) | (o[i + 1] << 8) | o[i + 2];
    s += ALPHABET_JETON[(n >> 18) & 63] + ALPHABET_JETON[(n >> 12) & 63] + ALPHABET_JETON[(n >> 6) & 63] + ALPHABET_JETON[n & 63];
  }
  return s;
}

function jetonChambreDemo() {
  const u = globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `${Date.now().toString(16)}${Math.random().toString(16).slice(2)}`.padEnd(36, '0');
  return u.replace(/-/g, '').slice(0, 32).padEnd(32, '0');
}

// Noms des RPC simulées, lus par `npm run lint:demo` (scripts/check-demo-coverage.mjs).
export const RPC_DEMO = Object.keys(RPC);

// RPC appelées par l'application qui ne s'exécutent jamais dans la démo, avec
// la raison. Elles répondent « Cette action n'est pas disponible dans la
// démo. ». Une RPC neuve entre dans RPC, ou ici : sinon `npm run lint` échoue.
export const RPC_HORS_DEMO = {
};

export function executerRpc(ctx, nom, args) {
  const f = RPC[nom];
  if (!f) {
    if (!gere(ctx) && /^points_|^caisse_/.test(nom)) throw new ErreurRpc('Action réservée.', '42501');
    throw new ErreurRpc('Cette action n\'est pas disponible dans la démo.');
  }
  return f(ctx, args || {});
}
