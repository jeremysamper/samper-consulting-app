import React from 'react';
import { Fenetre, Options, st as fst } from '../../../components/ui/Fenetres.jsx';
import { Encadre } from '../../../components/ui/index.jsx';
import { notify } from '../../../components/toast/index.js';
import { makeSearchMatcher } from '../../../utils/searchText.js';
import { zurichAjouterJours, zurichInstantIso, zurichToday } from '../../../utils/zurichTime.js';
import { labelAllergene } from '../../../utils/allergenes.js';
import {
  LIMITES, REGIMES, LIBELLES_REGIMES, arrondiChf, chfValide, photoNormalisee, longueur, jourValide, idNeuf, nouvelArticle,
} from '../../../carteDigitale/contenu.js';
import { allergenesContraires, articleDuPlat, preparationsAVerifier, CHAMPS_ECART, contenuDepuisCartes } from '../../../carteDigitale/fiches.js';
import { prixTexte } from '../../../carteDigitale/vueDuJour.js';
import * as service from './carteDigitaleService.js';

// ─────────────────────────────────────────────────────────────────────────────
// Fenêtres de la carte digitale. Celles qui écrivent en base suivent la règle
// de la maison : la fermeture n'est jamais désactivée pendant une écriture
// (le bouton du pied dit alors « Fermer ») ; une écriture finie après la
// fermeture le dit par un message ; la fenêtre se ferme elle-même, jamais le
// parent à l'aveugle.
// ─────────────────────────────────────────────────────────────────────────────

function useOuvert() {
  const ouvert = React.useRef(true);
  React.useEffect(() => { ouvert.current = true; return () => { ouvert.current = false; }; }, []);
  return ouvert;
}

const Champ = ({ label, children, aide, rangee = false }) => (
  <label style={rangee ? { ...sf.champBloc, flex: '1 1 140px' } : sf.champBloc}>
    <span style={fst.label}>{label}</span>
    {children}
    {aide && <span style={fst.remarque}>{aide}</span>}
  </label>
);

const Pied = ({ enCours, onClose, valider, libelle, desactive = false, danger = null }) => (
  <>
    {danger}
    <button type="button" style={fst.secondaire} onClick={onClose}>{enCours ? 'Fermer' : 'Annuler'}</button>
    {valider && <button type="button" style={{ ...fst.primaire, ...(desactive || enCours ? sf.eteint : null) }} disabled={desactive || enCours} onClick={valider}>{enCours ? 'Un instant…' : libelle}</button>}
  </>
);

