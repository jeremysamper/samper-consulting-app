import React from 'react';
import { MoreHorizontal, Plus } from 'lucide-react';
import { Btn, Encadre, Etat, GroupeListe, Rangee, SegmentedTabs } from '../../../components/ui/index.jsx';
import { BoutonActions } from '../../../components/ui/Fenetres.jsx';
import EcranTache from '../../../components/parcours/EcranTache.jsx';
import { allergenesDuPlat } from '../../../components/fiches/rangementFiches.js';
import { zurichToday } from '../../../utils/zurichTime.js';
import { LIBELLES_REGIMES } from '../../../carteDigitale/contenu.js';
import { prochainChangement, trierVersions, versionEnLigne, gestesDuStatut } from '../../../carteDigitale/statuts.js';
import { epuiseParCaisse, prixTexte, suggestionDuJour, voletVisible } from '../../../carteDigitale/vueDuJour.js';
import * as service from './carteDigitaleService.js';
import { FenetreCreer, FenetreEtat, FenetreSuggestion, FenetreDate } from './FenetresCarte.jsx';
import ApercuCarte from './ApercuCarte.jsx';
import EditeurVersion, { GesteConfirme } from './EditeurVersion.jsx';
import { PastilleStatut, quandVersion } from './PastilleStatut.jsx';
import './carteDigitale.css';

// ─────────────────────────────────────────────────────────────────────────────
// Carte digitale (lot 2b, C-17) : deux vues dans Cartes & Recettes.
// « Aujourd'hui » : la carte en ligne, article par article, pour poser
// l'épuisé du jour et le retrait (toute l'équipe qui ouvre la page), et les
// suggestions du moment. « Versions » : la liste des versions et l'éditeur
// (ceux qui gèrent les cartes ; les autres lisent). Rien de public ici :
// la page des clients est le lot 3.
// Pas de temps réel : l'écran relit au retour de l'éditeur, après chaque
// geste, et à l'heure d'une mise en ligne programmée.
// ─────────────────────────────────────────────────────────────────────────────

const ONGLETS = [{ id: 'aujourdhui', label: 'Aujourd\'hui' }, { id: 'versions', label: 'Versions' }];

const dateCourte = (jour) => (jour ? jour.split('-').reverse().join('.') : '');
const Dates = ({ du, au }) => <>du <span data-no-translate="">{dateCourte(du)}</span> au <span data-no-translate="">{dateCourte(au)}</span></>;

// Ce qu'un plat dit aujourd'hui : retiré l'emporte sur épuisé, posé ici ou en
// caisse.
function etatDuPlat(article, etatDe, boutons, jour) {
  const e = etatDe.get(article.id);
  if (e?.masque === true) return { cle: 'retire', ton: 'danger', texte: 'Retiré de la carte' };
  const main = Boolean(e?.epuise_le) && String(e.epuise_le).slice(0, 10) === jour;
  if (main) return { cle: 'epuise', ton: 'warning', texte: 'Épuisé aujourd’hui' };
  if (epuiseParCaisse(article.plat_id, boutons, jour)) return { cle: 'epuise', ton: 'warning', texte: 'Épuisé en caisse' };
  return null;
}

