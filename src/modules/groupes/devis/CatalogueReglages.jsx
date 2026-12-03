import { useMemo, useState } from 'react';
import { BoutonActions, st } from '../../../components/ui/Fenetres.jsx';
import { notify } from '../../../components/toast/index.js';
import { makeSearchMatcher } from '../../../utils/searchText.js';
import { zurichToday } from '../../../utils/zurichTime.js';
import { chf } from '../facturation/calculs.js';
import { Champ, Pastille, sf } from '../facturation/ui.jsx';
import { TYPES_GROUPE, metaType } from '../typesGroupe.js';
import { FAMILLES, LIENS_QUANTITE, UNITES, libelleFamille } from './referentiel.js';
import { codesALaDate, libelleCode } from './gestes.js';
import { tauxEnVigueur } from './tauxTva.js';
import { useCatalogueDevis } from './useCatalogueDevis.js';
import { useTauxTva } from './useTauxTva.js';
import './catalogueReglages.css';

// ─────────────────────────────────────────────────────────────────────────────
// Catalogue des devis dans les réglages (lot 4b, D7), sous l'identité de
// facturation de la section « Groupes : devis et factures ».
//   Catégories : nom, famille, TVA par défaut (à choisir dans tva_taux), ordre,
//   actif. Catalogue : liste par catégorie, recherche par mots, actives ou
//   inactives, créer, modifier sur place, dupliquer. Modèles de devis :
//   renommer, type de groupe, désactiver.
// Rien ne se supprime : tout se désactive (une catégorie qui sert est
// protégée par la base). Un catalogue vide propose le catalogue de départ,
// sans prix ni taux. La section n'est montrée qu'avec le droit
// factures_groupes, celui que la RLS des trois tables demande.
// ─────────────────────────────────────────────────────────────────────────────

const s = {
  gerer: { ...st.secondaire, minHeight: 40, padding: '6px 14px', fontSize: 'var(--t1)', flex: '0 0 auto' },
  nouveau: { ...st.secondaire, minHeight: 40, padding: '6px 14px', fontSize: 'var(--t1)', flex: '0 0 auto' },
  petitPrimaire: { ...st.primaire, minHeight: 40, padding: '6px 16px', fontSize: 'var(--t2)' },
  petitSecondaire: { ...st.secondaire, minHeight: 40, padding: '6px 16px', fontSize: 'var(--t2)' },
  filtre: { ...sf.petit, width: 'auto', flex: '0 0 auto' },
};

const FILTRES = [
  { id: 'actives', label: 'Actives' },
  { id: 'inactives', label: 'Inactives' },
  { id: 'toutes', label: 'Toutes' },
];
const GENRES = [
  { id: 'prestation', label: 'Prestation' },
  { id: 'taxe', label: 'Taxe, sans TVA' },
  { id: 'debours', label: 'Débours, sans TVA' },
];
const libelleUnite = (id) => UNITES.find((u) => u.id === id)?.label || '';
const nomLien = (id) => LIENS_QUANTITE.find((l) => l.id === id)?.nom || '';

function Ligne({ titre, detail, inactif, gerer, id }) {
  return (
    <div className="cdv-ligne" data-cdv-ligne={id}>
      <span className="cdv-ligne-texte">
        <span className="cdv-ligne-titre">{titre}</span>
        {detail && <span className="cdv-ligne-detail">{detail}</span>}
      </span>
      {inactif && <Pastille>Désactivée</Pastille>}
      {gerer}
    </div>
  );
}

