import React from 'react';
import { Btn, GroupeListe, Rangee, SegmentedTabs, encadreStyle } from '../../components/ui/index.jsx';
import ChampRecherche from '../../components/ui/ChampRecherche.jsx';
import { Fenetre, st as fst } from '../../components/ui/Fenetres.jsx';
import { notify } from '../../components/toast/index.js';
import { makeSearchMatcher } from '../../utils/searchText.js';
import { zurichDateHeure } from '../../utils/zurichTime.js';
import * as caisse from '../../services/caisseService.js';
import { dbService } from '../../services/dbService.js';
import Interrupteur from '../roles/Interrupteur.jsx';
import { ChoixPilules, Ligne, ui } from '../compte/sections/reglagesUi.jsx';
import { ListeTextes } from '../compte/sections/reglagesModulesUi.jsx';
import { platDeLaRecette, recettesDuPlat, recettesSansPlat } from './platsDetailles.js';
import { libellePoste } from './modeTest.js';
import ListeTriable from './ListeTriable.jsx';
import SectionTerminal from './tpe/SectionTerminal.jsx';
import SectionCommandeQr from './commandeQr/SectionCommandeQr.jsx';
import SectionFormules from './SectionFormules.jsx';
import SectionPourboires from './SectionPourboires.jsx';
import { peutReglerPourboires } from './gardesCaisse.js';
import { pictoParId } from './boutons.js';
import { ChoixCouleur, ChoixPicto } from './ChoixHabillage.jsx';
import {
  CATEGORIES_DEFAUT, ID_A_TRIER, POSTES, estCategorieDefaut, estCategorieVirtuelle, rangerArticles,
} from './categories.js';
import {
  DELAIS_NO_SHOW, FAMILLES_PAIEMENT, HEURES_BASCULE, HEURES_FIN_JOURNEE, LIBELLES_FAMILLES,
  MODES_SUIVRE_MAX, REGLAGES_DEFAUT, fusionnerReglages, libelleModeDefaut,
  manquesLegauxCaisse, normaliserNumeroTva, numeroTvaValable,
} from './reglages.js';
import ListeManques from './ListeManques.jsx';

// Taux proposés pour une catégorie de caisse : normal, réduit, hors TVA (bons
// cadeaux). Le taux d'hébergement (3,8 %) ne concerne pas la restauration.
const TAUX_CATEGORIE = [8.1, 2.6, 0];

// ─────────────────────────────────────────────────────────────────────────────
// Réglages de la caisse (consultant, patron, resp_cuisine : la base refuse les
// autres rôles, l'écran ne leur montre pas le bouton). Depuis le 12.11.2026,
// c'est une section de la page des réglages (SectionReglagesCaisse.jsx la
// monte et lui lit ses données) : plus de feuille ni de voile, le même contenu
// posé dans la page. Dans la Caisse, « Réglages de la caisse » y mène.
//
//   Catégories : créer, renommer, ordonner au glisser, couleur, picto, masquer.
//   Produits   : en choisir plusieurs puis leur catégorie (le tri rapide des
//                boissons) ; dans une catégorie, les ordonner au glisser.
//   Modes, cuissons, « sans » rapides, moyens de paiement, grille.
//   Cartes en vente et délai avant de proposer un no-show (v5).
//   Mode test (v6) : envoyer ou non les tests en cuisine, vider les tickets
//   de test, journal du mode test (consultant et patron).
//
// Chaque geste écrit tout de suite, rien à enregistrer en sortant. Une
// écriture refusée remet l'écran dans l'état d'avant AVANT toute relecture.
// La caisse n'écrit jamais plats.categorie : le rangement vit dans
// caisse_boutons.categorie_id. Tant que la maison n'a aucune catégorie, celles
// du code sont proposées ; elles sont créées en base au premier geste qui les
// touche (la migration ne sème rien).
// Les noms saisis sont des données : data-no-translate.
// ─────────────────────────────────────────────────────────────────────────────

// Seize réglages, rangés en quatre groupes tous en vue : ce qui se vend, ce qui
// sert en salle, ce qui encaisse, et de quoi s'exercer.
const GROUPES = [
  {
    titre: 'Articles et cartes',
    sections: [
      { id: 'categories', label: 'Catégories' },
      { id: 'produits', label: 'Produits' },
      { id: 'cartes', label: 'Cartes en vente' },
      // Lot 09 du panel : les formules à prix fixe (formules.js).
      { id: 'formules', label: 'Formules' },
      // 29.11.2026 : un plat qui regroupe plusieurs recettes, vendu recette par recette.
      { id: 'detail', label: 'Vente en détail' },
    ],
  },
  {
    titre: 'Pendant le service',
    sections: [
      { id: 'modes', label: 'Modes' },
      { id: 'cuissons', label: 'Cuissons' },
      { id: 'sans', label: 'Mentions « sans »' },
      { id: 'grille', label: 'Grille' },
      { id: 'no_show', label: 'No-show' },
      // L3 : commande de boissons par QR, réglée par la direction.
      { id: 'qr', label: 'Commande par QR' },
    ],
  },
  {
    titre: "À l'encaissement",
    sections: [
      { id: 'paiement', label: 'Paiement' },
      { id: 'terminal', label: 'Terminal de paiement' },
      { id: 'tva', label: 'TVA et clôture' },
      // Lot 11 du panel : partage des pourboires, direction seulement
      // (peutReglerPourboires) ; retirée de la liste pour les autres rôles.
      { id: 'pourboires', label: 'Pourboires', direction: true },
    ],
  },
  { titre: "Entraînement", sections: [{ id: 'test', label: 'Mode test' }] },
];

// Repère plus fin qu'un onglet (recherche des Réglages, « hors ligne ») : le
// bloc porte data-reglage-ancre, et l'onglet qui le contient s'ouvre d'abord.
const ONGLET_DU_REPERE = { 'especes-sans-reseau': 'tva' };

const chf = (n) => (Math.round(Number(n || 0) * 100) / 100).toFixed(2);
const nombre = (n) => <span data-no-translate="">{n}</span>;

