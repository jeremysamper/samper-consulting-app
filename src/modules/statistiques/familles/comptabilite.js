// Famille Comptabilité du catalogue des Statistiques : chaque mesure lit un
// chiffre de la synthèse d'une période (syntheseCompta.js), rendue pour chaque
// tranche par syntheseDe de useCompta, avec les ventes, le personnel et la
// TVA de la Comptabilité. Sans React ni service.
//
// Trois particularités de l'écran d'origine, gardées telles quelles :
//   - le hors TVA s'arrondit sur le total de chaque taux : la somme des points
//     peut s'écarter du total de quelques centimes, et le tableau le dit ;
//   - la marge brute et le résultat sont des soldes : sans coût matière connu
//     (un jour sans facture), la synthèse rend « n/a ». Ils se recalculent
//     donc sur chaque pas comme un taux et ne s'additionnent pas ;
//   - le coût du personnel n'est lu que pour la direction (`reserve`) ; pour
//     les autres le résultat reste « avant personnel », comme dans le module.
// Une valeur inconnue vaut null (« n/a »), jamais 0.

const pct = (v) => (v == null ? null : v / 100);

export const familleComptabilite = {
  id: 'comptabilite',
  libelle: 'Comptabilité',
  journee: 'La date retenue est celle de la vente saisie ou clôturée.',
  calculer(donnees, tranches) {
    return tranches.map((t) => ({ ...donnees.syntheseDe({ type: 'libre', debut: t.debut, fin: t.fin }), debut: t.debut, fin: t.fin }));
  },
  mesures: [
    {
      id: 'comptabilite.ca_ttc', libelle: 'Ventes TVA comprise', unite: 'chf', nature: 'flux',
      valeur: (p) => p.ventes?.ttc ?? null,
      ventilations: [{ id: 'taux', libelle: 'Par taux de TVA', parts: (p) => (p.ventes?.parTaux || []).map((t) => ({ cle: `t${t.taux}`, libelle: `${String(t.taux).replace('.', ',')} %`, brut: true, valeur: t.ttc })) }],
      phrase: 'Ventes du jour en caisse ou saisies à la main, notes de séjour comprises.',
    },
    {
      id: 'comptabilite.ca_ht', libelle: 'Chiffre d\'affaires hors TVA', unite: 'chf', nature: 'flux',
      valeur: (p) => p.ca,
      phrase: 'Vos ventes sont présentées hors TVA. Les arrondis peuvent entraîner un écart de quelques centimes.',
    },
    {
      id: 'comptabilite.matiere', libelle: 'Coût matière', unite: 'chf', nature: 'flux',
      valeur: (p) => p.matiere?.ht ?? null,
      phrase: 'Retrouvez vos achats hors TVA à la date de chaque facture.',
    },
    {
      id: 'comptabilite.matiere_pct', libelle: 'Coût matière en % du chiffre', unite: 'pct', nature: 'taux',
      valeur: (p) => pct(p.ratios?.matierePct),
      phrase: 'Divisez votre coût matière par votre chiffre d’affaires hors TVA.',
    },
    {
      id: 'comptabilite.marge_brute', libelle: 'Marge brute', unite: 'chf', nature: 'taux',
      valeur: (p) => p.margeBrute,
      phrase: 'Retirez votre coût matière du chiffre d’affaires hors TVA. Sans vente ou sans facture, vous verrez « n/a ».',
    },
    {
      id: 'comptabilite.charges', libelle: 'Charges fixes hors TVA', unite: 'chf', nature: 'flux',
      valeur: (p) => p.charges,
      phrase: 'Les charges fixes que vous avez saisies sont réparties par jour.',
    },
    {
      id: 'comptabilite.personnel', libelle: 'Coût du personnel estimé', unite: 'chf', nature: 'flux', reserve: 'direction',
      valeur: (p) => p.personnel,
      phrase: 'Estimation réservée à la direction. Le calcul inclut les heures pointées, les salaires et les charges sociales.',
    },
    {
      id: 'comptabilite.personnel_pct', libelle: 'Coût du personnel en % du chiffre', unite: 'pct', nature: 'taux', reserve: 'direction',
      valeur: (p) => pct(p.ratios?.personnelPct),
      phrase: 'Direction uniquement. Divisez le coût estimé du personnel par le chiffre d’affaires hors TVA.',
    },
    {
      id: 'comptabilite.tva_estimee', libelle: 'TVA estimée à payer', unite: 'chf', nature: 'flux',
      valeur: (p) => p.tvaEstimee ?? null,
      phrase: 'Le calcul dépend de votre méthode. La TVA des achats est déduite de celle des ventes. Avec la dette fiscale nette, le taux prévu s’applique. Les arrondis peuvent créer un écart de quelques centimes.',
    },
    {
      id: 'comptabilite.resultat', libelle: 'Résultat estimé', unite: 'chf', nature: 'taux',
      valeur: (p) => p.resultat,
      phrase: 'La marge brute est diminuée des charges fixes. La direction voit aussi la déduction du coût estimé du personnel.',
    },
  ],
};