export default function CarteDigitale({ etabId, user, platsMaison, recettesActives, peutGerer, onRetour }) {
  const [onglet, setOnglet] = React.useState('aujourdhui');
  const [ouverte, setOuverte] = React.useState(null);
  const [donnees, setDonnees] = React.useState({ statut: 'chargement' });
  const [enLigne, setEnLigne] = React.useState({ statut: 'chargement' });
  const [fenetre, setFenetre] = React.useState(null);
  const [jour, setJour] = React.useState(zurichToday());

  const allergenesParPlat = React.useMemo(() => {
    const m = new Map();
    (platsMaison || []).forEach((p) => m.set(p.id, allergenesDuPlat(p, recettesActives || [])));
    return m;
  }, [platsMaison, recettesActives]);

  const charger = React.useCallback(async () => {
    setJour(zurichToday());
    const [v, e, s, d] = await Promise.all([
      service.lireVersions(etabId), service.lireEtats(etabId), service.lireSuggestions(etabId), service.lireDisponibilites(etabId),
    ]);
    const erreur = v.erreur || e.erreur || s.erreur;
    if (erreur) { setDonnees({ statut: 'erreur', erreur }); return; }
    const noms = await service.lireNomsAuteurs(v.versions.flatMap((x) => [x.cree_par, x.modifie_par]));
    setDonnees({ statut: 'pret', versions: v.versions, etats: e.etats, suggestions: s.suggestions, boutons: d.erreur ? {} : d.boutons, caisseLue: !d.erreur, noms });
    const courante = versionEnLigne(v.versions);
    if (!courante) { setEnLigne({ statut: 'aucune' }); return; }
    const c = await service.lireVersion(courante.id);
    setEnLigne(c.erreur ? { statut: 'erreur', erreur: c.erreur } : { statut: 'pret', version: c.version });
  }, [etabId]);
  React.useEffect(() => { charger(); }, [charger]);

  // À l'heure d'une mise en ligne programmée, et à minuit, l'écran relit.
  const versions = donnees.versions;
  React.useEffect(() => {
    if (!versions) return undefined;
    const prochain = prochainChangement(versions, new Date().toISOString());
    const minuit = (() => { const d = new Date(); d.setHours(24, 0, 30, 0); return d.getTime(); })();
    const cible = Math.min(prochain ?? Infinity, minuit);
    const attente = Math.max(1000, cible - Date.now() + 1500);
    if (attente > 2147483000) return undefined;
    const t = setTimeout(charger, attente);
    return () => clearTimeout(t);
  }, [versions, charger]);

  if (ouverte) {
    return (
      <EditeurVersion
        key={ouverte}
        versionId={ouverte}
        etabId={etabId}
        platsMaison={platsMaison}
        recettesActives={recettesActives}
        allergenesParPlat={allergenesParPlat}
        etats={donnees.etats || []}
        disponibilites={donnees.boutons || {}}
        suggestions={donnees.suggestions || []}
        peutGerer={peutGerer}
        onRetour={() => { setOuverte(null); charger(); }}
        onChange={charger}
        onOuvrir={(id) => setOuverte(id)}
      />
    );
  }

  const fermer = () => setFenetre(null);
  const pret = donnees.statut === 'pret';
  const titreEnLigne = enLigne.statut === 'pret' ? enLigne.version.titre : null;

  return (
    <div className="cd">
      <EcranTache
        titre="Carte digitale"
        etat={titreEnLigne && <><span>En ligne :</span> <span data-no-translate="">{titreEnLigne}</span></>}
        onRetour={onRetour}
        actions={(
          <>
            {enLigne.statut === 'pret' && <Btn onClick={() => setFenetre({ type: 'apercu' })}>Aperçu</Btn>}
            {peutGerer && <Btn variant="primary" onClick={() => setFenetre({ type: 'creer' })}><Plus size={18} strokeWidth={1.75} aria-hidden="true" /><span>Nouvelle version</span></Btn>}
          </>
        )}
      />
      <div style={{ paddingTop: 12 }}><SegmentedTabs tabs={ONGLETS} active={onglet} onChange={setOnglet} /></div>

      {donnees.statut === 'chargement' && <p className="phrase">Nous chargeons la carte digitale…</p>}
      {donnees.statut === 'erreur' && (
        <div className="pile-tete">
          <p className="phrase" data-ton="danger" role="alert" style={{ flex: '1 1 260px' }}>{service.messageErreur(donnees.erreur, 'La carte digitale ne s’est pas chargée.')}</p>
          <Btn onClick={charger}>Réessayer</Btn>
        </div>
      )}

      {pret && onglet === 'aujourdhui' && (
        <Aujourdhui
          enLigne={enLigne}
          etats={donnees.etats}
          boutons={donnees.boutons}
          caisseLue={donnees.caisseLue}
          suggestions={donnees.suggestions}
          jour={jour}
          peutGerer={peutGerer}
          onEtat={(article) => setFenetre({ type: 'etat', article })}
          onSuggestion={(suggestion) => setFenetre({ type: 'suggestion', suggestion })}
          onVersions={() => setOnglet('versions')}
          onRecharger={charger}
        />
      )}

      {pret && onglet === 'versions' && (
        <Versions versions={donnees.versions} noms={donnees.noms} peutGerer={peutGerer} onOuvrir={setOuverte} onGeste={setFenetre} />
      )}

      {fenetre?.type === 'creer' && (
        <FenetreCreer etabId={etabId} role={user?.role} platsMaison={platsMaison} onClose={fermer}
          onCree={(id) => { charger(); setOuverte(id); }} />
      )}
      {fenetre?.type === 'apercu' && enLigne.statut === 'pret' && (
        <ApercuCarte etabId={etabId} version={enLigne.version} etats={donnees.etats} disponibilites={donnees.boutons} suggestions={donnees.suggestions} allergenes={allergenesParPlat} onClose={fermer} />
      )}
      {fenetre?.type === 'etat' && (() => {
        const a = fenetre.article;
        const etat = (donnees.etats || []).find((x) => x.article_id === a.id) || null;
        const caisse = epuiseParCaisse(a.plat_id, donnees.boutons, jour) ? 'Plat épuisé en caisse, affiché « Épuisé » dans tous les cas.' : null;
        return <FenetreEtat etabId={etabId} article={a} etat={etat} caisse={caisse} jour={jour} onFait={charger} onClose={fermer} />;
      })()}
      {fenetre?.type === 'suggestion' && (
        <FenetreSuggestion etabId={etabId} suggestion={fenetre.suggestion} onFait={charger} onClose={fermer} />
      )}
      {fenetre?.type === 'dupliquer' && (
        // titre-libre : formulation validée par Jérémy, 24.12.2026.
        <GesteConfirme titre="Voulez-vous dupliquer la version ?" texte="Vous pouvez créer un brouillon en conservant les mêmes volets et les mêmes articles." libelle="Dupliquer"
          geste={() => service.dupliquer(fenetre.version.id, `${fenetre.version.titre} (copie)`.slice(0, 120))} fait="Votre brouillon a été créé."
          onFait={(r) => { charger(); if (r.data) setOuverte(r.data); }} onClose={fermer} />
      )}
      {fenetre?.type === 'supprimer' && (
        // titre-libre : formulation validée par Jérémy, 24.12.2026.
        <GesteConfirme titre="Voulez-vous supprimer le brouillon ?" texte="Les versions en ligne et archivées ne changent pas." libelle="Supprimer" danger
          geste={() => service.supprimerVersion(fenetre.version.id)} fait="Votre brouillon a été supprimé." onFait={charger} onClose={fermer} />
      )}
      {fenetre?.type === 'restaurer' && (
        <FenetreDate id="carte-digitale-restaurer" titre="Restaurer cette version" sousTitre="Vous publierez une copie. La version archivée restera intacte."
          action={(le) => service.restaurer(fenetre.version.id, le)}
          messageFait={(mode) => (mode === 'maintenant' ? 'La version restaurée est en ligne.' : 'La restauration a été programmée.')}
          onFait={charger} onClose={fermer} />
      )}
    </div>
  );
}
function Versions({ versions, noms, peutGerer, onOuvrir, onGeste }) {
  const liste = trierVersions(versions);
  if (!liste.length) {
    return <p className="phrase">{peutGerer ? 'Vous n’avez pas encore de version. Pour créer la première, choisissez « Nouvelle version ».' : 'Vous n’avez aucune version pour le moment.'}</p>;
  }
  return (
    <GroupeListe style={{ paddingTop: 14 }}>
      {liste.map((v) => {
        const g = gestesDuStatut(v.statut);
        const auteur = noms?.get(v.modifie_par || v.cree_par);
        return (
          <Rangee
            key={v.id}
            brut
            titre={v.titre}
            detail={<>{quandVersion(v)}{auteur && <>, <span>par</span> <span data-no-translate="">{auteur}</span></>}</>}
            droite={<PastilleStatut statut={v.statut} />}
            onClick={() => onOuvrir(v.id)}
            geste={peutGerer && (
              <BoutonActions id={`cd-version-${v.id}`} label={<MoreHorizontal size={20} strokeWidth={1.75} aria-hidden="true" />} ariaLabel="Gérer la version" className="picto" titre={<span data-no-translate="">{v.titre}</span>} sections={[{ items: [
                { titre: g.modifier ? 'Modifier' : 'Ouvrir', onClick: () => onOuvrir(v.id) },
                { titre: 'Dupliquer', detail: 'Nouveau brouillon, mêmes articles', onClick: () => onGeste({ type: 'dupliquer', version: v }) },
                g.restaurer && { titre: 'Restaurer', detail: 'Remettre cette carte en ligne', onClick: () => onGeste({ type: 'restaurer', version: v }) },
                g.supprimer && { titre: 'Supprimer le brouillon', danger: true, onClick: () => onGeste({ type: 'supprimer', version: v }) },
              ] }]} />
            )}
          />
        );
      })}
    </GroupeListe>
  );
}

