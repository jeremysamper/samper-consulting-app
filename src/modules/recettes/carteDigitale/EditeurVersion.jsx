import React from 'react';
import { GripVertical } from 'lucide-react';
import { Btn, Panneau, Encadre, ligneStyle } from '../../../components/ui/index.jsx';
import { BoutonActions, Fenetre, st as fst } from '../../../components/ui/Fenetres.jsx';
import EcranTache from '../../../components/parcours/EcranTache.jsx';
import { notify } from '../../../components/toast/index.js';
import { useBackLayer } from '../../../hooks/useBackLayer.js';
import { labelAllergene } from '../../../utils/allergenes.js';
import { zurichDateHeure } from '../../../utils/zurichTime.js';
import { validerContenu, nouveauVolet, nouvelleRubrique, nouvelArticle, LIMITES, LIBELLES_REGIMES } from '../../../carteDigitale/contenu.js';
import { gestesDuStatut, LIBELLES_STATUTS } from '../../../carteDigitale/statuts.js';
import { champsDuPlat, contradictionsDuContenu, ecartsAvecFiches, phraseContradiction, reprendreEcarts } from '../../../carteDigitale/fiches.js';
import { prixTexte } from '../../../carteDigitale/vueDuJour.js';
import {
  ajouterArticles, ajouterRubrique, ajouterVolet, decaler, deplacerArticle, deplacerRubrique, deplacerVolet, memeContenu, modifier, platsPoses, retirer,
} from '../../../carteDigitale/edition.js';
import * as service from './carteDigitaleService.js';
import { FenetreAjoutPlats, FenetreDate, FenetreEcarts, FenetreTexte, FenetreVolet, FicheArticle } from './FenetresCarte.jsx';
import ApercuCarte from './ApercuCarte.jsx';
import PanneauLangues from './PanneauLangues.jsx';
import { PastilleStatut, quandVersion } from './PastilleStatut.jsx';

// ─────────────────────────────────────────────────────────────────────────────
// Éditeur d'une version de la carte digitale (C-17) : volets, rubriques et
// articles rangés par glisser-déposer (Pointer Events, écouteurs posés dans le
// pointerdown, flèches au clavier), fiche d'un article, ajout des plats de la
// maison, écarts avec les fiches, aperçu, publication et programmation.
// Une version en ligne ou archivée se lit seulement (la base la gèle) ; qui ne
// gère pas les cartes la lit aussi, sans un bouton d'écriture.
// ─────────────────────────────────────────────────────────────────────────────

function ancetreDefilant(el) {
  for (let n = el?.parentElement; n; n = n.parentElement) {
    const s = getComputedStyle(n);
    if (/(auto|scroll)/.test(s.overflowY) && n.scrollHeight > n.clientHeight) return n;
  }
  return document.scrollingElement || document.documentElement;
}

const milieu = (el) => { const r = el.getBoundingClientRect(); return r.top + r.height / 2; };
const prixLigne = (prix) => (prix || []).map((p) => `${p.libelle ? `${p.libelle} ` : ''}${prixTexte(p.chf)}`).join(', ');