// ── Fiche d'un article ──────────────────────────────────────────────────────
// plat : la fiche liée (ou null pour un article libre). allergenes : le
// résultat d'allergenesDuPlat. prixFiche : les prix de la fiche, pour dire un
// écart. Rien n'est écrit en base ici : l'article change dans la version, que
// « Enregistrer » envoie.
export function FicheArticle({ article, plat, recettes, allergenes, prixFiche, lectureSeule, nouveau = false, onAppliquer, onRetirer, onClose }) {
  const [a, setA] = React.useState(() => ({ ...article, prix: (article.prix || []).map((p) => ({ libelle: p.libelle, chf: String(p.chf).replace('.', ',') })) }));
  const maj = (champs) => setA((x) => ({ ...x, ...champs }));
  const prixLus = a.prix.map((p) => ({ libelle: p.libelle.trim(), chf: arrondiChf(p.chf) }));
  const erreurs = [];
  if (!a.nom.trim()) erreurs.push('Donnez un nom à l\'article.');
  if (longueur(a.nom) > LIMITES.nom) erreurs.push(`Le nom dépasse ${LIMITES.nom} caractères.`);
  if (longueur(a.description || '') > LIMITES.description) erreurs.push(`La description dépasse ${LIMITES.description} caractères.`);
  if (prixLus.some((p) => p.chf === null || !chfValide(p.chf))) erreurs.push('Un prix est refusé : de 0 à 10 000 CHF, deux décimales au plus.');
  if (prixLus.some((p) => longueur(p.libelle) > LIMITES.libelle)) erreurs.push(`Le libellé d'un prix dépasse ${LIMITES.libelle} caractères.`);
  if ((a.photo || '').trim() && !photoNormalisee(a.photo)) erreurs.push('La photo doit être une adresse qui commence par https://, de 500 caractères au plus.');

  const ids = allergenes?.ids || [];
  const contradictions = (a.regimes || []).map((r) => ({ r, contraires: allergenesContraires(r, ids) })).filter((x) => x.contraires.length);
  const preparations = plat ? preparationsAVerifier(plat, recettes) : [];
  const prixDiff = prixFiche && JSON.stringify(prixFiche) !== JSON.stringify(prixLus.map((p) => ({ libelle: p.libelle, chf: p.chf })));

  const appliquer = () => {
    if (erreurs.length) return;
    onAppliquer({
      ...article,
      nom: a.nom.trim(),
      description: (a.description || '').trim() || null,
      prix: prixLus,
      photo: photoNormalisee(a.photo),
      regimes: REGIMES.filter((r) => (a.regimes || []).includes(r)),
      en_avant: a.en_avant === true,
    });
  };
  const basculerRegime = (r) => maj({ regimes: (a.regimes || []).includes(r) ? a.regimes.filter((x) => x !== r) : [...(a.regimes || []), r] });

  const allergenesTexte = !plat ? 'Article libre : aucun allergène n\'est connu. Le client sera invité à demander à l\'équipe.'
    : allergenes?.sansFiche ? 'Ce plat n\'a pas de fiche recette : le client sera invité à demander à l\'équipe.'
      : (ids.length || allergenes?.libres?.length) ? [...ids.map(labelAllergene), ...(allergenes.libres || [])].join(', ') : 'Aucun allergène déclaré sur les fiches.';

  return (
    <Fenetre
      id="carte-digitale-article"
      titre={nouveau ? 'Nouvel article' : 'Article de la carte'}
      sousTitre={plat ? <>Lié au plat <span data-no-translate="">{plat.nom}</span></> : 'Article libre, sans fiche'}
      largeur={520}
      onClose={onClose}
      pied={lectureSeule ? <button type="button" style={fst.secondaire} onClick={onClose}>Fermer</button> : (
        <Pied
          onClose={onClose}
          valider={appliquer}
          desactive={erreurs.length > 0}
          libelle={nouveau ? 'Ajouter' : 'Appliquer'}
          danger={!nouveau && onRetirer ? <button type="button" style={{ ...fst.secondaire, color: 'var(--danger-strong)', marginRight: 'auto' }} onClick={onRetirer}>Retirer de la carte</button> : null}
        />
      )}
    >
      <Champ label="Nom">
        <input style={fst.champ} value={a.nom} disabled={lectureSeule} maxLength={LIMITES.nom} onChange={(e) => maj({ nom: e.target.value })} data-no-translate="" />
      </Champ>
      <Champ label="Description" aide={`${longueur(a.description || '')} sur ${LIMITES.description} caractères.`}>
        <textarea style={{ ...fst.champ, minHeight: 80, resize: 'vertical' }} value={a.description || ''} disabled={lectureSeule} maxLength={LIMITES.description} onChange={(e) => maj({ description: e.target.value })} data-no-translate="" />
      </Champ>

      <div style={sf.champBloc}>
        <span style={fst.label}>Prix en CHF</span>
        {a.prix.length === 0 && <span style={fst.remarque}>Aucun prix : l'article s'affiche sans montant.</span>}
        {a.prix.map((p, i) => (
          <div key={i} style={sf.lignePrix}>
            <input style={{ ...fst.champ, flex: '1 1 120px' }} placeholder="Libellé (75 cl, pour deux…)" value={p.libelle} disabled={lectureSeule} maxLength={LIMITES.libelle}
              onChange={(e) => maj({ prix: a.prix.map((x, k) => (k === i ? { ...x, libelle: e.target.value } : x)) })} aria-label="Libellé du prix" />
            <input style={{ ...fst.champ, flex: '0 1 110px' }} inputMode="decimal" value={p.chf} disabled={lectureSeule}
              onChange={(e) => maj({ prix: a.prix.map((x, k) => (k === i ? { ...x, chf: e.target.value } : x)) })} aria-label="Montant en CHF" data-no-translate="" />
            {!lectureSeule && <button type="button" style={sf.petit} onClick={() => maj({ prix: a.prix.filter((_, k) => k !== i) })}>Retirer</button>}
          </div>
        ))}
        {!lectureSeule && a.prix.length < LIMITES.prix && (
          <button type="button" style={{ ...fst.secondaire, alignSelf: 'flex-start' }} onClick={() => maj({ prix: [...a.prix, { libelle: '', chf: '' }] })}>Ajouter un prix</button>
        )}
        {prixDiff && (
          <Encadre ton="alerte">
            Le prix de la fiche est <span data-no-translate="">{prixFiche.length ? prixFiche.map((p) => `${p.libelle ? `${p.libelle} ` : ''}${prixTexte(p.chf)}`).join(', ') : 'vide'}</span>. Le prix affiché doit être le prix encaissé.
          </Encadre>
        )}
      </div>

      <Champ label="Photo" aide="Adresse https d'une image. Laissez vide pour un article sans photo.">
        <input style={fst.champ} value={a.photo || ''} disabled={lectureSeule} maxLength={LIMITES.photo} onChange={(e) => maj({ photo: e.target.value })} placeholder="https://" data-no-translate="" />
      </Champ>

      <div style={sf.champBloc}>
        <span style={fst.label}>Régimes</span>
        <div style={sf.cases}>
          {REGIMES.map((r) => (
            <label key={r} style={sf.caseLigne}>
              <input type="checkbox" checked={(a.regimes || []).includes(r)} disabled={lectureSeule} onChange={() => basculerRegime(r)} style={sf.case} />
              <span>{LIBELLES_REGIMES[r]}</span>
            </label>
          ))}
        </div>
        {(a.regimes || []).length > 0 && plat && preparations.length > 0 && (
          <Encadre ton="info" titre="Vérifiez chaque préparation du plat">
            Un régime engage tout ce que le plat contient : bases, fonds, jus, fromages. À vérifier : <span data-no-translate="">{preparations.map((p) => p.nom).join(', ')}</span>.
          </Encadre>
        )}
        {(a.regimes || []).length > 0 && !plat && <span style={fst.remarque}>Article libre : rien ne permet de vérifier le régime. Vérifiez-le avec la cuisine.</span>}
        {contradictions.map(({ r, contraires }) => (
          <Encadre key={r} ton="erreur">
            {LIBELLES_REGIMES[r]} : la fiche contient {contraires.map(labelAllergene).join(', ').toLowerCase()}. La publication sera refusée tant que ce régime reste coché.
          </Encadre>
        ))}
      </div>

      <label style={sf.caseLigne}>
        <input type="checkbox" checked={a.en_avant === true} disabled={lectureSeule} onChange={(e) => maj({ en_avant: e.target.checked })} style={sf.case} />
        <span>Mettre en avant sur la carte</span>
      </label>

      <div style={sf.champBloc}>
        <span style={fst.label}>Allergènes, lus sur les fiches</span>
        <span style={fst.remarque}>{allergenesTexte}</span>
      </div>

      {!lectureSeule && erreurs.map((e) => <span key={e} style={sf.erreur}>{e}</span>)}
    </Fenetre>
  );
}

