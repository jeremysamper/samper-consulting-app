// Mode démo : les trois fonctions de comptage de l'inventaire, rejouées sur la
// base en mémoire avec les règles du lot A (migration 20261209) : mêmes
// statuts, mêmes raisons, même ordre de réponse.
//   - toute réponse porte regles = 2 ;
//   - un inventaire validé refuse quantité et modification (inventaire_valide) ;
//   - la première quantité d'un inventaire créé un autre jour pose sa date au
//     jour du comptage (Europe/Zurich) et le dit par datePosee ;
//   - une « maj » qui change l'unité convertit quantités et prix dans la même
//     famille, vide le prix dans une autre (règle lue dans unitesInventaire.js
//     par le miroir modifsLignes.js : une seule écriture côté front).
// Le journal des gestes déjà reçus (client_uuid) vit en mémoire : il repart à
// vide à un rechargement de page, ce que la base réelle ne fait pas.
import { appliquerModifLigne } from '../modules/inventaire/modifsLignes.js';

const REGLES = { regles: 2 };
const OPERATIONS = ['ajout', 'maj', 'annuler_saisie', 'suppression'];
const UN_JOUR = 86400000;

const fmtJour = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Zurich', year: 'numeric', month: '2-digit', day: '2-digit' });
const jourZurich = (instant) => fmtJour.format(new Date(instant));
const estNombre = (v) => typeof v === 'number' && Number.isFinite(v);
const arrondi = (x, n) => Number(Number(x).toFixed(n));
// L'écriture de la base : secondes, sans millisecondes.
const isoBase = (instant) => new Date(instant).toISOString().replace(/\.\d{3}Z$/, 'Z');
const plusTard = (a, b) => !!a && new Date(a).getTime() > new Date(b).getTime();
const estComptee = (l) => l?.stockReel != null && l.stockReel !== '';

// Écart et valeurs d'une ligne, comme la base les écrit après chaque geste.
export function calculerLigne(l) {
  const prix = estNombre(l.prixUnit) ? l.prixUnit : 0;
  const theo = estNombre(l.stockTheo) ? l.stockTheo : 0;
  if (!estNombre(l.stockReel)) return { ...l, stockReel: null, ecart: null, valeur: 0, ecartValeur: 0 };
  const ecart = l.stockReel - theo;
  return { ...l, ecart: arrondi(ecart, 2), valeur: arrondi(l.stockReel * prix, 2), ecartValeur: arrondi(ecart * prix, 2) };
}

const totalLignes = (lignes) => arrondi(lignes.reduce((s, l) => s + (estNombre(l.valeur) ? l.valeur : 0), 0), 2);

// Jour que la base pose à une quantité, ou null. Posé quand : aucune ligne
// n'est encore comptée, le comptage tombe un jour d'après la création (jours
// de Zurich), pas à plus d'un jour dans le futur, et la date en place diffère.
export function datePoseeParSaisie(inv, compteLe, maintenant = Date.now()) {
  if (!inv?.created_at) return null;
  const jour = jourZurich(compteLe);
  if (!(jour > jourZurich(inv.created_at))) return null;
  if (new Date(compteLe).getTime() > maintenant + UN_JOUR) return null;
  if (inv.date === jour) return null;
  if ((inv.lignes || []).some(estComptee)) return null;
  return jour;
}

