import React from 'react';
import { ArrowLeft, ChevronLeft, ChevronRight, Minus, MoreHorizontal, Plus } from 'lucide-react';
import { pdfUtils } from '../../services/pdf.js';
import { dbService } from '../../services/dbService.js';
import { notifyLegacy } from '../../legacy/legacyApi.js';
import { slug, buildRecettePdfData } from '../../utils/recettePdfData.js';
import { dureesVie } from '../../utils/etiquettesDlc.js';
import { messageErreur } from '../../utils/messageErreur.js';
import { fmtQte, fmtPortions, fmtFacteur, enVirgule, parseNombre, basePortionsDe, estRecalcule } from '../../utils/echelleRecette.js';
import { ALLERGENES_LABELS, allergenesProbablesNonDeclares } from '../../utils/allergenes.js';
import { UI_STORAGE_KEYS, readText, writeText } from '../../utils/storage.js';
import { BoutonActions } from '../../components/ui/Fenetres.jsx';
import { LigneAllergenes } from '../../components/fiches/ColonnesFiches.jsx';
import RangeeChoix from '../../components/fiches/RangeeChoix.jsx';
import { PiedModule } from '../../layouts/BordsTelephone.jsx';
import EtiquetteRapideModal from '../haccp/EtiquetteRapideModal.jsx';
import { NomsDesPlats } from './VitrineCarte.jsx';
import './ficheRecette.css';

// ─── FicheRecette : la recette, plein écran ─────────────────────────────────
// Choisie par Jérémy le 22.12.2026. En tête, le plat (photo, nom, allergènes),
// les gestes sur la recette affichée, puis les sous-recettes du plat, écrites
// à même la page. Dessous, les ingrédients à gauche et la méthode à droite,
// enfin la conservation, qui se règle ici.
//
// Ouverte depuis une carte, la fiche connaît son plat : `fiches` porte la
// sienne puis ses sous-recettes, et les flèches passent au plat suivant de la
// carte. Ouverte depuis la bibliothèque ou une recherche, elle est seule :
// `plat` est nul, le nom est celui de la recette.
//
//   recette      : celle qui est affichée
//   plat         : le plat de la carte
//   retour       : là où mène la flèche (« Entrées ») ; « Retour » sinon
//   fiches       : [{ recette, sienne }]
//   allergenes   : ceux du plat (toutes ses recettes, cachées comprises), ou
//                  ceux de la recette quand elle est seule
//   precedent, suivant : passer au plat voisin, ou null
//   canFiches    : droit « Créer et modifier les fiches » (Modifier,
//                  Dupliquer, Désarchiver) ; canChiffrer : droit « chiffrage »
//   telephone    : « Tout sous le pouce » (22.12.2026) : portions et étiquette
//                  dans la barre du bas, le reste dans un seul menu, les
//                  quantités dès le haut de l'écran, la photo après la méthode

const STATUTS = { brouillon: 'Brouillon', 'archivée': 'Archivée' };
// État normal d'une fiche en service : rien à dire.
const EN_SERVICE = ['validée', 'active'];
const statutAEcrire = (s) => (!s || EN_SERVICE.includes(s) ? null : STATUTS[s] || s);
// L'app crée ses fiches en brouillon et n'a pas de geste pour les valider :
// presque toutes le portent. Le mot se lit au pied, avec la version ; en haut,
// il ne distinguerait rien. Une fiche archivée, elle, se dit en haut.
// Date ISO (2026-09-29) en date suisse (29.09.2026) ; un autre texte passe tel quel.
const dateSuisse = (v) => (/^\d{4}-\d{2}-\d{2}/.test(String(v || '')) ? String(v).slice(0, 10).split('-').reverse().join('.') : (v || ''));
// Temps qui valent quelque chose : l'import écrit 0 quand il n'en sait rien.
const tempsFiche = (r) => [['Prépa', r.tempsPreparation], ['Cuisson', r.tempsCuisson], ['Total', r.tempsTotal]].filter(([, v]) => Number(v) > 0);

