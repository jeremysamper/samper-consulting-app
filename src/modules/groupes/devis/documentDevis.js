import { centimes, centimesLigne, dateFr, francs, libelleTaux, planTranches } from '../facturation/calculs.js';
import { emetteurPdf, lignesClient, objetDocument } from '../facturation/documents.js';
import { lignesParSection, plurielSection } from '../typesGroupe.js';
import { libelleCategorie } from './catalogue.js';
import { calculer, contenuALOuverture, normaliser } from './gestes.js';
import { CONVIVES, UNITES } from './referentiel.js';
import { affichageDe, varianteAffichee } from './variantes.js';

// ═══════════════════════════════════════════════════════════════════════════
// Document client d'un devis v2 (lot 5, plan 2.10) : ce que le PDF dessine,
// construit depuis les données et le moteur, jamais depuis l'écran. Pur :
// pdf.js (exportDocumentGroupePdf) ne fait que poser ce qui est rendu ici.
//
// Toujours : émetteur, client, événement (date, lieu, convives), numéro et
// version ; blocs par catégorie, détail des menus (plats gardés seulement) ;
// options non retenues à part, avec leur montant, hors total ; récapitulatif
// de la TVA par taux, taxes et débours, total ; acompte et solde ; conditions,
// validité, notes pour le client. Jamais les notes internes (devis.notes, ni
// noteInterne d'une ligne) : aucun champ de ce fichier ne les lit.
// Un devis v1 (sans contenu) garde le document d'avant (payloadDevis).
// ═══════════════════════════════════════════════════════════════════════════

const liste = (v) => (Array.isArray(v) ? v.filter(Boolean) : []);
const somme = (valeurs) => francs(valeurs.reduce((s, v) => s + centimes(v), 0));
const pluriel = (n, mot) => (n > 1 ? mot : mot.replace(/s$/, ''));
const nombre = (q) => String(Number(q) || 0).replace('.', ',');
const uniteDe = (id) => UNITES.find((u) => u.id === id)?.label || '';

// « Devis DEV-2026-0012, version 3 ».
export const titreDevis = (devis, version) => {
  const base = `Devis ${devis?.numero || ''}`.trim();
  return Number(version) >= 1 ? `${base}, version ${Number(version)}` : base;
};

function lignesEvenement(devis, contenu, etablissementNom) {
  const quand = devis.dateEvenement ? `Le ${dateFr(devis.dateEvenement)}${devis.heure ? ` à ${devis.heure}` : ''}` : '';
  const c = contenu.convives || {};
  const convives = CONVIVES.filter((x) => Number(c[x.id]) > 0)
    .map((x) => `${c[x.id]} ${pluriel(Number(c[x.id]), x.label.toLowerCase())}`)
    .join(', ');
  return [quand, etablissementNom ? `Lieu : ${etablissementNom}` : '', convives ? `Convives : ${convives}` : ''].filter(Boolean);
}

// Les lignes d'un bloc telles que le document les montre : la ligne (montant
// brut), puis sa remise et son offert s'il y en a, comme la projection.
function lignesDuBloc(bloc, parLigne, affichage) {
  const sortie = [];
  const pousser = (l, calc, extra = {}) => {
    if (!calc) return;
    const retenue = calc.option === 'retenue';
    const detail = [String(l.detail || '').trim(), retenue ? 'Option retenue' : ''].filter(Boolean).join(', ');
    sortie.push({
      libelle: String(l.libelle || '').trim(), detail, quantite: calc.quantite, unite: uniteDe(l.unite),
      prixUnitaire: calc.prixUnitaire, tvaTaux: calc.nature === 'imposable' ? calc.tvaTaux : 0, montant: calc.brut, ...extra,
    });
    if (calc.remise) sortie.push({ libelle: `Remise sur ${l.libelle}`, detail: '', sous: true, montant: calc.remise, tvaTaux: calc.tvaTaux });
    if (calc.offert) sortie.push({ libelle: `Offert : ${l.libelle}`, detail: '', sous: true, montant: calc.offert, tvaTaux: calc.tvaTaux });
  };
  // Forfait mixte (lot 6) : une seule ligne, au prix du forfait ; le taux de
  // chaque composant ne se lit qu'au récapitulatif de la TVA.
  if (bloc.type === 'forfait') {
    const calcs = liste(bloc.composants).map((c) => parLigne.get(`${bloc.id}-${c.id}`)).filter(Boolean);
    if (!calcs.length || !calcs[0].compte) return { lignes: [], plats: [] };
    const premier = calcs[0];
    const montant = calcs.reduce((s, c) => s + centimes(c.brut), 0);
    const taux = [...new Set(calcs.map((c) => (c.nature === 'imposable' ? c.tvaTaux : 0)))];
    const prix = premier.forfaitPrix ?? 0;
    const quantite = premier.forfaitQuantite ?? 1;
    const juste = centimesLigne({ quantite, prixUnitaire: prix }) === montant;
    const retenue = premier.option === 'retenue';
    return {
      lignes: [{
        libelle: String(bloc.titre || '').trim() || 'Forfait',
        detail: [String(bloc.detail || '').trim(), retenue ? 'Option retenue' : ''].filter(Boolean).join(', '),
        quantite: juste ? quantite : 1,
        unite: bloc.prix?.mode === 'global' ? '' : uniteDe('personne'),
        prixUnitaire: juste ? prix : francs(montant),
        tvaTaux: taux.length === 1 ? taux[0] : 0,
        ...(taux.length > 1 ? { tvaTexte: 'mixte' } : {}),
        montant: francs(montant),
      }],
      plats: [],
    };
  }
  if (bloc.type === 'menu') {
    const calc = parLigne.get(bloc.id);
    if (!calc || !calc.compte) return { lignes: [], plats: [] };
    const plats = affichage.detailMenus
      ? lignesParSection(liste(bloc.plats).filter((p) => !p.retire)).map((r) => ({
        section: plurielSection(r.id), plats: r.lignes.map((p) => String(p.libelle || '').trim()).filter(Boolean),
      })).filter((r) => r.plats.length)
      : [];
    pousser({ libelle: bloc.titre || 'Menu', detail: bloc.detail || '', unite: 'personne' }, calc);
    return { lignes: sortie, plats };
  }
  liste(bloc.lignes).forEach((l) => {
    const calc = parLigne.get(l.id);
    if (!calc || !calc.compte) return;
    if (!String(l.libelle || '').trim() && !calc.brut) return;
    pousser(l, calc);
  });
  return { lignes: sortie, plats: [] };
}