// Terminal de paiement (v9) : la section vit dans son fichier, avec ce qui
// touche la clé du prestataire.
export default function ReglagesCaisse({
  etablissementId, articles, boutons, categories, cartes = [], config, onChange,
  platsDetaillables = [], tousPlats = [], onPlatsChange,
  poste = null, peutLireJournalTests = false, onTestsVides,
  role = null, terminaux = [], lectureTerminaux = 'lue', onTerminauxChange, nomEtablissement = '',
  formules = [], lectureFormules = 'lue', groupes = [], statutGroupes = 'ready', sectionInitiale = null,
}) {
  // Sous-section demandée (Réglages : « Pourboires », « No-show »), validée
  // contre les onglets que le rôle voit : un onglet réservé à la direction
  // n'est jamais choisi pour un autre rôle (l'écran resterait vide).
  const rangees = React.useMemo(
    () => GROUPES.map((g) => ({ ...g, sections: g.sections.filter((x) => !x.direction || peutReglerPourboires(role)) })),
    [role],
  );
  const [section, setSection] = React.useState(() => {
    const demandee = ONGLET_DU_REPERE[sectionInitiale] || sectionInitiale;
    return rangees.some((g) => g.sections.some((x) => x.id === demandee)) ? demandee : 'categories';
  });
  // Copie locale de la config : l'écran suit le geste sans attendre la base.
  const [brouillon, setBrouillon] = React.useState(config || {});
  React.useEffect(() => { setBrouillon(config || {}); }, [config]);
  const reglages = React.useMemo(() => fusionnerReglages(brouillon), [brouillon]);
  const occupe = React.useRef(false);

  const rangement = React.useMemo(
    () => rangerArticles({ articles, boutons, categoriesMaison: categories }),
    [articles, boutons, categories],
  );
  const aucuneMaison = !(categories || []).length;

  // ── Réglages (config jsonb) : une clé à la fois, la base ne garde que ce
  // que la maison a changé (null retire la clé : retour au défaut). ──
  async function regler(partiel) {
    const avant = brouillon;
    const apres = { ...avant, ...partiel };
    Object.keys(partiel).forEach((k) => { if (partiel[k] == null) delete apres[k]; });
    setBrouillon(apres);
    // Lot 19 : la base refuse un changement de la clé « pourboires » hors
    // direction. Un autre rôle renvoie la règle telle qu'elle est en base, au
    // cas où la direction l'aurait changée depuis l'ouverture de l'écran.
    let envoi = apres;
    if (!peutReglerPourboires(role)) {
      const frais = await caisse.getReglages(etablissementId);
      if (!frais.error) {
        envoi = { ...apres };
        delete envoi.pourboires;
        if (frais.data && Object.prototype.hasOwnProperty.call(frais.data, 'pourboires')) envoi.pourboires = frais.data.pourboires;
      }
    }
    const { error } = await caisse.saveReglages(etablissementId, envoi);
    if (error) { setBrouillon(avant); notify(error, 'error'); return false; }
    onChange?.();
    return true;
  }

  // ── Catégories : la première écriture pose celles du code en base. ──
  async function categoriesReelles() {
    if (!aucuneMaison) return categories;
    const { data, error } = await caisse.creerCategories(
      etablissementId,
      CATEGORIES_DEFAUT.map((c, i) => ({ nom: c.nom, ordre: i, picto: c.picto })),
    );
    if (error) { notify(error, 'error'); return null; }
    await onChange?.();
    return data;
  }
  // L'identifiant en base d'une catégorie affichée (créée au besoin).
  async function idReel(categorie) {
    if (!estCategorieDefaut(categorie.id)) return categorie.id;
    const reelles = await categoriesReelles();
    return reelles?.find((c) => c.nom === categorie.nom)?.id || null;
  }
  async function ecrire(action) {
    if (occupe.current) return;
    occupe.current = true;
    try {
      const { error } = (await action()) || {};
      if (error) notify(error, 'error');
      await onChange?.();
    } finally {
      occupe.current = false;
    }
  }

  return (
    <div className="regl-niveau" role="region" aria-label="Réglages de la caisse" data-reglages-caisse="">
      <Sommaire rangees={rangees} actif={section} onChange={setSection} />

      <section className="bandeau" data-reglage-ancre={section}>
        {section === 'categories' && (
          <SectionCategories
            rangement={rangement}
            aucuneMaison={aucuneMaison}
            ecrire={ecrire}
            idReel={idReel}
            categoriesReelles={categoriesReelles}
            etablissementId={etablissementId}
          />
        )}
        {section === 'produits' && (
          <SectionProduits
            rangement={rangement}
            boutons={boutons}
            ecrire={ecrire}
            idReel={idReel}
            etablissementId={etablissementId}
          />
        )}
        {section === 'modes' && <SectionModes reglages={reglages} regler={regler} />}
        {section === 'cuissons' && (
          <SectionListe
            titre="Cuissons"
            aide="Proposées sur la fiche d’une ligne, au moment de la commande."
            label="Nouvelle cuisson"
            valeurs={reglages.cuissons}
            perso={reglages.perso.cuissons}
            min={1}
            onChange={(liste) => regler({ cuissons: liste })}
            onDefaut={() => regler({ cuissons: null })}
          />
        )}
        {section === 'sans' && (
          <SectionListe
            titre="« Sans » toujours proposés"
            aide="Exemples : gluten, lactose, oignon. Les derniers saisis sont proposés ensuite."
            label="Sans quoi ?"
            valeurs={reglages.sans_rapides}
            perso
            onChange={(liste) => regler({ sans_rapides: liste })}
          />
        )}
        {section === 'formules' && (
          <SectionFormules
            etablissementId={etablissementId}
            formules={formules}
            lectureEchouee={lectureFormules === 'echec'}
            rangement={rangement}
            reglages={reglages}
            onChange={onChange}
          />
        )}
        {section === 'paiement' && <SectionPaiement reglages={reglages} regler={regler} />}
        {section === 'pourboires' && peutReglerPourboires(role) && (
          <SectionPourboires reglages={reglages} regler={regler} groupes={groupes} statutGroupes={statutGroupes} />
        )}
        {section === 'terminal' && (
          <SectionTerminal
            etablissementId={etablissementId}
            role={role}
            config={brouillon}
            regler={regler}
            terminaux={terminaux}
            lecture={lectureTerminaux}
            onChange={onTerminauxChange}
          />
        )}
        {section === 'tva' && (
          <SectionTva rangement={rangement} reglages={reglages} regler={regler} ecrire={ecrire} idReel={idReel} role={role} />
        )}
        {section === 'grille' && (
          <div style={ui.liste}>
            <Ligne colonne titre="Taille des boutons produits" aide="La grille dense montre plus de produits par écran.">
              <ChoixPilules
                label="Taille des boutons produits"
                valeur={reglages.grille}
                options={[{ id: 'large', label: 'Grands boutons' }, { id: 'dense', label: 'Grille dense' }]}
                onChange={(v) => regler({ grille: v === 'dense' ? 'dense' : null })}
              />
            </Ligne>
            <Ligne colonne titre="À l’ouverture d’un ticket" aide="Utile avec une grande carte.">
              <ChoixPilules
                label="À l’ouverture d’un ticket"
                valeur={reglages.ouverture}
                options={[{ id: 'tout', label: 'Tous les produits' }, { id: 'categorie', label: 'Première catégorie' }]}
                onChange={(v) => regler({ ouverture: v === 'categorie' ? 'categorie' : null })}
              />
            </Ligne>
          </div>
        )}
        {section === 'cartes' && <SectionCartes cartes={cartes} reglages={reglages} regler={regler} />}
        {section === 'detail' && (
          <SectionDetail
            etablissementId={etablissementId}
            plats={platsDetaillables}
            tous={tousPlats}
            boutons={boutons}
            onChange={onChange}
            reglages={reglages}
            regler={regler}
            onPlatsChange={onPlatsChange}
          />
        )}
        {section === 'no_show' && (
          <div style={ui.liste}>
            <Ligne
              colonne titre="Proposer un no-show après"
              aide="Passé ce délai, retrouvez les réservations sans table ouverte dans « Réservations sans ticket ». Vous confirmez les absences."
            >
              <ChoixPilules
                label="Proposer un no-show après"
                valeur={reglages.delai_no_show_min}
                options={DELAIS_NO_SHOW.map((d) => ({ id: d, label: <>{nombre(d)} <span>min</span></> }))}
                onChange={(d) => regler({ delai_no_show_min: d === REGLAGES_DEFAUT.delai_no_show_min ? null : d })}
              />
            </Ligne>
          </div>
        )}
        {section === 'qr' && (
          <SectionCommandeQr
            etablissementId={etablissementId}
            nomEtablissement={nomEtablissement}
            categories={categories}
            role={role}
          />
        )}
        {section === 'test' && (
          <SectionTest
            etablissementId={etablissementId}
            reglages={reglages}
            regler={regler}
            poste={poste}
            peutLireJournal={peutLireJournalTests}
            onTestsVides={onTestsVides}
            role={role}
          />
        )}
      </section>
    </div>
  );
}

