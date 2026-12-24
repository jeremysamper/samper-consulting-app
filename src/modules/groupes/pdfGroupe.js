import { parseLocalDate } from '../../utils/dateHelpers.js';
import { labelAllergene, sortAllergenes } from '../../utils/allergenes.js';
import {
  labelRegime, libelleFenetre, ligneDeSaison, ligneServieLe, lignesLibresRemplies, mentionPoste, metaSaison, saisonDeDate,
} from './choixMenu.js';
import { genreMoment, momentEnClair, postesDuDeroule, trierDeroule } from './deroule.js';
import { NUMERO_COMPLEMENTS, libelleDuGroupe, lignesParSection, metaType, motMenu, nomEvenement } from './typesGroupe.js';

// ─────────────────────────────────────────────────────────────────────────────
// Charges utiles des exports PDF du module Groupes. Construites à partir des
// DONNÉES, jamais du DOM : comme les autres PDF vectoriels de l'app, elles
// restent en français quelle que soit la langue affichée à l'écran.
//
// Le rendu lui-même vit dans le service partagé (pdfUtils.exportGroupeMenuPdf
// et pdfUtils.exportCommandePdf) : ce fichier ne connaît ni police ni couleur.
// ─────────────────────────────────────────────────────────────────────────────

const JOURS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const MOIS = [
  'janvier', 'février', 'mars', 'avril', 'mai', 'juin',
  'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre',
];

// « Samedi 3 octobre 2026 » : l'année compte, un mariage se réserve un an avant.
export function dateComplete(dateISO) {
  if (!dateISO) return '';
  const d = parseLocalDate(dateISO);
  const jour = JOURS[d.getDay()];
  return `${jour.charAt(0).toUpperCase() + jour.slice(1)} ${d.getDate()} ${MOIS[d.getMonth()]} ${d.getFullYear()}`;
}

const slugFichier = (s) => String(s || '')
  .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
  .slice(0, 40);

// Lignes d'une saison (celles de toute l'année comprises), par service. La
// mention dit le régime et la fenêtre : « végétarien, de mai à juin ».
function sectionsPdf(lignes, saison) {
  return lignesParSection((lignes || []).filter((l) => ligneDeSaison(l, saison))).map((s) => ({
    label: s.label,
    lignes: s.lignes.map((l) => ({
      libelle: l.libelle,
      description: l.description,
      mention: [
        labelRegime(l.regime).toLowerCase(),
        libelleFenetre(l),
        // Une pièce servie plusieurs fois se lit sur le menu : « 3 par personne ».
        Number(l.parPersonne) > 0 && Number(l.parPersonne) !== 1
          ? `${String(l.parPersonne).replace('.', ',')} par personne`
          : '',
      ].filter(Boolean).join(', '),
    })),
  }));
}

// Menu seul, imprimé depuis l'onglet Menus pour une saison : aucun bloc
// d'événement.
export function payloadMenuSeul({ typeGroupe, numero, menu, saison }) {
  const s = metaSaison(saison);
  return {
    payload: {
      titre: numero === NUMERO_COMPLEMENTS
        ? `${metaType(typeGroupe).label}, compléments`
        : `${metaType(typeGroupe).label}, menu n°${numero}`,
      sousTitre: saison ? `${s.label}, ${s.detail}` : '',
      menuNom: menu?.nom || '',
      menuDescription: menu?.description || '',
      sections: sectionsPdf(menu?.lignes || [], saison),
      blocs: [],
    },
    filename: `menu-${slugFichier(metaType(typeGroupe).label)}-${numero}${saison ? `-${saison}` : ''}.pdf`,
  };
}

// Plats réellement servis, avec leurs quantités : ce que la brigade produit.
function sectionsProduction(postes) {
  const parSection = new Map();
  (postes || []).forEach((p) => {
    if (!parSection.has(p.sectionLabel)) parSection.set(p.sectionLabel, []);
    parSection.get(p.sectionLabel).push({
      libelle: p.libelle,
      description: p.emprunt ? 'pris dans un autre menu' : '',
      mention: mentionPoste(p),
    });
  });
  return [...parSection.entries()].map(([label, lignes]) => ({ label, lignes }));
}

