import { ETAB, aujourdhui, instant } from './base.js';
import { zurichAjouterJours } from '../../utils/zurichTime.js';

// Notes de frais de la démo (18.12.2026) : trois à traiter, quatre traitées,
// saisies par la direction et le chef. Sans photo : la démo ne sert aucun
// fichier (les vignettes montrent le picto du ticket).
const ID = (n) => `00000000-0000-4000-8000-0000000007${String(n).padStart(2, '0')}`;

export function genererNotesFrais() {
  const jour = (n) => zurichAjouterJours(aujourdhui(), n);
  const note = (n, { j, montant, libelle, par, traiteJ = null, traitePar = 'demo-patron' }) => ({
    id: ID(n),
    etablissement_id: ETAB,
    montant,
    date_ticket: jour(j),
    libelle,
    photo_path: null,
    statut: traiteJ == null ? 'a_traiter' : 'traite',
    cree_par: par,
    cree_le: instant(jour(j), '16:10'),
    traite_par: traiteJ == null ? null : traitePar,
    traite_le: traiteJ == null ? null : instant(jour(traiteJ), '09:30'),
    modifie_le: instant(jour(traiteJ == null ? j : traiteJ), '09:30'),
  });
  return [
    note(1, { j: -1, montant: 38.6, libelle: 'Marché, herbes fraîches', par: 'demo-chef' }),
    note(2, { j: -2, montant: 64.9, libelle: 'Fleurs de la salle', par: 'demo-patron' }),
    note(3, { j: -4, montant: 12.5, libelle: 'Parking du fournisseur', par: 'demo-chef' }),
    note(4, { j: -9, montant: 85.3, libelle: 'Migros, dépannage crème', par: 'demo-chef', traiteJ: -6 }),
    note(5, { j: -12, montant: 129, libelle: 'Couteau d\'office', par: 'demo-chef', traiteJ: -6 }),
    note(6, { j: -15, montant: 42.2, libelle: 'Bougies des tables', par: 'demo-patron', traiteJ: -13 }),
    note(7, { j: -20, montant: 18.4, libelle: 'Poste, envoi des bons', par: 'demo-patron', traiteJ: -13 }),
  ];
}