// ── Volet : titre et dates ──────────────────────────────────────────────────
export function FenetreVolet({ volet, nouveau = false, onAppliquer, onRetirer, onClose }) {
  const [titre, setTitre] = React.useState(volet.titre || '');
  const [date, setDate] = React.useState(Boolean(volet.du));
  const [du, setDu] = React.useState(volet.du || zurichToday());
  const [au, setAu] = React.useState(volet.au || zurichToday());
  const erreur = !titre.trim() ? 'Donnez un titre au volet.'
    : longueur(titre) > LIMITES.titre ? `Le titre dépasse ${LIMITES.titre} caractères.`
      : date && (!jourValide(du) || !jourValide(au)) ? 'Choisissez les deux dates.'
        : date && au < du ? 'La date de fin précède la date de début.' : null;
  return (
    <Fenetre id="carte-digitale-volet" titre={nouveau ? 'Nouveau volet' : 'Volet de la carte'} sousTitre="La carte, les vins, le brunch, un menu d'événement." onClose={onClose}
      pied={<Pied onClose={onClose} libelle={nouveau ? 'Ajouter' : 'Appliquer'} desactive={Boolean(erreur)}
        valider={() => !erreur && onAppliquer({ ...volet, titre: titre.trim(), du: date ? du : null, au: date ? au : null })}
        danger={!nouveau && onRetirer ? <button type="button" style={{ ...fst.secondaire, color: 'var(--danger-strong)', marginRight: 'auto' }} onClick={onRetirer}>Retirer le volet</button> : null} />}>
      <Champ label="Titre"><input style={fst.champ} value={titre} maxLength={LIMITES.titre} onChange={(e) => setTitre(e.target.value)} data-no-translate="" /></Champ>
      <label style={sf.caseLigne}>
        <input type="checkbox" checked={date} onChange={(e) => setDate(e.target.checked)} style={sf.case} />
        <span>Seulement entre deux dates (Saint-Valentin, Pâques)</span>
      </label>
      {date && (
        <div style={sf.lignePrix}>
          <Champ rangee label="Du"><input type="date" style={fst.champ} value={du} onChange={(e) => setDu(e.target.value)} /></Champ>
          <Champ rangee label="Au"><input type="date" style={fst.champ} value={au} onChange={(e) => setAu(e.target.value)} /></Champ>
        </div>
      )}
      {date && <span style={fst.remarque}>Le volet s'affiche seul ces jours-là, à l'heure de Zurich, sans republier.</span>}
      {erreur && titre && <span style={sf.erreur}>{erreur}</span>}
    </Fenetre>
  );
}