export default function EditeurVersion({ versionId, etabId, platsMaison, recettesActives, allergenesParPlat, etats, disponibilites, suggestions, peutGerer, onRetour, onChange, onOuvrir }) {
  const [etat, setEtat] = React.useState({ statut: 'chargement' });
  const [titre, setTitre] = React.useState('');
  const [contenu, setContenu] = React.useState(null);
  const [formats, setFormats] = React.useState([]);
  const [fenetre, setFenetre] = React.useState(null);
  const [enCours, setEnCours] = React.useState(false);
  const [glisse, setGlisse] = React.useState(null);
  const [slot, setSlot] = React.useState(null);
  const racine = React.useRef(null);

  const charger = React.useCallback(async () => {
    const [v, f] = await Promise.all([service.lireVersion(versionId), service.lireFormats(etabId)]);
    if (v.erreur) { setEtat({ statut: 'erreur', erreur: v.erreur }); return; }
    setEtat({ statut: 'pret', version: v.version });
    setTitre(v.version.titre);
    setContenu(v.version.contenu);
    setFormats(f.formats || []);
  }, [versionId, etabId]);
  React.useEffect(() => { charger(); }, [charger]);

  const version = etat.version;
  // Une version programmée qui passe son heure : on la relit, elle se gèle.
  React.useEffect(() => {
    if (version?.statut !== 'programmee' || !version.mise_en_ligne_le) return undefined;
    const attente = Date.parse(version.mise_en_ligne_le) - Date.now() + 1500;
    if (attente > 2147483000) return undefined;
    const t = setTimeout(() => { charger(); onChange(); }, Math.max(1000, attente));
    return () => clearTimeout(t);
  }, [version, charger, onChange]);

  const gestes = gestesDuStatut(version?.statut);
  const modifiable = peutGerer && gestes.modifier;
  const sale = version ? (titre !== version.titre || !memeContenu(contenu, version.contenu)) : false;

  const platsParId = React.useMemo(() => new Map((platsMaison || []).map((p) => [p.id, p])), [platsMaison]);
  const ecarts = React.useMemo(() => (contenu ? ecartsAvecFiches(contenu, platsMaison, formats) : []), [contenu, platsMaison, formats]);
  const prixDifferents = React.useMemo(() => new Set(ecarts.filter((e) => e.champ === 'prix').map((e) => e.articleId)), [ecarts]);
  const contradictions = React.useMemo(() => (contenu ? contradictionsDuContenu(contenu, allergenesParPlat) : []), [contenu, allergenesParPlat]);
  const contredits = new Set(contradictions.map((c) => c.articleId));

  const fermer = React.useCallback(() => setFenetre(null), []);
  const quitter = () => { if (sale && modifiable) setFenetre({ type: 'quitter' }); else onRetour(); };
  // Le geste retour ramène à la liste ; une fenêtre ouverte se ferme d'abord.
  useBackLayer(true, quitter, 'carte-digitale-editeur');
  // Échap : celui du module ramènerait à son accueil sans demander. Pris en
  // capture, il revient d'abord à la liste, en demandant s'il y a des
  // modifications. Une fenêtre ouverte ou un champ en saisie le gardent.
  const quitterRef = React.useRef(quitter);
  quitterRef.current = quitter;
  React.useEffect(() => {
    const echap = (e) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (document.querySelector('[data-fenetre], [role="dialog"]')) return;
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName || '')) return;
      e.preventDefault();
      quitterRef.current();
    };
    window.addEventListener('keydown', echap, true);
    return () => window.removeEventListener('keydown', echap, true);
  }, []);

  const enregistrer = async () => {
    const v = validerContenu(contenu);
    if (!titre.trim() || titre.length > 120) { notify('Donnez un titre à la version, 120 caractères au plus.', 'error'); return { erreur: { code: 'titre' } }; }
    if (!v.ok) { notify(v.erreurs[0].message, 'error'); return { erreur: { code: 'contenu' } }; }
    setEnCours(true);
    const r = await service.enregistrerVersion(versionId, { titre: titre.trim(), contenu });
    setEnCours(false);
    if (r.erreur) { notify(service.messageErreur(r.erreur), 'error'); return r; }
    setEtat((e) => ({ ...e, version: { ...e.version, titre: titre.trim(), contenu } }));
    onChange();
    return r;
  };
  const enregistrerSeul = async () => { const r = await enregistrer(); if (!r.erreur) notify('Version enregistrée.', 'success'); };

  // Bloquants de la publication : forme du contenu, régimes contredits.
  const bloquants = React.useMemo(() => {
    if (!contenu) return [];
    const v = validerContenu(contenu);
    return [
      ...(titre.trim() ? [] : ['Donnez un titre à la version.']),
      ...v.erreurs.slice(0, 4).map((e) => e.message),
      ...contradictions.map((c) => phraseContradiction(c, labelAllergene)),
    ];
  }, [contenu, contradictions, titre]);

  const apresGeste = () => { charger(); onChange(); };

  // ── Glisser-déposer : écouteurs posés dans le pointerdown ───────────────
  const commencer = (e, quoi) => {
    if (!modifiable || (e.button !== undefined && e.button !== 0)) return;
    e.preventDefault();
    const pointerId = e.pointerId;
    const voletEl = racine.current?.querySelector(`[data-cd-volet="${quoi.voletId}"]`);
    if (!voletEl) return;
    const defilant = ancetreDefilant(voletEl);
    let courant = null;
    let dernierY = e.clientY;
    let raf = null;
    setGlisse(quoi);
    const calculer = (y) => {
      const rubriques = [...voletEl.querySelectorAll('[data-cd-rubrique]')];
      if (quoi.type === 'rubrique') {
        const autres = rubriques.filter((r) => r.dataset.cdRubrique !== quoi.id);
        return { voletId: quoi.voletId, index: autres.filter((r) => milieu(r) < y).length };
      }
      let cible = null;
      let mieux = Infinity;
      rubriques.forEach((r) => {
        const b = r.getBoundingClientRect();
        const d = y < b.top ? b.top - y : y > b.bottom ? y - b.bottom : 0;
        if (d < mieux) { mieux = d; cible = r; }
      });
      if (!cible) return null;
      const lignes = [...cible.querySelectorAll('[data-cd-article]')].filter((l) => l.dataset.cdArticle !== quoi.id);
      return { rubriqueId: cible.dataset.cdRubrique, index: lignes.filter((l) => milieu(l) < y).length };
    };
    const defiler = () => {
      const r = defilant === document.scrollingElement || defilant === document.documentElement ? { top: 0, bottom: window.innerHeight } : defilant.getBoundingClientRect();
      if (dernierY < r.top + 56) defilant.scrollTop -= 10;
      else if (dernierY > r.bottom - 56) defilant.scrollTop += 10;
      raf = requestAnimationFrame(defiler);
    };
    raf = requestAnimationFrame(defiler);
    const bouge = (ev) => {
      if (ev.pointerId !== pointerId) return;
      dernierY = ev.clientY;
      courant = calculer(ev.clientY);
      setSlot(courant);
    };
    const lache = (ev) => {
      if (ev.pointerId !== pointerId) return;
      window.removeEventListener('pointermove', bouge);
      window.removeEventListener('pointerup', lache);
      window.removeEventListener('pointercancel', lache);
      if (raf) cancelAnimationFrame(raf);
      if (courant && ev.type === 'pointerup') {
        const c = courant;
        setContenu((x) => (quoi.type === 'rubrique' ? deplacerRubrique(x, quoi.voletId, quoi.id, c.index) : deplacerArticle(x, quoi.id, c.rubriqueId, c.index)));
      }
      setGlisse(null);
      setSlot(null);
    };
    window.addEventListener('pointermove', bouge);
    window.addEventListener('pointerup', lache);
    window.addEventListener('pointercancel', lache);
  };

  const clavier = (e, quoi) => {
    if (!modifiable || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
    e.preventDefault();
    const pas = e.key === 'ArrowUp' ? -1 : 1;
    setContenu((x) => {
      if (quoi.type === 'rubrique') return modifier(x, quoi.voletId, (v) => ({ ...v, rubriques: decaler(v.rubriques, quoi.id, pas) }));
      return modifier(x, quoi.rubriqueId, (r) => ({ ...r, articles: decaler(r.articles, quoi.id, pas) }));
    });
    // Le focus suit la poignée déplacée.
    requestAnimationFrame(() => racine.current?.querySelector(`[data-cd-poignee="${quoi.id}"]`)?.focus());
  };

  // ── Rendu ────────────────────────────────────────────────────────────────
  if (etat.statut === 'chargement') {
    return (<><EcranTache titre="Carte digitale" onRetour={onRetour} /><div style={se.attente}>Chargement de la version…</div></>);
  }
  if (etat.statut === 'erreur') {
    return (
      <>
        <EcranTache titre="Carte digitale" onRetour={onRetour} />
        <Panneau><div style={se.attente}>{service.messageErreur(etat.erreur, 'La version ne s\'est pas chargée.')} <Btn onClick={charger}>Réessayer</Btn></div></Panneau>
      </>
    );
  }

  const ouvrirArticle = (article, rubriqueId) => setFenetre({ type: 'article', article, rubriqueId });
  const sectionsGerer = modifiable ? [
    { items: [
      { titre: 'Renommer la version', onClick: () => setFenetre({ type: 'titre' }) },
      { titre: 'Ajouter un volet', detail: 'Les vins, le brunch, un menu d\'événement', onClick: () => setFenetre({ type: 'volet', volet: nouveauVolet('Nouveau volet'), nouveau: true }) },
      { titre: 'Actualiser depuis les fiches', detail: ecarts.length ? `${ecarts.length} écart${ecarts.length > 1 ? 's' : ''} avec les fiches` : 'Aucun écart avec les fiches', onClick: () => setFenetre({ type: 'ecarts' }) },
    ] },
    { titre: 'Mise en ligne', items: [
      gestes.programmer && { titre: version.statut === 'programmee' ? 'Changer l\'heure de mise en ligne' : 'Programmer', detail: 'Une date et une heure de Zurich', onClick: () => setFenetre({ type: 'publier', mode: 'programmer' }) },
      gestes.deprogrammer && { titre: 'Déprogrammer', detail: 'La version redevient un brouillon', onClick: () => setFenetre({ type: 'deprogrammer' }) },
      { titre: 'Dupliquer', detail: 'Un brouillon neuf, mêmes articles', onClick: () => setFenetre({ type: 'dupliquer' }) },
      gestes.supprimer && { titre: 'Supprimer le brouillon', danger: true, onClick: () => setFenetre({ type: 'supprimer' }) },
    ] },
  ] : [
    { items: [
      { titre: 'Écarts avec les fiches', detail: ecarts.length ? `${ecarts.length} écart${ecarts.length > 1 ? 's' : ''}` : 'Aucun écart', onClick: () => setFenetre({ type: 'ecarts' }) },
      peutGerer && gestes.restaurer && { titre: 'Restaurer', detail: 'Remettre cette carte en ligne, sous une date neuve', onClick: () => setFenetre({ type: 'restaurer' }) },
    ] },
  ];

  const actions = (
    <>
      {modifiable && gestes.publier && <Btn variant="primary" onClick={() => setFenetre({ type: 'publier', mode: 'maintenant' })}>Publier</Btn>}
      {peutGerer && !modifiable && <Btn variant="primary" onClick={() => setFenetre({ type: 'dupliquer' })}>Dupliquer</Btn>}
      {modifiable && sale && <Btn onClick={enregistrerSeul} disabled={enCours}>{enCours ? 'Un instant…' : 'Enregistrer'}</Btn>}
      <Btn onClick={() => setFenetre({ type: 'apercu' })}>Aperçu</Btn>
      <BoutonActions id="carte-digitale-gerer" label="Gérer" style={se.gerer} titre="Gérer la version" sections={sectionsGerer} />
    </>
  );

  return (
    <div ref={racine} style={se.page} className="cd-editeur" data-brouillon={sale && modifiable ? '' : undefined}>
      <EcranTache
        titre={<span data-no-translate="">{titre}</span>}
        etat={<><PastilleStatut statut={version.statut} /> <span>{quandVersion(version)}</span>{sale && modifiable ? <span>, modifications non enregistrées</span> : null}</>}
        onRetour={quitter}
        actions={actions}
      />

      {!modifiable && (
        <Encadre ton="info">
          {!peutGerer ? 'Vous lisez cette version. La préparer et la publier est réservé à ceux qui gèrent les cartes.'
            : version.statut === 'publiee' ? 'Cette version est en ligne : elle ne se modifie plus. Dupliquez-la pour préparer la suivante.'
              : 'Cette version est archivée. Restaurez-la pour la remettre en ligne, ou dupliquez-la.'}
        </Encadre>
      )}
      {prixDifferents.size > 0 && (
        <Encadre ton="alerte">
          {prixDifferents.size > 1 ? `${prixDifferents.size} articles ont` : 'Un article a'} un prix différent de la fiche. Le prix affiché doit être le prix encaissé.
          {modifiable && <> <button type="button" style={se.lien} onClick={() => setFenetre({ type: 'ecarts' })}>Voir les écarts</button></>}
        </Encadre>
      )}
      {contradictions.length > 0 && (
        <Encadre ton="erreur" titre="Régime contredit par les allergènes">
          {contradictions.map((c) => <div key={`${c.articleId}${c.regime}`}>{phraseContradiction(c, labelAllergene)}</div>)}
        </Encadre>
      )}

      {contenu.volets.length === 0 && (
        <Panneau><div style={se.attente}>Cette version n'a aucun volet.{modifiable ? ' Ajoutez-en un depuis « Gérer ».' : ''}</div></Panneau>
      )}

      {contenu.volets.map((volet, iv) => (
        <Panneau key={volet.id}>
          <section data-cd-volet={volet.id} style={se.volet}>
            <div style={se.teteVolet}>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={se.titreVolet} data-no-translate="">{volet.titre}</div>
                {volet.du && <div style={se.note}>Du <span data-no-translate="">{zurichDateHeure(`${volet.du}T12:00:00Z`).date}</span> au <span data-no-translate="">{zurichDateHeure(`${volet.au}T12:00:00Z`).date}</span> seulement</div>}
              </div>
              {modifiable && (
                <BoutonActions id={`cd-volet-${volet.id}`} label="Gérer" style={se.gerer} titre="Gérer le volet" sections={[{ items: [
                  { titre: 'Modifier le volet', detail: 'Titre, dates, retirer', onClick: () => setFenetre({ type: 'volet', volet }) },
                  volet.rubriques.length < LIMITES.rubriques && { titre: 'Ajouter une rubrique', onClick: () => setFenetre({ type: 'rubrique', voletId: volet.id, nouveau: true }) },
                  iv > 0 && { titre: 'Monter le volet', onClick: () => setContenu((x) => deplacerVolet(x, volet.id, iv - 1)) },
                  iv < contenu.volets.length - 1 && { titre: 'Descendre le volet', onClick: () => setContenu((x) => deplacerVolet(x, volet.id, iv + 1)) },
                ] }]} />
              )}
            </div>

            {volet.rubriques.length === 0 && <div style={se.note}>Aucune rubrique.{modifiable ? ' Ajoutez-en une depuis « Gérer ».' : ''}</div>}
            {volet.rubriques.map((rubrique, ir) => (
              <React.Fragment key={rubrique.id}>
                {glisse?.type === 'rubrique' && slot?.voletId === volet.id && slot.index === ir - (volet.rubriques.findIndex((r) => r.id === glisse.id) < ir ? 1 : 0) && glisse.id !== rubrique.id && <div className="cd-depot" />}
                <div data-cd-rubrique={rubrique.id} style={{ ...se.rubrique, ...(glisse?.id === rubrique.id ? se.tenu : null) }}>
                  <div style={se.teteRubrique}>
                    {modifiable && (
                      <button type="button" className="cd-poignee" data-cd-poignee={rubrique.id} style={se.poignee}
                        onPointerDown={(e) => commencer(e, { type: 'rubrique', id: rubrique.id, voletId: volet.id })}
                        onKeyDown={(e) => clavier(e, { type: 'rubrique', id: rubrique.id, voletId: volet.id })}
                        aria-label="Déplacer la rubrique" title="Glisser, ou flèches du clavier">
                        <GripVertical size={18} aria-hidden="true" />
                      </button>
                    )}
                    <div style={se.titreRubrique} data-no-translate="">{rubrique.titre}</div>
                    {modifiable && (
                      <BoutonActions id={`cd-rubrique-${rubrique.id}`} label="Gérer" style={se.gerer} titre="Gérer la rubrique" sections={[{ items: [
                        { titre: 'Ajouter des plats', detail: 'Depuis les fiches de la maison', onClick: () => setFenetre({ type: 'plats', rubriqueId: rubrique.id }) },
                        { titre: 'Ajouter un article libre', detail: 'Sans fiche : un vin au verre, un menu', onClick: () => setFenetre({ type: 'article', article: nouvelArticle({ nom: '' }), rubriqueId: rubrique.id, nouveau: true }) },
                        { titre: 'Renommer la rubrique', onClick: () => setFenetre({ type: 'rubrique', rubrique, voletId: volet.id }) },
                        { titre: 'Retirer la rubrique', danger: true, onClick: () => setFenetre({ type: 'retirer-rubrique', rubrique }) },
                      ] }]} />
                    )}
                  </div>
                  <div style={se.liste}>
                    {rubrique.articles.length === 0 && <div style={se.note}>Aucun article.{modifiable ? ' Ajoutez des plats depuis « Gérer », ou glissez-en un ici.' : ''}</div>}
                    {rubrique.articles.map((a, ia) => {
                      const avantMoi = glisse?.type === 'article' && slot?.rubriqueId === rubrique.id && glisse.id !== a.id
                        && slot.index === rubrique.articles.filter((x) => x.id !== glisse.id).findIndex((x) => x.id === a.id);
                      return (
                        <React.Fragment key={a.id}>
                          {avantMoi && <div className="cd-depot" />}
                          <div data-cd-article={a.id} style={{ ...ligneStyle({ derniere: ia === rubrique.articles.length - 1 }), ...(glisse?.id === a.id ? se.tenu : null) }}>
                            {modifiable && (
                              <button type="button" className="cd-poignee" data-cd-poignee={a.id} style={se.poignee}
                                onPointerDown={(e) => commencer(e, { type: 'article', id: a.id, voletId: volet.id })}
                                onKeyDown={(e) => clavier(e, { type: 'article', id: a.id, rubriqueId: rubrique.id })}
                                aria-label="Déplacer l'article" title="Glisser, ou flèches du clavier">
                                <GripVertical size={18} aria-hidden="true" />
                              </button>
                            )}
                            <button type="button" style={se.ligneBouton} onClick={() => ouvrirArticle(a, rubrique.id)}>
                              <span style={se.nomArticle}>
                                <span data-no-translate="">{a.nom}</span>
                                <span style={se.prix} data-no-translate="">{prixLigne(a.prix)}</span>
                              </span>
                              <span style={se.marques}>
                                {!a.plat_id && <span style={se.marque}>Article libre</span>}
                                {a.en_avant && <span style={se.marque}>En avant</span>}
                                {a.regimes.map((r) => <span key={r} style={se.marque}>{LIBELLES_REGIMES[r]}</span>)}
                                {prixDifferents.has(a.id) && <span style={se.marqueAlerte}>Prix différent de la fiche</span>}
                                {contredits.has(a.id) && <span style={se.marqueDanger}>Régime contredit</span>}
                              </span>
                            </button>
                          </div>
                        </React.Fragment>
                      );
                    })}
                    {glisse?.type === 'article' && slot?.rubriqueId === rubrique.id && slot.index === rubrique.articles.filter((x) => x.id !== glisse.id).length && <div className="cd-depot" />}
                  </div>
                </div>
              </React.Fragment>
            ))}
            {glisse?.type === 'rubrique' && slot?.voletId === volet.id && slot.index === volet.rubriques.length - 1 && volet.rubriques[volet.rubriques.length - 1]?.id !== glisse.id && <div className="cd-depot" />}
          </section>
        </Panneau>
      ))}

      {peutGerer && <PanneauLangues etabId={etabId} version={{ titre, contenu }} suggestions={suggestions} />}

      {fenetre?.type === 'article' && (() => {
        const plat = fenetre.article.plat_id ? platsParId.get(fenetre.article.plat_id) || null : null;
        return (
          <FicheArticle
            article={fenetre.article}
            nouveau={fenetre.nouveau}
            plat={plat}
            recettes={recettesActives}
            allergenes={plat ? allergenesParPlat.get(plat.id) : null}
            prixFiche={plat ? champsDuPlat(plat, formats).prix : null}
            lectureSeule={!modifiable}
            onAppliquer={(a) => { setContenu((x) => (fenetre.nouveau ? ajouterArticles(x, fenetre.rubriqueId, [a]) : modifier(x, a.id, () => a))); fermer(); }}
            onRetirer={() => { setContenu((x) => retirer(x, fenetre.article.id)); fermer(); }}
            onClose={fermer}
          />
        );
      })()}
      {fenetre?.type === 'volet' && (
        <FenetreVolet volet={fenetre.volet} nouveau={fenetre.nouveau} onClose={fermer}
          onAppliquer={(v) => { setContenu((x) => (fenetre.nouveau ? ajouterVolet(x, v) : modifier(x, v.id, () => v))); fermer(); }}
          onRetirer={() => { setContenu((x) => retirer(x, fenetre.volet.id)); fermer(); }} />
      )}
      {fenetre?.type === 'rubrique' && (
        <FenetreTexte id="carte-digitale-rubrique" titre={fenetre.nouveau ? 'Nouvelle rubrique' : 'Renommer la rubrique'} label="Titre de la rubrique" max={LIMITES.titre}
          valeur={fenetre.rubrique?.titre || ''} libelle={fenetre.nouveau ? 'Ajouter' : 'Appliquer'} onClose={fermer}
          onAppliquer={(t) => { setContenu((x) => (fenetre.nouveau ? ajouterRubrique(x, fenetre.voletId, nouvelleRubrique(t)) : modifier(x, fenetre.rubrique.id, (r) => ({ ...r, titre: t })))); fermer(); }} />
      )}
      {fenetre?.type === 'retirer-rubrique' && (
        <Fenetre id="carte-digitale-retirer-rubrique" titre="Retirer la rubrique ?" onClose={fermer}
          pied={<><button type="button" style={fst.secondaire} onClick={fermer}>Annuler</button><button type="button" style={fst.primaire} onClick={() => { setContenu((x) => retirer(x, fenetre.rubrique.id)); fermer(); }}>Retirer</button></>}>
          <span style={fst.remarque}>La rubrique <span data-no-translate="">{fenetre.rubrique.titre}</span> et ses {fenetre.rubrique.articles.length} articles quittent cette version. Rien n'est enregistré avant « Enregistrer ».</span>
        </Fenetre>
      )}
      {fenetre?.type === 'titre' && (
        <FenetreTexte id="carte-digitale-titre" titre="Renommer la version" label="Titre de la version" max={120} valeur={titre} onClose={fermer}
          onAppliquer={(t) => { setTitre(t); fermer(); }} />
      )}
      {fenetre?.type === 'plats' && (
        <FenetreAjoutPlats plats={platsMaison} dejaPoses={platsPoses(contenu)} formats={formats} onClose={fermer}
          onAjouter={(articles) => { setContenu((x) => ajouterArticles(x, fenetre.rubriqueId, articles)); fermer(); notify(articles.length > 1 ? `${articles.length} plats ajoutés.` : 'Plat ajouté.', 'success'); }} />
      )}
      {fenetre?.type === 'ecarts' && (
        <FenetreEcarts ecarts={ecarts} lectureSeule={!modifiable} onClose={fermer}
          onReprendre={(cles) => { setContenu((x) => reprendreEcarts(x, ecarts, cles)); fermer(); notify('Écarts repris. Enregistrez pour les garder.', 'success'); }} />
      )}
      {fenetre?.type === 'apercu' && (
        <ApercuCarte etabId={etabId} version={{ titre, contenu }} etats={etats} disponibilites={disponibilites} suggestions={suggestions} allergenes={allergenesParPlat} onClose={fermer} />
      )}
      {fenetre?.type === 'publier' && (
        <FenetreDate id="carte-digitale-publier" titre={fenetre.mode === 'programmer' ? 'Programmer la mise en ligne' : 'Publier la carte'}
          sousTitre={sale ? 'Les modifications seront enregistrées d\'abord.' : null}
          modeInitial={fenetre.mode} bloquants={bloquants}
          action={async (le) => {
            if (sale) { const r = await enregistrer(); if (r.erreur) return { erreur: r.erreur.code === 'contenu' || r.erreur.code === 'titre' ? { code: '23514' } : r.erreur }; }
            return service.publier(versionId, le);
          }}
          messageFait={(mode, j, h) => (mode === 'maintenant' ? 'La carte est en ligne.' : `Mise en ligne programmée le ${j.split('-').reverse().join('.')} à ${h}.`)}
          onFait={apresGeste} onClose={fermer} />
      )}
      {fenetre?.type === 'restaurer' && (
        <FenetreDate id="carte-digitale-restaurer" titre="Restaurer cette version" sousTitre="Une copie se publie ; l'archive reste telle quelle."
          action={(le) => service.restaurer(versionId, le)}
          messageFait={(mode) => (mode === 'maintenant' ? 'La version restaurée est en ligne.' : 'Restauration programmée.')}
          onFait={(r) => { onChange(); if (r.data) onOuvrir(r.data); }} onClose={fermer} />
      )}
      {fenetre?.type === 'deprogrammer' && (
        <GesteConfirme titre="Déprogrammer ?" texte="La version redevient un brouillon. La version en ligne reste en place." libelle="Déprogrammer"
          geste={() => service.deprogrammer(versionId)} fait="La version est redevenue un brouillon." onFait={apresGeste} onClose={fermer} />
      )}
      {fenetre?.type === 'dupliquer' && (
        <GesteConfirme titre="Dupliquer la version ?" texte="Un brouillon neuf reprend les volets et les articles, avec leurs épuisés et leurs masques." libelle="Dupliquer"
          geste={() => service.dupliquer(versionId, `${titre} (copie)`.slice(0, 120))} fait="Brouillon créé." onFait={(r) => { onChange(); if (r.data) onOuvrir(r.data); }} onClose={fermer} />
      )}
      {fenetre?.type === 'supprimer' && (
        <GesteConfirme titre="Supprimer le brouillon ?" texte="Le brouillon disparaît. Les versions en ligne et archivées ne bougent pas." libelle="Supprimer" danger
          geste={() => service.supprimerVersion(versionId)} fait="Brouillon supprimé." onFait={() => { onChange(); onRetour(); }} onClose={fermer} />
      )}
      {fenetre?.type === 'quitter' && (
        <Fenetre id="carte-digitale-quitter" titre="Quitter sans enregistrer ?" onClose={fermer}
          pied={<><button type="button" style={fst.secondaire} onClick={fermer}>Rester</button><button type="button" style={fst.primaire} onClick={() => { fermer(); onRetour(); }}>Quitter</button></>}>
          <span style={fst.remarque}>Les modifications de cette version seront perdues.</span>
        </Fenetre>
      )}
    </div>
  );
}

