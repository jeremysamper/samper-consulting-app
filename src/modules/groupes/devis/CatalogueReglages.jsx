import { useMemo, useState } from 'react';
import { Btn, ChoixFiltre, Compte, Etat, GroupeListe, Precisions, Rangee } from '../../../components/ui/index.jsx';
import ChampRecherche from '../../../components/ui/ChampRecherche.jsx';
import { Fenetre } from '../../../components/ui/Fenetres.jsx';
import { notify } from '../../../components/toast/index.js';
import { makeSearchMatcher } from '../../../utils/searchText.js';
import { zurichToday } from '../../../utils/zurichTime.js';
import ListeTriable from '../../caisse/ListeTriable.jsx';
import { chf } from '../facturation/calculs.js';
import { Champ, sf } from '../facturation/ui.jsx';
import { TYPES_GROUPE, metaType } from '../typesGroupe.js';
import { FAMILLES, LIENS_QUANTITE, UNITES, libelleFamille } from './referentiel.js';
import { codesALaDate, libelleCode } from './gestes.js';
import { tauxEnVigueur } from './tauxTva.js';
import { useCatalogueDevis } from './useCatalogueDevis.js';
import { useTauxTva } from './useTauxTva.js';

// ─────────────────────────────────────────────────────────────────────────────
// Catalogue des devis dans les réglages (lot 4b, D7) : une partie à la fois,
// choisie par la section « Groupes : devis et factures ».
//   Catégories : nom, famille, TVA par défaut (à choisir dans tva_taux), ordre,
//   actif. Prestations : liste par catégorie, recherche par mots, filtres,
//   créer, modifier, dupliquer, ordonner au glisser. Modèles de devis :
//   renommer, type de groupe, désactiver.
// Une ligne se touche pour s'ouvrir dans sa fenêtre, où sont tous ses gestes.
// Rien ne se supprime : tout se désactive (une catégorie qui sert est
// protégée par la base). Un catalogue vide propose le catalogue de départ,
// sans prix ni taux. La section n'est montrée qu'avec le droit
// factures_groupes, celui que la RLS des trois tables demande.
// ─────────────────────────────────────────────────────────────────────────────

const GENRES = [
  { id: 'prestation', label: 'Prestation' },
  { id: 'taxe', label: 'Taxe, sans TVA' },
  { id: 'debours', label: 'Débours, sans TVA' },
];
const PAR_UNITE = {
  personne: 'par personne', piece: 'par pièce', heure: 'par heure', nuit: 'par nuit',
  chambre: 'par chambre', bouteille: 'par bouteille', forfait: 'au forfait', jour: 'par jour',
};
const nomLien = (id) => (LIENS_QUANTITE.find((l) => l.id === id)?.nom || '').toLowerCase();
const sansPrix = (p) => p.prixIndicatif === null || p.prixIndicatif === undefined;

// L'ordre posé à l'écran, remis dans la liste complète : une ligne cachée par
// un filtre garde sa place.
function ordreComplet(complet, visibles) {
  const vus = new Set(visibles.map(String));
  const file = [...visibles];
  return complet.map((id) => (vus.has(String(id)) ? file.shift() : id));
}

// Liste des taux à proposer : ceux du jour, plus le code déjà posé s'il n'est
// plus en vigueur (il reste lisible, jamais remplacé sans geste).
function OptionsTva({ codes, actuel, taux, aujourdhui }) {
  const enListe = !actuel || codes.some((c) => c.code === actuel);
  const ancien = enListe ? null : (tauxEnVigueur(taux, actuel, aujourdhui) || (taux || []).find((t) => t.code === actuel));
  return (
    <>
      {!enListe && <option value={actuel}>{ancien ? libelleCode(ancien) : actuel}</option>}
      {codes.map((c) => <option key={c.code} value={c.code}>{c.label}</option>)}
    </>
  );
}

const Suite = ({ inactif, children }) => (
  <>
    {inactif && <Etat>Désactivée</Etat>}
    {children}
  </>
);