export default function FicheRecette({
  recette, plat = null, retour = null, fiches = [], photo = null, allergenes = [], platsServis = [],
  precedent = null, suivant = null, onChoisir, onBack, user, etablissement,
  canEtiqueter = false, canFiches = false, canChiffrer = false,
  onModifier, onDupliquer, onDupliquerVers, onDesarchiver, onChiffrer, telephone = false,
}) {
  const [showEtiquette, setShowEtiquette] = React.useState(false);
  const [srcEnEchec, setSrcEnEchec] = React.useState(null);

  // La fiche s'ouvre en haut (retour, nom du plat), pas au défilement laissé
  // par la liste ; passer à une autre sous-recette y revient aussi.
  const hautRef = React.useRef(null);
  React.useLayoutEffect(() => {
    for (let el = hautRef.current?.parentElement; el; el = el.parentElement) if (el.scrollTop > 0) el.scrollTop = 0;
    if (window.scrollY > 0) window.scrollTo(0, 0);
  }, [recette.id]);

  // ─── Recalcul des quantités, dans la fiche ────────────────────────────────
  // Deux entrées : le nombre de portions, ou la quantité réelle d'un
  // ingrédient. `portions` est l'unique source de vérité (le ratio en
  // découle) : l'export PDF et l'impression reflètent ce qui est à l'écran.
  // Gardé recette par recette : passer d'une sous-recette à l'autre pendant
  // la mise en place ne perd pas le recalcul de la première.
  const [echelles, setEchelles] = React.useState({});
  const basePortions = basePortionsDe(recette);
  const echelle = echelles[recette.id] || { portions: basePortions, refIdx: null };
  const setEchelle = (e) => setEchelles((prev) => ({ ...prev, [recette.id]: e }));

  // Durées de vie enregistrées depuis cette fiche : une durée corrigée ici
  // vaut tout de suite pour l'étiquette, sans attendre la relecture.
  const [dureesIci, setDureesIci] = React.useState({});
  const durees = dureesIci[recette.id] || dureesVie(recette);

  // Qui peut dupliquer vers un autre établissement : consultant, patron et
  // responsable cuisine.
  const canDuplicate = ['consultant', 'patron', 'resp_cuisine'].includes(user?.role);
  const gereLaFiche = canFiches || canDuplicate || canChiffrer;

  // Pas de food cost : la fiche sortie d'ici est une fiche de production pour
  // la brigade. Arrondi : une échelle posée depuis une quantité donne des
  // portions décimales (6,666…), qui partiraient telles quelles dans le PDF.
  const sortirPdf = (options) => {
    if (!pdfUtils?.exportRecettePdf) {
      notifyLegacy('L’export PDF n’est pas disponible pour le moment.', 'error');
      return;
    }
    pdfUtils.exportRecettePdf(buildRecettePdfData(recette, { portions: Math.round(echelle.portions * 100) / 100 }), { etablissement, ...options });
  };

  const photoLue = photo && photo !== srcEnEchec ? photo : null;
  const image = photoLue && <img className="fr-photo" src={photoLue} alt="" width={1200} height={900} decoding="async" onError={() => setSrcEnEchec(photoLue)} />;
  const statut = statutAEcrire(recette.statut);
  const siennes = plat ? fiches : [];
  const voisins = (precedent || suivant) && (
    <div className="fr-voisins">
      <button type="button" aria-label="Plat précédent" title="Plat précédent" disabled={!precedent} onClick={precedent || undefined}><ChevronLeft size={22} strokeWidth={1.75} aria-hidden="true" /></button>
      <button type="button" aria-label="Plat suivant" title="Plat suivant" disabled={!suivant} onClick={suivant || undefined}><ChevronRight size={22} strokeWidth={1.75} aria-hidden="true" /></button>
    </div>
  );

  return (
    <div ref={hautRef} className="fr-racine">
      {showEtiquette && (
        <EtiquetteRapideModal
          recette={{ ...recette, dureeVieJours: durees.frais, dureeVieCongeleJours: durees.congele, dureeVieDecongeleJours: durees.decongele }}
          etabId={etablissement?.id || 'etab-1'}
          user={user}
          onClose={() => setShowEtiquette(false)}
        />
      )}
      <div className="cf-page" data-telephone={telephone ? '' : undefined}>
        <header className="fr-tete" data-photo={photoLue && !telephone ? '' : undefined}>
          {!telephone && image}
          <div className="fr-barre no-print">
            <button type="button" className="fr-retour" title="Retour" onClick={onBack}>
              <ArrowLeft size={20} strokeWidth={1.75} aria-hidden="true" /><span>{retour || 'Retour'}</span>
            </button>
            {telephone && voisins}
            {canEtiqueter && !telephone && <button type="button" data-tuto="fiche-etiquette" className="cf-bouton cf-bouton--fort" onClick={() => setShowEtiquette(true)}>Étiquette DLC</button>}
            {canFiches && !telephone && <button type="button" className="cf-bouton" onClick={onModifier}>Modifier</button>}
            {/* Un seul menu pour le reste : l'export pour tous, et pour qui
                gère la fiche, désarchiver, dupliquer et chiffrer. Au
                téléphone, « Modifier » l'ouvre. */}
            <BoutonActions
              id="fiche-exporter"
              className={telephone ? 'cf-bouton cf-bouton--points' : 'cf-bouton'}
              ariaLabel={gereLaFiche ? 'Actions' : 'Exporter'}
              label={telephone ? <MoreHorizontal size={22} strokeWidth={2} aria-hidden="true" /> : (gereLaFiche ? 'Actions' : 'Exporter')}
              titre={gereLaFiche ? 'Actions sur la fiche' : 'Exporter la fiche'}
              sousTitre={recette.nom}
              sections={[
                telephone && canFiches && { items: [{ titre: 'Modifier', onClick: onModifier }] },
                { items: [
                  { titre: 'Télécharger le PDF', detail: 'La fiche technique sur une page.', onClick: () => sortirPdf({ filename: `Fiche_${slug(recette.nom)}.pdf` }) },
                  { titre: 'Imprimer', detail: 'La même fiche, envoyée à l’imprimante.', onClick: () => sortirPdf({ autoPrint: true }) },
                ] },
                { items: [
                  canFiches && recette.statut === 'archivée' && { titre: 'Désarchiver', onClick: onDesarchiver },
                  canFiches && { titre: 'Dupliquer', onClick: onDupliquer },
                  canDuplicate && { titre: 'Dupliquer vers…', onClick: onDupliquerVers },
                  canChiffrer && { titre: 'Chiffrage', detail: 'Coûts, prix de vente et marge de la fiche.', onClick: onChiffrer },
                ] },
              ].filter(Boolean)}
            />
            {!telephone && voisins}
          </div>
          <div className="fr-nom">
            <h2>{plat ? plat.nom : recette.nom}</h2>
            {plat?.description && <p className="fr-description">{plat.description}</p>}
            {!plat && <NomsDesPlats plats={platsServis} avant={<><span>{platsServis.length > 1 ? 'Plats :' : 'Plat :'}</span>{' '}</>} />}
            <LigneAllergenes ids={allergenes} className="fr-allergenes" />
          </div>
          {siennes.length > 1 && (
            <div className="fr-sous">
              <RangeeChoix
                nom="Recettes du plat"
                surLignes={!telephone}
                items={siennes.map((f) => ({ id: f.recette.id, label: f.sienne ? 'Plat' : f.recette.nom }))}
                choisi={recette.id}
                onChoisir={(id) => onChoisir(siennes.find((f) => f.recette.id === id).recette)}
              />
            </div>
          )}
        </header>
        <Corps
          key={recette.id}
          recette={recette}
          statut={statut}
          titre={plat && siennes.length === 1 && recette.nom !== plat.nom ? recette.nom : null}
          propres={Boolean(plat)}
          basePortions={basePortions}
          echelle={echelle}
          setEchelle={setEchelle}
          durees={durees}
          setDurees={(d) => setDureesIci((prev) => ({ ...prev, [recette.id]: d }))}
          user={user}
          telephone={telephone}
          image={telephone ? image : null}
          onEtiquette={canEtiqueter ? () => setShowEtiquette(true) : null}
        />
      </div>
    </div>
  );
}