// Confirmation d'un geste écrit en base. La fermeture n'est jamais désactivée.
export function GesteConfirme({ titre, texte, libelle, danger = false, geste, fait, onFait, onClose }) {
  const ouvert = React.useRef(true);
  React.useEffect(() => () => { ouvert.current = false; }, []);
  const [enCours, setEnCours] = React.useState(false);
  const lancer = async () => {
    if (enCours) return;
    setEnCours(true);
    const r = await geste();
    if (r.erreur) {
      notify(service.messageErreur(r.erreur), 'error');
      if (ouvert.current) setEnCours(false);
      return;
    }
    notify(fait, 'success');
    if (ouvert.current) onClose();
    onFait(r);
  };
  return (
    <Fenetre id="carte-digitale-geste" titre={titre} onClose={onClose}
      pied={<>
        <button type="button" style={fst.secondaire} onClick={onClose}>{enCours ? 'Fermer' : 'Annuler'}</button>
        <button type="button" style={{ ...fst.primaire, ...(danger ? { background: 'var(--danger-strong)', color: 'var(--on-danger, #fff)' } : null), ...(enCours ? { opacity: 0.65 } : null) }} disabled={enCours} onClick={lancer}>{enCours ? 'Un instant…' : libelle}</button>
      </>}>
      <span style={fst.remarque}>{texte}</span>
    </Fenetre>
  );
}