export default function CatalogueReglages({ etablissement, partie = 'prestations' }) {
  const etabId = etablissement?.id || null;
  const cat = useCatalogueDevis(etabId);
  const { taux, statut: statutTaux } = useTauxTva();
  const aujourdhui = zurichToday();
  const codes = useMemo(() => (statutTaux === 'pret' ? codesALaDate(taux, aujourdhui) : []), [statutTaux, taux, aujourdhui]);
  const [edition, setEdition] = useState(null); // { type, id (null = neuf), nom, initial, v }
  const [enCours, setEnCours] = useState(false);
  const [recherche, setRecherche] = useState('');
  const [filtre, setFiltre] = useState('actives');
  const [categorie, setCategorie] = useState('toutes');
  // Un ordre refusé : la liste se remonte telle qu'elle est en base.
  const [refus, setRefus] = useState(0);

  const categories = cat.categories;
  const parId = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);
  const libelleTva = (code) => {
    if (!code) return '';
    const t = tauxEnVigueur(taux, code, aujourdhui) || (taux || []).find((x) => x.code === code);
    return t ? libelleCode(t) : code;
  };

  if (!etabId) return null;
  if (cat.statut === 'chargement') return <p className="phrase">Nous chargeons le catalogue…</p>;
  if (cat.statut === 'erreur') {
    return (
      <div className="pile-tete">
        <p className="phrase" data-ton="danger" role="alert">{cat.erreur || "Nous n’avons pas pu récupérer le catalogue."}</p>
        <Btn onClick={cat.relire}>Réessayer</Btn>
      </div>
    );
  }

  const ouvrir = (type, objet, defauts = {}) => {
    const v = { ...defauts, ...(objet || {}) };
    setEdition({ type, id: objet?.id || null, nom: objet?.nom || '', initial: JSON.stringify(v), v });
  };
  const fermer = () => setEdition(null);
  const regler = (k, val) => setEdition((e) => ({ ...e, v: { ...e.v, [k]: val } }));
  const modifie = Boolean(edition) && JSON.stringify(edition.v) !== edition.initial;

  async function executer(promesse, succes) {
    setEnCours(true);
    try {
      const r = await promesse;
      if (r.error) { notify(r.error, 'error'); return null; }
      if (succes) notify(succes, 'success');
      return r;
    } finally {
      setEnCours(false);
    }
  }
  const ordonner = async (promesse) => { if (!(await executer(promesse))) setRefus((n) => n + 1); };
  const puisFermer = async (promesse, succes) => { if (await executer(promesse, succes)) fermer(); };

  // ── Catégories ──
  const enregistrerCategorie = () => {
    const { v, id } = edition;
    if (!String(v.nom || '').trim()) { notify('Indiquez le nom de la catégorie pour continuer.', 'warning'); return; }
    const champs = { nom: v.nom, famille: v.famille, tvaCodeDefaut: v.tvaCodeDefaut || null };
    puisFermer(id
      ? cat.modifierCategorie(id, champs)
      : cat.creerCategorie({ ...champs, ordre: categories.reduce((m, c) => Math.max(m, c.ordre || 0), 0) + 1 }), 'La catégorie a été enregistrée.');
  };

  // ── Prestations ──
  const enregistrerPrestation = () => {
    const { v, id } = edition;
    if (!String(v.nom || '').trim()) { notify('Indiquez le nom de la prestation pour continuer.', 'warning'); return; }
    if (!UNITES.some((u) => u.id === v.unite)) { notify("Choisissez l’unité de la prestation.", 'warning'); return; }
    const champs = {
      nom: v.nom, description: v.description, categorieId: v.categorieId || null, prixIndicatif: v.prixIndicatif,
      unite: v.unite, quantiteLien: v.quantiteLien || null, genre: v.genre || 'prestation',
      tvaCode: (v.genre || 'prestation') === 'prestation' ? (v.tvaCode || null) : null,
    };
    if (!id) {
      const memes = cat.prestations.filter((p) => (p.categorieId || null) === champs.categorieId);
      champs.ordre = memes.reduce((m, p) => Math.max(m, p.ordre || 0), 0) + 1;
    }
    puisFermer(id ? cat.modifierPrestation(id, champs) : cat.creerPrestation(champs), 'La prestation a été enregistrée.');
  };
  const ouvrirPrestation = (p) => ouvrir('prestation', { ...p, prixIndicatif: p.prixIndicatif ?? '' });
  const dupliquer = async (p) => {
    const r = await executer(cat.dupliquerPrestation(p), 'Prestation dupliquée : renommez la copie.');
    if (r?.data) ouvrirPrestation(r.data);
  };
  // La TVA se tait quand elle est celle de la catégorie, écrite dans sa tête.
  const detailPrestation = (p) => {
    const morceaux = [];
    if (p.genre === 'taxe') morceaux.push(<span key="g">Taxe, sans TVA</span>);
    else if (p.genre === 'debours') morceaux.push(<span key="g">Débours, sans TVA</span>);
    if (p.unite) morceaux.push(<span key="u">{PAR_UNITE[p.unite] || ''}</span>);
    if (p.quantiteLien) morceaux.push(<span key="l">{nomLien(p.quantiteLien)}</span>);
    if ((p.genre || 'prestation') === 'prestation') {
      if (p.tvaCode) morceaux.push(<span key="t">{libelleTva(p.tvaCode)}</span>);
      else if (!parId.get(p.categorieId)?.tvaCodeDefaut) morceaux.push(<span key="t">TVA à choisir au devis</span>);
    }
    return morceaux.flatMap((m, i) => (i ? [<span key={`v${i}`}>, </span>, m] : [m]));
  };

  // ── Modèles ──
  const enregistrerModele = () => {
    const { v, id } = edition;
    if (!String(v.nom || '').trim()) { notify('Indiquez le nom du modèle pour continuer.', 'warning'); return; }
    puisFermer(cat.modifierModele(id, { nom: v.nom, typeGroupe: v.typeGroupe || null }), 'Le modèle a été enregistré.');
  };

  // ── Catalogue de départ ──
  const creerDepart = async () => {
    const r = await executer(cat.creerCatalogueDepart(), 'Catalogue de départ créé : complétez les prix et les taux.');
    if (r) setFiltre('actives');
  };

  const fenetre = edition && (
    <FenetreEdition
      key={`${edition.type}-${edition.id || 'neuf'}`}
      edition={edition} modifie={modifie} enCours={enCours} regler={regler} fermer={fermer}
      categories={categories} tva={{ codes, taux, aujourdhui }}
      onEnregistrer={{ categorie: enregistrerCategorie, prestation: enregistrerPrestation, modele: enregistrerModele }[edition.type]}
      onDupliquer={edition.type === 'prestation' ? () => dupliquer(cat.prestations.find((p) => p.id === edition.id)) : null}
      onActiver={(oui) => {
        const { id } = edition;
        if (edition.type === 'categorie') puisFermer(cat.activerCategorie(id, oui), oui ? 'La catégorie a été réactivée.' : 'La catégorie a été désactivée.');
        else if (edition.type === 'prestation') puisFermer(cat.activerPrestation(id, oui), oui ? 'La prestation a été réactivée.' : 'La prestation a été désactivée.');
        else puisFermer(cat.activerModele(id, oui), oui ? 'Le modèle a été réactivé.' : 'Le modèle a été désactivé.');
      }}
    />
  );

  if (partie === 'categories') {
    return (
      <section className="groupe" data-catalogue-devis="" data-cdv-partie="categories">
        <div className="groupe-tete">
          <h2 className="groupe-titre"><Compte titre="Catégories" n={categories.length} /></h2>
          <Btn ariaLabel="Ajouter une catégorie" disabled={enCours} onClick={() => ouvrir('categorie', null, { famille: 'autre', tvaCodeDefaut: null })}>Ajouter</Btn>
        </div>
        {categories.length ? (
          <ListeTriable
            key={refus} items={categories} cle={(c) => c.id} desactive={categories.length < 2}
            onOrdonner={(ids) => ordonner(cat.reordonnerCategories(ids))}
            rendu={(c) => (
              <Rangee
                titre={c.nom} onClick={() => ouvrir('categorie', c)}
                detail={<><span>{libelleFamille(c.famille)}</span>, <span>{c.tvaCodeDefaut ? libelleTva(c.tvaCodeDefaut) : 'TVA à choisir au devis'}</span></>}
                droite={<Suite inactif={!c.actif}><span className="regl-action">Modifier</span></Suite>}
              />
            )}
          />
        ) : <p className="phrase">Vous n’avez pas créé de catégorie. Les blocs de vos devis conservent leurs familles.</p>}
        <Precisions titre="Catégories et TVA">
          <p>Chaque ligne reprend la TVA de sa catégorie. Si le taux manque, choisissez-le dans le devis.</p>
        </Precisions>
        {fenetre}
      </section>
    );
  }

  if (partie === 'modeles') {
    return (
      <div data-catalogue-devis="" data-cdv-partie="modeles">
        {cat.modeles.length ? (
          <GroupeListe titre={<Compte titre="Modèles de devis" n={cat.modeles.length} />}>
            {cat.modeles.map((m) => {
              const n = Array.isArray(m.contenu?.blocs) ? m.contenu.blocs.length : 0;
              return (
                <Rangee
                  key={m.id} titre={m.nom} onClick={() => ouvrir('modele', m)}
                  detail={<><span>{m.typeGroupe ? metaType(m.typeGroupe).label : 'Tous les types'}</span>, <span data-no-translate="">{n}</span> <span>{n > 1 ? 'blocs' : 'bloc'}</span></>}
                  droite={<Suite inactif={!m.actif}><span className="regl-action">Modifier</span></Suite>}
                />
              );
            })}
          </GroupeListe>
        ) : <p className="phrase">Vous n’avez aucun modèle pour l’instant.</p>}
        <p className="phrase">Pour en créer un : dans un devis, « Plus », puis « Enregistrer comme modèle ».</p>
        {fenetre}
      </div>
    );
  }

  const neuve = () => ouvrir('prestation', null, {
    genre: 'prestation', unite: 'forfait', prixIndicatif: '',
    categorieId: parId.has(categorie) ? categorie : (categories.find((c) => c.actif)?.id || null),
  });
  if (!cat.prestations.length) {
    return (
      <div data-catalogue-devis="" data-cdv-partie="catalogue" data-cdv-depart="">
        <p className="phrase">
          <span>Votre catalogue est vide.</span>{' '}
          <span>Le modèle propose cinq catégories et une cinquantaine de prestations. Complétez les prix et les taux.</span>
        </p>
        <div className="regl-gestes">
          <Btn variant="primary" onClick={creerDepart} disabled={enCours}>Créer le catalogue de départ</Btn>
          <Btn onClick={neuve} disabled={enCours}>Partir d&apos;une prestation</Btn>
        </div>
        {fenetre}
      </div>
    );
  }

  const aChiffrer = cat.prestations.filter((p) => p.actif && sansPrix(p)).length;
  const filtres = [
    { id: 'actives', label: 'Actives' },
    ...(aChiffrer || filtre === 'sans_prix' ? [{ id: 'sans_prix', label: 'Prix à saisir' }] : []),
    { id: 'inactives', label: 'Désactivées' },
    { id: 'toutes', label: 'Toutes' },
  ];
  const garde = { actives: (p) => p.actif, inactives: (p) => !p.actif, sans_prix: (p) => p.actif && sansPrix(p), toutes: () => true }[filtre];
  const match = makeSearchMatcher(recherche);
  const visibles = cat.prestations.filter((p) => garde(p) && match(p.nom, p.description, parId.get(p.categorieId)?.nom));
  const groupes = [
    ...categories.map((c) => ({ id: c.id, titre: c.nom, inactif: !c.actif, tva: libelleTva(c.tvaCodeDefaut), lignes: visibles.filter((p) => p.categorieId === c.id) })),
    { id: 'sans', titre: 'Sans catégorie', inactif: false, lignes: visibles.filter((p) => !p.categorieId || !parId.has(p.categorieId)) },
  ].filter((g) => g.lignes.length && (categorie === 'toutes' || g.id === categorie));
  const triable = !recherche.trim() && filtre !== 'sans_prix';

  return (
    <div data-catalogue-devis="" data-cdv-partie="catalogue">
      <div className="pile-tete" style={{ paddingTop: 14 }}>
        <ChampRecherche value={recherche} onChange={setRecherche} placeholder="Chercher une prestation" style={{ flex: '1 1 200px' }} />
        <ChoixFiltre
          court libelle="Catégorie" valeur={categorie} defaut="toutes" onChange={setCategorie}
          options={[{ id: 'toutes', label: 'Toutes les catégories' }, ...categories.map((c) => ({ id: c.id, label: c.nom }))]}
        />
        <ChoixFiltre libelle="Prestations affichées" valeur={filtre} defaut="actives" onChange={setFiltre} options={filtres} />
        <Btn variant="primary" ariaLabel="Ajouter une prestation" disabled={enCours} onClick={neuve}>Ajouter</Btn>
      </div>
      {filtre === 'actives' && aChiffrer > 0 && (
        <p className="phrase">
          <span>Il manque le prix de</span>{' '}<span data-no-translate="">{aChiffrer}</span>{' '}
          <span>{aChiffrer > 1 ? 'prestations. Vous pouvez le saisir dans le devis pour chacune d’elles.' : 'prestation. Vous pouvez le saisir dans le devis.'}</span>
        </p>
      )}
      {groupes.map((g) => (
        <section key={g.id} className="groupe" data-cdv-groupe={g.id}>
          <div className="groupe-tete">
            <h2 className="groupe-titre"><Compte titre={g.titre} n={g.lignes.length} /></h2>
            {g.inactif ? <Etat>Désactivée</Etat> : g.tva && <span className="rangee-detail">{g.tva}</span>}
          </div>
          <ListeTriable
            key={refus} items={g.lignes} cle={(p) => p.id} desactive={!triable || g.lignes.length < 2}
            onOrdonner={(ids) => {
              const complet = cat.prestations.filter((x) => (parId.has(x.categorieId) ? x.categorieId : 'sans') === g.id).map((x) => x.id);
              ordonner(cat.reordonnerPrestations(ordreComplet(complet, ids)));
            }}
            rendu={(p) => (
              <Rangee
                titre={p.nom} detail={detailPrestation(p)} onClick={() => ouvrirPrestation(p)}
                droite={(
                  <Suite inactif={!p.actif}>
                    {sansPrix(p)
                      ? <span style={{ color: 'var(--text2)' }}>Prix à saisir</span>
                      : <span data-no-translate="" style={sf.chiffre}>{`CHF ${chf(p.prixIndicatif)}`}</span>}
                  </Suite>
                )}
              />
            )}
          />
        </section>
      ))}
      {!groupes.length && <p className="phrase">Nous n’avons pas trouvé de prestation qui corresponde à votre recherche.</p>}
      {fenetre}
    </div>
  );
}