/**
 * Charge utile du PDF v2. Rend null quand le devis n'est pas un v2 ou ne se
 * calcule pas (l'appelant garde alors le document d'avant ou refuse).
 *   varianteId : la variante à imprimer (sinon la retenue, sinon la première)
 *   version    : le numéro imprimé (version_courante, ou celui de la version
 *                ouverte en lecture)
 */
export function payloadDevisV2(devis, {
  reglages = {}, etablissementNom = '', taux = [], date = null, varianteId = null, version = null, categories = [],
} = {}) {
  if (!devis?.contenu || devis.contenu.v !== 2) return null;
  const complet = normaliser(contenuALOuverture(devis));
  const vid = varianteAffichee(complet, varianteId);
  const plusieurs = complet.variantes.length > 1;
  const contenu = plusieurs ? { ...complet, varianteRetenue: vid } : complet;
  const calcul = calculer(contenu, { taux, date });
  if (!calcul || calcul.erreurs.length || !calcul.lignes) return null;
  const affichage = affichageDe(complet);
  const parLigne = new Map(calcul.lignesCalculees.map((x) => [x.ligneId, x]));
  const parBloc = new Map(calcul.blocs.map((b) => [b.id, b.total]));
  const variante = complet.variantes.find((v) => v.id === vid);
  const blocs = variante.blocs.map((id) => complet.blocs.find((b) => b.id === id)).filter(Boolean);

  // Blocs rangés par catégorie, dans l'ordre de leur première apparition.
  const categoriesDoc = [];
  blocs.forEach((b) => {
    const { lignes, plats } = lignesDuBloc(b, parLigne, affichage);
    if (!lignes.length) return;
    const cle = b.categorieId || '';
    let cat = categoriesDoc.find((c) => c.cle === cle);
    if (!cat) {
      cat = { cle, nom: libelleCategorie(b.categorieId, categories) || 'Autres prestations', blocs: [] };
      categoriesDoc.push(cat);
    }
    cat.blocs.push({ titre: String(b.titre || '').trim(), total: parBloc.get(b.id) ?? 0, lignes, plats });
  });
  categoriesDoc.forEach((c) => { c.total = somme(c.blocs.map((b) => b.total)); delete c.cle; });

  // Options non retenues : hors du total, avec leur montant (net).
  const options = calcul.optionsHorsTotal.map((o) => ({ libelle: o.libelle || 'Option', montant: o.montant }));

  const assujetti = reglages?.assujettiTva !== false;
  // Par taux, base = TTC du taux, ht = base hors taxe, dans les deux modes.
  const recapTva = assujetti ? calcul.parTaux.map((g) => ({ libelle: libelleTaux(g.taux), ht: g.ht, tva: g.tva, ttc: g.base })) : [];
  const ht = calcul.prixMode === 'ht';
  const sansTva = [
    calcul.exclu ? { libelle: 'Exclu du champ de la TVA', montant: calcul.exclu } : null,
    calcul.exonere ? { libelle: 'Exonéré de TVA', montant: calcul.exonere } : null,
    calcul.horsTva ? { libelle: 'Hors TVA', montant: calcul.horsTva } : null,
    calcul.taxes ? { libelle: 'Taxes, sans TVA', montant: calcul.taxes } : null,
    calcul.debours ? { libelle: 'Débours, sans TVA', montant: calcul.debours } : null,
  ].filter(Boolean);
  const pct = Number(reglages?.acomptePct) || 0;
  const tranches = pct > 0 && calcul.total > 0 ? planTranches('acompte_solde', calcul.total, { pct }) : null;
  const remiseLibelle = String(complet.remiseGlobale?.libelle || '').trim() || 'Remise globale';

  return {
    v: 2,
    titre: titreDevis(devis, version),
    objet: objetDocument(devis),
    meta: [`Du ${dateFr(devis.dateDevis)}`, devis.valideJusqu ? `valable jusqu'au ${dateFr(devis.valideJusqu)}` : ''].filter(Boolean).join(', '),
    emetteur: emetteurPdf(reglages, etablissementNom),
    client: { nom: devis.clientNom, lignes: lignesClient(devis) },
    evenement: lignesEvenement(devis, complet, etablissementNom),
    variante: plusieurs ? variante.nom || '' : '',
    affichage,
    categories: categoriesDoc,
    remiseGlobale: calcul.remiseGlobale ? { libelle: remiseLibelle, montant: calcul.remiseGlobale } : null,
    total: calcul.total,
    tva: calcul.tva,
    // Prix hors taxes (lot 6) : montants du tableau HT, total = TTC dû.
    ...(ht ? { prixMode: 'ht', totalHt: calcul.totalHt } : {}),
    assujettiTva: assujetti,
    recapTva,
    sansTva,
    acompte: tranches ? { libelle: `Acompte demandé, ${String(pct).replace('.', ',')} %`, montant: tranches[0].montant, solde: tranches[1].montant } : null,
    options,
    conditions: devis.conditions || reglages?.conditions || '',
    validite: devis.valideJusqu ? `Ce devis est valable jusqu'au ${dateFr(devis.valideJusqu)}.` : '',
    notesClient: String(complet.notesClient || '').trim(),
  };
}