// Les seize réglages en vue, groupe par groupe ; au téléphone, un mot qui se
// déroule (reglages.css, .caisse-sommaire).
function Sommaire({ rangees, actif, onChange }) {
  return (
    <>
      <SegmentedTabs
        className="caisse-sommaire-replie" deroulant titre="Réglages de la caisse"
        tabs={rangees.flatMap((g) => g.sections)} active={actif} onChange={onChange}
      />
      <div className="caisse-sommaire">
        {rangees.map((g) => (
          <div key={g.titre} role="group" aria-label={g.titre}>
            <span aria-hidden="true">{g.titre}</span>
            <div className="mots">
              {g.sections.map((x) => (
                <button key={x.id} type="button" aria-pressed={x.id === actif} onClick={() => onChange(x.id)}>
                  <span>{x.label}</span>
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
    </>
  );
}

// Un texte à ajouter à une liste : le champ, puis son geste.
function Ajout({ label, max = 40, valeur, onValeur, onAjouter }) {
  return (
    <div style={st.ajout}>
      <input
        type="text" value={valeur} maxLength={max} aria-label={label} placeholder={label}
        onChange={(e) => onValeur(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') onAjouter(); }}
        style={{ ...fst.champ, flex: '1 1 200px' }}
      />
      <Btn onClick={onAjouter} disabled={!valeur.trim()}>Ajouter</Btn>
    </div>
  );
}

// ── Catégories ───────────────────────────────────────────────────────────────
function SectionCategories({ rangement, aucuneMaison, ecrire, idReel, categoriesReelles, etablissementId }) {
  const [nouveau, setNouveau] = React.useState('');
  const [editee, setEditee] = React.useState(null); // id de la catégorie ouverte
  const liste = rangement.categories.filter((c) => !estCategorieVirtuelle(c.id));
  const ouverte = liste.find((c) => c.id === editee) || null;
  // La colonne des pictos n'existe que si une catégorie en porte un.
  const habillees = liste.some((c) => c.couleur || pictoParId(c.picto));

  async function ajouter() {
    const nom = nouveau.trim().slice(0, 40);
    if (!nom) return;
    await ecrire(async () => {
      const reelles = await categoriesReelles();
      if (!reelles) return {};
      const ordre = reelles.reduce((m, c) => Math.max(m, c.ordre), -1) + 1;
      const r = await caisse.creerCategories(etablissementId, [{ nom, ordre }]);
      if (!r.error) setNouveau('');
      return r;
    });
  }

  async function ordonner(ids) {
    await ecrire(async () => {
      const reelles = await categoriesReelles();
      if (!reelles) return {};
      // Les ids affichés peuvent être ceux des défauts du code : passer par le nom.
      const parAffiche = new Map(liste.map((c) => [String(c.id), c.nom]));
      const reels = ids.map((id) => reelles.find((c) => c.id === id || c.nom === parAffiche.get(String(id)))?.id).filter(Boolean);
      return caisse.ordonnerCategories(reels);
    });
  }

  return (
    <>
      <p className="phrase">
        {aucuneMaison && <><span>Catégories proposées. Modifiez-les pour créer les vôtres.</span>{' '}</>}
        <span>Une catégorie désactivée quitte les onglets. Ses produits restent dans la recherche.</span>
      </p>
      <ListeTriable
        items={liste}
        cle={(c) => c.id}
        onOrdonner={ordonner}
        rendu={(c) => {
          const picto = pictoParId(c.picto);
          const masquee = c.actif === false;
          return (
            <div className="rangee" style={st.ligne}>
              {habillees && (
                <span style={{ ...st.pastilleCat, ...(c.couleur ? { background: `var(--caisse-${c.couleur})` } : null) }} data-cadre="" aria-hidden="true">
                  {picto && <picto.Icone size={18} strokeWidth={1.75} />}
                </span>
              )}
              <span className="rangee-corps">
                <span className="rangee-titre" data-no-translate="" style={masquee ? st.masquee : null}>{c.nom}</span>
                <span className="rangee-detail">
                  {nombre(c.articles.length)} <span>{c.articles.length > 1 ? 'produits' : 'produit'}</span>
                  {masquee && <>{', '}<span>masquée</span></>}
                  {c.poste && POSTES.some((p) => p.id === c.poste) && <>{', '}<span>{POSTES.find((p) => p.id === c.poste).phrase}</span></>}
                </span>
              </span>
              <Btn onClick={() => setEditee(c.id)}>Modifier</Btn>
              <Interrupteur
                checked={!masquee} label="Affichée à la caisse"
                onChange={() => ecrire(async () => {
                  const id = await idReel(c);
                  return id ? caisse.majCategorie(id, { actif: masquee }) : {};
                })}
              />
            </div>
          );
        }}
      />
      <Ajout label="Nouvelle catégorie" valeur={nouveau} onValeur={setNouveau} onAjouter={ajouter} />

      {ouverte && (
        <FenetreCategorie
          categorie={ouverte}
          vide={ouverte.articles.length === 0}
          onEnregistrer={(valeurs) => ecrire(async () => {
            const id = await idReel(ouverte);
            if (!id) return {};
            const r = await caisse.majCategorie(id, valeurs);
            if (!r.error) setEditee(null);
            return r;
          })}
          onSupprimer={() => ecrire(async () => {
            const id = await idReel(ouverte);
            if (!id) return {};
            setEditee(null);
            return caisse.supprimerCategorie(id);
          })}
          onFermer={() => setEditee(null)}
        />
      )}
    </>
  );
}

function FenetreCategorie({ categorie, vide, onEnregistrer, onSupprimer, onFermer }) {
  const [nom, setNom] = React.useState(categorie.nom);
  const [couleur, setCouleur] = React.useState(categorie.couleur || null);
  const [picto, setPicto] = React.useState(categorie.picto || null);
  const [poste, setPoste] = React.useState(categorie.poste || null);
  return (
    <Fenetre
      id="caisse-categorie" titre={categorie.nom} largeur={620} onClose={onFermer}
      pied={(
        <>
          {vide && <Btn variant="danger" style={{ marginRight: 'auto' }} onClick={onSupprimer}>Supprimer</Btn>}
          <Btn onClick={onFermer}>Annuler</Btn>
          <Btn variant="primary" disabled={!nom.trim()} onClick={() => onEnregistrer({ nom: nom.trim(), couleur, picto, poste })}>Enregistrer</Btn>
        </>
      )}
    >
      <label style={fst.section}>
        <span style={fst.label}>Nom de la catégorie</span>
        <input type="text" value={nom} maxLength={40} onChange={(e) => setNom(e.target.value)} style={fst.champ} />
        {!vide && <span style={fst.remarque}>Pour supprimer cette catégorie, retirez d’abord les produits qu’elle contient.</span>}
      </label>
      <div style={fst.section}>
        <span style={fst.label}>Couleur des boutons de la catégorie</span>
        <ChoixCouleur valeur={couleur} onChange={setCouleur} />
      </div>
      <div style={fst.section}>
        <span style={fst.label}>Pictogramme</span>
        <ChoixPicto valeur={picto} onChange={setPicto} />
      </div>
      {/* Poste en cuisine (lot L4) : le KDS montre les plats de la catégorie
          dans l'onglet de ce poste. Sans poste, ils restent dans « Tous ». */}
      <div style={fst.section} data-poste-categorie="">
        <span style={fst.label}>Poste en cuisine</span>
        <ChoixPilules
          label="Poste en cuisine" valeur={poste} onChange={setPoste}
          options={[{ id: null, label: 'Aucun' }, ...POSTES.map((p) => ({ id: p.id, label: p.label }))]}
        />
        <span style={fst.remarque}>Au KDS, chaque poste ne voit que les plats de ses catégories.</span>
      </div>
    </Fenetre>
  );
}

// ── Produits : ranger et ordonner ────────────────────────────────────────────
function SectionProduits({ rangement, boutons, ecrire, idReel, etablissementId }) {
  const [filtre, setFiltre] = React.useState(null);
  const [recherche, setRecherche] = React.useState('');
  const [choisis, setChoisis] = React.useState([]);

  const avecProduits = rangement.categories.filter((c) => c.articles.length > 0);
  // On ouvre sur les boissons à trier quand il y en a : c'est le tri attendu.
  const defaut = avecProduits.find((c) => c.id === ID_A_TRIER)?.id || avecProduits[0]?.id || null;
  const actif = avecProduits.some((c) => c.id === filtre) ? filtre : defaut;
  const categorie = rangement.categories.find((c) => c.id === actif) || null;
  const match = makeSearchMatcher(recherche);
  const produits = (categorie?.articles || []).filter((a) => match(a.nom, boutons?.[a.id]?.nom_court));
  const cibles = rangement.categories.filter((c) => !estCategorieVirtuelle(c.id) && c.id !== actif);
  const tousChoisis = produits.length > 0 && produits.every((a) => choisis.includes(a.id));
  const triable = Boolean(categorie) && !estCategorieVirtuelle(categorie.id) && !recherche.trim();

  const basculer = (id) => setChoisis((v) => (v.includes(id) ? v.filter((x) => x !== id) : [...v, id]));

  async function ranger(cible) {
    const ids = choisis.filter((id) => produits.some((a) => a.id === id));
    if (!ids.length) return;
    await ecrire(async () => {
      const id = await idReel(cible);
      if (!id) return {};
      const r = await caisse.rangerProduits(etablissementId, ids, id);
      if (!r.error) { setChoisis([]); notify('Produits rangés', 'success'); }
      return r;
    });
  }

  const rang = (a) => (
    <label style={st.produit}>
      <input type="checkbox" checked={choisis.includes(a.id)} onChange={() => basculer(a.id)} style={st.case} />
      <span data-no-translate="">{a.nom}</span>
    </label>
  );

  return (
    <>
      <div className="pile-tete">
        <SegmentedTabs
          tabs={avecProduits.map((c) => ({
            id: c.id,
            label: <><span data-no-translate="">{c.nom}</span> {nombre(c.articles.length)}</>,
          }))}
          active={actif}
          onChange={(id) => { setFiltre(id); setChoisis([]); }}
        />
        <ChampRecherche value={recherche} onChange={setRecherche} placeholder="Chercher un produit" libelle="Chercher un produit" style={{ flex: '1 1 200px' }} />
        <Btn onClick={() => setChoisis(tousChoisis ? [] : produits.map((a) => a.id))}>{tousChoisis ? 'Tout décocher' : 'Tout cocher'}</Btn>
      </div>

      {choisis.length > 0 ? (
        <div className="bandeau-geste" role="group" aria-label="Ranger dans une catégorie">
          <span>{nombre(choisis.length)} <span>{choisis.length > 1 ? 'produits choisis, à ranger dans :' : 'produit choisi, à ranger dans :'}</span></span>
          {cibles.map((c) => <Btn key={c.id} onClick={() => ranger(c)}><span data-no-translate="">{c.nom}</span></Btn>)}
        </div>
      ) : (
        <p className="phrase">
          <span>Cochez des produits pour les ranger dans une autre catégorie.</span>
          {triable && produits.length > 1 && <>{' '}<span>Glissez la poignée pour changer leur ordre.</span></>}
        </p>
      )}

      {!produits.length && <p className="phrase">Vous n’avez pas encore de produit ici.</p>}
      {triable ? (
        <ListeTriable
          items={produits}
          cle={(a) => a.id}
          onOrdonner={(ids) => ecrire(() => caisse.ordonnerProduits(etablissementId, ids))}
          rendu={rang}
        />
      ) : (
        <div className="bandes">{produits.map((a) => <div key={a.id}>{rang(a)}</div>)}</div>
      )}
    </>
  );
}

// ── Modes ────────────────────────────────────────────────────────────────────
function SectionModes({ reglages, regler }) {
  const { visibles, max, libelles } = reglages.modes;
  const ecrireModes = (partiel) => regler({ modes: { visibles, max, libelles, ...partiel } });
  const rangs = Array.from({ length: 1 + max }, (_, i) => i + 1);
  const nombres = (de) => Array.from({ length: MODES_SUIVRE_MAX - de + 1 }, (_, i) => ({ id: de + i, label: nombre(de + i) }));

  return (
    <div style={ui.liste}>
      <Ligne colonne titre="Modes « à suivre » affichés" aide="Toujours visibles dans la commande, avec « En direct ».">
        <ChoixPilules
          label="Modes « à suivre » affichés" valeur={visibles} options={nombres(0)}
          onChange={(n) => ecrireModes({ visibles: n, max: Math.max(max, n) })}
        />
      </Ligne>
      <Ligne
        colonne titre="Jusqu'où va le « + »"
        aide={max > visibles
          ? 'Le « + » affiche les modes suivants, un par un.'
          : 'Sans « + » : la barre montre toujours les mêmes modes.'}
      >
        <ChoixPilules label="Jusqu'où va le « + »" valeur={max} options={nombres(visibles)} onChange={(n) => ecrireModes({ max: n })} />
      </Ligne>
      <Ligne colonne titre="Nom de chaque mode" aide="Si vous laissez ce champ vide, le nom proposé sera conservé.">
        <div style={st.champs}>
          {rangs.map((s) => (
            <NomDeMode
              key={s} rang={s} valeur={libelles[s - 1] || ''}
              onRenommer={(nom) => ecrireModes({ libelles: rangs.map((r) => (r === s ? nom : libelles[r - 1] || '')) })}
            />
          ))}
        </div>
      </Ligne>
    </div>
  );
}

// Le nom s'enregistre quand on quitte le champ, ou à Entrée.
function NomDeMode({ rang, valeur, onRenommer }) {
  const [nom, setNom] = React.useState(valeur);
  React.useEffect(() => { setNom(valeur); }, [valeur]);
  const garder = () => { const n = nom.trim(); setNom(n); if (n !== valeur) onRenommer(n); };
  return (
    <label style={fst.section}>
      <span style={fst.label}>{libelleModeDefaut(rang)}</span>
      <input
        type="text" value={nom} maxLength={24} placeholder={libelleModeDefaut(rang)}
        onChange={(e) => setNom(e.target.value)} onBlur={garder}
        onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} style={fst.champ}
      />
    </label>
  );
}

// ── Liste de textes (cuissons, « sans » rapides) ─────────────────────────────
function SectionListe({ titre, aide, label, valeurs, perso, min = 0, onChange, onDefaut }) {
  return (
    <div style={ui.liste}>
      <Ligne colonne titre={titre} aide={aide}>
        <ListeTextes
          label={label} placeholder={label} valeurs={valeurs} propres={Boolean(perso)} min={min} max={24} maxLen={30}
          vide="Aucun pour l’instant." onChange={onChange}
        />
        {onDefaut && perso && <div className="regl-gestes"><Btn onClick={onDefaut}>Revenir à la liste proposée</Btn></div>}
      </Ligne>
    </div>
  );
}

// ── Cartes en vente (v5) ─────────────────────────────────────────────────────
// La maison choisit quelles cartes alimentent la caisse. Sans choix
// (cartes_ids absente), toutes les cartes actives vendent, celles créées plus
// tard comprises. Seules les cartes actives sont listées : une carte archivée
// ou cachée ne vend jamais, et son nom ne s'affiche pas ici. Tout cocher
// revient au réglage par défaut ; la dernière carte ne se décoche pas (une
// liste vide voudrait dire « toutes »).
function SectionCartes({ cartes, reglages, regler }) {
  const ids = cartes.map((c) => c.id);
  const choisies = reglages.cartes_ids.filter((id) => ids.includes(id));
  const restreint = reglages.cartes_ids.length > 0;
  const cochee = (id) => !restreint || choisies.includes(id);

  function basculer(id) {
    const avant = restreint ? choisies : ids;
    const apres = avant.includes(id) ? avant.filter((x) => x !== id) : [...avant, id];
    if (!apres.length) { notify('Gardez au moins une carte en vente.', 'warning'); return; }
    const toutes = ids.every((x) => apres.includes(x));
    regler({ cartes_ids: toutes ? null : ids.filter((x) => apres.includes(x)) });
  }

  // Les cartes des boissons (Carte des boissons, cartes.genre) dans leur
  // groupe, sous les cartes de mets ; un seul réglage pour les deux.
  const groupes = [
    { titre: 'Cartes des plats', liste: cartes.filter((c) => c.genre !== 'boissons') },
    { titre: 'Cartes des boissons', boissons: true, liste: cartes.filter((c) => c.genre === 'boissons') },
  ].filter((g) => g.liste.length);

  return (
    <div style={ui.liste}>
      {!cartes.length && <p className="phrase">Vous n’avez activé aucune carte pour cet établissement. Tous les plats actifs sont donc en vente.</p>}
      {groupes.map((g, i) => (
        <Ligne
          key={g.titre} colonne titre={g.titre}
          aide={i > 0 ? null : (restreint
            ? "Pour vendre les produits d’une nouvelle carte, cochez-la ici. Vos tickets en cours restent inchangés."
            : 'Toutes les cartes actives sont en vente. Décochez une carte pour la retirer.')}
        >
          <div className="cases" data-caisse-cartes-boissons={g.boissons ? '' : undefined}>
            {g.liste.map((c) => (
              <label key={c.id}>
                <input type="checkbox" checked={cochee(c.id)} onChange={() => basculer(c.id)} />
                <span data-no-translate="">{c.nom}</span>
              </label>
            ))}
          </div>
        </Ligne>
      ))}
      {restreint && !choisies.length && cartes.length > 0 && (
        <p className="phrase" data-ton="warning">Les cartes choisies ne sont plus actives. Cochez une carte pour vendre.</p>
      )}
      <p className="phrase">Une carte archivée ou cachée ne vend jamais.</p>
      {restreint && <div className="regl-gestes"><Btn onClick={() => regler({ cartes_ids: null })}>Remettre toutes les cartes en vente</Btn></div>}
    </div>
  );
}

// ── Vente en détail (29.11.2026) ─────────────────────────────────────────────
// Un plat qui regroupe plusieurs recettes (le « Plateau à table » du Rucher)
// se vend à la caisse recette par recette : cocher le plat crée, au besoin, un
// plat par recette (cette seule recette, sur aucune carte, sans prix : le prix
// du plat entier ne se répartit pas tout seul), puis la caisse montre ces plats à la place du plat entier. La
// carte ne change pas. Décocher remet le plat entier en vente ; les plats de
// recette restent en base et sont repris si on coche à nouveau. Les plats créés
// prennent la catégorie de caisse du plat entier.
function SectionDetail({ etablissementId, plats, tous, boutons, reglages, regler, onChange, onPlatsChange }) {
  const [noms, setNoms] = React.useState(null); // Map recette -> nom, null en lecture
  const [lecture, setLecture] = React.useState('lecture');
  const [enCours, setEnCours] = React.useState(null);
  const regle = reglages.plats_detailles;

  React.useEffect(() => {
    let vivant = true;
    (async () => {
      const db = dbService.getDb();
      try {
        const liste = db ? await db.listRecettes(etablissementId, { strict: true }) : [];
        if (!vivant) return;
        setNoms(new Map((liste || []).map((r) => [r.id, r.nom])));
        setLecture('lue');
      } catch (e) {
        console.warn('[réglages caisse] recettes', e);
        if (vivant) setLecture('echec');
      }
    })();
    return () => { vivant = false; };
  }, [etablissementId]);

  async function detailler(plat) {
    const db = dbService.getDb();
    if (!db || enCours || !noms) return;
    setEnCours(plat.id);
    const recettes = { ...(regle[plat.id] || {}) };
    const ids = new Set((tous || []).map((p) => p.id));
    const crees = [];
    let echec = false;
    try {
      for (const rid of recettesDuPlat(plat)) {
        if (recettes[rid] && ids.has(recettes[rid])) continue;
        const existant = platDeLaRecette(tous, rid);
        if (existant) { recettes[rid] = existant.id; continue; }
        const nom = String(noms.get(rid) || '').trim();
        if (!nom) continue; // recette illisible : sautée, le plat reste complétable
        try {
          const cree = await db.upsertPlat({
            etablissementId, nom, categorie: plat.categorie, prixVente: null,
            notes: `Vendu à la caisse en détail de « ${plat.nom} ».`, actif: true,
          });
          await db.linkRecetteToPlat(cree.id, rid, 'composant', 0);
          recettes[rid] = cree.id;
          crees.push(cree.id);
        } catch (e) {
          console.warn('[réglages caisse] plat de recette', e);
          echec = true;
          break;
        }
      }
      // Ce qui a été créé est gardé, même après un échec : rien ne se recrée.
      if (Object.keys(recettes).length) await regler({ plats_detailles: { ...regle, [plat.id]: recettes } });
      // Les produits créés se rangent dans la catégorie de caisse du plat entier
      // (sinon ils tomberaient dans celle de plats.categorie, ailleurs dans la grille).
      const categorie = boutons?.[plat.id]?.categorie_id;
      if (crees.length && categorie) {
        const { error } = await caisse.rangerProduits(etablissementId, crees, categorie);
        if (error) notify(error, 'error');
        await onChange?.();
      }
      await onPlatsChange?.();
      if (echec) notify("Nous n’avons pas pu créer une partie des produits. Réessayez avec « Compléter ».", 'error');
    } finally {
      setEnCours(null);
    }
  }

  async function remettreEntier(plat) {
    if (enCours) return;
    setEnCours(plat.id);
    try {
      const reste = { ...regle };
      delete reste[plat.id];
      await regler({ plats_detailles: Object.keys(reste).length ? reste : null });
    } finally {
      setEnCours(null);
    }
  }

  return (
    <>
      <p className="phrase">
        <span>Activez un plat pour vendre ses recettes séparément.</span>{' '}
        <span>Ajoutez ensuite le prix de chaque produit créé.</span>
      </p>
      {lecture === 'echec' && <p className="phrase" data-ton="danger">Nous n’avons pas pu récupérer les recettes. Rouvrez cette section pour réessayer.</p>}
      <GroupeListe titre="Plats vendus recette par recette">
        {!plats.length && <p>Aucun des plats que vous proposez à la vente ne regroupe plusieurs recettes.</p>}
        {plats.map((p) => {
          const detaille = Boolean(regle[p.id]);
          const recettes = recettesDuPlat(p);
          const manquantes = detaille ? recettesSansPlat(p, regle[p.id], tous).length : 0;
          const liste = noms ? recettes.map((rid) => noms.get(rid)).filter(Boolean).join(', ') : '';
          return (
            <Rangee
              key={p.id} brut titre={p.nom} data-caisse-detail={p.id}
              detail={<>{nombre(recettes.length)} <span>recettes</span>{liste && <> <span>:</span> <span data-no-translate="">{liste}</span></>}</>}
              geste={(
                <span className="rangee-gestes">
                  {detaille && manquantes > 0 && <Btn onClick={() => detailler(p)} disabled={Boolean(enCours) || lecture !== 'lue'}>Compléter</Btn>}
                  <Interrupteur
                    checked={detaille} label="Vendre recette par recette"
                    disabled={Boolean(enCours) || (!detaille && lecture !== 'lue')}
                    onChange={() => (detaille ? remettreEntier(p) : detailler(p))}
                  />
                </span>
              )}
            />
          );
        })}
      </GroupeListe>
      {enCours && <p className="phrase" role="status">Nous créons les produits…</p>}
    </>
  );
}

// ── Mode test (v6) ───────────────────────────────────────────────────────────
// Le réglage « Envoyer les tests en cuisine », la purge des tickets de test
// et, pour consultant et patron (la base ne le rend qu'à eux), le journal du
// mode test : qui est entré, sorti, a vidé, sur quel poste, combien de tickets
// et pour quel montant.
const ACTIONS_JOURNAL = {
  entree: 'Entrée en mode test',
  sortie: 'Sortie du mode test',
  purge: 'Tickets de test vidés',
  formation_debut: 'Maison mise en formation',
  formation_fin: 'Formation terminée',
};

// ── Mode formation (03.12.2026) ──────────────────────────────────────────────
// Toute la maison s'exerce sur la caisse, en doublon de l'ancien système,
// jusqu'au vrai démarrage : chaque ticket est un ticket de test (la base le
// garantit), sans coordonnées légales ni rappel de clôture. Tout le monde voit
// l'état ; le consultant seul l'ouvre et le termine (la base refuse les
// autres). Terminer vide les tickets d'exercice de la maison.
function BlocFormation({ etablissementId, role, onChange }) {
  // undefined : en lecture ; null : hors formation ; objet : en formation.
  const [formation, setFormation] = React.useState(undefined);
  const [erreur, setErreur] = React.useState(null);
  const [enCours, setEnCours] = React.useState(false);
  const peutRegler = role === 'consultant';

  const lire = React.useCallback(async () => {
    const { data, error } = await caisse.lireFormation(etablissementId);
    if (error) { setErreur(error); return; }
    setErreur(null);
    setFormation(data);
  }, [etablissementId]);
  React.useEffect(() => { lire(); }, [lire]);

  async function regler(actif) {
    if (enCours || !peutRegler) return;
    const question = actif
      ? "Activer la formation sur tous les postes ? Les tickets d’exercice sont exclus des ventes et effacés après 24 heures. Vous n’avez pas à saisir le numéro de TVA ni les coordonnées de l’établissement."
      : "Terminer la formation ? Tous les tickets d’exercice seront supprimés. Les ventes compteront à nouveau. Pour encaisser, indiquez le numéro de TVA et les coordonnées de l’établissement.";
    if (!window.confirm(question)) return;
    setEnCours(true);
    try {
      const { error } = await caisse.reglerFormation(etablissementId, actif);
      if (error) { notify(error, 'error'); return; }
      notify(actif ? 'Votre établissement est en mode formation' : 'La formation est terminée. La caisse enregistre à nouveau vos ventes.', 'success');
      await lire();
      onChange?.();
    } finally {
      setEnCours(false);
    }
  }

  const depuis = formation ? zurichDateHeure(formation.depuis) : null;
  const aide = erreur || (formation === undefined ? 'Chargement…' : formation ? (
    <>
      <span>Votre établissement est en mode formation depuis le</span> {nombre(depuis.date)}
      {formation.par_nom && <>{' '}<span>(</span><span data-no-translate="">{formation.par_nom}</span><span>)</span></>}.
      {' '}<span>Tous les postes sont en formation. Les tickets sont exclus des ventes et effacés sous 24 heures.</span>
      {' '}<span>Vous pouvez vous exercer sans numéro de TVA, sans coordonnées et sans clôture.</span>
    </>
  ) : "Gardez votre ancienne caisse en service. Entraînez-vous sur tous les postes sans modifier vos ventes.");
  return (
    <div data-caisse-formation={formation ? 'oui' : 'non'}>
      <Ligne titre="Formation de la maison" aide={aide}>
        {formation !== undefined && !erreur && (peutRegler ? (
          formation
            ? <Btn variant="danger" disabled={enCours} onClick={() => regler(false)}>Terminer la formation</Btn>
            : <Btn disabled={enCours} onClick={() => regler(true)}>Commencer la formation</Btn>
        ) : (
          <span style={st.texteDoux}>Réservé au consultant</span>
        ))}
      </Ligne>
    </div>
  );
}

function SectionTest({ etablissementId, reglages, regler, poste, peutLireJournal, onTestsVides, role = null }) {
  const [journal, setJournal] = React.useState(null);
  const [enCours, setEnCours] = React.useState(false);
  // L'entrée en mode test est revenue à la caisse le 18.11.2026 (menu
  // « Plus »), la sortie reste dans son bandeau. Ici, ce qui vaut pour toute
  // la maison : l'envoi en cuisine, la purge, le journal.

  const lireJournal = React.useCallback(async () => {
    if (!peutLireJournal) return;
    const { data, error } = await caisse.listJournalTests(etablissementId);
    if (!error) setJournal(data);
  }, [etablissementId, peutLireJournal]);
  React.useEffect(() => { lireJournal(); }, [lireJournal]);

  async function vider() {
    if (enCours) return;
    if (!window.confirm('Supprimer les tickets de test sur tous les postes ? Vos tickets de vente seront conservés.')) return;
    setEnCours(true);
    try {
      const { error } = await caisse.viderTests(etablissementId, poste);
      if (error) { notify(error, 'error'); return; }
      notify('Tickets de test vidés', 'success');
      onTestsVides?.();
      lireJournal();
    } finally {
      setEnCours(false);
    }
  }

  return (
    <>
      <div style={ui.liste}>
        <BlocFormation etablissementId={etablissementId} role={role} onChange={() => { onTestsVides?.(); lireJournal(); }} />
        <Ligne
          titre="Envoyer les tests en cuisine"
          aide="Pour tester un poste, ouvrez « Plus » dans la caisse. Les bons porteront la mention TEST."
        >
          <Interrupteur
            checked={Boolean(reglages.tests_en_cuisine)} label="Envoyer les tests en cuisine"
            onChange={() => regler({ tests_en_cuisine: reglages.tests_en_cuisine ? null : true })}
          />
        </Ligne>
        <Ligne
          titre="Tickets de test"
          aide="Vous pouvez supprimer les tickets de test de tous les postes. Les tickets de vente seront conservés."
        >
          <Btn variant="danger" disabled={enCours} onClick={vider}>Vider les tickets de test</Btn>
        </Ligne>
      </div>

      {peutLireJournal && (
        <GroupeListe titre="Journal du mode test" data-caisse-journal-tests="">
          {journal && !journal.length && <p>Vous n’avez pas encore utilisé le mode test dans cet établissement.</p>}
          {(journal || []).map((j) => {
            const quand = zurichDateHeure(j.created_at);
            const nomPoste = libellePoste(j.poste);
            return (
              <Rangee
                key={j.id} titre={ACTIONS_JOURNAL[j.action] || j.action}
                detail={(
                  <>
                    {j.auteur_nom ? <span data-no-translate="">{j.auteur_nom}</span> : <span>Purge automatique</span>}
                    {nomPoste && <>, <span>poste</span> <span data-no-translate="">{nomPoste}</span></>}
                    {!String(j.action).startsWith('formation') && (
                      <>
                        , {nombre(j.nombre)} <span>{Number(j.nombre) > 1 ? 'tickets de test' : 'ticket de test'}</span>
                        , {nombre(chf(j.montant))} <span>CHF</span>
                      </>
                    )}
                  </>
                )}
                droite={nombre(`${quand.date} ${quand.heure}`)}
              />
            );
          })}
        </GroupeListe>
      )}
    </>
  );
}

// ── Moyens de paiement ───────────────────────────────────────────────────────
function SectionPaiement({ reglages, regler }) {
  const moyens = reglages.moyens_paiement;
  const perso = reglages.perso.moyens_paiement;
  const [libelle, setLibelle] = React.useState('');
  const [famille, setFamille] = React.useState('autre');
  const ecrireMoyens = (liste) => regler({ moyens_paiement: liste });

  function ajouter() {
    const l = libelle.trim().slice(0, 40);
    if (!l) return;
    if (moyens.some((m) => m.libelle === l)) { notify('Ce moyen est déjà dans la liste.', 'warning'); return; }
    if (moyens.length >= 8) { notify('Huit moyens de paiement au plus.', 'warning'); return; }
    ecrireMoyens([...moyens, { cle: famille, libelle: l }]);
    setLibelle('');
  }

  return (
    <>
      <p className="phrase">Boutons de l’encaissement. Glissez la poignée pour changer l’ordre.</p>
      <ListeTriable
        items={moyens}
        cle={(m) => m.libelle}
        onOrdonner={(libelles) => ecrireMoyens(libelles.map((l) => moyens.find((m) => m.libelle === l)).filter(Boolean))}
        rendu={(m) => (
          <div className="rangee" style={st.ligne}>
            <span className="rangee-corps">
              <span className="rangee-titre" data-no-translate={perso ? '' : undefined}>{m.libelle}</span>
              {LIBELLES_FAMILLES[m.cle] !== m.libelle && <span className="rangee-detail"><span>Compté en :</span> <span>{LIBELLES_FAMILLES[m.cle]}</span></span>}
            </span>
            <Btn disabled={moyens.length <= 1} onClick={() => ecrireMoyens(moyens.filter((x) => x.libelle !== m.libelle))}>Retirer</Btn>
          </div>
        )}
      />
      <div style={{ ...ui.liste, paddingTop: 10 }}>
        <Ligne colonne titre="Ajouter un moyen" aide="TWINT, bon cadeau, chambre. Choisissez son classement dans la clôture.">
          <ChoixPilules label="Compté en :" valeur={famille} options={FAMILLES_PAIEMENT.map((f) => ({ id: f, label: LIBELLES_FAMILLES[f] }))} onChange={setFamille} />
          <Ajout label="Nom du moyen" valeur={libelle} onValeur={setLibelle} onAjouter={ajouter} />
        </Ligne>
        {perso && (
          <Ligne titre="Liste proposée" aide={<span>{REGLAGES_DEFAUT.moyens_paiement.map((m) => m.libelle).join(', ')}</span>}>
            <Btn onClick={() => regler({ moyens_paiement: null })}>Revenir à la liste proposée</Btn>
          </Ligne>
        )}
      </div>
    </>
  );
}

// ── TVA et clôture (v7) ──────────────────────────────────────────────────────
// Taux par catégorie et taux réduit à l'emporter (colonnes de
// caisse_categories ; la base les lit à l'encaissement et fige le taux sur
// chaque ligne), arrondi des espèces, fin de la journée, bascule midi et
// soir, coordonnées imprimées sur la quittance. Rien n'est inventé : un champ
// vide n'est pas imprimé.
const CHAMPS_LEGAUX = [
  { cle: 'raison_sociale', label: 'Raison sociale' },
  { cle: 'numero_tva', label: 'Numéro de TVA', exemple: 'CHE-123.456.789 TVA' },
  { cle: 'adresse', label: 'Rue et numéro' },
  { cle: 'localite', label: 'Code postal et localité' },
];

function SectionTva({ rangement, reglages, regler, ecrire, idReel, role = null }) {
  const categories = rangement.categories.filter((c) => !estCategorieVirtuelle(c.id));
  const [legal, setLegal] = React.useState(reglages.legal);
  React.useEffect(() => { setLegal(reglages.legal); }, [reglages.legal]);
  const modifie = JSON.stringify(legal) !== JSON.stringify(reglages.legal);
  const numeroDouteux = legal.numero_tva.trim() !== '' && !numeroTvaValable(legal.numero_tva);
  const manquesEnregistres = manquesLegauxCaisse(reglages);

  const majCategorie = (c, partiel) => ecrire(async () => {
    const id = await idReel(c);
    if (!id) return { error: null };
    return caisse.majTvaCategorie(id, partiel);
  });

  return (
    <div data-reglages-tva="">
      <div style={ui.liste}>
        <Ligne
          colonne titre="Coordonnées imprimées sur la quittance"
          aide={manquesEnregistres.length > 0 ? null : 'Laissez ce champ vide si vous ne souhaitez pas l’imprimer.'}
        >
          {manquesEnregistres.length > 0 && (
            <p style={{ ...encadreStyle('alerte'), margin: '0 0 16px' }} data-legal-manquant="">
              <span>Pour encaisser, complétez les coordonnées manquantes de votre établissement.</span>
              {' '}<ListeManques manques={manquesEnregistres} />.
            </p>
          )}
          <div style={st.champs}>
            {CHAMPS_LEGAUX.map((c) => (
              <label key={c.cle} style={fst.section}>
                <span style={fst.label}>{c.label}</span>
                <input type="text" value={legal[c.cle]} placeholder={c.exemple} onChange={(e) => setLegal({ ...legal, [c.cle]: e.target.value })} style={fst.champ} />
              </label>
            ))}
          </div>
          {numeroDouteux && <p className="phrase" data-ton="danger">Numéro de TVA non valable. Format : CHE-123.456.789 TVA.</p>}
          <div style={{ paddingTop: 14 }}>
            <Btn
              variant="primary"
              disabled={!modifie}
              onClick={() => regler({
                legal: Object.values(legal).some((v) => String(v).trim())
                  ? Object.fromEntries(Object.entries(legal).map(([k, v]) => [k, k === 'numero_tva' ? (normaliserNumeroTva(v) || String(v).trim()) : String(v).trim()]))
                  : null,
              })}
            >
              Enregistrer les coordonnées
            </Btn>
          </div>
        </Ligne>
      </div>

      <GroupeListe titre="Taux de TVA par catégorie">
        {categories.map((c) => (
          <div key={c.id} className="caisse-tva" data-tva-categorie="">
            <span className="rangee-titre" data-no-translate="">{c.nom}</span>
            <ChoixPilules
              label="Taux de TVA" valeur={Number(c.taux_tva ?? 8.1)}
              options={TAUX_CATEGORIE.map((t) => ({ id: t, label: <>{nombre(String(t).replace('.', ','))} <span>%</span></> }))}
              onChange={(t) => majCategorie(c, { tauxTva: t })}
            />
            <label>
              <input type="checkbox" checked={Boolean(c.emporter_reduit)} onChange={(e) => majCategorie(c, { emporterReduit: e.target.checked })} style={st.case} />
              <span>Taux réduit à emporter</span>
            </label>
          </div>
        ))}
      </GroupeListe>
      <p className="phrase">
        <span>À emporter, le taux réduit concerne les catégories cochées.</span>{' '}
        <span>L’alcool, les articles libres et les autres produits gardent le taux normal.</span>
      </p>

      <div style={{ ...ui.liste, paddingTop: 10 }}>
        <Ligne titre="Arrondir les espèces aux 5 centimes" aide="L’arrondi s’applique à la part réglée en espèces. Vous retrouverez l’écart dans la clôture.">
          <Interrupteur
            checked={Boolean(reglages.arrondi_especes)} label="Arrondir les espèces aux 5 centimes"
            onChange={() => regler({ arrondi_especes: reglages.arrondi_especes ? false : null })}
          />
        </Ligne>
        <div data-reglage-especes-hors-ligne="">
          <Ligne
            ancre="especes-sans-reseau" titre="Encaisser en espèces sans réseau"
            aide="Hors ligne, encaissez uniquement en espèces. Le ticket sera numéroté au retour de la connexion."
          >
            <Interrupteur
              checked={Boolean(reglages.especes_hors_ligne)} label="Encaisser en espèces sans réseau"
              onChange={() => regler({ especes_hors_ligne: reglages.especes_hors_ligne ? null : true })}
            />
          </Ligne>
        </div>
        <Ligne colonne titre="La journée de caisse finit à" aide="Après minuit, les tickets comptent sur la veille jusqu’à cette heure.">
          <ChoixPilules
            label="La journée de caisse finit à" valeur={reglages.fin_journee}
            options={HEURES_FIN_JOURNEE.map((h) => ({ id: h, label: nombre(h) }))}
            onChange={(h) => regler({ fin_journee: h === REGLAGES_DEFAUT.fin_journee ? null : h })}
          />
        </Ligne>
        <Ligne colonne titre="Le service passe de midi à soir à">
          <ChoixPilules
            label="Le service passe de midi à soir à" valeur={reglages.bascule_service}
            options={HEURES_BASCULE.map((h) => ({ id: h, label: nombre(h) }))}
            onChange={(h) => regler({ bascule_service: h === REGLAGES_DEFAUT.bascule_service ? null : h })}
          />
        </Ligne>
        {/* All-inclusive (03.12.2026) : la maison ne remet aucune quittance,
            l'encaissement ne demande pas les coordonnées légales. Une
            déclaration sur la maison : le consultant seul la change. */}
        <div data-reglage-all-inclusive={reglages.all_inclusive ? 'oui' : 'non'}>
          <Ligne
            titre="All-inclusive"
            aide={(
              <>
                <span>Tout est compris dans le séjour : pas de quittance ni de coordonnées légales.</span>
                {role !== 'consultant' && <>{' '}<span>Votre consultant peut modifier ce réglage pour vous.</span></>}
              </>
            )}
          >
            <Interrupteur
              checked={Boolean(reglages.all_inclusive)} disabled={role !== 'consultant'} label="All-inclusive"
              onChange={() => regler({ all_inclusive: reglages.all_inclusive ? null : true })}
            />
          </Ligne>
        </div>
      </div>
    </div>
  );
}

const st = {
  ligne: { columnGap: 14 },
  pastilleCat: {
    width: 32, height: 32, flexShrink: 0, borderRadius: 'var(--r)',
    display: 'inline-flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text)',
  },
  masquee: { color: 'var(--text2)', textDecoration: 'line-through' },
  ajout: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px 14px', maxWidth: 520, paddingTop: 14 },
  champs: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 200px), 1fr))', gap: '14px 20px', minWidth: 0 },
  produit: { display: 'flex', alignItems: 'center', gap: 12, minHeight: 52, minWidth: 0, fontSize: 'var(--t2)', color: 'var(--text)', overflowWrap: 'anywhere', cursor: 'pointer' },
  case: { width: 20, height: 20, margin: 0, flexShrink: 0, accentColor: 'var(--accent)', cursor: 'inherit' },
  texteDoux: { fontSize: 'var(--t2)', color: 'var(--text2)' },
};
