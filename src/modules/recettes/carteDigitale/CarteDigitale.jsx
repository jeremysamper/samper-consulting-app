import React from 'react';
import { Btn, Panneau, Encadre, SegmentedTabs, ligneStyle } from '../../../components/ui/index.jsx';
import { BoutonActions, st as fst } from '../../../components/ui/Fenetres.jsx';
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
  const actions = (
    <>
      {peutGerer && <Btn variant="primary" onClick={() => setFenetre({ type: 'creer' })}>Nouvelle version</Btn>}
      {enLigne.statut === 'pret' && <Btn onClick={() => setFenetre({ type: 'apercu' })}>Aperçu</Btn>}
    </>
  );

  return (
    <div style={sc.page}>
      <EcranTache titre="Carte digitale" etat={<span>La carte que les clients lisent par QR code.</span>} onRetour={onRetour} actions={actions} />
      <SegmentedTabs tabs={ONGLETS} active={onglet} onChange={setOnglet} />

      {donnees.statut === 'chargement' && <Panneau><div style={sc.attente}>Chargement de la carte digitale…</div></Panneau>}
      {donnees.statut === 'erreur' && (
        <Panneau>
          <div style={sc.attente}>
            {service.messageErreur(donnees.erreur, 'La carte digitale ne s\'est pas chargée.')}
            <Btn onClick={charger}>Réessayer</Btn>
          </div>
        </Panneau>
      )}

      {donnees.statut === 'pret' && onglet === 'aujourdhui' && (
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

      {donnees.statut === 'pret' && onglet === 'versions' && (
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
        const caisse = epuiseParCaisse(a.plat_id, donnees.boutons, jour) ? 'La caisse marque ce plat épuisé : il s\'affiche « Épuisé » quel que soit votre choix ici.' : null;
        return <FenetreEtat etabId={etabId} article={a} etat={etat} caisse={caisse} jour={jour} onFait={charger} onClose={fermer} />;
      })()}
      {fenetre?.type === 'suggestion' && (
        <FenetreSuggestion etabId={etabId} suggestion={fenetre.suggestion} onFait={charger} onClose={fermer} />
      )}
      {fenetre?.type === 'dupliquer' && (
        <GesteConfirme titre="Dupliquer la version ?" texte="Un brouillon neuf reprend les volets et les articles, avec leurs épuisés et leurs masques." libelle="Dupliquer"
          geste={() => service.dupliquer(fenetre.version.id, `${fenetre.version.titre} (copie)`.slice(0, 120))} fait="Brouillon créé."
          onFait={(r) => { charger(); if (r.data) setOuverte(r.data); }} onClose={fermer} />
      )}
      {fenetre?.type === 'supprimer' && (
        <GesteConfirme titre="Supprimer le brouillon ?" texte="Le brouillon disparaît. Les versions en ligne et archivées ne bougent pas." libelle="Supprimer" danger
          geste={() => service.supprimerVersion(fenetre.version.id)} fait="Brouillon supprimé." onFait={charger} onClose={fermer} />
      )}
      {fenetre?.type === 'restaurer' && (
        <FenetreDate id="carte-digitale-restaurer" titre="Restaurer cette version" sousTitre="Une copie se publie ; l'archive reste telle quelle."
          action={(le) => service.restaurer(fenetre.version.id, le)}
          messageFait={(mode) => (mode === 'maintenant' ? 'La version restaurée est en ligne.' : 'Restauration programmée.')}
          onFait={charger} onClose={fermer} />
      )}
    </div>
  );
}

