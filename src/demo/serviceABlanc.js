// Service à blanc de la démo : une salle d'essai où la caisse, le passe et la
// salle travaillent sur la même base jetable, en mémoire.
//
// Aucune donnée de la démo ni d'une maison n'y entre, rien n'en sort : pas de
// client Supabase, pas d'envoi, pas d'impression, pas de paiement. Les règles
// (envoi unique, plat prêt, rappel, clôture, vente gardée sans réseau) sont
// celles que src/demo/rpc.js rejoue pour toute la démo, et les états affichés
// viennent des fonctions de la Caisse.
import { etatOccupee, etatTicket, rappelAvantReglement } from '../modules/caisse/accueilCaisse.js';
import { lignePrete } from '../modules/caisse/alertesPretes.js';
import { classerRejeu, elementDeFile, peutEncaisserHorsLigne, ticketsHorsFile } from '../modules/caisse/horsLigne.js';
import { preparerPaiements, totalLignes } from '../modules/caisse/tva.js';
import { uuid } from './postgrest.js';
import { ErreurRpc, executerRpc, suivreTransfert } from './rpc.js';

const MAISON = 'service-a-blanc';
const UIDS = { salle: 'blanc-salle', cuisine: 'blanc-cuisine' };

export const CARTE = [
  { id: 'veloute', nom: 'Velouté de courge, crème de noisette', prix: 14 },
  { id: 'tartare', nom: 'Tartare de truite du Valais', prix: 19 },
  { id: 'truite', nom: 'Filet de truite, beurre blanc', prix: 32 },
  { id: 'volaille', nom: 'Suprême de volaille, risotto', prix: 34 },
  { id: 'tarte', nom: 'Tarte fine aux pommes', prix: 13 },
];
const TABLES = ['2', '4', '5', '8'];

// Réglages de la caisse d'essai : la vente en espèces sans réseau y est permise.
const REGLAGES = {
  especes_hors_ligne: true, reglagesLus: true,
  legal: { raison_sociale: 'Service à blanc', localite: 'Démo', numero_tva: 'CHE-123.456.788 TVA' },
};

const SANS_RESEAU = "Vous êtes hors ligne. Nous n’avons rien envoyé et votre commande reste sur le ticket.";

const baseNeuve = () => ({
  profiles: [{ id: UIDS.salle, role: 'serveur' }, { id: UIDS.cuisine, role: 'cuisinier' }],
  salle_tables: TABLES.map((nom) => ({ id: `table-${nom}`, etablissement_id: MAISON, nom })),
  reservations: [], caisse_reglages: [], caisse_tickets: [], caisse_lignes: [], caisse_paiements: [],
  kds_orders: [], kds_order_items: [], caisse_prets_avis: [], caisse_encaissements_hors_ligne: [],
});

