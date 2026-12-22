// Seconde maison fictive de la démo (lot 02 du panel, 25.11.2026), semée
// seulement avec ?maisons=2 : de quoi reprendre ses réglages dans la Brasserie
// Démo. Ses réglages diffèrent de ceux de la Brasserie ; sa mise en place
// aussi, pour montrer une section qui ne se reprend pas.
// Bons cadeaux sans la caisse (06.12.2026) : l'Auberge encaisse sur sa propre
// caisse (pas de Caisse Jouanet) et tient ses bons dans le module Bons
// cadeaux ; trois bons y sont semés, vendus et débités hors caisse.
import { ETABLISSEMENT } from './base.js';
import { zurichAjouterJours } from '../../utils/zurichTime.js';

export const ETAB_2 = 'etab-demo-2';
const LE = '2026-03-01T08:00:00Z';

export const ETABLISSEMENT_2 = {
  ...ETABLISSEMENT,
  id: ETAB_2,
  nom: 'Auberge Démo',
  type: 'Restaurant',
  adresse: 'Rue du Bourg 4, 1950 Sion',
  email: 'contact@auberge-demo.ch',
  notes: 'Seconde maison de démonstration, données fictives.',
  modules_actifs: [...ETABLISSEMENT.modules_actifs.filter((m) => m !== 'caisse'), 'bons_cadeaux'],
};

export function reglagesSecondeMaison() {
  return {
    reglages_maison: [{
      etablissement_id: ETAB_2,
      fermetures: {
        jours_fermes: [1, 2],
        services_fermes: { 7: ['soir'] },
        periodes: [{ du: '2027-01-04', au: '2027-01-17', motif: "Vacances d'hiver" }],
      },
      // La borne seulement là-bas : elle ne doit jamais passer à la Brasserie.
      pointage: { arrondi_min: 5, avance: 'prevue', cloture_auto_h: 12, borne_seulement: true },
      menu: { v: 2, categories: [], espaces: { v: 3, actif: true } },
      updated_at: LE,
    }],
    objectifs_maison: [{
      etablissement_id: ETAB_2,
      objectifs: { matiere_pct: 28, personnel_pct: 35, ca_mensuel_ht: null },
      updated_at: LE,
    }],
    reglages_modules: [
      {
        module: 'pertes',
        config: { motifs: ['DLC dépassée', 'Surproduction', 'Casse', 'Retour client', 'Repas du personnel'], valideurs: ['consultant', 'patron', 'resp_cuisine'] },
      },
      {
        module: 'groupes',
        config: {
          delai_alerte_jours: 21,
          statuts: { a_lire: { libelle: 'Nouveau' }, lu: { libelle: 'Lu', actif: false }, pret: { libelle: 'Prêt' } },
          types_actifs: ['mariage', 'seminaire', 'groupe'],
        },
      },
      { module: 'kds', config: { son: false, attention_minutes: 9, retard_minutes: 15 } },
      { module: 'mep', config: { postes: ['Garde-manger', 'Rôtisserie'] } },
    ].map((r) => ({ etablissement_id: ETAB_2, updated_at: LE, updated_by: 'demo-patron', ...r })),
  };
}

// Trois bons de l'Auberge, datés depuis le jour de la démo : un bon entier,
// un bon débité une fois, un bon épuisé. Lignes du registre hors caisse, sans
// jour d'exploitation, avec la référence du ticket de la maison.
export function bonsSecondeMaison(jour) {
  const le = (n, h = '11:30') => `${zurichAjouterJours(jour, n)}T${h}:00Z`;
  const dans2ans = zurichAjouterJours(jour, 730);
  const bon = (id, code, montant, solde, nom, telephone, emis, statut = 'actif') => ({
    id, etablissement_id: ETAB_2, code, montant_initial: montant, solde, nom, telephone, message: null,
    valable_jusqu_au: dans2ans, statut, emis_par: 'demo-patron', emis_at: emis, created_at: emis, updated_at: emis,
    annule_par: null, annule_at: null, annule_motif: null,
  });
  const mvt = (id, bonId, genre, montant, at, ref, extra = {}) => ({
    id, bon_id: bonId, etablissement_id: ETAB_2, genre, montant, moyen: genre === 'emission' ? 'autre' : null,
    libelle: genre === 'emission' ? 'Caisse de la maison' : null, jour_exploitation: null, ticket_id: null, detail: null,
    externe: true, ref_externe: ref, origine_id: null, par: 'demo-patron', created_at: at, ...extra,
  });
  const b1 = '00000000-0000-4000-8000-0000000b0001';
  const b2 = '00000000-0000-4000-8000-0000000b0002';
  const b3 = '00000000-0000-4000-8000-0000000b0003';
  return {
    caisse_bons_cadeaux: [
      bon(b1, 'K7M2-Q9TX', 100, 100, 'Claire Morand', '079 412 55 10', le(-2, '16:10')),
      bon(b2, 'H4PW-3RDN', 150, 62.5, 'Famille Rey', '078 233 18 40', le(-20, '17:45')),
      bon(b3, 'T8BC-6VMA', 50, 0, 'Luc Favre', '076 501 22 93', le(-45, '12:05'), 'epuise'),
    ],
    caisse_bons_cadeaux_mouvements: [
      mvt('00000000-0000-4000-8000-0000000b1001', b1, 'emission', 100, le(-2, '16:10'), 'A-20418'),
      mvt('00000000-0000-4000-8000-0000000b1002', b2, 'emission', 150, le(-20, '17:45'), 'A-20177'),
      mvt('00000000-0000-4000-8000-0000000b1003', b2, 'utilisation', 87.5, le(-1, '20:40'), 'A-20452'),
      mvt('00000000-0000-4000-8000-0000000b1004', b3, 'emission', 50, le(-45, '12:05'), null),
      mvt('00000000-0000-4000-8000-0000000b1005', b3, 'utilisation', 50, le(-30, '13:20'), 'A-19980'),
    ],
  };
}