function Versions({ versions, noms, peutGerer, onOuvrir, onGeste }) {
  const liste = trierVersions(versions);
  if (!liste.length) {
    return (
      <Panneau>
        <div style={sc.attente}>{peutGerer ? 'Aucune version pour le moment. Créez la première avec « Nouvelle version ».' : 'Aucune version pour le moment.'}</div>
      </Panneau>
    );
  }
  return (
    <Panneau>
      <div style={sc.liste}>
        {liste.map((v, i) => {
          const g = gestesDuStatut(v.statut);
          const auteur = noms?.get(v.modifie_par || v.cree_par);
          return (
            <div key={v.id} style={{ ...ligneStyle({ derniere: i === liste.length - 1 }), gap: 12 }}>
              <button type="button" style={sc.ligneBouton} onClick={() => onOuvrir(v.id)}>
                <span style={sc.titreLigne} data-no-translate="">{v.titre}</span>
                <span style={sc.detail}>
                  <PastilleStatut statut={v.statut} />
                  <span>{quandVersion(v)}{auteur && <>, par <span data-no-translate="">{auteur}</span></>}</span>
                </span>
              </button>
              {peutGerer && (
                <BoutonActions id={`cd-version-${v.id}`} label="Gérer" style={sc.gerer} titre="Gérer la version" sections={[{ items: [
                  { titre: g.modifier ? 'Modifier' : 'Ouvrir', onClick: () => onOuvrir(v.id) },
                  { titre: 'Dupliquer', detail: 'Un brouillon neuf, mêmes articles', onClick: () => onGeste({ type: 'dupliquer', version: v }) },
                  g.restaurer && { titre: 'Restaurer', detail: 'Remettre cette carte en ligne', onClick: () => onGeste({ type: 'restaurer', version: v }) },
                  g.supprimer && { titre: 'Supprimer le brouillon', danger: true, onClick: () => onGeste({ type: 'supprimer', version: v }) },
                ] }]} />
              )}
            </div>
          );
        })}
      </div>
    </Panneau>
  );
}

