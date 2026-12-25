import React from 'react';
import { Archive, ArchiveRestore, CircleDollarSign, GlassWater, Pencil, Plus, Ruler } from 'lucide-react';
import { Btn, CarteRepere, Compte, GroupeListe, Rangee, SegmentedTabs } from '../../components/ui/index.jsx';
import { BoutonActions, Fenetre, fen, st as fst } from '../../components/ui/Fenetres.jsx';
import GestesTete from '../../components/ui/GestesTete.jsx';
import SearchToggle from '../../components/ui/SearchToggle.jsx';
import { canManageModule } from '../../data/demoData.js';
import { dbService } from '../../services/dbService.js';
import { listFormats } from '../../services/formatsService.js';
import { useCartes } from '../../hooks/useCartes.js';
import { useResumeRefresh } from '../../hooks/useResumeRefresh.js';
import { confirmLegacy } from '../../legacy/legacyApi.js';
import { makeSearchMatcher } from '../../utils/searchText.js';
import { grouperParRubrique } from '../../utils/categoriesBoisson.js';
import { colonnesFormats, formatDeLibelle, formatsParPlat, prixAffiche } from '../../utils/formatsBoisson.js';
import BoissonFenetre from './BoissonFenetre.jsx';
import './boissons.css';

// ─────────────────────────────────────────────────────────────────────────────
// Carte des boissons (22.11.2026) : les cartes de boissons de l'établissement
// (cartes.genre = 'boissons'), leurs boissons rangées par rubrique, leurs
// formats et leurs prix, en colonnes comme sur la carte papier. Les boissons
// sont des lignes de plats : la Caisse, la commande par QR, le KDS et les
// rapports les lisent comme avant, par plat_id.
//
// Droits : qui ouvre le module voit les prix (décision du 22.11.2026) ; ajouter,
// modifier, retirer une boisson et gérer les cartes demandent « Modifier » du
// module et le droit d'action carte_boissons (garde de présentation : la base
// ne vérifie que l'établissement). Cartes & Recettes ne montre ni ces cartes
// ni ces prix (useCartes, genre 'mets').
//
// Les noms de boissons et de cartes sont des données (data-no-translate) ;
// chaque prix vit dans son propre nœud.
// ─────────────────────────────────────────────────────────────────────────────

const chf = (n) => (Math.round(Number(n || 0) * 100) / 100).toFixed(2);