// La recette affichée : remontée à chaque recette (key), ses saisies en cours
// ne passent jamais de l'une à l'autre.
function Corps({ recette, statut, titre, propres, basePortions, echelle, setEchelle, durees, setDurees, user, telephone, image, onEtiquette }) {
  const { portions, refIdx } = echelle;
  // Saisies en cours : tant qu'un champ a le focus, on affiche la frappe brute.
  // Sans cela la valeur recalculée réécrirait le champ à chaque caractère
  // (taper « 750 » sur une base de 500 renvoyait « 7 » puis « 75 » recalculés).
  const [saisiePortions, setSaisiePortions] = React.useState(null);
  const [saisieQte, setSaisieQte] = React.useState(null); // { idx, texte }
  const ratio = portions > 0 ? portions / basePortions : 1;
  const isScaled = estRecalcule(ratio);
  const rappelBase = `${basePortions > 1 ? 'portions' : 'portion'}, fiche enregistrée inchangée`;
  const brouillon = recette.statut === 'brouillon';
  const alerteStatut = brouillon ? null : statut;

  const revenirBase = () => {
    setEchelle({ portions: basePortions, refIdx: null });
    setSaisiePortions(null);
    setSaisieQte(null);
  };
  // Entrée 1 : le nombre de portions. Les pas repartent d'un entier même si
  // l'échelle courante vient d'une quantité (6,67 donne 7 ou 6).
  const changePortions = (n) => { if (n > 0) setEchelle({ portions: n, refIdx: null }); };
  const pasPortions = (sens) => {
    setSaisiePortions(null);
    changePortions(sens > 0 ? Math.floor(portions) + 1 : Math.max(1, Math.ceil(portions) - 1));
  };
  // Entrée 2 : la quantité réelle d'un ingrédient, toute la recette se cale
  // dessus.
  const changeQuantite = (idx, base, texte) => {
    setSaisieQte({ idx, texte });
    const n = parseNombre(texte);
    if (n > 0 && base > 0) {
      setEchelle({ portions: basePortions * (n / base), refIdx: idx });
      setSaisiePortions(null);
      if (astuce) { setAstuce(false); writeText(UI_STORAGE_KEYS.recetteQuantite, '1'); }
    }
  };
  // Une quantité se tape à même la ligne. L'écran le dit une fois : la phrase
  // quitte l'appareil dès que quelqu'un y a tapé la sienne.
  const [astuce, setAstuce] = React.useState(() => readText(UI_STORAGE_KEYS.recetteQuantite) !== '1');

  const affichees = saisiePortions !== null ? saisiePortions : fmtPortions(portions);
  const temps = tempsFiche(recette);
  const etapes = recette.etapes || [];
  const probables = allergenesProbablesNonDeclares((recette.ingredients || []).map((i) => i.nom), recette.allergenesIds);

  const reglerPortions = (
    <div className="fr-portions no-print">
      <button type="button" onClick={() => pasPortions(-1)} aria-label="Une portion de moins"><Minus size={18} strokeWidth={2} aria-hidden="true" /></button>
      <label>
        <input
          type="number" min="0.1" step="1" inputMode="decimal" data-saisie-libre=""
          value={affichees}
          style={{ width: `${Math.max(2, String(affichees).length) + 0.7}ch` }}
          onChange={(e) => { setSaisiePortions(e.target.value); changePortions(parseNombre(e.target.value)); }}
          onFocus={(e) => e.target.select()}
          onWheel={(e) => e.target.blur()}
          onBlur={() => setSaisiePortions(null)}
          aria-label="Nombre de portions"
        />
        <span>{portions > 1 ? 'portions' : 'portion'}</span>
      </label>
      <button type="button" onClick={() => pasPortions(1)} aria-label="Une portion de plus"><Plus size={18} strokeWidth={2} aria-hidden="true" /></button>
    </div>
  );
  // D'où l'on part, où l'on en est, et comment revenir en arrière. Les nombres
  // sont isolés en data-no-translate et les mots restants forment un seul
  // nœud : sinon chaque facteur affiché partirait en traduction.
  const recalcul = isScaled && (
    <p className="fr-echelle no-print" data-recalcule="">
      <strong>Recalculé <span data-no-translate="">{fmtFacteur(ratio)}</span></strong>
      <span className="fr-echelle-base">base <span data-no-translate="">{basePortions}</span> {rappelBase}</span>
      <button type="button" onClick={revenirBase}>Revenir à la base</button>
    </p>
  );

  return (
    <>
      <div id="fiche-recette-print" className="fr-recette">
        <section className="fr-ingredients" data-fiche-section="ingredients">
          {(titre || alerteStatut) && <p className="fr-quelle">{titre && <span>{titre}</span>}{alerteStatut && <span className="fr-statut">{alerteStatut}</span>}</p>}
          <div className="fr-titre">
            <h3>Ingrédients</h3>
            {!telephone && reglerPortions}
          </div>
          {!telephone && (recalcul || (astuce && <p className="fr-echelle no-print">Changez une quantité : toute la recette suit.</p>))}
          <ul className="fr-lignes">
            {(recette.ingredients || []).map((i, idx) => {
              const base = Number(i.quantite) || 0;
              const estRef = isScaled && refIdx === idx;
              const enSaisie = saisieQte && saisieQte.idx === idx;
              return (
                <li key={i.id || idx} data-ligne="" data-reference={estRef ? '' : undefined}>
                  <span className="fr-ingredient">
                    <span>{i.nom}</span>{estRef && <> <span className="fr-base">(réf.)</span></>}
                    {isScaled && base > 0 && <span className="fr-base fr-base--ligne">base <span data-no-translate="">{enVirgule(fmtQte(base))}</span></span>}
                  </span>
                  {base > 0 ? (
                    <input
                      type="number" min="0" step="any" inputMode="decimal" data-saisie-libre=""
                      value={enSaisie ? saisieQte.texte : fmtQte(base * ratio)}
                      onChange={(e) => changeQuantite(idx, base, e.target.value)}
                      onFocus={(e) => e.target.select()}
                      /* Molette : au-dessus d'un champ focalisé, un simple
                         défilement changerait la valeur sans qu'on le voie. */
                      onWheel={(e) => e.target.blur()}
                      onBlur={() => setSaisieQte(null)}
                      aria-label={`Quantité de ${i.nom || 'l’ingrédient'} : la modifier recalcule la recette`}
                    />
                  ) : <span className="fr-sans-quantite" data-no-translate="">{fmtQte(base)}</span>}
                  <span className="fr-unite">{i.unite}</span>
                </li>
              );
            })}
          </ul>
          {/* Dans un plat, la tête dit les allergènes du plat entier : ceux de
              la recette affichée se lisent ici. */}
          {propres && <LigneAllergenes ids={recette.allergenesIds} libelle="Allergènes de cette recette :" vide="aucun déclaré" className="fr-propres" />}
          {probables.length > 0 && (
            <p className="fr-probables no-print" role="note" data-allergenes-probables="">
              <span>{probables.length > 1 ? 'Vérifiez ces allergènes possibles qui ne figurent pas dans la déclaration.' : 'Allergène probable non déclaré, à vérifier'}</span>
              {' : '}
              {probables.map((p, i) => (
                <React.Fragment key={p.id}>
                  {i > 0 && ', '}
                  <span>{ALLERGENES_LABELS[p.id]}</span>{' ('}<span>{p.ingredients.join(', ')}</span>{')'}
                </React.Fragment>
              ))}
            </p>
          )}
        </section>

        <section className="fr-methode" data-fiche-section="etapes">
          <div className="fr-titre">
            <h3>Méthode</h3>
            {temps.length > 0 && (
              <p className="fr-temps">{temps.map(([libelle, minutes]) => <span key={libelle}>{libelle} <span data-no-translate="">{minutes}</span> min</span>)}</p>
            )}
          </div>
          {etapes.length > 0
            ? <ol className="fr-etapes">{etapes.map((e, i) => <li key={i}><span className="fr-numero" data-no-translate="">{i + 1}</span><span>{e}</span></li>)}</ol>
            : <p className="fr-doux">Vous n’avez pas encore décrit les étapes sur cette fiche.</p>}
          {recette.dressage && (
            <div className="fr-dressage">
              <h3>Dressage</h3>
              <p className="fr-long">{recette.dressage}</p>
            </div>
          )}
        </section>
      </div>

      {image}
      <div className="fr-suite" data-fiche-section="conservation">
        {recette.conservation && (
          <section>
            <h3>Conservation</h3>
            <p className="fr-long">{recette.conservation}</p>
          </section>
        )}
        <Congelation recette={recette} user={user} />
        <DureesDeVie recette={recette} user={user} durees={durees} onEnregistrees={setDurees} />
        {recette.notesConsultant && (
          <section>
            <h3>Notes consultant</h3>
            <p className="fr-long">{recette.notesConsultant}</p>
          </section>
        )}
        <p className="fr-pied">
          {brouillon && <><span>{statut}</span>{'. '}</>}
          Version <span data-no-translate="">{recette.version || 1}</span>
          {recette.modifie && <>, modifiée le <span data-no-translate="">{dateSuisse(recette.modifie)}</span></>}
        </p>
      </div>
      {telephone && (
        <PiedModule>
          <div className="fr-pouce no-print">
            {recalcul}
            {reglerPortions}
            {onEtiquette && <button type="button" data-tuto="fiche-etiquette" className="cf-bouton cf-bouton--fort" onClick={onEtiquette}>Étiquette DLC</button>}
          </div>
        </PiedModule>
      )}
    </>
  );
}