export function creerRpcInventaire({ ErreurRpc, maintenantMs = () => Date.now() }) {
  const saisiesVues = new Set();
  const modifsVues = new Set();
  const refus = (raison) => ({ status: 'not_applied', raison, ...REGLES });

  function saisir(ctx, a, avecZone) {
    if (!a.p_client_uuid || !a.p_compte_le) throw new ErreurRpc('client_uuid et compte_le sont requis');
    const zone = avecZone ? String(a.p_zone || '').trim() : '';
    if (avecZone && !zone) throw new ErreurRpc('Choisissez une zone pour continuer.');
    const quantite = a.p_stock_reel == null ? NaN : Number(a.p_stock_reel);
    if (!(quantite >= 0)) throw new ErreurRpc(`Vérifiez la quantité saisie (${a.p_stock_reel}).`);
    const inv = ctx.db.inventaires.find((i) => i.id === a.p_inventaire_id);
    if (!inv) return refus('inventaire_absent');
    if (saisiesVues.has(a.p_client_uuid)) return { status: 'duplicate', ...REGLES };
    saisiesVues.add(a.p_client_uuid);
    if (inv.statut === 'validé') return refus('inventaire_valide');
    const lignes = inv.lignes || [];
    const ligne = lignes.find((l) => l.id === a.p_ligne_id);
    if (!ligne) return refus('ligne_absente');
    const parZone = ligne.parZone && typeof ligne.parZone === 'object' ? ligne.parZone : {};
    const enBase = avecZone ? parZone[zone]?.le : ligne.compteLe;
    if (plusTard(enBase, a.p_compte_le)) {
      return { status: 'stale', compteLeEnBase: enBase, compteLeSoumis: a.p_compte_le, ...REGLES };
    }
    const posee = datePoseeParSaisie(inv, a.p_compte_le, maintenantMs());
    const le = isoBase(a.p_compte_le);
    let suite;
    if (avecZone) {
      const zones = { ...parZone, [zone]: { q: quantite, le } };
      const reel = Object.values(zones).reduce((s, v) => s + (estNombre(v?.q) ? v.q : 0), 0);
      suite = { ...ligne, parZone: zones, stockReel: reel, compteLe: plusTard(ligne.compteLe, a.p_compte_le) ? ligne.compteLe : le };
    } else {
      suite = { ...ligne, stockReel: quantite, compteLe: le };
    }
    const apres = lignes.map((l) => (l.id === a.p_ligne_id ? calculerLigne(suite) : l));
    ctx.maj('inventaires', inv, { lignes: apres, valeur_totale: totalLignes(apres), ...(posee ? { date: posee } : {}) });
    return { status: 'applied', inventaire: { ...inv }, ...REGLES, ...(posee ? { datePosee: posee } : {}) };
  }

  return {
    inventaire_saisir_stock: (ctx, a) => saisir(ctx, a, false),
    inventaire_saisir_stock_zone: (ctx, a) => saisir(ctx, a, true),

    inventaire_modifier_ligne(ctx, a) {
      const valeurs = a.p_valeurs || {};
      if (!a.p_client_uuid || !a.p_fait_le || !a.p_ligne_id) throw new ErreurRpc('client_uuid, fait_le et ligne_id sont requis');
      if (!OPERATIONS.includes(a.p_operation)) throw new ErreurRpc(`Nous ne reconnaissons pas l’opération « ${a.p_operation} ».`);
      const inv = ctx.db.inventaires.find((i) => i.id === a.p_inventaire_id);
      if (!inv) return refus('inventaire_absent');
      if (inv.statut === 'validé') return refus('inventaire_valide');
      if (modifsVues.has(a.p_client_uuid)) return { status: 'duplicate', ...REGLES };
      modifsVues.add(a.p_client_uuid);
      const lignes = inv.lignes || [];
      const ligne = lignes.find((l) => l.id === a.p_ligne_id);
      if (a.p_operation === 'ajout' && ligne) return { status: 'applied', raison: 'deja_presente', ...REGLES };
      if (a.p_operation !== 'ajout' && !ligne) return refus('ligne_absente');
      if (a.p_operation === 'annuler_saisie') {
        const zone = String(valeurs.zone || '').trim();
        const enBase = zone && ligne.parZone && ligne.parZone[zone] ? ligne.parZone[zone].le : ligne.compteLe;
        if (plusTard(enBase, a.p_fait_le)) return { status: 'stale', ...REGLES };
      }
      // Le miroir du front porte la même règle que la base, unités et zones comprises.
      let apres = appliquerModifLigne(lignes, { operation: a.p_operation, ligneId: a.p_ligne_id, valeurs, faitLe: isoBase(a.p_fait_le) });
      let rendue = null;
      if (a.p_operation !== 'suppression') {
        apres = apres.map((l) => (l.id === a.p_ligne_id ? calculerLigne(l) : l));
        rendue = apres.find((l) => l.id === a.p_ligne_id) || null;
      }
      ctx.maj('inventaires', inv, { lignes: apres, valeur_totale: totalLignes(apres) });
      return { status: 'applied', ...REGLES, ...(rendue ? { ligne: rendue } : {}) };
    },
  };
}