function Aujourdhui({ enLigne, etats, boutons, caisseLue, suggestions, jour, peutGerer, onEtat, onSuggestion, onVersions, onRecharger }) {
  const etatDe = React.useMemo(() => new Map((etats || []).map((e) => [e.article_id, e])), [etats]);
  const duMoment = (suggestions || []).filter((s) => s.au >= jour);
  const volets = enLigne.statut === 'pret' ? enLigne.version.contenu.volets : [];

  return (
    <>
      {(peutGerer || duMoment.length > 0) && (
        <GroupeListe
          titre="Suggestions du moment"
          outils={peutGerer && <Btn onClick={() => onSuggestion(null)} ariaLabel="Ajouter une suggestion">Ajouter</Btn>}
        >
          {!duMoment.length && <p>Aucune suggestion en cours ni à venir.</p>}
          {duMoment.map((s) => (
            <Rangee
              key={s.id}
              brut
              titre={s.titre}
              detail={<><span>{suggestionDuJour(s, jour) ? 'Affichée aujourd’hui' : 'À venir'}</span>, <Dates du={s.du} au={s.au} /></>}
              droite={s.prix_chf != null ? <span data-no-translate="">{prixTexte(Number(s.prix_chf))}</span> : null}
              onClick={peutGerer ? () => onSuggestion(s) : null}
            />
          ))}
        </GroupeListe>
      )}

      {enLigne.statut === 'chargement' && <p className="phrase">Nous chargeons la carte en ligne…</p>}
      {enLigne.statut === 'erreur' && (
        <div className="pile-tete" style={{ paddingTop: 18 }}>
          <p className="phrase" data-ton="danger" role="alert" style={{ flex: '1 1 260px' }}>{service.messageErreur(enLigne.erreur, 'La carte en ligne ne s’est pas chargée.')}</p>
          <Btn onClick={onRecharger}>Réessayer</Btn>
        </div>
      )}
      {enLigne.statut === 'aucune' && (
        <div className="pile-tete" style={{ paddingTop: 18 }}>
          <p className="phrase" style={{ flex: '1 1 260px' }}>Vous n’avez pas de carte en ligne pour le moment.</p>
          <Btn onClick={onVersions}>Voir les versions</Btn>
        </div>
      )}
      {!caisseLue && enLigne.statut === 'pret' && (
        <Encadre ton="alerte" style={{ marginTop: 18 }}>Nous n’avons pas pu récupérer la caisse. Les plats épuisés en caisse ne sont pas indiqués ici.</Encadre>
      )}

      {volets.map((volet, iv) => (
        <section key={volet.id}>
          <div className="cd-tete">
            <h2 className="cd-volet" data-no-translate="">{volet.titre}</h2>
            {/* Le geste ne se devine pas : il se dit une fois. */}
            {iv === 0 && <p className="phrase" style={{ paddingBlock: 0 }}>Touchez un plat pour le dire épuisé ou le retirer.</p>}
          </div>
          {volet.du && (
            <p className="cd-dates"><span>{voletVisible(volet, jour) ? 'Affiché' : 'Pas affiché aujourd’hui'}</span>, <Dates du={volet.du} au={volet.au} /></p>
          )}
          {volet.rubriques.map((r) => (
            <section key={r.id}>
              <h3 className="cd-rubrique" data-no-translate="">{r.titre}</h3>
              <div className="cd-plats" data-une={r.articles.length === 1 ? '' : undefined} data-deux={r.articles.length === 2 || r.articles.length === 4 ? '' : undefined}>
                {r.articles.map((a) => {
                  const etat = etatDuPlat(a, etatDe, boutons, jour);
                  return (
                    <button key={a.id} type="button" className="cd-plat" data-etat={etat?.cle} onClick={() => onEtat(a)}>
                      <span className="cd-nom" data-no-translate="">{a.nom}</span>
                      {a.prix.length > 0 && <span className="cd-prix" data-no-translate="">{a.prix.map((p) => `${p.libelle ? `${p.libelle} ` : ''}${prixTexte(p.chf)}`).join(', ')}</span>}
                      {a.regimes.length > 0 && <span className="cd-detail">{a.regimes.map((x) => LIBELLES_REGIMES[x]).join(', ')}</span>}
                      {etat && <Etat ton={etat.ton}>{etat.texte}</Etat>}
                    </button>
                  );
                })}
              </div>
            </section>
          ))}
        </section>
      ))}
    </>
  );
}