export function creerServiceABlanc() {
  let db = baseNeuve();
  let file = [];
  let reseau = true;
  let gelee = null; // ce que la caisse a lu en dernier, avant la coupure
  let vue = null;
  let vueCaisse = null;
  const abonnes = new Set();

  const contexte = (qui) => ({
    db, uid: UIDS[qui],
    inserer(nom, ligne) {
      const r = { id: uuid(), created_at: new Date().toISOString(), ...ligne };
      (db[nom] || (db[nom] = [])).push(r);
      return r;
    },
    maj(_nom, ligne, valeurs) { Object.assign(ligne, valeurs); },
    supprimer(nom, ligne) { db[nom].splice(db[nom].indexOf(ligne), 1); },
  });
  const changer = () => {
    vue = null;
    vueCaisse = null;
    abonnes.forEach((f) => f());
  };
  const refus = (message) => ({ ok: false, message });
  // Un geste de la caisse : refusé sans réseau, sinon joué et diffusé.
  const parLaCaisse = (geste) => {
    if (!reseau) return refus(SANS_RESEAU);
    try {
      const r = geste(contexte('salle')) || {};
      return r.ok === false ? r : { ok: true, ...r };
    } catch (e) {
      if (!(e instanceof ErreurRpc)) throw e;
      return refus("La caisse n’a pas accepté cette action. Vérifiez à nouveau la table.");
    } finally { changer(); }
  };
  const ticketOuvert = (id) => db.caisse_tickets.find((t) => t.id === id && t.statut === 'ouvert');
  const ligneDe = (id) => db.caisse_lignes.find((l) => l.id === id);
  const lignesDe = (id) => db.caisse_lignes.filter((l) => l.ticket_id === id);
  const nomTable = (id) => db.salle_tables.find((t) => t.id === id)?.nom || null;

  function composer() {
    const tickets = db.caisse_tickets.filter((t) => t.statut === 'ouvert').map((t) => {
      const complet = { ...t, lignes: lignesDe(t.id).map((l) => ({ ...l })) };
      return { ...complet, table: nomTable(t.table_id), total: totalLignes(complet.lignes), rappel: rappelAvantReglement(complet) };
    });
    const parTable = new Map(tickets.map((t) => [t.table_id, t]));
    const bons = db.kds_orders.filter((o) => o.status === 'open' && !o.completed_at).map((o) => ({
      id: o.id, table: o.table_no, depuis: o.opened_at,
      plats: db.kds_order_items.filter((i) => i.kds_order_id === o.id && i.active).map((i) => ({
        id: i.id, ligneId: i.ls_line_key.slice('caisse:'.length), nom: i.nom, quantite: i.qty,
        precisions: i.modifiers.map((m) => m.name), pret: i.bump_status === 'bumped',
      })),
    }));
    // Un bon quitte le passe quand sa table est réglée et que tout est prêt.
    const ouverts = new Set(tickets.map((t) => t.id));
    const enCours = bons.filter((b) => b.plats.some((p) => !p.pret || ouverts.has(ligneDe(p.ligneId)?.ticket_id)));
    return {
      reseau, carte: CARTE, tickets, bons: enCours,
      tables: db.salle_tables.map((t) => {
        const ticket = parTable.get(t.id) || null;
        return { ...t, ticket, etat: ticket ? etatOccupee(etatTicket(ticket)) : 'libre' };
      }),
      aServir: tickets.flatMap((t) => t.lignes.filter(lignePrete).map((l) => ({ ...l, table: t.table }))),
      ventes: db.caisse_tickets.filter((t) => t.statut === 'encaisse').map((t) => ({
        id: t.id, numero: t.numero, total: t.total_ttc, table: nomTable(t.table_id), le: t.closed_at,
        moyen: db.caisse_paiements.find((p) => p.ticket_id === t.id)?.moyen || null,
      })).reverse(),
    };
  }
  const lire = () => { if (!vue) vue = composer(); return vue; };

  function rejouer() {
    file = file.flatMap((e) => {
      if (e.etat !== 'attente') return [e];
      let etat;
      try {
        etat = classerRejeu(executerRpc(contexte('salle'), 'caisse_encaisser_hors_ligne', {
          p_client_uuid: e.clientUuid, p_etablissement_id: e.etablissementId, p_ticket_id: e.ticketId,
          p_paiements: e.paiements, p_geste_at: e.gesteAt, p_poste: e.poste, p_a_emporter: e.aEmporter,
        }), null);
      } catch (erreur) { etat = classerRejeu(null, erreur); }
      if (etat === 'rejoue') return [];
      return [etat === 'reessayer' ? e : { ...e, etat }];
    });
  }

  return {
    abonner(f) { abonnes.add(f); return () => abonnes.delete(f); },
    base: () => db,
    contexte,
    vue: lire,
    // Ce que montre la caisse : la même chose, figée à la dernière lecture
    // quand le réseau tombe, sans les tables dont la vente attend son envoi.
    vueCaisse() {
      if (!vueCaisse) {
        const lue = gelee || lire();
        vueCaisse = { ...lue, reseau, file, tickets: ticketsHorsFile(lue.tickets, file) };
      }
      return vueCaisse;
    },
    ouvrir: (tableId) => parLaCaisse((ctx) => {
      const r = executerRpc(ctx, 'caisse_ouvrir_ticket', { p_etablissement_id: MAISON, p_table_id: tableId, p_qui: 'passage', p_couverts: 2 });
      return { ticketId: r.ticket_id };
    }),
    ajouter: (ticketId, platId) => parLaCaisse((ctx) => {
      const p = CARTE.find((x) => x.id === platId);
      if (!p || !ticketOuvert(ticketId)) return refus("Ce ticket n’est plus ouvert.");
      const deja = lignesDe(ticketId).find((l) => l.plat_id === platId && l.statut === 'en_attente' && !l.note);
      if (deja) ctx.maj('caisse_lignes', deja, { quantite: deja.quantite + 1 });
      else {
        ctx.inserer('caisse_lignes', {
          ticket_id: ticketId, plat_id: platId, libelle: p.nom, prix_unitaire: p.prix, quantite: 1, suite: 1, statut: 'en_attente', note: null, options: [],
          offert: false, remise_montant: 0, envoye_at: null, envoye_par: null, annonce_at: null, reclame_at: null, pret_at: null, servi_at: null,
        });
      }
      return null;
    }),
    quantite: (ligneId, n) => parLaCaisse((ctx) => {
      const l = ligneDe(ligneId);
      if (!l || l.statut !== 'en_attente') return refus('Ce plat est déjà parti en cuisine.');
      if (n > 0) ctx.maj('caisse_lignes', l, { quantite: n }); else ctx.supprimer('caisse_lignes', l);
      return null;
    }),
    noter: (ligneId, texte) => parLaCaisse((ctx) => {
      const l = ligneDe(ligneId);
      if (!l || l.statut !== 'en_attente') return refus('Ce plat est déjà parti en cuisine.');
      ctx.maj('caisse_lignes', l, { note: String(texte || '').trim().slice(0, 120) || null });
      return null;
    }),
    envoyer: (ticketId) => parLaCaisse((ctx) => ({ envoyees: executerRpc(ctx, 'caisse_envoyer_bon', { p_ticket_id: ticketId, p_suite: 1 }).envoyees })),
    transferer: (ticketId, tableId) => parLaCaisse((ctx) => {
      const t = ticketOuvert(ticketId);
      if (!t) return refus("Ce ticket n’est plus ouvert.");
      if (db.caisse_tickets.some((x) => x.statut === 'ouvert' && x.table_id === tableId && x.id !== ticketId)) return refus('Cette table a déjà un ticket ouvert.');
      ctx.maj('caisse_tickets', t, { table_id: tableId });
      suivreTransfert(ctx, t);
      return null;
    }),
    encaisser(ticketId, moyen) {
      const affiche = this.vueCaisse().tickets.find((t) => t.id === ticketId);
      if (!affiche || !affiche.lignes.length) return refus("Vous n’avez rien à régler sur ce ticket.");
      const total = affiche.total;
      const paiements = [{ moyen, montant: total, recu: moyen === 'especes' ? total : null, pourboire: 0 }];
      if (!reseau) {
        const permis = peutEncaisserHorsLigne({ reglages: REGLAGES, ticket: affiche, paiements, terminaux: [], lectureTpe: 'sans' });
        if (!permis.ok) return refus(permis.raison);
        file = [...file, elementDeFile({
          clientUuid: uuid(), ticket: affiche, paiements, controle: preparerPaiements({ total, paiements }), userId: UIDS.salle, gesteAt: new Date().toISOString(),
        })];
        changer();
        return { ok: true, enAttente: true, total };
      }
      return parLaCaisse((ctx) => ({ total: executerRpc(ctx, 'caisse_encaisser', { p_ticket_id: ticketId, p_paiements: paiements }).total }));
    },
    // Le passe : prêt, ou rappelé en cuisine. Il garde son réseau.
    cocher(ligneId, pret) {
      const item = db.kds_order_items.find((i) => i.ls_line_key === `caisse:${ligneId}`);
      if (!item) return refus("Ce plat n’est pas au passe pour le moment.");
      executerRpc(contexte('cuisine'), 'kds_bump_item', { p_item_id: item.id, p_bumped: Boolean(pret) });
      changer();
      return { ok: true };
    },
    // La salle confirme un plat servi, ou revient dessus. Rien ne l'exige.
    servir(ligneId, oui) {
      const l = ligneDe(ligneId);
      if (!l || !l.pret_at || !ticketOuvert(l.ticket_id)) return refus("La cuisine n’a pas encore terminé ce plat.");
      Object.assign(l, oui ? { statut: 'servi', servi_at: new Date().toISOString() } : { statut: 'envoye', servi_at: null });
      changer();
      return { ok: true };
    },
    couperReseau() {
      if (!reseau) return;
      gelee = lire();
      reseau = false;
      changer();
    },
    retablirReseau() {
      if (reseau) return;
      reseau = true;
      gelee = null;
      rejouer();
      changer();
    },
    reinitialiser() {
      db = baseNeuve();
      file = [];
      reseau = true;
      gelee = null;
      changer();
    },
  };
}