const se = {
  page: { display: 'flex', flexDirection: 'column', gap: 16, minWidth: 0 },
  attente: { padding: 16, color: 'var(--text2)', fontSize: 'var(--t2)', display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' },
  gerer: { ...fst.secondaire, padding: '8px 14px' },
  volet: { display: 'flex', flexDirection: 'column', gap: 16, minWidth: 0 },
  teteVolet: { display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 },
  titreVolet: { fontSize: 'var(--t3)', fontWeight: 'var(--g3)', color: 'var(--text)', overflowWrap: 'anywhere' },
  rubrique: { display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0, borderRadius: 'var(--r)' },
  teteRubrique: { display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, minHeight: 44 },
  titreRubrique: { flex: 1, minWidth: 0, fontSize: 'var(--t2)', fontWeight: 'var(--g3)', color: 'var(--text2)', overflowWrap: 'anywhere' },
  liste: { display: 'flex', flexDirection: 'column', minWidth: 0, minHeight: 44 },
  poignee: { width: 44, height: 44, flexShrink: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', background: 'transparent', border: 'none', color: 'var(--text3)', cursor: 'grab', touchAction: 'none', borderRadius: 'var(--r)' },
  ligneBouton: { flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', alignItems: 'stretch', gap: 4, padding: '8px 0', background: 'transparent', border: 'none', textAlign: 'left', cursor: 'pointer', fontFamily: 'var(--font)', color: 'var(--text)', minHeight: 48 },
  nomArticle: { display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 'var(--t2)', minWidth: 0, overflowWrap: 'anywhere' },
  prix: { fontFamily: 'var(--font-num)', color: 'var(--text2)', flexShrink: 0, textAlign: 'right' },
  marques: { display: 'flex', flexWrap: 'wrap', gap: 6 },
  marque: { fontSize: 'var(--t1)', color: 'var(--text2)', background: 'var(--piste)', borderRadius: 'var(--r-full)', padding: '1px 8px' },
  marqueAlerte: { fontSize: 'var(--t1)', color: 'var(--warning-text)', background: 'var(--warning-bg-soft)', borderRadius: 'var(--r-full)', padding: '1px 8px' },
  marqueDanger: { fontSize: 'var(--t1)', color: 'var(--danger-text)', background: 'var(--danger-bg-soft)', borderRadius: 'var(--r-full)', padding: '1px 8px' },
  note: { fontSize: 'var(--t1)', color: 'var(--text2)', padding: '4px 0' },
  tenu: { opacity: 0.65 },
  lien: { background: 'transparent', border: 'none', padding: 0, color: 'var(--lien)', textDecoration: 'underline', cursor: 'pointer', fontFamily: 'var(--font)', fontSize: 'inherit', minHeight: 0 },
};