// ── Un texte : titre d'une rubrique ou d'une version ────────────────────────
export function FenetreTexte({ id, titre, label, valeur, max, libelle = 'Appliquer', onAppliquer, onRetirer, libelleRetirer, onClose }) {
  const [v, setV] = React.useState(valeur || '');
  const ok = v.trim() && v.length <= max;
  return (
    <Fenetre id={id} titre={titre} onClose={onClose}
      pied={<Pied onClose={onClose} libelle={libelle} desactive={!ok} valider={() => ok && onAppliquer(v.trim())}
        danger={onRetirer ? <button type="button" style={{ ...fst.secondaire, color: 'var(--danger-strong)', marginRight: 'auto' }} onClick={onRetirer}>{libelleRetirer}</button> : null} />}>
      <Champ label={label}><input style={fst.champ} value={v} maxLength={max} onChange={(e) => setV(e.target.value)} data-no-translate="" /></Champ>
    </Fenetre>
  );
}

// ── Ajouter des plats de la maison ──────────────────────────────────────────
export function FenetreAjoutPlats({ plats, dejaPoses, formats, onAjouter, onClose }) {
  const [q, setQ] = React.useState('');
  const [choix, setChoix] = React.useState(() => new Set());
  const match = React.useMemo(() => makeSearchMatcher(q), [q]);
  const actifs = (plats || []).filter((p) => p.actif !== false && String(p.nom || '').trim());
  const vus = actifs.filter((p) => match(`${p.nom} ${p.categorie || ''}`));
  const basculer = (id) => setChoix((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  return (
    <Fenetre id="carte-digitale-ajout-plats" titre="Ajouter des plats" sousTitre="Nom, description, prix et photo viennent de la fiche." largeur={520} onClose={onClose}
      pied={<Pied onClose={onClose} libelle={choix.size > 1 ? `Ajouter ${choix.size} plats` : 'Ajouter le plat'} desactive={!choix.size}
        valider={() => onAjouter(actifs.filter((p) => choix.has(p.id)).map((p) => articleDuPlat(p, formats)))} />}>
      <input style={fst.champ} type="search" placeholder="Chercher un plat" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Chercher un plat" />
      <div style={sf.liste}>
        {vus.length === 0 && <span style={fst.remarque}>Aucun plat ne correspond.</span>}
        {vus.map((p) => (
          <label key={p.id} style={sf.ligneChoix}>
            <input type="checkbox" checked={choix.has(p.id)} onChange={() => basculer(p.id)} style={sf.case} />
            <span style={{ minWidth: 0, flex: 1 }}>
              <span data-no-translate="">{p.nom}</span>
              {dejaPoses.has(p.id) && <span style={sf.note}> (déjà sur cette version)</span>}
            </span>
            <span style={sf.note} data-no-translate="">{p.categorie}</span>
          </label>
        ))}
      </div>
    </Fenetre>
  );
}

// ── Écarts avec les fiches ──────────────────────────────────────────────────
const valeurEcart = (champ, v) => {
  if (champ === 'prix') return (v || []).length ? v.map((p) => `${p.libelle ? `${p.libelle} ` : ''}${prixTexte(p.chf)}`).join(', ') : 'sans prix';
  if (champ === 'photo') return v ? 'une photo' : 'sans photo';
  return v || 'vide';
};

export function FenetreEcarts({ ecarts, lectureSeule, onReprendre, onClose }) {
  const reprenables = ecarts.filter((e) => e.champ !== 'plat');
  const [choix, setChoix] = React.useState(() => new Set(reprenables.map((e) => e.cle)));
  const basculer = (cle) => setChoix((s) => { const n = new Set(s); if (n.has(cle)) n.delete(cle); else n.add(cle); return n; });
  const tous = reprenables.length > 0 && reprenables.every((e) => choix.has(e.cle));
  return (
    <Fenetre id="carte-digitale-ecarts" titre="Écarts avec les fiches" sousTitre={ecarts.length ? 'Ce qui a changé sur les fiches depuis que l\'article a été posé.' : null} largeur={560} onClose={onClose}
      pied={lectureSeule || !reprenables.length ? <button type="button" style={fst.secondaire} onClick={onClose}>Fermer</button>
        : <Pied onClose={onClose} libelle={choix.size === reprenables.length ? 'Tout reprendre' : 'Reprendre la sélection'} desactive={!choix.size} valider={() => onReprendre([...choix])} />}>
      {ecarts.length === 0 && <span style={fst.remarque}>Aucun écart : la carte suit les fiches.</span>}
      {lectureSeule && ecarts.length > 0 && <span style={fst.remarque}>Une version en ligne ne se modifie plus. Dupliquez-la pour reprendre ces écarts.</span>}
      {!lectureSeule && reprenables.length > 1 && (
        <label style={sf.caseLigne}>
          <input type="checkbox" checked={tous} onChange={() => setChoix(tous ? new Set() : new Set(reprenables.map((e) => e.cle)))} style={sf.case} />
          <span>Tout cocher</span>
        </label>
      )}
      <div style={sf.liste}>
        {ecarts.map((e) => (
          <label key={e.cle} style={sf.ligneChoix}>
            {!lectureSeule && e.champ !== 'plat' && <input type="checkbox" checked={choix.has(e.cle)} onChange={() => basculer(e.cle)} style={sf.case} />}
            <span style={{ minWidth: 0, flex: 1, display: 'flex', flexDirection: 'column', gap: 2 }}>
              <span><span data-no-translate="">{e.nomArticle}</span> : {e.champ === 'plat' ? 'le plat lié n\'existe plus ou n\'est plus actif' : CHAMPS_ECART[e.champ].toLowerCase()}</span>
              {e.champ !== 'plat' && (
                <span style={sf.note}>
                  Sur la carte : <span data-no-translate="">{valeurEcart(e.champ, e.avant)}</span>. Sur la fiche : <span data-no-translate="">{valeurEcart(e.champ, e.apres)}</span>.
                </span>
              )}
            </span>
          </label>
        ))}
      </div>
    </Fenetre>
  );
}

// ── Publier, programmer, restaurer ──────────────────────────────────────────
// action(le) : écriture ; le vaut null pour tout de suite. bloquants : phrases
// qui interdisent la publication (contradictions de régime, contenu refusé).
export function FenetreDate({ id, titre, sousTitre, modeInitial = 'maintenant', permettreMaintenant = true, bloquants = [], action, messageFait, onFait, onClose }) {
  const ouvert = useOuvert();
  const [mode, setMode] = React.useState(permettreMaintenant ? modeInitial : 'programmer');
  const [jour, setJour] = React.useState(() => zurichAjouterJours(zurichToday(), 1));
  const [heure, setHeure] = React.useState('06:00');
  const [enCours, setEnCours] = React.useState(false);
  const instant = mode === 'programmer' && jourValide(jour) ? zurichInstantIso(jour, heure) : null;
  const avenir = mode === 'maintenant' || (instant && Date.parse(instant) > Date.now());
  const valider = async () => {
    if (enCours || bloquants.length || !avenir) return;
    setEnCours(true);
    const r = await action(mode === 'maintenant' ? null : instant);
    if (!r.erreur) {
      notify(messageFait(mode, jour, heure), 'success');
      onFait(r);
      if (ouvert.current) onClose();
      return;
    }
    notify(service.messageErreur(r.erreur), 'error');
    if (ouvert.current) setEnCours(false);
  };
  return (
    <Fenetre id={id} titre={titre} sousTitre={sousTitre} onClose={onClose}
      pied={<Pied enCours={enCours} onClose={onClose} libelle={mode === 'maintenant' ? 'Mettre en ligne maintenant' : 'Programmer'} desactive={bloquants.length > 0 || !avenir} valider={valider} />}>
      {bloquants.length > 0 && (
        <Encadre ton="erreur" titre="Publication impossible">
          <span style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>{bloquants.map((b) => <span key={b}>{b}</span>)}</span>
        </Encadre>
      )}
      {permettreMaintenant && (
        <Options nom="Quand" valeur={mode} onChange={setMode} options={[
          { v: 'maintenant', label: 'Maintenant', detail: 'La version remplace aussitôt celle en ligne.' },
          { v: 'programmer', label: 'À une date et une heure', detail: 'Le changement se fait seul, à l\'heure de Zurich.' },
        ]} />
      )}
      {mode === 'programmer' && (
        <div style={sf.lignePrix}>
          <Champ rangee label="Jour"><input type="date" style={fst.champ} value={jour} min={zurichToday()} onChange={(e) => setJour(e.target.value)} /></Champ>
          <Champ rangee label="Heure de Zurich"><input type="time" style={fst.champ} value={heure} onChange={(e) => setHeure(e.target.value)} /></Champ>
        </div>
      )}
      {mode === 'programmer' && !avenir && <span style={sf.erreur}>Choisissez une date et une heure à venir.</span>}
    </Fenetre>
  );
}

// ── Nouvelle version ────────────────────────────────────────────────────────
export function FenetreCreer({ etabId, role, platsMaison, onCree, onClose }) {
  const ouvert = useOuvert();
  const [titre, setTitre] = React.useState('');
  const [source, setSource] = React.useState('cartes');
  const [sources, setSources] = React.useState({ etat: 'chargement' });
  const [choix, setChoix] = React.useState(() => new Set());
  const [enCours, setEnCours] = React.useState(false);
  React.useEffect(() => {
    let vivant = true;
    service.lireSourcesCartes(etabId).then((r) => {
      if (!vivant) return;
      if (r.erreur) { setSources({ etat: 'erreur' }); return; }
      const visibles = r.cartes.filter((c) => c.masquee !== true || role === 'consultant');
      setSources({ etat: 'pret', ...r, cartes: visibles });
      setChoix(new Set(visibles.filter((c) => c.genre !== 'boissons').slice(0, 1).map((c) => c.id)));
    });
    return () => { vivant = false; };
  }, [etabId, role]);
  const basculer = (id) => setChoix((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const ok = titre.trim() && titre.length <= 120 && (source === 'vide' || (sources.etat === 'pret' && choix.size > 0));
  const creer = async () => {
    if (!ok || enCours) return;
    setEnCours(true);
    const ordre = sources.etat === 'pret' ? sources.cartes.filter((c) => choix.has(c.id)).map((c) => c.id) : [];
    const contenu = source === 'vide'
      ? { volets: [{ id: idNeuf(), titre: 'La carte', du: null, au: null, rubriques: [] }] }
      : contenuDepuisCartes({ cartes: sources.cartes, carteIds: ordre, plats: platsMaison, cartePlats: sources.cartePlats, formats: sources.formats, role });
    const r = await service.creerVersion({ etabId, titre: titre.trim(), contenu });
    if (r.erreur) {
      notify(service.messageErreur(r.erreur, 'La version n\'a pas été créée. Réessayez.'), 'error');
      if (ouvert.current) setEnCours(false);
      return;
    }
    notify('Brouillon créé.', 'success');
    onCree(r.id, ouvert.current);
    if (ouvert.current) onClose();
  };
  return (
    <Fenetre id="carte-digitale-creer" titre="Nouvelle version" sousTitre="Un brouillon, rien n'est visible des clients avant la publication." largeur={500} onClose={onClose}
      pied={<Pied enCours={enCours} onClose={onClose} libelle="Créer le brouillon" desactive={!ok} valider={creer} />}>
      <Champ label="Titre de la version"><input style={fst.champ} value={titre} maxLength={120} placeholder="Carte d'hiver" onChange={(e) => setTitre(e.target.value)} data-no-translate="" /></Champ>
      <Options nom="Départ" valeur={source} onChange={setSource} options={[
        { v: 'cartes', label: 'Depuis des cartes de la maison', detail: 'Un volet par carte, une rubrique par catégorie, sans double saisie.' },
        { v: 'vide', label: 'Une carte vide', detail: 'Un volet à remplir de plats et d\'articles.' },
      ]} />
      {source === 'cartes' && sources.etat === 'chargement' && <span style={fst.remarque}>Chargement des cartes…</span>}
      {source === 'cartes' && sources.etat === 'erreur' && <span style={sf.erreur}>Les cartes ne se sont pas chargées. Fermez et rouvrez la fenêtre.</span>}
      {source === 'cartes' && sources.etat === 'pret' && (
        <div style={sf.liste}>
          {sources.cartes.length === 0 && <span style={fst.remarque}>La maison n'a pas encore de carte.</span>}
          {sources.cartes.map((c) => (
            <label key={c.id} style={sf.ligneChoix}>
              <input type="checkbox" checked={choix.has(c.id)} onChange={() => basculer(c.id)} style={sf.case} />
              <span style={{ flex: 1, minWidth: 0 }} data-no-translate="">{c.nom}</span>
              {c.genre === 'boissons' && <span style={sf.note}>Boissons</span>}
            </label>
          ))}
        </div>
      )}
    </Fenetre>
  );
}

// ── Suggestion du moment ────────────────────────────────────────────────────
export function FenetreSuggestion({ etabId, suggestion, onFait, onClose }) {
  const ouvert = useOuvert();
  const s0 = suggestion || {};
  const [titre, setTitre] = React.useState(s0.titre || '');
  const [description, setDescription] = React.useState(s0.description || '');
  const [prix, setPrix] = React.useState(s0.prix_chf != null ? String(s0.prix_chf).replace('.', ',') : '');
  const [du, setDu] = React.useState(s0.du || zurichToday());
  const [au, setAu] = React.useState(s0.au || zurichAjouterJours(zurichToday(), 6));
  const [enCours, setEnCours] = React.useState(false);
  const prixLu = prix.trim() ? arrondiChf(prix) : null;
  const jours = jourValide(du) && jourValide(au) ? (Date.parse(`${au}T12:00:00Z`) - Date.parse(`${du}T12:00:00Z`)) / 86400000 : -1;
  const erreur = !titre.trim() ? 'Donnez un titre.'
    : description.length > 400 ? 'La description dépasse 400 caractères.'
      : prix.trim() && !(prixLu > 0 && chfValide(prixLu)) ? 'Le prix doit être un montant positif.'
        : jours < 0 ? 'La date de fin précède la date de début.'
          : jours > 30 ? 'Une suggestion dure 31 jours au plus, premier et dernier jour compris.' : null;
  const ecrire = async (fn, fait) => {
    if (enCours) return;
    setEnCours(true);
    const r = await fn();
    if (r.erreur) {
      notify(service.messageErreur(r.erreur), 'error');
      if (ouvert.current) setEnCours(false);
      return;
    }
    notify(fait, 'success');
    onFait();
    if (ouvert.current) onClose();
  };
  const enregistrer = () => !erreur && ecrire(() => service.enregistrerSuggestion(etabId, {
    id: s0.id, titre: titre.trim(), description: description.trim() || null, prix_chf: prixLu, plat_id: s0.plat_id ?? null, du, au, ordre: s0.ordre ?? 0,
  }), 'Suggestion enregistrée.');
  return (
    <Fenetre id="carte-digitale-suggestion" titre={s0.id ? 'Suggestion du moment' : 'Nouvelle suggestion'} sousTitre="En tête de la carte, entre deux jours, sans republier." onClose={onClose}
      pied={<Pied enCours={enCours} onClose={onClose} libelle="Enregistrer" desactive={Boolean(erreur)} valider={enregistrer}
        danger={s0.id ? <button type="button" style={{ ...fst.secondaire, color: 'var(--danger-strong)', marginRight: 'auto' }} disabled={enCours} onClick={() => ecrire(() => service.supprimerSuggestion(s0.id), 'Suggestion retirée.')}>Retirer</button> : null} />}>
      <Champ label="Titre"><input style={fst.champ} value={titre} maxLength={120} onChange={(e) => setTitre(e.target.value)} data-no-translate="" /></Champ>
      <Champ label="Description"><textarea style={{ ...fst.champ, minHeight: 64 }} value={description} maxLength={400} onChange={(e) => setDescription(e.target.value)} data-no-translate="" /></Champ>
      <Champ label="Prix en CHF" aide="Laissez vide pour une suggestion sans prix."><input style={fst.champ} inputMode="decimal" value={prix} onChange={(e) => setPrix(e.target.value)} data-no-translate="" /></Champ>
      <div style={sf.lignePrix}>
        <Champ rangee label="Du"><input type="date" style={fst.champ} value={du} onChange={(e) => setDu(e.target.value)} /></Champ>
        <Champ rangee label="Au"><input type="date" style={fst.champ} value={au} onChange={(e) => setAu(e.target.value)} /></Champ>
      </div>
      {erreur && titre && <span style={sf.erreur}>{erreur}</span>}
    </Fenetre>
  );
}

// ── État du jour d'un article ───────────────────────────────────────────────
export function FenetreEtat({ etabId, article, etat, caisse, jour, onFait, onClose }) {
  const ouvert = useOuvert();
  const [enCours, setEnCours] = React.useState(false);
  const epuise = Boolean(etat?.epuise_le) && String(etat.epuise_le).slice(0, 10) === jour;
  const masque = etat?.masque === true;
  const actuel = masque ? 'masque' : epuise ? 'epuise' : 'vente';
  const poser = async (choix) => {
    if (enCours || choix === actuel) { if (choix === actuel) onClose(); return; }
    setEnCours(true);
    const r = await service.poserEtat({ etabId, articleId: article.id, platId: article.plat_id, epuise: choix === 'epuise', masque: choix === 'masque' });
    if (r.erreur) {
      notify(service.messageErreur(r.erreur, 'L\'état n\'a pas été posé. Réessayez.'), 'error');
      if (ouvert.current) setEnCours(false);
      return;
    }
    notify(choix === 'epuise' ? 'Épuisé pour aujourd\'hui.' : choix === 'masque' ? 'Retiré de la carte.' : 'De nouveau sur la carte.', 'success');
    onFait();
    if (ouvert.current) onClose();
  };
  const ligne = (v, titre, detail) => (
    <button key={v} type="button" style={{ ...fst.choix, ...(actuel === v ? fst.choixActif : null) }} onClick={() => poser(v)} aria-pressed={actuel === v}>
      <span style={fst.choixTitre}>{titre}</span>
      <span style={fst.choixDetail}>{detail}</span>
    </button>
  );
  return (
    <Fenetre id="carte-digitale-etat" titre={<span data-no-translate="">{article.nom}</span>} sousTitre="État sur la carte des clients." onClose={onClose}
      pied={<button type="button" style={fst.secondaire} onClick={onClose}>{enCours ? 'Fermer' : 'Annuler'}</button>}>
      {caisse && <Encadre ton="alerte">{caisse}</Encadre>}
      {ligne('vente', 'Sur la carte', 'Le plat se montre comme d\'habitude.')}
      {ligne('epuise', 'Épuisé pour aujourd\'hui', 'Marqué « Épuisé » jusqu\'à minuit, puis de retour tout seul.')}
      {ligne('masque', 'Retiré de la carte', 'Caché jusqu\'à ce que vous le remettiez.')}
    </Fenetre>
  );
}

export { nouvelArticle };

const sf = {
  champBloc: { display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 },
  lignePrix: { display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'flex-end' },
  petit: { ...fst.secondaire, padding: '8px 12px' },
  cases: { display: 'flex', flexWrap: 'wrap', gap: '4px 16px' },
  caseLigne: { display: 'flex', alignItems: 'center', gap: 10, minHeight: 44, fontSize: 'var(--t2)', color: 'var(--text)', cursor: 'pointer' },
  case: { width: 20, height: 20, accentColor: 'var(--accent)', flexShrink: 0 },
  liste: { display: 'flex', flexDirection: 'column', maxHeight: '46vh', overflowY: 'auto' },
  ligneChoix: { display: 'flex', alignItems: 'center', gap: 10, minHeight: 48, borderBottomWidth: 1, borderBottomStyle: 'solid', borderBottomColor: 'var(--rule-soft)', fontSize: 'var(--t2)', color: 'var(--text)', cursor: 'pointer', padding: '6px 0' },
  note: { fontSize: 'var(--t1)', color: 'var(--text2)' },
  erreur: { fontSize: 'var(--t1)', color: 'var(--danger-text)' },
  eteint: { opacity: 0.65, cursor: 'default' },
};