// ─── Congélation (lue par la Mise en place) ─────────────────────────────────
// Réglée par consultant et patron ; les autres rôles lisent l'état. null =
// « à qualifier », traité comme non congelable (choix prudent).
function Congelation({ recette, user }) {
  const peutRegler = ['consultant', 'patron'].includes(user?.role);
  const [congelable, setCongelable] = React.useState(recette.congelable ?? null);
  const [enCours, setEnCours] = React.useState(false);
  const enregistrer = async (val) => {
    const legacySB = dbService.getBridge();
    if (!legacySB) { notifyLegacy('La base de données n’est pas disponible pour le moment.', 'error'); return; }
    const prev = congelable;
    setCongelable(val);
    setEnCours(true);
    try {
      await legacySB.db.upsertRecette({ ...recette, congelable: val, modifiePar: user?.id || null });
      notifyLegacy('Vos indications sur la congélation sont enregistrées.', 'success');
    } catch (err) {
      console.error('[saveCongelable]', err);
      setCongelable(prev);
      notifyLegacy(messageErreur(err, 'recettes', 'Vos modifications n’ont pas été enregistrées.'), 'error');
    }
    setEnCours(false);
  };
  return (
    <section>
      <h3>Congélation</h3>
      <p className="fr-etat" data-etat={congelable == null ? 'inconnu' : congelable ? 'oui' : 'non'}>
        {congelable == null ? 'À qualifier' : congelable ? 'Congelable, grosse production' : 'Non congelable, urgent'}
      </p>
      {peutRegler ? (
        <div className="fr-paire no-print">
          <button type="button" className="fr-bouton" aria-pressed={congelable === true} disabled={enCours} onClick={() => enregistrer(true)}>Congelable</button>
          <button type="button" className="fr-bouton" aria-pressed={congelable === false} disabled={enCours} onClick={() => enregistrer(false)}>Non congelable</button>
        </div>
      ) : congelable == null && (
        <p className="fr-doux no-print">Cette information manque encore. Votre consultant ou le patron peut la compléter.</p>
      )}
    </section>
  );
}