function Boutons({ onAnnuler, onEnregistrer, enCours }) {
  return (
    <div className="cdv-form-boutons">
      <button type="button" style={s.petitSecondaire} onClick={onAnnuler} disabled={enCours}>Annuler</button>
      <button type="button" style={s.petitPrimaire} onClick={onEnregistrer} disabled={enCours}>Enregistrer</button>
    </div>
  );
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

export default function CatalogueReglages({ etablissement }) {
  const etabId = etablissement?.id || null;
  const cat = useCatalogueDevis(etabId);
  const { taux, statut: statutTaux } = useTauxTva();
  const aujourdhui = zurichToday();
  const codes = useMemo(() => (statutTaux === 'pret' ? codesALaDate(taux, aujourdhui) : []), [statutTaux, taux, aujourdhui]);
  const [edition, setEdition] = useState(null); // { type, id (null = neuf), v }
  const [enCours, setEnCours] = useState(false);
  const [recherche, setRecherche] = useState('');
  const [filtre, setFiltre] = useState('actives');

  const categories = cat.categories;
  const parId = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);
  const libelleTva = (code) => {
    if (!code) return '';
    const t = tauxEnVigueur(taux, code, aujourdhui) || (taux || []).find((x) => x.code === code);
    return t ? libelleCode(t) : code;
  };

  if (!etabId) return null;
  if (cat.statut === 'chargement') return <p style={sf.remarque}>Chargement du catalogue…</p>;
  if (cat.statut === 'erreur') {
    return (
      <div style={sf.encart('danger')}>
        <span>{cat.erreur || "Le catalogue n'a pas pu être lu."}</span>{' '}
        <button type="button" style={s.petitSecondaire} onClick={cat.relire}>Réessayer</button>
      </div>
    );
  }

  const ouvrir = (type, objet, defauts = {}) => setEdition({ type, id: objet?.id || null, v: { ...defauts, ...(objet || {}) } });
  const fermer = () => setEdition(null);
  const regler = (k, val) => setEdition((e) => ({ ...e, v: { ...e.v, [k]: val } }));
  const enEdition = (type, id) => edition && edition.type === type && edition.id === id;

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

  // ── Catégories ──
  const enregistrerCategorie = async () => {
    const { v, id } = edition;
    if (!String(v.nom || '').trim()) { notify('Le nom de la catégorie est obligatoire.', 'warning'); return; }
    const champs = { nom: v.nom, famille: v.famille, tvaCodeDefaut: v.tvaCodeDefaut || null };
    const r = await executer(id
      ? cat.modifierCategorie(id, champs)
      : cat.creerCategorie({ ...champs, ordre: categories.reduce((m, c) => Math.max(m, c.ordre || 0), 0) + 1 }), 'Catégorie enregistrée.');
    if (r) fermer();
  };
  const deplacerCategorie = (c, sens) => {
    const ids = categories.map((x) => x.id);
    const i = ids.indexOf(c.id);
    const j = i + sens;
    if (i < 0 || j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    executer(cat.reordonnerCategories(ids));
  };
  const formCategorie = () => (
    <div className="cdv-form" data-cdv-form="categorie">
      <div className="fac-grille-2">
        <Champ label="Nom">
          <input style={sf.champ} value={edition.v.nom || ''} autoFocus onChange={(e) => regler('nom', e.target.value)} />
        </Champ>
        <Champ label="Famille">
          <select style={sf.champ} value={edition.v.famille || 'autre'} onChange={(e) => regler('famille', e.target.value)}>
            {FAMILLES.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
          </select>
        </Champ>
        <Champ label="TVA par défaut des lignes" style={{ gridColumn: '1 / -1' }}>
          <select style={sf.champ} value={edition.v.tvaCodeDefaut || ''} onChange={(e) => regler('tvaCodeDefaut', e.target.value || null)}>
            <option value="">À choisir au devis</option>
            <OptionsTva codes={codes} actuel={edition.v.tvaCodeDefaut} taux={taux} aujourdhui={aujourdhui} />
          </select>
        </Champ>
      </div>
      <Boutons onAnnuler={fermer} onEnregistrer={enregistrerCategorie} enCours={enCours} />
    </div>
  );

  // ── Prestations ──
  const enregistrerPrestation = async () => {
    const { v, id } = edition;
    if (!String(v.nom || '').trim()) { notify('Le nom de la prestation est obligatoire.', 'warning'); return; }
    if (!UNITES.some((u) => u.id === v.unite)) { notify("Choisissez l'unité de la prestation.", 'warning'); return; }
    const champs = {
      nom: v.nom, description: v.description, categorieId: v.categorieId || null, prixIndicatif: v.prixIndicatif,
      unite: v.unite, quantiteLien: v.quantiteLien || null, genre: v.genre || 'prestation',
      tvaCode: (v.genre || 'prestation') === 'prestation' ? (v.tvaCode || null) : null,
    };
    if (!id) {
      const memes = cat.prestations.filter((p) => (p.categorieId || null) === champs.categorieId);
      champs.ordre = memes.reduce((m, p) => Math.max(m, p.ordre || 0), 0) + 1;
    }
    const r = await executer(id ? cat.modifierPrestation(id, champs) : cat.creerPrestation(champs), 'Prestation enregistrée.');
    if (r) fermer();
  };
  const dupliquer = async (p) => {
    const r = await executer(cat.dupliquerPrestation(p), 'Prestation dupliquée : renommez la copie.');
    if (r?.data) ouvrir('prestation', { ...r.data, prixIndicatif: r.data.prixIndicatif ?? '' });
  };
  // Échange avec la voisine visible, dans l'ordre complet de la catégorie :
  // une recherche ou un filtre ne laisse pas deux prestations au même rang.
  const deplacerPrestation = (p, liste, sens) => {
    const voisine = liste[liste.findIndex((x) => x.id === p.id) + sens];
    if (!voisine) return;
    const ids = cat.prestations.filter((x) => (x.categorieId || null) === (p.categorieId || null)).map((x) => x.id);
    const i = ids.indexOf(p.id);
    const j = ids.indexOf(voisine.id);
    if (i < 0 || j < 0) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    executer(cat.reordonnerPrestations(ids));
  };
  const formPrestation = () => {
    const v = edition.v;
    const genre = v.genre || 'prestation';
    const categorie = parId.get(v.categorieId) || null;
    return (
      <div className="cdv-form" data-cdv-form="prestation">
        <div className="fac-grille-2">
          <Champ label="Nom">
            <input style={sf.champ} value={v.nom || ''} autoFocus data-champ="nomPrestation" onChange={(e) => regler('nom', e.target.value)} />
          </Champ>
          <Champ label="Catégorie">
            <select style={sf.champ} value={v.categorieId || ''} onChange={(e) => regler('categorieId', e.target.value || null)}>
              <option value="">Sans catégorie</option>
              {categories.filter((c) => c.actif || c.id === v.categorieId).map((c) => <option key={c.id} value={c.id}>{c.nom}</option>)}
            </select>
          </Champ>
          <Champ label="Description, reprise en détail sur la ligne" style={{ gridColumn: '1 / -1' }}>
            <input style={sf.champ} value={v.description || ''} onChange={(e) => regler('description', e.target.value)} />
          </Champ>
          <Champ label="Prix indicatif TTC">
            <input
              style={sf.nombre} inputMode="decimal" value={v.prixIndicatif ?? ''} placeholder="À saisir au devis"
              data-champ="prixPrestation" onChange={(e) => regler('prixIndicatif', e.target.value)}
            />
          </Champ>
          <Champ label="Unité">
            <select style={sf.champ} value={v.unite || ''} data-champ="unitePrestation" onChange={(e) => regler('unite', e.target.value || null)}>
              <option value="">Choisir</option>
              {UNITES.map((u) => <option key={u.id} value={u.id}>{u.label}</option>)}
            </select>
          </Champ>
          <Champ label="Quantité liée à">
            <select style={sf.champ} value={v.quantiteLien || ''} onChange={(e) => regler('quantiteLien', e.target.value || null)}>
              <option value="">Aucun lien</option>
              {LIENS_QUANTITE.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
            </select>
          </Champ>
          <Champ label="Genre">
            <select style={sf.champ} value={genre} onChange={(e) => regler('genre', e.target.value)}>
              {GENRES.map((g) => <option key={g.id} value={g.id}>{g.label}</option>)}
            </select>
          </Champ>
          <Champ label="TVA" style={{ gridColumn: '1 / -1' }}>
            {genre === 'prestation' ? (
              <select style={sf.champ} value={v.tvaCode || ''} data-champ="tvaPrestation" onChange={(e) => regler('tvaCode', e.target.value || null)}>
                <option value="">{categorie?.tvaCodeDefaut ? 'Celle de la catégorie' : 'À choisir au devis'}</option>
                <OptionsTva codes={codes} actuel={v.tvaCode} taux={taux} aujourdhui={aujourdhui} />
              </select>
            ) : (
              <input style={sf.champFige} value="Sans TVA" disabled />
            )}
          </Champ>
        </div>
        <Boutons onAnnuler={fermer} onEnregistrer={enregistrerPrestation} enCours={enCours} />
      </div>
    );
  };
  const detailPrestation = (p) => {
    const morceaux = [];
    morceaux.push(p.prixIndicatif === null
      ? <span key="p">Prix à saisir</span>
      : <span key="p" data-no-translate>{`CHF ${chf(p.prixIndicatif)}`}</span>);
    if (p.unite) morceaux.push(<span key="u">{libelleUnite(p.unite)}</span>);
    if (p.quantiteLien) morceaux.push(<span key="l">{nomLien(p.quantiteLien)}</span>);
    if (p.genre === 'taxe') morceaux.push(<span key="g">Taxe, sans TVA</span>);
    else if (p.genre === 'debours') morceaux.push(<span key="g">Débours, sans TVA</span>);
    else if (p.tvaCode) morceaux.push(<span key="t">{libelleTva(p.tvaCode)}</span>);
    else if (parId.get(p.categorieId)?.tvaCodeDefaut) morceaux.push(<span key="t">TVA de la catégorie</span>);
    else morceaux.push(<span key="t">TVA à choisir au devis</span>);
    return morceaux.flatMap((m, i) => (i ? [<span key={`v${i}`}>, </span>, m] : [m]));
  };

  // ── Modèles ──
  const enregistrerModele = async () => {
    const { v, id } = edition;
    if (!String(v.nom || '').trim()) { notify('Le nom du modèle est obligatoire.', 'warning'); return; }
    const r = await executer(cat.modifierModele(id, { nom: v.nom, typeGroupe: v.typeGroupe || null }), 'Modèle enregistré.');
    if (r) fermer();
  };
  const formModele = () => (
    <div className="cdv-form" data-cdv-form="modele">
      <div className="fac-grille-2">
        <Champ label="Nom du modèle">
          <input style={sf.champ} value={edition.v.nom || ''} autoFocus onChange={(e) => regler('nom', e.target.value)} />
        </Champ>
        <Champ label="Proposé aux devis de type">
          <select style={sf.champ} value={edition.v.typeGroupe || ''} onChange={(e) => regler('typeGroupe', e.target.value || null)}>
            <option value="">Tous les types</option>
            {TYPES_GROUPE.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
          </select>
        </Champ>
      </div>
      <Boutons onAnnuler={fermer} onEnregistrer={enregistrerModele} enCours={enCours} />
    </div>
  );

  // ── Catalogue de départ ──
  const creerDepart = async () => {
    const r = await executer(cat.creerCatalogueDepart(), 'Catalogue de départ créé : complétez les prix et les taux.');
    if (r) setFiltre('actives');
  };

  // Liste du catalogue : filtre, recherche, regroupée par catégorie.
  const match = makeSearchMatcher(recherche);
  const visibles = cat.prestations.filter((p) => (filtre === 'toutes' || (filtre === 'actives' ? p.actif : !p.actif))
    && match(p.nom, p.description, parId.get(p.categorieId)?.nom));
  const groupes = [
    ...categories.map((c) => ({ id: c.id, titre: c.nom, inactif: !c.actif, lignes: visibles.filter((p) => p.categorieId === c.id) })),
    { id: 'sans', titre: 'Sans catégorie', inactif: false, lignes: visibles.filter((p) => !p.categorieId || !parId.has(p.categorieId)) },
  ].filter((g) => g.lignes.length);
  const catalogueVide = cat.prestations.length === 0;

  return (
    <div className="cdv" data-catalogue-devis="">
      {/* Catégories */}
      <section className="cdv-partie" data-cdv-partie="categories">
        <div className="cdv-tete">
          <span style={sf.titreBloc}>Catégories des devis</span>
          <button type="button" style={s.nouveau} disabled={enCours} onClick={() => ouvrir('categorie', null, { famille: 'autre', tvaCodeDefaut: null })}>Nouvelle catégorie</button>
        </div>
        <p style={{ ...sf.remarque, margin: 0 }}>La catégorie d&apos;un bloc range ses lignes et leur donne un taux de TVA par défaut. Sans taux par défaut, la TVA se choisit au devis.</p>
        <div className="cdv-liste">
          {enEdition('categorie', null) && formCategorie()}
          {categories.map((c, i) => (enEdition('categorie', c.id) ? <div key={c.id}>{formCategorie()}</div> : (
            <Ligne
              key={c.id} id={c.id} titre={c.nom} inactif={!c.actif}
              detail={<><span>{libelleFamille(c.famille)}</span>, <span>{c.tvaCodeDefaut ? libelleTva(c.tvaCodeDefaut) : 'TVA à choisir au devis'}</span></>}
              gerer={(
                <BoutonActions
                  id={`cdv-cat-${c.id}`} label="Gérer" style={s.gerer} titre={c.nom} disabled={enCours}
                  sections={[{ items: [
                    { titre: 'Modifier', detail: 'Nom, famille, TVA par défaut', onClick: () => ouvrir('categorie', c) },
                    i > 0 ? { titre: 'Monter', onClick: () => deplacerCategorie(c, -1) } : null,
                    i < categories.length - 1 ? { titre: 'Descendre', onClick: () => deplacerCategorie(c, 1) } : null,
                    c.actif
                      ? { titre: 'Désactiver', detail: 'Elle ne se propose plus aux devis ; les devis existants ne changent pas', onClick: () => executer(cat.activerCategorie(c.id, false), 'Catégorie désactivée.') }
                      : { titre: 'Réactiver', onClick: () => executer(cat.activerCategorie(c.id, true), 'Catégorie réactivée.') },
                  ] }]}
                />
              )}
            />
          )))}
          {!categories.length && !enEdition('categorie', null) && <p style={{ ...sf.remarque, margin: 0 }}>Aucune catégorie : les blocs des devis gardent les familles.</p>}
        </div>
      </section>

      {/* Catalogue */}
      <section className="cdv-partie" data-cdv-partie="catalogue">
        <div className="cdv-tete">
          <span style={sf.titreBloc}>Catalogue des prestations</span>
          <button
            type="button" style={s.nouveau} disabled={enCours}
            onClick={() => ouvrir('prestation', null, { genre: 'prestation', unite: 'forfait', categorieId: categories.find((c) => c.actif)?.id || null, prixIndicatif: '' })}
          >Nouvelle prestation</button>
        </div>
        {catalogueVide && !enEdition('prestation', null) ? (
          <div className="cdv-depart" data-cdv-depart="">
            <p style={{ margin: 0, fontSize: 'var(--t2)', color: 'var(--text)' }}>Le catalogue est vide.</p>
            <p style={{ ...sf.remarque, margin: 0 }}>
              Le catalogue de départ crée cinq catégories et une cinquantaine de prestations courantes des mariages et des groupes, avec leur unité. Sans prix et sans taux : vous les complétez.
            </p>
            <div>
              <button type="button" style={s.petitPrimaire} onClick={creerDepart} disabled={enCours}>Créer le catalogue de départ</button>
            </div>
          </div>
        ) : (
          <>
            <div className="cdv-barre">
              <input
                style={{ ...sf.champ, flex: '1 1 160px', minWidth: 0 }} type="search" value={recherche}
                placeholder="Chercher une prestation" aria-label="Chercher une prestation"
                onChange={(e) => setRecherche(e.target.value)}
              />
              <select style={s.filtre} value={filtre} aria-label="Prestations affichées" onChange={(e) => setFiltre(e.target.value)}>
                {FILTRES.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
              </select>
            </div>
            <div className="cdv-liste">
              {enEdition('prestation', null) && formPrestation()}
              {groupes.map((g) => (
                <div key={g.id} className="cdv-groupe" data-cdv-groupe={g.id}>
                  <div className="cdv-groupe-titre">
                    <span>{g.titre}</span>
                    {g.inactif && <Pastille>Désactivée</Pastille>}
                  </div>
                  {g.lignes.map((p, i) => (enEdition('prestation', p.id) ? <div key={p.id}>{formPrestation()}</div> : (
                    <Ligne
                      key={p.id} id={p.id} titre={p.nom} inactif={!p.actif} detail={detailPrestation(p)}
                      gerer={(
                        <BoutonActions
                          id={`cdv-pre-${p.id}`} label="Gérer" style={s.gerer} titre={p.nom} disabled={enCours}
                          sections={[{ items: [
                            { titre: 'Modifier', detail: 'Nom, prix, unité, lien, TVA', onClick: () => ouvrir('prestation', { ...p, prixIndicatif: p.prixIndicatif ?? '' }) },
                            { titre: 'Dupliquer', onClick: () => dupliquer(p) },
                            i > 0 ? { titre: 'Monter', onClick: () => deplacerPrestation(p, g.lignes, -1) } : null,
                            i < g.lignes.length - 1 ? { titre: 'Descendre', onClick: () => deplacerPrestation(p, g.lignes, 1) } : null,
                            p.actif
                              ? { titre: 'Désactiver', detail: 'Elle ne se propose plus aux devis ; les devis existants ne changent pas', onClick: () => executer(cat.activerPrestation(p.id, false), 'Prestation désactivée.') }
                              : { titre: 'Réactiver', onClick: () => executer(cat.activerPrestation(p.id, true), 'Prestation réactivée.') },
                          ] }]}
                        />
                      )}
                    />
                  )))}
                </div>
              ))}
              {!groupes.length && !enEdition('prestation', null) && <p style={{ ...sf.remarque, margin: 0 }}>Aucune prestation ne correspond.</p>}
            </div>
          </>
        )}
        {catalogueVide && enEdition('prestation', null) && <div className="cdv-liste">{formPrestation()}</div>}
      </section>

      {/* Modèles */}
      <section className="cdv-partie" data-cdv-partie="modeles">
        <div className="cdv-tete">
          <span style={sf.titreBloc}>Modèles de devis</span>
        </div>
        {!cat.modeles.length ? (
          <p style={{ ...sf.remarque, margin: 0 }}>Aucun modèle. Un devis se garde comme modèle par « Enregistrer comme modèle », dans son menu Plus.</p>
        ) : (
          <div className="cdv-liste">
            {cat.modeles.map((m) => {
              const n = Array.isArray(m.contenu?.blocs) ? m.contenu.blocs.length : 0;
              return enEdition('modele', m.id) ? <div key={m.id}>{formModele()}</div> : (
                <Ligne
                  key={m.id} id={m.id} titre={m.nom} inactif={!m.actif}
                  detail={<><span>{m.typeGroupe ? metaType(m.typeGroupe).label : 'Tous les types'}</span>, <span data-no-translate>{n}</span> <span>{n > 1 ? 'blocs' : 'bloc'}</span></>}
                  gerer={(
                    <BoutonActions
                      id={`cdv-mod-${m.id}`} label="Gérer" style={s.gerer} titre={m.nom} disabled={enCours}
                      sections={[{ items: [
                        { titre: 'Renommer', detail: 'Nom et type de groupe', onClick: () => ouvrir('modele', m) },
                        m.actif
                          ? { titre: 'Désactiver', detail: 'Il ne se propose plus aux devis', onClick: () => executer(cat.activerModele(m.id, false), 'Modèle désactivé.') }
                          : { titre: 'Réactiver', onClick: () => executer(cat.activerModele(m.id, true), 'Modèle réactivé.') },
                      ] }]}
                    />
                  )}
                />
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