const NOUVEAU = { categorie: 'Nouvelle catégorie', prestation: 'Nouvelle prestation' };
const EFFET = {
  categorie: 'Désactivée, elle n’est plus proposée. Les devis existants ne changent pas.',
  prestation: 'Désactivée, elle n’est plus proposée. Les devis existants ne changent pas.',
  modele: 'Désactivé, il n’est plus proposé.',
};

function FenetreEdition({ edition, modifie, enCours, regler, fermer, categories, tva, onEnregistrer, onDupliquer, onActiver }) {
  const { type, id, v } = edition;
  const categorie = categories.find((c) => c.id === v.categorieId) || null;
  const genre = v.genre || 'prestation';
  const large = { gridColumn: '1 / -1' };
  const nom = (label) => (
    <Champ label={label} style={large}>
      <input
        style={sf.champ} value={v.nom || ''} autoFocus={!id} data-champ="nom"
        onChange={(e) => regler('nom', e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') onEnregistrer(); }}
      />
    </Champ>
  );
  const liste = (label, cle, vide, options, props = {}) => (
    <Champ label={label} style={props.style}>
      <select style={sf.champ} value={v[cle] || ''} data-champ={cle} onChange={(e) => regler(cle, e.target.value || null)}>
        {vide && <option value="">{vide}</option>}
        {options}
      </select>
    </Champ>
  );
  const choix = (o) => <option key={o.id} value={o.id}>{o.label}</option>;
  return (
    <Fenetre
      id={`catalogue-devis-${type}`} titre={edition.nom || NOUVEAU[type]} onClose={fermer} largeur={640}
      pied={(
        <>
          <Btn onClick={fermer} disabled={enCours}>Annuler</Btn>
          <Btn variant="primary" onClick={onEnregistrer} disabled={enCours || (Boolean(id) && !modifie)}>Enregistrer</Btn>
        </>
      )}
    >
      <div className="fac-fenetre">
        <div className="fac-grille-2">
          {type === 'categorie' && (
            <>
              {nom('Nom')}
              {liste('Famille', 'famille', null, FAMILLES.map(choix))}
              {liste('TVA par défaut des lignes', 'tvaCodeDefaut', 'À choisir au devis', <OptionsTva {...tva} actuel={v.tvaCodeDefaut} />)}
            </>
          )}
          {type === 'modele' && (
            <>
              {nom('Nom du modèle')}
              {liste('Proposé aux devis de type', 'typeGroupe', 'Tous les types', TYPES_GROUPE.map(choix), { style: large })}
            </>
          )}
          {type === 'prestation' && (
            <>
              {nom('Nom')}
              <Champ label="Description, reprise en détail sur la ligne" style={large}>
                <input style={sf.champ} value={v.description || ''} onChange={(e) => regler('description', e.target.value)} />
              </Champ>
              <Champ label="Prix indicatif TTC">
                <input
                  style={sf.nombre} inputMode="decimal" value={v.prixIndicatif ?? ''} placeholder="À saisir au devis"
                  data-champ="prixPrestation" onChange={(e) => regler('prixIndicatif', e.target.value)}
                />
              </Champ>
              {liste('Unité', 'unite', 'Choisir', UNITES.map(choix))}
              {liste('Catégorie', 'categorieId', 'Sans catégorie', categories.filter((c) => c.actif || c.id === v.categorieId).map((c) => <option key={c.id} value={c.id}>{c.nom}</option>))}
              {liste('Quantité liée à', 'quantiteLien', 'Aucun lien', LIENS_QUANTITE.map(choix))}
              {liste('Genre', 'genre', null, GENRES.map(choix))}
              {genre === 'prestation'
                ? liste('TVA', 'tvaCode', categorie?.tvaCodeDefaut ? 'Celle de la catégorie' : 'À choisir au devis', <OptionsTva {...tva} actuel={v.tvaCode} />)
                : <Champ label="TVA"><input style={sf.champFige} value="Sans TVA" disabled /></Champ>}
            </>
          )}
        </div>
        {id && (
          <div>
            <div className="regl-gestes">
              {onDupliquer && <Btn onClick={onDupliquer} disabled={enCours || modifie}>Dupliquer</Btn>}
              <Btn onClick={() => onActiver(!v.actif)} disabled={enCours || modifie}>{v.actif ? 'Désactiver' : 'Réactiver'}</Btn>
            </div>
            <p style={{ ...sf.remarque, margin: 0 }}>{modifie ? 'Enregistrez ou annulez d’abord vos changements.' : EFFET[type]}</p>
          </div>
        )}
      </div>
    </Fenetre>
  );
}