// ─── Durées de vie (DLC) : lues par le poste d'étiquetage HACCP ─────────────
// La durée de vie relève de l'autocontrôle de l'établissement : elle se saisit
// ici, par consultant, patron et responsable cuisine, jamais calculée par
// l'app ni modifiable par un exécutant. C'est le seul endroit où elle s'édite.
function DureesDeVie({ recette, user, durees, onEnregistrees }) {
  const peutRegler = ['consultant', 'patron', 'resp_cuisine'].includes(user?.role);
  const enTexte = (d) => ({ frais: String(d.frais), congele: d.congele == null ? '' : String(d.congele), decongele: String(d.decongele) });
  const [saisie, setSaisie] = React.useState(() => enTexte(durees));
  const [enCours, setEnCours] = React.useState(false);
  const reference = enTexte(durees);
  const modifiees = Object.keys(reference).some((k) => saisie[k] !== reference[k]);

  const enregistrer = async () => {
    const legacySB = dbService.getBridge();
    if (!legacySB) { notifyLegacy('La base de données n’est pas disponible pour le moment.', 'error'); return; }
    const entier = (v) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? n : NaN; };
    const frais = entier(saisie.frais);
    const decongele = entier(saisie.decongele);
    // Vide = préparation non congelable (les modes surgélation et
    // décongélation deviennent indisponibles à l'étiquetage).
    const congele = saisie.congele.trim() === '' ? null : entier(saisie.congele);
    if (!(frais > 0) || !(decongele > 0) || (congele !== null && !(congele > 0))) {
      notifyLegacy('Indiquez les durées de vie en jours, avec une valeur supérieure à zéro.', 'warning');
      return;
    }
    setEnCours(true);
    try {
      await legacySB.db.upsertRecette({
        ...recette,
        dureeVieJours: frais,
        dureeVieCongeleJours: congele,
        dureeVieDecongeleJours: decongele,
        modifiePar: user?.id || null,
      });
      onEnregistrees({ frais, congele, decongele });
      notifyLegacy('Les durées de vie ont été enregistrées.', 'success');
    } catch (err) {
      console.error('[saveDurees]', err);
      notifyLegacy(messageErreur(err, 'recettes', 'Vos modifications n’ont pas été enregistrées.'), 'error');
    }
    setEnCours(false);
  };

  return (
    <section>
      <h3>Durées de vie (DLC)</h3>
      {peutRegler ? (
        <div className="fr-durees no-print">
          {[['frais', 'Froid positif (0 à 3 °C)'], ['congele', 'Surgelé (-18 °C)'], ['decongele', 'Après décongélation']].map(([k, label]) => (
            <label key={k}>
              <span>{label}</span>
              <input type="number" min="1" step="1" inputMode="numeric" value={saisie[k]} disabled={enCours} onChange={(e) => setSaisie((prev) => ({ ...prev, [k]: e.target.value }))} onWheel={(e) => e.target.blur()} aria-label={label} />
              <span>jours</span>
            </label>
          ))}
          <p className="fr-doux">Laissez « Surgelé » vide si la préparation ne se congèle pas.</p>
          <button type="button" className="fr-bouton fr-bouton--fort" disabled={enCours || !modifiees} onClick={enregistrer}>{enCours ? 'Enregistrement…' : 'Enregistrer les durées'}</button>
        </div>
      ) : (
        <ul className="fr-durees-lues">
          {[['Froid positif', durees.frais], ['Surgelé', durees.congele], ['Après décongélation', durees.decongele]].map(([label, jours]) => (
            <li key={label}><span>{label}</span> : <strong>{jours == null ? 'non congelable' : <><span data-no-translate="">{jours}</span> <span>{jours > 1 ? 'jours' : 'jour'}</span></>}</strong></li>
          ))}
        </ul>
      )}
    </section>
  );
}