export default function CarteBoissons({ user, etablissement, legacyVersion }) {
  const etabId = etablissement?.id;
  const legacySB = dbService.getBridge();
  const peutModifier = canManageModule(user?.role, 'boissons') && canManageModule(user?.role, 'carte_boissons');
  const { cartes, archivedCartes, idsBoissons, status, addCarte, renameCarte, archiveCarte } = useCartes(etabId, { role: user?.role, genre: 'boissons' });

  const [plats, setPlats] = React.useState(null);
  const [formats, setFormats] = React.useState(() => new Map());
  const [erreur, setErreur] = React.useState(null);
  const [carteChoisie, setCarteChoisie] = React.useState(null);
  const [recherche, setRecherche] = React.useState('');
  // Fenêtre d'une boisson : { boisson } (null = nouvelle).
  const [fiche, setFiche] = React.useState(null);
  // Fenêtre du nom d'une carte : { carte } (null = nouvelle).
  const [nomCarte, setNomCarte] = React.useState(null);

  const charger = React.useCallback(async () => {
    if (!etabId || !legacySB) return;
    try {
      const [p, f] = await Promise.all([legacySB.db.listPlats(etabId, { strict: true }), listFormats(etabId)]);
      setPlats(p || []);
      if (f.error) setErreur(f.error);
      else { setFormats(formatsParPlat(f.data)); setErreur(null); }
    } catch {
      // Les listes à l'écran restent : une lecture ratée au réveil ne vide rien.
      setErreur('La carte des boissons ne s’est pas chargée.');
    }
  }, [etabId, legacySB]);

  React.useEffect(() => { charger(); }, [charger, legacyVersion]);
  React.useEffect(() => {
    if (!legacySB?.realtime?.subscribeReload || !etabId) return undefined;
    return legacySB.realtime.subscribeReload(['plats', 'carte_plats', 'plat_formats'], charger);
  }, [legacySB, etabId, charger]);
  useResumeRefresh(charger);

  const carte = cartes.find((c) => c.id === carteChoisie) || cartes[0] || null;
  const boissons = React.useMemo(() => {
    if (!carte || !plats) return [];
    return plats
      .filter((p) => p.actif !== false && (p.carteIds || []).includes(carte.id))
      .map((p) => ({ ...p, formats: formats.get(p.id) || [] }));
  }, [carte, plats, formats]);
  const match = makeSearchMatcher(recherche);
  const visibles = match.active ? boissons.filter((b) => match(b.nom, b.description, b.categorie)) : boissons;
  const rubriques = grouperParRubrique(visibles);

  const nbFormats = boissons.reduce((s, b) => s + b.formats.length, 0);
  const sansPrix = boissons.filter((b) => prixAffiche(b).prix == null || prixAffiche(b).prix <= 0).length;

  const gestion = [
    { titre: 'Nouvelle carte des boissons', detail: 'Une carte de plus, avec ses boissons et ses prix.', Icone: Plus, onClick: () => setNomCarte({ carte: null }) },
    carte && { titre: 'Renommer la carte', detail: carte.nom, Icone: Pencil, onClick: () => setNomCarte({ carte }) },
    carte && {
      titre: 'Archiver la carte',
      detail: 'Retirée des onglets et de la caisse. Les boissons sont gardées.',
      Icone: Archive,
      onClick: async () => {
        if (!confirmLegacy(`Voulez-vous archiver « ${carte.nom} » ? La carte peut être restaurée.`)) return;
        if (await archiveCarte(carte.id, true)) setCarteChoisie(null);
      },
    },
  ];
  const aRestaurer = archivedCartes.map((c) => ({ titre: c.nom, detail: 'Retour dans les onglets', onClick: () => archiveCarte(c.id, false) }));

  // Au téléphone, la carte, la recherche et le signe de l'ajout tiennent sur
  // une rangée.
  const barre = (
    <div className="pile-tete">
      {cartes.length > 1
        ? <SegmentedTabs tabs={cartes.map((c) => ({ id: c.id, label: <span data-no-translate="">{c.nom}</span> }))} active={carte.id} onChange={setCarteChoisie} deroulant titre="Cartes" />
        : <h2 className="boissons-nom" data-no-translate="">{carte?.nom}</h2>}
      <div className="module-actions tete-courte">
        {boissons.length > 0 && <SearchToggle value={recherche} onChange={setRecherche} placeholder="Rechercher une boisson…" />}
        {peutModifier && (
          <GestesTete id="boissons-gerer" titre="Gérer les cartes des boissons" gestes={[...gestion, aRestaurer.length > 0 && { titre: 'Restaurer une carte archivée', Icone: ArchiveRestore, choix: aRestaurer }]}>
            <BoutonActions id="boissons-gerer" label="Gérer" style={fst.secondaire} titre="Gérer les cartes des boissons" sections={[{ items: gestion }, { titre: 'Restaurer une carte archivée', items: aRestaurer }]} />
          </GestesTete>
        )}
        {peutModifier && carte && <Btn variant="primary" data-tuto="boisson-ajouter" onClick={() => setFiche({ boisson: null })}><Plus size={18} strokeWidth={1.75} aria-hidden="true" /><span>Ajouter une boisson</span></Btn>}
      </div>
    </div>
  );

  return (
    <div className="boissons-page" data-carte-boissons="">
      <div className="pile">
        {(cartes.length > 0 || archivedCartes.length > 0) && barre}

        {erreur && (
          <div className="bandeau-alerte" role="alert" style={{ marginBottom: 20 }}>
            <span>{erreur}</span>
            <Btn onClick={charger}>Réessayer</Btn>
          </div>
        )}

        {status === 'ready' && cartes.length === 0 && (
          <section className="bandeau">
            <h2 className="groupe-titre">Aucune carte des boissons</h2>
            <p className="phrase">
              {peutModifier
                ? 'Créez une carte, puis cochez-la dans les réglages de la caisse pour vendre ses boissons.'
                : 'La direction n’a pas encore créé la carte des boissons. Vous la retrouverez ici dès qu’elle sera prête.'}
            </p>
            {peutModifier && <Btn variant="primary" onClick={() => setNomCarte({ carte: null })}>Nouvelle carte des boissons</Btn>}
          </section>
        )}

        {carte && (
          <>
            {boissons.length > 0 && (
              <div>
                <CarteRepere Icone={GlassWater} valeur={<span data-no-translate="">{boissons.length}</span>} libelle={boissons.length > 1 ? 'boissons sur la carte' : 'boisson sur la carte'} />
                <CarteRepere Icone={Ruler} valeur={<span data-no-translate="">{nbFormats}</span>} libelle={nbFormats > 1 ? 'formats de vente' : 'format de vente'} detail="au verre, en carafe, en bouteille" />
                <CarteRepere Icone={CircleDollarSign} valeur={<span data-no-translate="">{sansPrix}</span>} libelle={sansPrix > 1 ? 'boissons sans prix' : 'boisson sans prix'} detail={sansPrix ? 'elles partent sans prix à la caisse' : 'toutes ont un prix'} />
              </div>
            )}
            {plats == null && !erreur && <p className="phrase">Lecture de la carte.</p>}
            {plats && boissons.length === 0 && (
              <p className="phrase">{peutModifier ? 'Cette carte ne contient pas encore de boisson. Pour ajouter la première, touchez « Ajouter une boisson ».' : 'Cette carte n’a pas encore de boisson.'}</p>
            )}
            {boissons.length > 0 && visibles.length === 0 && <p className="phrase">Nous n’avons trouvé aucune boisson correspondant à votre recherche.</p>}

            {rubriques.map(([rubrique, liste]) => (
              <Rubrique key={rubrique} rubrique={rubrique} boissons={liste} peutModifier={peutModifier} onOuvrir={(boisson) => setFiche({ boisson })} />
            ))}
          </>
        )}
      </div>

      {fiche && (
        <BoissonFenetre
          boisson={fiche.boisson}
          carteIdDefaut={carte?.id || null}
          etabId={etabId}
          cartes={cartes}
          idsBoissons={idsBoissons}
          onClose={() => setFiche(null)}
          onEnregistre={charger}
        />
      )}
      {nomCarte && (
        <FenetreNomCarte
          carte={nomCarte.carte}
          onClose={() => setNomCarte(null)}
          onValider={async (nom) => {
            if (nomCarte.carte) {
              await renameCarte(nomCarte.carte.id, { nom });
            } else {
              const creee = await addCarte(nom);
              if (creee) setCarteChoisie(creee.id);
            }
            setNomCarte(null);
          }}
        />
      )}
    </div>
  );
}
// Une rubrique : son nom, ses colonnes de formats, une ligne par boisson. Au
// téléphone, chaque prix porte son format et passe sous le nom.
function Rubrique({ rubrique, boissons, peutModifier, onOuvrir }) {
  const colonnes = colonnesFormats(boissons);
  const avecPrixSeul = boissons.some((b) => !b.formats.length);
  const n = colonnes.length + (avecPrixSeul ? 1 : 0);
  const prix = (cle, valeur, format = null) => (
    <span key={cle} data-vide={valeur == null ? '' : undefined}>
      {format && <span className="boissons-format">{format}</span>}{valeur == null ? '' : chf(valeur)}
    </span>
  );
  return (
    <GroupeListe
      className="boissons-rubrique"
      data-large={n > 4 ? '' : undefined}
      titre={<Compte titre={rubrique} n={boissons.length} />}
      outils={(
        <span className="boissons-prix" style={{ '--n': n }}>
          {colonnes.map((c) => <span key={c} data-no-translate="">{c}</span>)}
          {avecPrixSeul && <span>Prix</span>}
        </span>
      )}
    >
      {boissons.map((b) => (
        // Une ligne ne porte que des données (nom, description, formats, prix) :
        // rien n'y part à la traduction.
        <Rangee
          key={b.id}
          className="boissons-ligne"
          data-boisson={b.id}
          data-no-translate=""
          titre={b.nom}
          detail={b.description || null}
          droite={(
            <span className="boissons-prix" style={{ '--n': n }}>
              {colonnes.map((c) => prix(c, formatDeLibelle(b, c)?.prix, c))}
              {avecPrixSeul && prix('prix', b.formats.length ? null : b.prixVente)}
            </span>
          )}
          onClick={peutModifier ? () => onOuvrir(b) : null}
        />
      ))}
    </GroupeListe>
  );
}

function FenetreNomCarte({ carte, onClose, onValider }) {
  const [nom, setNom] = React.useState(carte?.nom || '');
  const [enCours, setEnCours] = React.useState(false);
  const valider = async () => {
    if (!nom.trim() || enCours) return;
    setEnCours(true);
    await onValider(nom.trim());
    setEnCours(false);
  };
  return (
    <Fenetre
      id="boissons-nom-carte"
      titre={carte ? 'Renommer la carte' : 'Nouvelle carte des boissons'}
      onClose={onClose}
      largeur={420}
      pied={(
        <>
          <Btn onClick={onClose}>Annuler</Btn>
          <Btn variant="primary" type="submit" form="boissons-nom" disabled={!nom.trim() || enCours}>{carte ? 'Renommer' : 'Créer la carte'}</Btn>
        </>
      )}
    >
      <form id="boissons-nom" onSubmit={(e) => { e.preventDefault(); valider(); }} style={fen.colonne}>
        <label style={fst.section}><span style={fst.label}>Nom de la carte</span>
          <input autoFocus type="text" value={nom} onChange={(e) => setNom(e.target.value)} enterKeyHint="done" placeholder="Carte des vins" style={fst.champ} />
        </label>
      </form>
    </Fenetre>
  );
}