function Aujourdhui({ enLigne, etats, boutons, caisseLue, suggestions, jour, peutGerer, onEtat, onSuggestion, onVersions, onRecharger }) {
  const etatDe = React.useMemo(() => new Map((etats || []).map((e) => [e.article_id, e])), [etats]);
  const duMoment = (suggestions || []).filter((s) => s.au >= jour);

  return (
    <>
      <Panneau>
        <div style={sc.section}>
          <div style={sc.teteSection}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={sc.titreSection}>Suggestions du moment</div>
              <div style={sc.note}>Elles s'affichent en tête de la carte, aux dates choisies.</div>
            </div>
            {peutGerer && <button type="button" style={sc.gerer} onClick={() => onSuggestion(null)}>Ajouter</button>}
          </div>
          {!duMoment.length && <div style={sc.note}>Aucune suggestion en cours ni à venir.</div>}
          {duMoment.map((s, i) => {
            const active = suggestionDuJour(s, jour);
            return (
              <div key={s.id} style={ligneStyle({ derniere: i === duMoment.length - 1 })}>
                <button type="button" style={sc.ligneBouton} disabled={!peutGerer} onClick={() => onSuggestion(s)}>
                  <span style={sc.titreLigne}>
                    <span data-no-translate="">{s.titre}</span>
                    {s.prix_chf != null && <span style={sc.prix} data-no-translate="">{prixTexte(Number(s.prix_chf))}</span>}
                  </span>
                  <span style={sc.note}>
                    {active ? 'Affichée aujourd\'hui' : 'À venir'}, du <span data-no-translate="">{dateCourte(s.du)}</span> au <span data-no-translate="">{dateCourte(s.au)}</span>
                  </span>
                </button>
              </div>
            );
          })}
        </div>
      </Panneau>

      {enLigne.statut === 'chargement' && <Panneau><div style={sc.attente}>Chargement de la carte en ligne…</div></Panneau>}
      {enLigne.statut === 'erreur' && (
        <Panneau><div style={sc.attente}>{service.messageErreur(enLigne.erreur, 'La carte en ligne ne s\'est pas chargée.')} <Btn onClick={onRecharger}>Réessayer</Btn></div></Panneau>
      )}
      {enLigne.statut === 'aucune' && (
        <Panneau>
          <div style={sc.attente}>
            Aucune carte n'est en ligne pour le moment.
            <Btn onClick={onVersions}>Voir les versions</Btn>
          </div>
        </Panneau>
      )}
      {!caisseLue && enLigne.statut === 'pret' && (
        <Encadre ton="alerte">L'état de la caisse ne s'est pas chargé : les plats épuisés en caisse ne sont pas marqués ici.</Encadre>
      )}
      {enLigne.statut === 'pret' && (
        <>
          <div style={sc.note}>
            En ligne : <span data-no-translate="">{enLigne.version.titre}</span>. Touchez un article pour le marquer épuisé ou le retirer de la carte.
          </div>
          {enLigne.version.contenu.volets.map((volet) => {
            const visible = voletVisible(volet, jour);
            return (
              <Panneau key={volet.id}>
                <div style={sc.section}>
                  <div style={sc.titreSection}>
                    <span data-no-translate="">{volet.titre}</span>
                  </div>
                  {volet.du && (
                    <div style={sc.note}>
                      {visible ? 'Affiché' : 'Pas affiché aujourd\'hui'}, du <span data-no-translate="">{dateCourte(volet.du)}</span> au <span data-no-translate="">{dateCourte(volet.au)}</span>
                    </div>
                  )}
                  {volet.rubriques.map((r) => (
                    <div key={r.id} style={sc.rubrique}>
                      <div style={sc.titreRubrique} data-no-translate="">{r.titre}</div>
                      {r.articles.map((a, ia) => {
                        const e = etatDe.get(a.id);
                        const masque = e?.masque === true;
                        const main = Boolean(e?.epuise_le) && String(e.epuise_le).slice(0, 10) === jour;
                        const caisse = epuiseParCaisse(a.plat_id, boutons, jour);
                        return (
                          <div key={a.id} style={ligneStyle({ derniere: ia === r.articles.length - 1 })}>
                            <button type="button" style={sc.ligneBouton} onClick={() => onEtat(a)}>
                              <span style={sc.titreLigne}>
                                <span data-no-translate="" style={masque ? sc.retire : null}>{a.nom}</span>
                                <span style={sc.prix} data-no-translate="">{a.prix.map((p) => `${p.libelle ? `${p.libelle} ` : ''}${prixTexte(p.chf)}`).join(', ')}</span>
                              </span>
                              {(masque || main || caisse || a.regimes.length > 0) && (
                                <span style={sc.marques}>
                                  {masque && <span style={sc.marqueDanger}>Retiré de la carte</span>}
                                  {!masque && main && <span style={sc.marqueAlerte}>Épuisé aujourd'hui</span>}
                                  {!masque && caisse && <span style={sc.marqueAlerte}>Épuisé en caisse</span>}
                                  {a.regimes.map((x) => <span key={x} style={sc.marque}>{LIBELLES_REGIMES[x]}</span>)}
                                </span>
                              )}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  ))}
                </div>
              </Panneau>
            );
          })}
        </>
      )}
    </>
  );
}


const sc = {
  page: { display: 'flex', flexDirection: 'column', gap: 16, minWidth: 0 },
  attente: { padding: 16, color: 'var(--text2)', fontSize: 'var(--t2)', display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' },
  liste: { display: 'flex', flexDirection: 'column', minWidth: 0 },
  section: { display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 },
  teteSection: { display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 },
  titreSection: { fontSize: 'var(--t3)', fontWeight: 'var(--g3)', color: 'var(--text)', overflowWrap: 'anywhere' },
  rubrique: { display: 'flex', flexDirection: 'column', minWidth: 0, marginTop: 8 },
  titreRubrique: { fontSize: 'var(--t2)', fontWeight: 'var(--g3)', color: 'var(--text2)', overflowWrap: 'anywhere' },
  gerer: { ...fst.secondaire, padding: '8px 14px', flexShrink: 0 },
  ligneBouton: { flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', alignItems: 'stretch', gap: 4, padding: '8px 0', background: 'transparent', border: 'none', textAlign: 'left', cursor: 'pointer', fontFamily: 'var(--font)', color: 'var(--text)', minHeight: 48 },
  titreLigne: { display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 'var(--t2)', minWidth: 0, overflowWrap: 'anywhere' },
  prix: { fontFamily: 'var(--font-num)', color: 'var(--text2)', flexShrink: 0, textAlign: 'right' },
  detail: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6, fontSize: 'var(--t1)', color: 'var(--text2)' },
  note: { fontSize: 'var(--t1)', color: 'var(--text2)' },
  marques: { display: 'flex', flexWrap: 'wrap', gap: 6 },
  marque: { fontSize: 'var(--t1)', color: 'var(--text2)', background: 'var(--piste)', borderRadius: 'var(--r-full)', padding: '1px 8px' },
  marqueAlerte: { fontSize: 'var(--t1)', color: 'var(--warning-text)', background: 'var(--warning-bg-soft)', borderRadius: 'var(--r-full)', padding: '1px 8px' },
  marqueDanger: { fontSize: 'var(--t1)', color: 'var(--danger-text)', background: 'var(--danger-bg-soft)', borderRadius: 'var(--r-full)', padding: '1px 8px' },
  retire: { textDecoration: 'line-through', color: 'var(--text3)' },
};
