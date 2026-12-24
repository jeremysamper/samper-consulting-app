// Demandes de groupe de la démo (table groupe_demandes) : une visite aujourd'hui
// pour un mariage, un séminaire dont les dates sont gardées, un anniversaire
// commencé par un collègue, un club à rappeler demain. Personnes et numéros
// inventés.
import { fusionner, nouvelleDemande, versBase } from '../../modules/groupes/demande/demande.js';
import { ETAB, jour, jourSemaine, instant } from './base.js';

// Le premier `voulu` (0 = dimanche) à partir de `decalage` jours.
const prochain = (voulu, decalage) => jour(decalage + ((voulu - jourSemaine(jour(decalage)) + 7) % 7));
const jourLu = (date, fin = null) => ({ date, fin, jourDit: null });

function demande(n, { statut, echeance = null, heure = null, rdv = false, auteur, il, note, lu }) {
  const d = fusionner({ ...nouvelleDemande({ id: `00000000-0000-4000-9000-00000000000${n}`, auteur }), note }, lu);
  return {
    ...versBase({ ...d, statut, rdv, echeanceDate: echeance, echeanceHeure: heure }, ETAB),
    created_by: 'demo-hote', created_at: instant(jour(-il), '10:20'), updated_at: instant(jour(-il), '10:26'),
  };
}

export function genererDemandesGroupes() {
  const mariage = prochain(6, 168);
  const mardi = prochain(2, 34);
  return [
    demande(1, {
      statut: 'a_rappeler', rdv: true, echeance: jour(0), heure: '14:00', auteur: 'Chloé', il: 2,
      note: "Mariage un samedi de juin, 45 à 55 personnes, cocktail dehors s'il fait beau.\nMme Favre 079 000 21 43, elle vient visiter avec ses parents. Elle demande si on peut danser et où garer un car.",
      lu: {
        type: 'mariage', dates: [jourLu(mariage)], nbMin: 45, nbMax: 55, nom: 'Mme Favre', telephone: '079 000 21 43',
        demandes: ['Où garer un car ?'], reste: ["cocktail dehors s'il fait beau"],
      },
    }),
    demande(2, {
      statut: 'option', echeance: jour(3), auteur: 'Marc', il: 4,
      note: 'Fiduciaire du Rhône, séminaire deux jours de suite, 25 personnes dès 8h30, déjeuner sur place, écran et wifi. rh@exemple.test 027 000 45 10',
      lu: {
        type: 'seminaire', dates: [jourLu(mardi, jour(1, mardi))], heure: '08:30', nbMin: 25, nbMax: 25,
        nom: 'Fiduciaire du Rhône', telephone: '027 000 45 10', email: 'rh@exemple.test', reste: ['écran et wifi'],
      },
    }),
    demande(3, {
      statut: 'en_cours', auteur: 'Chloé', il: 0,
      note: '70 ans de son papa, une surprise, une trentaine, plutôt un dimanche midi. M. Monnet 079 000 87 12',
      lu: {
        type: 'anniversaire', age: 70, surprise: true, moment: 'midi', nbMin: 30, nbMax: 30, nom: 'M. Monnet', telephone: '079 000 87 12',
        reste: ['plutôt un dimanche midi'],
      },
    }),
    demande(4, {
      statut: 'a_rappeler', echeance: jour(1), heure: '10:00', auteur: 'Marc', il: 1,
      note: 'Ski-club des Crêtes, repas de fin de saison, 38 personnes, un samedi soir. Mme Theytaz 079 000 66 20, à rappeler quand la date est votée',
      lu: {
        type: 'groupe', dates: [jourLu(prochain(6, 100))], heure: '19:00', moment: 'soir', nbMin: 38, nbMax: 38,
        nom: 'Mme Theytaz', telephone: '079 000 66 20', reste: ['ski-club des Crêtes, repas de fin de saison'],
      },
    }),
  ];
}
