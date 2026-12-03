// Taux de TVA de la démo : les mêmes lignes que la migration
// 20261202_devis_moteur_tva (section 3), au format de la base. Un test
// (src/services/tva.test.mjs) relit la migration et refuse tout écart.
export const TVA_TAUX = [
  { id: 'tva-ch-normal-2018', pays: 'CH', code: 'CH-NORMAL', libelle: 'Taux normal', taux: 7.7, nature: 'imposable', valable_du: '2018-01-01', valable_au: '2023-12-31' },
  { id: 'tva-ch-normal-2024', pays: 'CH', code: 'CH-NORMAL', libelle: 'Taux normal', taux: 8.1, nature: 'imposable', valable_du: '2024-01-01', valable_au: null },
  { id: 'tva-ch-reduit-2018', pays: 'CH', code: 'CH-REDUIT', libelle: 'Taux réduit', taux: 2.5, nature: 'imposable', valable_du: '2018-01-01', valable_au: '2023-12-31' },
  { id: 'tva-ch-reduit-2024', pays: 'CH', code: 'CH-REDUIT', libelle: 'Taux réduit', taux: 2.6, nature: 'imposable', valable_du: '2024-01-01', valable_au: null },
  { id: 'tva-ch-hebergement-2018', pays: 'CH', code: 'CH-HEBERGEMENT', libelle: 'Taux spécial hébergement', taux: 3.7, nature: 'imposable', valable_du: '2018-01-01', valable_au: '2023-12-31' },
  { id: 'tva-ch-hebergement-2024', pays: 'CH', code: 'CH-HEBERGEMENT', libelle: 'Taux spécial hébergement', taux: 3.8, nature: 'imposable', valable_du: '2024-01-01', valable_au: null },
  { id: 'tva-ch-exonere-2018', pays: 'CH', code: 'CH-EXONERE', libelle: 'Exonéré', taux: 0, nature: 'exonere', valable_du: '2018-01-01', valable_au: null },
  { id: 'tva-ch-exclu-2018', pays: 'CH', code: 'CH-EXCLU', libelle: 'Exclu du champ de la TVA', taux: 0, nature: 'exclu', valable_du: '2018-01-01', valable_au: null },
];
