import React from 'react';
import { GripVertical, MoreHorizontal } from 'lucide-react';
import { Btn, Compte, Encadre, Etat } from '../../../components/ui/index.jsx';
import { BoutonActions, Fenetre, st as fst } from '../../../components/ui/Fenetres.jsx';
import EcranTache from '../../../components/parcours/EcranTache.jsx';
import { notify } from '../../../components/toast/index.js';
import { useBackLayer } from '../../../hooks/useBackLayer.js';
import { usePageActive } from '../../../components/parcours/pageActive.js';
import { fenetreOuverte } from '../../../components/ui/fenetreOuverte.js';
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
import './carteDigitale.css';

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
const PLUS = <MoreHorizontal size={20} strokeWidth={1.75} aria-hidden="true" />;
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
  const pageActive = usePageActive();
  React.useEffect(() => {
    if (!pageActive) return undefined;
    const echap = (e) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (fenetreOuverte()) return;
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName || '')) return;
      e.preventDefault();
      quitterRef.current();
    };
    window.addEventListener('keydown', echap, true);
    return () => window.removeEventListener('keydown', echap, true);
  }, [pageActive]);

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
  const enregistrerSeul = async () => { const r = await enregistrer(); if (!r.erreur) notify('Votre version a été enregistrée.', 'success'); };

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
    return (<><EcranTache titre="Carte digitale" onRetour={onRetour} /><p className="phrase">Nous chargeons la version…</p></>);
  }
  if (etat.statut === 'erreur') {
    return (
      <>
        <EcranTache titre="Carte digitale" onRetour={onRetour} />
        <div className="pile-tete">
          <p className="phrase" data-ton="danger" role="alert" style={{ flex: '1 1 260px' }}>{service.messageErreur(etat.erreur, 'La version ne s’est pas chargée.')}</p>
          <Btn onClick={charger}>Réessayer</Btn>
        </div>
      </>
    );
  }

  const ouvrirArticle = (article, rubriqueId) => setFenetre({ type: 'article', article, rubriqueId });
  const sectionsGerer = modifiable ? [
    { items: [
      { titre: 'Renommer la version', onClick: () => setFenetre({ type: 'titre' }) },
      { titre: 'Actualiser depuis les fiches', detail: ecarts.length ? `${ecarts.length} écart${ecarts.length > 1 ? 's' : ''} avec les fiches` : 'Votre carte correspond aux fiches.', onClick: () => setFenetre({ type: 'ecarts' }) },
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
      <BoutonActions id="carte-digitale-gerer" label="Gérer" style={fst.secondaire} titre="Gérer la version" sections={sectionsGerer} />
      <Btn onClick={() => setFenetre({ type: 'apercu' })}>Aperçu</Btn>
      {modifiable && sale && <Btn onClick={enregistrerSeul} disabled={enCours}>{enCours ? 'Un instant…' : 'Enregistrer'}</Btn>}
      {peutGerer && !modifiable && <Btn variant="primary" onClick={() => setFenetre({ type: 'dupliquer' })}>Dupliquer</Btn>}
      {modifiable && gestes.publier && <Btn variant="primary" onClick={() => setFenetre({ type: 'publier', mode: 'maintenant' })}>Publier</Btn>}
    </>
  );

  // Où ce que l'on tient va se poser : un trait avant la ligne qui suivra, ou
  // après la dernière. Une rubrique vide le porte elle-même.
  const depotArticle = (rubrique, id) => {
    if (glisse?.type !== 'article' || slot?.rubriqueId !== rubrique.id) return undefined;
    const autres = rubrique.articles.filter((x) => x.id !== glisse.id);
    if (autres[slot.index]?.id === id) return 'avant';
    return slot.index >= autres.length && autres.at(-1)?.id === id ? 'apres' : undefined;
  };
  const depotRubrique = (volet, id) => {
    if (glisse?.type !== 'rubrique' || slot?.voletId !== volet.id) return undefined;
    const autres = volet.rubriques.filter((x) => x.id !== glisse.id);
    if (autres[slot.index]?.id === id) return 'avant';
    return slot.index >= autres.length && autres.at(-1)?.id === id ? 'apres' : undefined;
  };
  const poignee = (quoi, libelle) => modifiable && (
    <button type="button" className="cd-poignee" data-cd-poignee={quoi.id} onPointerDown={(e) => commencer(e, quoi)} onKeyDown={(e) => clavier(e, quoi)} aria-label={libelle} title="Glisser, ou flèches du clavier">
      <GripVertical size={18} aria-hidden="true" />
    </button>
  );

  return (
    <div ref={racine} className="cd cd-editeur" data-brouillon={sale && modifiable ? '' : undefined}>
      <EcranTache
        titre={<span data-no-translate="">{titre}</span>}
        etat={<span style={se.etat}><PastilleStatut statut={version.statut} /> <span>{quandVersion(version)}</span>{sale && modifiable && <Etat ton="warning">Pas encore enregistré</Etat>}</span>}
        onRetour={quitter}
        actions={actions}
      />

      <div style={se.alertes}>
        {!modifiable && (
          <Encadre ton="info">
            {!peutGerer ? 'Lecture seule. Modification réservée aux responsables des cartes.'
              : version.statut === 'publiee' ? 'Version en ligne, non modifiable. Dupliquez-la pour préparer la suivante.'
                : 'Version archivée. Restaurez-la ou dupliquez-la.'}
          </Encadre>
        )}
        {prixDifferents.size > 0 && (
          <Encadre ton="alerte" style={se.encadreGeste}>
            <span style={{ flex: '1 1 260px' }}>{prixDifferents.size > 1 ? `${prixDifferents.size} prix diffèrent de ceux des fiches. Vérifiez que le prix facturé correspond au prix affiché.` : 'Le prix d’un article diffère de celui de sa fiche. Vérifiez que le prix affiché correspond au prix encaissé.'}</span>
            {modifiable && <Btn onClick={() => setFenetre({ type: 'ecarts' })}>Voir les écarts</Btn>}
          </Encadre>
        )}
        {contradictions.length > 0 && (
          <Encadre ton="erreur" titre="Régime contredit par les allergènes">
            {contradictions.map((c) => <div key={`${c.articleId}${c.regime}`}>{phraseContradiction(c, labelAllergene)}</div>)}
          </Encadre>
        )}
      </div>

      {contenu.volets.length === 0 && <p className="phrase">Cette version n’a pas encore de volet.</p>}

      {contenu.volets.map((volet, iv) => (
        <section key={volet.id} data-cd-volet={volet.id}>
          <div className="cd-tete">
            <h2 className="cd-volet" data-no-translate="">{volet.titre}</h2>
            {modifiable && (
              <BoutonActions id={`cd-volet-${volet.id}`} label={PLUS} ariaLabel="Gérer le volet" className="picto" titre={<span data-no-translate="">{volet.titre}</span>} sections={[{ items: [
                { titre: 'Modifier le volet', detail: 'Titre, dates, retirer', onClick: () => setFenetre({ type: 'volet', volet }) },
                iv > 0 && { titre: 'Monter le volet', onClick: () => setContenu((x) => deplacerVolet(x, volet.id, iv - 1)) },
                iv < contenu.volets.length - 1 && { titre: 'Descendre le volet', onClick: () => setContenu((x) => deplacerVolet(x, volet.id, iv + 1)) },
              ] }]} />
            )}
          </div>
          {volet.du && <p className="cd-dates">Du <span data-no-translate="">{zurichDateHeure(`${volet.du}T12:00:00Z`).date}</span> au <span data-no-translate="">{zurichDateHeure(`${volet.au}T12:00:00Z`).date}</span> seulement</p>}

          {volet.rubriques.map((rubrique) => (
            <section key={rubrique.id} className="cd-rub" data-cd-rubrique={rubrique.id} data-tenu={glisse?.id === rubrique.id ? '' : undefined} data-depot={depotRubrique(volet, rubrique.id)}>
              <div className="cd-rub-tete">
                {poignee({ type: 'rubrique', id: rubrique.id, voletId: volet.id }, 'Déplacer la rubrique')}
                <h3 className="groupe-titre"><Compte titre={<span data-no-translate="">{rubrique.titre}</span>} n={rubrique.articles.length} /></h3>
                {modifiable && (
                  <>
                    <Btn onClick={() => setFenetre({ type: 'plats', rubriqueId: rubrique.id })} ariaLabel="Ajouter des plats">Ajouter</Btn>
                    <BoutonActions id={`cd-rubrique-${rubrique.id}`} label={PLUS} ariaLabel="Gérer la rubrique" className="picto" titre={<span data-no-translate="">{rubrique.titre}</span>} sections={[{ items: [
                      { titre: 'Ajouter un article libre', detail: 'Sans fiche : un vin au verre, un menu', onClick: () => setFenetre({ type: 'article', article: nouvelArticle({ nom: '' }), rubriqueId: rubrique.id, nouveau: true }) },
                      { titre: 'Renommer la rubrique', onClick: () => setFenetre({ type: 'rubrique', rubrique, voletId: volet.id }) },
                      { titre: 'Retirer la rubrique', danger: true, onClick: () => setFenetre({ type: 'retirer-rubrique', rubrique }) },
                    ] }]} />
                  </>
                )}
              </div>
              <div className="bandes">
                {rubrique.articles.length === 0 && (
                  <p className="cd-vide" data-depot={glisse?.type === 'article' && slot?.rubriqueId === rubrique.id ? 'avant' : undefined}>
                    {modifiable ? 'Votre liste est vide. Vous pouvez ajouter des plats ou en faire glisser un ici.' : 'Vous n’avez aucun article.'}
                  </p>
                )}
                {rubrique.articles.map((a) => {
                  const marques = [!a.plat_id && 'Article libre', a.en_avant && 'En avant', ...a.regimes.map((r) => LIBELLES_REGIMES[r])].filter(Boolean);
                  return (
                    <div key={a.id} className="rangee cd-ligne" data-cd-article={a.id} data-tenu={glisse?.id === a.id ? '' : undefined} data-depot={depotArticle(rubrique, a.id)}>
                      {poignee({ type: 'article', id: a.id, voletId: volet.id, rubriqueId: rubrique.id }, 'Déplacer l\'article')}
                      <button type="button" className="rangee-bouton" onClick={() => ouvrirArticle(a, rubrique.id)}>
                        <span className="rangee-corps">
                          <span className="rangee-titre" data-no-translate="">{a.nom}</span>
                          {(marques.length > 0 || prixDifferents.has(a.id) || contredits.has(a.id)) && (
                            <span className="cd-marques">
                              {marques.length > 0 && <span>{marques.join(', ')}</span>}
                              {prixDifferents.has(a.id) && <Etat ton="warning">Prix différent de la fiche</Etat>}
                              {contredits.has(a.id) && <Etat ton="danger">Régime contredit</Etat>}
                            </span>
                          )}
                        </span>
                        <span className="rangee-droite" data-no-translate="">{prixLigne(a.prix)}</span>
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
          {modifiable && volet.rubriques.length < LIMITES.rubriques && (
            <div className="cd-ajouter"><Btn onClick={() => setFenetre({ type: 'rubrique', voletId: volet.id, nouveau: true })}>Ajouter une rubrique</Btn></div>
          )}
        </section>
      ))}
      {modifiable && (
        <div className="cd-ajouter" style={{ paddingTop: contenu.volets.length ? 26 : 0 }}><Btn onClick={() => setFenetre({ type: 'volet', volet: nouveauVolet('Nouveau volet'), nouveau: true })}>Ajouter un volet</Btn></div>
      )}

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
        // titre-libre : formulation validée par Jérémy, 24.12.2026.
        <Fenetre id="carte-digitale-retirer-rubrique" titre="Voulez-vous retirer la rubrique ?" onClose={fermer}
          pied={<><Btn onClick={fermer}>Annuler</Btn><Btn variant="danger" onClick={() => { setContenu((x) => retirer(x, fenetre.rubrique.id)); fermer(); }}>Retirer la rubrique</Btn></>}>
          <p className="phrase" style={{ paddingBlock: 0 }}>La rubrique <span data-no-translate="">{fenetre.rubrique.titre}</span> et ses {fenetre.rubrique.articles.length} articles seront retirés de cette version.</p>
        </Fenetre>
      )}
      {fenetre?.type === 'titre' && (
        <FenetreTexte id="carte-digitale-titre" titre="Renommer la version" label="Titre de la version" max={120} valeur={titre} onClose={fermer}
          onAppliquer={(t) => { setTitre(t); fermer(); }} />
      )}
      {fenetre?.type === 'plats' && (
        <FenetreAjoutPlats plats={platsMaison} dejaPoses={platsPoses(contenu)} formats={formats} onClose={fermer}
          onAjouter={(articles) => { setContenu((x) => ajouterArticles(x, fenetre.rubriqueId, articles)); fermer(); notify(articles.length > 1 ? `${articles.length} plats ajoutés.` : 'Le plat a été ajouté.', 'success'); }} />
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
          sousTitre={sale ? 'Les modifications seront enregistrées d’abord.' : null}
          modeInitial={fenetre.mode} bloquants={bloquants}
          action={async (le) => {
            if (sale) { const r = await enregistrer(); if (r.erreur) return { erreur: r.erreur.code === 'contenu' || r.erreur.code === 'titre' ? { code: '23514' } : r.erreur }; }
            return service.publier(versionId, le);
          }}
          messageFait={(mode, j, h) => (mode === 'maintenant' ? 'La carte est en ligne.' : `Votre carte sera publiée le ${j.split('-').reverse().join('.')} à ${h}.`)}
          onFait={apresGeste} onClose={fermer} />
      )}
      {fenetre?.type === 'restaurer' && (
        <FenetreDate id="carte-digitale-restaurer" titre="Restaurer cette version" sousTitre="Vous publierez une copie. La version archivée restera intacte."
          action={(le) => service.restaurer(versionId, le)}
          messageFait={(mode) => (mode === 'maintenant' ? 'La version restaurée est en ligne.' : 'La restauration a été programmée.')}
          onFait={(r) => { onChange(); if (r.data) onOuvrir(r.data); }} onClose={fermer} />
      )}
      {fenetre?.type === 'deprogrammer' && (
        // titre-libre : formulation validée par Jérémy, 24.12.2026.
        <GesteConfirme titre="Voulez-vous déprogrammer ?" texte="La version redevient un brouillon. La version en ligne ne change pas." libelle="Déprogrammer"
          geste={() => service.deprogrammer(versionId)} fait="Vous pouvez de nouveau travailler sur cette version en brouillon." onFait={apresGeste} onClose={fermer} />
      )}
      {fenetre?.type === 'dupliquer' && (
        // titre-libre : formulation validée par Jérémy, 24.12.2026.
        <GesteConfirme titre="Voulez-vous dupliquer la version ?" texte="Vous pouvez créer un brouillon en conservant les mêmes volets et les mêmes articles." libelle="Dupliquer"
          geste={() => service.dupliquer(versionId, `${titre} (copie)`.slice(0, 120))} fait="Votre brouillon a été créé." onFait={(r) => { onChange(); if (r.data) onOuvrir(r.data); }} onClose={fermer} />
      )}
      {fenetre?.type === 'supprimer' && (
        // titre-libre : formulation validée par Jérémy, 24.12.2026.
        <GesteConfirme titre="Voulez-vous supprimer le brouillon ?" texte="Les versions en ligne et archivées ne changent pas." libelle="Supprimer" danger
          geste={() => service.supprimerVersion(versionId)} fait="Votre brouillon a été supprimé." onFait={() => { onChange(); onRetour(); }} onClose={fermer} />
      )}
      {fenetre?.type === 'quitter' && (
        // titre-libre : formulation validée par Jérémy, 24.12.2026.
        <Fenetre id="carte-digitale-quitter" titre="Voulez-vous quitter sans enregistrer ?" onClose={fermer}
          pied={<><Btn onClick={fermer}>Rester</Btn><Btn variant="danger" onClick={() => { fermer(); onRetour(); }}>Quitter sans enregistrer</Btn></>}>
          <p className="phrase" style={{ paddingBlock: 0 }}>Les modifications de cette version seront perdues.</p>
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
        <Btn onClick={onClose}>{enCours ? 'Fermer' : 'Annuler'}</Btn>
        <Btn variant={danger ? 'danger' : 'primary'} disabled={enCours} onClick={lancer}>{enCours ? 'Un instant…' : libelle}</Btn>
      </>}>
      <p className="phrase" style={{ paddingBlock: 0 }}>{texte}</p>
    </Fenetre>
  );
}

const se = {
  etat: { display: 'inline-flex', flexWrap: 'wrap', alignItems: 'baseline', gap: '2px 14px' },
  alertes: { display: 'flex', flexDirection: 'column', gap: 8, paddingTop: 14 },
  encadreGeste: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '4px 16px' },
};