// Fiche d'un groupe réservé : menu + tout ce que la brigade doit savoir. Avec
// des choix enregistrés, la fiche porte les plats choisis et leurs quantités ;
// sans, le menu de la saison du groupe. Menu ajusté au devis : `menu` est le
// menu vendu (sans ses plats retirés), un bloc dit ce qui a changé et les
// menus servis à part (enfants) suivent le menu de la saison.
export function payloadFicheGroupe({ groupe, menu, production, ajuste = null, servis = [] }) {
  const allergenes = sortAllergenes(groupe.allergenesIds || []).map(labelAllergene);
  const blocs = [];
  // Le déroulé d'abord : l'heure de chaque moment, son lieu, son nombre.
  const moments = trierDeroule(groupe.deroule);
  if (moments.length) blocs.push({ label: 'Déroulé', texte: moments.map((m) => momentEnClair(m, { nbGroupe: groupe.nbPax })).join('\n') });
  // Ses plats se lisent dans l'ordre de la journée : l'apéritif avant le menu.
  const auRepas = moments.findIndex((m) => ['repas', 'brunch'].includes(genreMoment(m.titre)));
  const avantLeMenu = new Set(moments.slice(0, Math.max(0, auRepas)).map((m) => m.id));
  const ecrits = postesDuDeroule(groupe);
  const platsAvant = sectionsProduction(ecrits.filter((p) => avantLeMenu.has(p.moment)));
  const platsApres = sectionsProduction(ecrits.filter((p) => !avantLeMenu.has(p.moment)));
  if (allergenes.length || groupe.allergiesNote) {
    blocs.push({
      label: 'Allergies et régimes',
      accroche: allergenes.join(', '),
      texte: groupe.allergiesNote || '',
      alerte: true,
    });
  }
  if (production?.aChoisir?.length) {
    blocs.push({
      label: 'Choix à recevoir',
      texte: `Il vous reste à choisir ${production.aChoisir.join(', ')}.`,
      alerte: true,
    });
  }
  if (ajuste) {
    const changes = [
      ajuste.retires?.length ? `Retiré : ${ajuste.retires.map((l) => l.libelle).join(', ')}.` : '',
      ajuste.ajouts?.length ? `Ajouté : ${ajuste.ajouts.map((l) => l.libelle).join(', ')}.` : '',
    ].filter(Boolean).join(' ');
    blocs.push({ label: `Menu ajusté au devis ${ajuste.devisNumero || ''}`.trim(), texte: changes || 'Menu vendu au devis.' });
  }
  if (groupe.modifications) {
    blocs.push({ label: 'Modifications du menu', texte: groupe.modifications });
  }
  const demandes = lignesLibresRemplies(groupe.choix).map((l) => l.libelle.trim()).filter(Boolean);
  if (demandes.length) {
    blocs.push({ label: 'Demandes spéciales', texte: demandes.join('\n') });
  }
  if (groupe.commentaires) {
    blocs.push({ label: 'Commentaires', texte: groupe.commentaires });
  }

  const vegetariens = Number(groupe.nbVegetariens) || 0;
  const enfants = Number(groupe.nbEnfants) || 0;
  const detailConvives = [
    vegetariens ? `${vegetariens} végé.` : '',
    enfants ? `${enfants} enf.` : '',
  ].filter(Boolean).join(', ');
  const cellules = [
    { k: 'Date', v: dateComplete(groupe.dateEvenement) },
    ...(groupe.heure ? [{ k: 'Heure', v: groupe.heure.replace(':', 'h') }] : []),
    { k: 'Couverts', v: `${groupe.nbPax} pax${detailConvives ? `, ${detailConvives}` : ''}` },
    { k: 'Client', v: groupe.nom },
  ];

  const avecChoix = (production?.postes || []).length > 0;
  const saison = saisonDeDate(groupe.dateEvenement);
  return {
    payload: {
      titre: [nomEvenement(groupe), motMenu(groupe)].filter(Boolean).join(', '),
      sousTitre: saison ? `${metaSaison(saison).label}, ${metaSaison(saison).detail}` : '',
      cellules,
      menuNom: menu?.nom || '',
      menuDescription: avecChoix ? '' : (menu?.description || ''),
      sections: [...platsAvant, ...(avecChoix
        ? sectionsProduction(production.postes)
        : [
          ...sectionsPdf((menu?.lignes || []).filter((l) => ligneServieLe(l, groupe.dateEvenement)), saison),
          ...(servis || []).filter((m) => m.nombre > 0).map((m) => ({
            label: `${m.nom}, ${m.nombre} couvert${m.nombre > 1 ? 's' : ''}`,
            lignes: m.lignes.filter((l) => ligneServieLe(l, groupe.dateEvenement)).map((l) => ({ libelle: l.libelle, description: '', mention: '' })),
          })).filter((x) => x.lignes.length),
        ]), ...platsApres],
      blocs,
    },
    filename: `groupe-${groupe.dateEvenement}-${slugFichier(groupe.nom)}.pdf`,
  };
}

// En-tête de la liste de courses d'un groupe.
export function enTeteCourses(groupe) {
  // Le sous-titre tient sur UNE ligne centrée : un nom de société à rallonge
  // est raccourci ('...' ASCII, jsPDF ne rend pas le caractère ellipse).
  const nom = String(groupe.nom || '');
  const nomCourt = nom.length > 42 ? `${nom.slice(0, 39).trimEnd()}...` : nom;
  return {
    titre: 'Liste de courses',
    sousTitre: `${libelleDuGroupe(groupe)}, ${nomCourt}, ${groupe.nbPax} pax, ${dateComplete(groupe.dateEvenement)}`,
    filename: `courses-${groupe.dateEvenement}-${slugFichier(groupe.nom)}.pdf`,
  };
}