// PDF comparatif : une page qui compare les totaux, puis chaque variante.
export function payloadComparatif(devis, opts = {}) {
  if (!devis?.contenu || devis.contenu.v !== 2) return null;
  const complet = normaliser(contenuALOuverture(devis));
  if (complet.variantes.length < 2) return null;
  const documents = complet.variantes.map((v) => payloadDevisV2(devis, { ...opts, varianteId: v.id }));
  if (documents.some((d) => !d)) return null;
  return {
    v: 2,
    comparatif: true,
    titre: titreDevis(devis, opts.version),
    objet: objetDocument(devis),
    meta: 'Comparatif des variantes',
    emetteur: documents[0].emetteur,
    client: documents[0].client,
    evenement: documents[0].evenement,
    assujettiTva: documents[0].assujettiTva,
    variantes: complet.variantes.map((v, i) => ({ nom: v.nom || `Variante ${i + 1}`, total: documents[i].total, tva: documents[i].tva })),
    documents,
  };
}

// Texte du document, ligne par ligne : ce que les tests relisent (options hors
// total, notes internes absentes, version imprimée) sans dessiner.
export function texteDuDocument(p) {
  if (!p) return '';
  if (p.comparatif) return [p.titre, p.objet, ...p.variantes.map((v) => `${v.nom} ${v.total}`), ...p.documents.map(texteDuDocument)].join('\n');
  return [
    p.titre, p.objet, p.meta, p.emetteur?.nom, ...liste(p.emetteur?.lignes), p.client?.nom, ...liste(p.client?.lignes),
    ...liste(p.evenement), p.variante,
    ...liste(p.categories).flatMap((c) => [c.nom, ...c.blocs.flatMap((b) => [b.titre, ...b.lignes.map((l) => `${l.libelle} ${l.detail || ''} ${l.montant}`), ...b.plats.map((r) => `${r.section} : ${r.plats.join(', ')}`)])]),
    p.remiseGlobale ? `${p.remiseGlobale.libelle} ${p.remiseGlobale.montant}` : '',
    p.prixMode === 'ht' ? 'Prix hors taxes' : '',
    p.prixMode === 'ht' ? `Total HT ${p.totalHt} TVA ${p.tva}` : '',
    `Total TTC ${p.total}`,
    ...liste(p.recapTva).map((r) => `${r.libelle} ${r.ht} ${r.tva} ${r.ttc}`),
    ...liste(p.sansTva).map((r) => `${r.libelle} ${r.montant}`),
    p.acompte ? `${p.acompte.libelle} ${p.acompte.montant} Solde ${p.acompte.solde}` : '',
    p.options.length ? 'Options proposées, non comprises dans le total' : '',
    ...p.options.map((o) => `${o.libelle} ${o.montant}`),
    p.conditions, p.validite, p.notesClient,
  ].filter(Boolean).join('\n');
}
