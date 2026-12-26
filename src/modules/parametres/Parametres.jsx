import React from 'react';
import { ArrowLeft, HardDrive, PencilLine, Plus } from 'lucide-react';
import { getDemoData } from '../../data/demoData.js';
import { confirmLegacy, notifyLegacy } from '../../legacy/legacyApi.js';
import { dbService } from '../../services/dbService.js';
import { navItems as NAV_ITEMS } from '../../modules/moduleConfig.js';
import { useBackLayer } from '../../hooks/useBackLayer.js';
import { useModuleLabels } from '../../hooks/useModuleLabels.js';
import { st } from '../../components/ui/Fenetres.jsx';
import ChampRecherche from '../../components/ui/ChampRecherche.jsx';
import { Btn, Compte, Etat, GroupeListe, Precisions, Rangee } from '../../components/ui/index.jsx';
import { messageErreur } from '../../utils/messageErreur.js';
import { enregistrerFicheEtablissement } from '../../services/ficheEtablissement.js';
import { makeSearchMatcher } from '../../utils/searchText.js';
import EcranTache from '../../components/parcours/EcranTache.jsx';
import { useEcranModule, ECRAN_ACCUEIL } from '../../components/parcours/useEcranModule.js';
import { usePageActive } from '../../components/parcours/pageActive.js';
import CompteEtablissement from '../comptes/CompteEtablissement.jsx';
import Interrupteur from '../roles/Interrupteur.jsx';
import FenetreEtablissement, { normaliserModules } from './FenetreEtablissement.jsx';
import InformationsEtablissement from './InformationsEtablissement.jsx';
import { ficheDe } from './ficheEtablissement.js';
import { GROUPES_MODULES, modulesAllumes, nombreModules, nombrePersonnes, trierEtablissements } from './rangementEtablissements.js';
import '../roles/roles.css';
import './parametres.css';

// ─────────────────────────────────────────────────────
// ÉTABLISSEMENT (Réglages > Comptes) : le compte de chaque établissement.
//
// Une case par établissement, avec son interrupteur, comme une personne dans
// Utilisateurs (demande de Jérémy, 26.12.2026). Une case touchée ouvre la fiche,
// seule à l'écran : ses informations, son identifiant de connexion, les comptes
// affichés, les appareils connectés et ses modules, rangés par pôle. Mêmes
// classes que Utilisateurs (roles.css).
//
// Désactiver un établissement (colonne `actif`) : la base ferme ses cartes en
// ligne, ses QR codes et la connexion d'un nouvel appareil ; l'application ne
// l'ouvre plus à son équipe (utils/etablissementsOuverts.js). Il n'y a pas de
// suppression : la base la refuse, les tickets de caisse se gardent.
//
// Consultant : tous les établissements, tout se modifie. Patron : les siens ; il
// tient la fiche à jour (coordonnées, identité légale, semaine de travail),
// l'identifiant et les appareils. Le nom, le type, les modules et l'interrupteur
// restent au consultant (gardes de la base, migration 20261226b).
// Les noms des modules et la copie de l'appareil, communs à tous, ont leur écran.
// ─────────────────────────────────────────────────────

// Ce qu'un interrupteur envoie : la clé, le nom que la base exige à l'insertion,
// et ce qui change. Le reste de la ligne ne part pas : un patron a pu corriger
// l'adresse depuis l'ouverture de cet écran.
const COLONNES = { actif: 'actif', modulesActifs: 'modules_actifs' };
const payloadChangement = (etab, valeurs) => ({
  id: etab.id,
  nom: etab.nom,
  ...Object.fromEntries(Object.entries(valeurs).map(([cle, v]) => [COLONNES[cle], v ?? null])),
});

// hasModulesColumn : la ligne porte la colonne modules_actifs (migration
// 20260927 appliquée). Sans elle, Paramètres n'envoie pas la colonne : un
// upsert avec une colonne inconnue ferait échouer toute la sauvegarde.
const mapEtabFromRow = (r) => ({
  id: r.id,
  nom: r.nom,
  type: r.type,
  adresse: r.adresse,
  tel: r.tel,
  email: r.email,
  couleur: r.couleur,
  actif: r.actif,
  ccntHeuresSemaine: r.ccnt_heures_semaine,
  logo_url: r.logo_url, // lu par les PDF de facture dans DEMO_DATA.etablissements
  modulesActifs: Array.isArray(r.modules_actifs) ? r.modules_actifs : null,
  hasModulesColumn: Object.prototype.hasOwnProperty.call(r, 'modules_actifs'),
});

const Parametres = ({ user, ouvrirId = null }) => {
  const legacySB = dbService.getBridge();
  const demoData = getDemoData();
  const [etablissements, setEtablissements] = React.useState(demoData.etablissements || []);
  const [creation, setCreation] = React.useState(false);

  const canEdit = user.role === 'consultant';
  const [choisiId, setChoisiId] = React.useState(ouvrirId);
  const [recherche, setRecherche] = React.useState('');
  // Un nom de module vaut pour toutes les maisons de l'app : le consultant
  // seul le change (même garde que la policy module_labels_write).
  const canEditLabels = user?.role === 'consultant';
  const { getLabelForModule, updateLabel, resetLabel, labels: customLabels } = useModuleLabels();
  const [editingLabelKey, setEditingLabelKey] = React.useState(null);
  const [editingLabelValue, setEditingLabelValue] = React.useState('');
  const [labelSaving, setLabelSaving] = React.useState(false);

  // L'accueil (les cases, ou une fiche), ou un écran commun à tous.
  const { ecran, setEcran, retourAccueil } = useEcranModule('parametres', {
    surRetour: () => setEditingLabelKey(null),
  });
  // Échap sous une fenêtre de la caisse (voile fixe dans la page, sans
  // rôle de fenêtre) : la fenêtre reste, l'écran aussi.
  const rootRef = React.useRef(null);
  const pageActive = usePageActive();
  React.useEffect(() => {
    if (!pageActive || ecran === ECRAN_ACCUEIL) return undefined;
    const garde = (e) => {
      if (e.key === 'Escape' && rootRef.current?.querySelector('[style*="position: fixed"]')) e.preventDefault();
    };
    document.addEventListener('keydown', garde, true);
    return () => document.removeEventListener('keydown', garde, true);
  }, [ecran, pageActive]);

  const startEditLabel = (item) => {
    setEditingLabelKey(item.id);
    setEditingLabelValue(getLabelForModule(item.id, item.label));
  };

  const saveLabelEdit = async () => {
    if (!editingLabelKey) return;
    setLabelSaving(true);
    const { error } = await updateLabel(editingLabelKey, editingLabelValue);
    setLabelSaving(false);
    if (error) { notifyLegacy(error, 'error'); return; }
    notifyLegacy('Label mis à jour.', 'success');
    setEditingLabelKey(null);
  };

  const resetLabelItem = async (key) => {
    const { error } = await resetLabel(key);
    if (error) { notifyLegacy(error, 'error'); return; }
    notifyLegacy('Label réinitialisé.', 'success');
    if (editingLabelKey === key) setEditingLabelKey(null);
  };

  // Charger depuis Supabase + realtime
  React.useEffect(() => {
    if (!legacySB) return;
    let mounted = true;
    let unsub = null;

    const reload = async () => {
      try {
        const rows = await legacySB.db.listEtablissements();
        if (!mounted) return;
        const mapped = (rows || []).map(mapEtabFromRow);
        setEtablissements(mapped);
        demoData.etablissements = mapped;
      } catch (err) { console.error('[Parametres load]', err); }
    };

    reload();
    unsub = legacySB.realtime.subscribeReload('etablissements', reload);
    return () => { mounted = false; unsub && unsub(); };
  }, []);

  // Colonne modules_actifs présente en base (lue sur n'importe quelle ligne).
  const modulesReady = etablissements.some((e) => e.hasModulesColumn);

  // La ligne que la base vient de rendre remplace celle de l'écran.
  const poserLigne = (ligne) => {
    if (!ligne?.id) return;
    setEtablissements((prev) => {
      const neuve = mapEtabFromRow(ligne);
      const lignes = prev.some((e) => e.id === neuve.id) ? prev.map((e) => (e.id === neuve.id ? neuve : e)) : [...prev, neuve];
      demoData.etablissements = lignes;
      return lignes;
    });
  };

  // Un établissement neuf : sa ligne d'abord, puis sa fiche.
  const creer = async (form) => {
    if (!canEdit || !legacySB) return;
    const id = 'etab-' + Date.now();
    const ligne = { id, nom: form.nom.trim(), type: form.type, couleur: form.couleur, actif: true };
    if (modulesReady) ligne.modules_actifs = form.modulesActifs ?? null;
    let creee;
    try {
      creee = await legacySB.db.upsertEtablissement(ligne);
      if (!creee?.id) throw new Error('Nous n’avons pas pu créer l’établissement. Réessayez dans un instant.');
    } catch (err) {
      console.error('[Parametres creer]', err);
      notifyLegacy(messageErreur(err, 'paramètres', 'Nous n’avons pas pu créer l’établissement. Réessayez dans un instant.'), 'error');
      return;
    }
    const { ligne: complete, error } = await enregistrerFicheEtablissement(id, ficheDe(form, null, { consultant: true }));
    poserLigne(complete || creee);
    setChoisiId(id);
    setCreation(false);
    if (error) notifyLegacy('L’établissement a été créé. Nous n’avons pas pu enregistrer ses informations. Cliquez sur « Modifier les informations » pour les ajouter.', 'warning');
    else notifyLegacy('L’établissement a été créé.', 'success');
  };

  const handleReset = () => {
    if (typeof scResetAllData === 'function') scResetAllData();
  };

  // ── Les interrupteurs : l'établissement et ses modules ──
  // Chaque interrupteur écrit tout de suite, et lui seul (payloadChangement).
  // Les écritures partent l'une après l'autre, chacune avec l'état voulu le plus
  // récent ; tant qu'une écriture attend, l'écran montre l'état voulu, puis la
  // ligne enregistrée. Échec : l'état d'avant revient de
  // lui-même (la liste n'est changée qu'au succès), sans relecture.
  const etablissementsRef = React.useRef(etablissements);
  etablissementsRef.current = etablissements;
  const enCoursRef = React.useRef({});
  const fileRef = React.useRef(Promise.resolve());
  const [, rafraichir] = React.useReducer((n) => n + 1, 0);
  const voulu = (etab) => ({ ...etab, ...enCoursRef.current[etab.id]?.valeurs });

  // Rend la promesse de l'écriture : vrai une fois la ligne enregistrée.
  function ecrire(etab, changement, echec) {
    const avant = enCoursRef.current[etab.id];
    enCoursRef.current[etab.id] = { valeurs: { ...avant?.valeurs, ...changement }, n: (avant?.n || 0) + 1 };
    rafraichir();
    const suite = fileRef.current.then(async () => {
      const courant = etablissementsRef.current.find((e) => e.id === etab.id) || etab;
      try {
        const saved = await legacySB.db.upsertEtablissement(payloadChangement(courant, { ...changement, ...enCoursRef.current[etab.id]?.valeurs }));
        if (!saved || !saved.id) throw new Error("L’établissement n’a pas été enregistré.");
        poserLigne(saved);
        return true;
      } catch (err) {
        notifyLegacy(`${echec} ${messageErreur(err, 'paramètres')}`, 'error');
        return false;
      } finally {
        const attente = enCoursRef.current[etab.id];
        if (attente) { attente.n -= 1; if (!attente.n) delete enCoursRef.current[etab.id]; }
        rafraichir();
      }
    });
    fileRef.current = suite;
    return suite;
  }

  function basculerModule(etab, key) {
    if (!canEdit || !legacySB) return;
    const allumes = modulesAllumes(voulu(etab).modulesActifs);
    ecrire(
      etab,
      { modulesActifs: normaliserModules(allumes.includes(key) ? allumes.filter((k) => k !== key) : [...allumes, key]) },
      'Nous n’avons pas pu enregistrer les modules.',
    );
  }

  // Activer se fait d'un geste. Désactiver demande confirmation : l'équipe perd
  // l'établissement, parfois en plein service.
  async function basculerEtablissement(etab) {
    if (!canEdit || !legacySB) return;
    const actif = voulu(etab).actif === false;
    if (!actif && !confirmLegacy(
      `Voulez-vous désactiver « ${etab.nom} » ? L’équipe ne pourra plus l’ouvrir. Ses cartes en ligne et ses QR codes seront fermés. Ses données restent enregistrées.`
    )) return;
    if (await ecrire(etab, { actif }, 'Nous n’avons pas pu modifier l’établissement.')) {
      notifyLegacy(actif ? 'L’établissement est activé.' : 'L’établissement est désactivé.', 'success');
    }
  }

  const nbNomsPerso = NAV_ITEMS.filter((item) => customLabels[item.id]).length;

  // ── Les cases et la fiche ──
  const miens = trierEtablissements((canEdit ? etablissements : etablissements.filter((e) => (user.etablissementIds || []).includes(e.id))).map(voulu));
  const correspond = makeSearchMatcher(recherche);
  const cases = miens.filter((e) => correspond(`${e.nom || ''} ${e.type || ''} ${e.adresse || ''}`));
  // Un patron d'un seul établissement : sa fiche, sans case à toucher.
  const seul = !canEdit && miens.length === 1;
  const affiche = miens.find((e) => e.id === choisiId) || (seul ? miens[0] : null);
  const enFiche = !seul && Boolean(affiche);

  const placeListe = React.useRef(0);
  const ouvrirFiche = (e) => {
    placeListe.current = rootRef.current?.closest('main')?.scrollTop || 0;
    setChoisiId(e.id);
  };
  const revenirListe = () => setChoisiId(null);
  useBackLayer(pageActive && ecran === ECRAN_ACCUEIL && enFiche, revenirListe, 'parametres-fiche');
  // La fiche s'ouvre en haut ; au retour, les cases se retrouvent là où elles
  // étaient, et le clavier sur la case quittée (même règle que Utilisateurs).
  const ficheId = enFiche ? affiche.id : null;
  const ficheAvant = React.useRef(null);
  React.useLayoutEffect(() => {
    if (ficheAvant.current === ficheId) return;
    const page = rootRef.current;
    const defile = page?.closest('main');
    page?.querySelector(ficheId ? '.roles-tete-nom' : `[data-etablissement="${ficheAvant.current}"]`)?.focus({ preventScroll: true });
    if (defile) defile.scrollTop = ficheId ? 0 : placeListe.current;
    ficheAvant.current = ficheId;
  }, [ficheId]);

  const interrupteurEtablissement = (e) => (
    <Interrupteur checked={e.actif !== false} label="Établissement actif" onChange={() => basculerEtablissement(e)} />
  );
  const equipeDe = (e) => {
    const n = nombrePersonnes(e.id, demoData.utilisateurs);
    return n ? <><span data-no-translate>{n}</span> <span>{n > 1 ? 'personnes' : 'personne'}</span></> : <span>Aucune personne</span>;
  };

  const caseDe = (e) => {
    const n = nombreModules(e.modulesActifs);
    return (
      <div key={e.id} className="roles-tuile" role="group" aria-labelledby={`etab-nom-${e.id}`} data-inactif={e.actif === false ? '' : undefined}>
        <button type="button" className="roles-tuile-ouvrir" data-etablissement={e.id} onClick={() => ouvrirFiche(e)}>
          <span className="roles-tuile-nom" id={`etab-nom-${e.id}`} data-no-translate>{e.nom}</span>
          <span>{e.type}</span>
          <span className="roles-tuile-detail">{equipeDe(e)}</span>
          <span className="roles-tuile-detail">
            {e.actif === false ? <Etat>Établissement inactif</Etat>
              : <><span data-no-translate>{n}</span> <span>{n > 1 ? 'modules ouverts' : 'module ouvert'}</span></>}
          </span>
        </button>
        {canEdit && interrupteurEtablissement(e)}
      </div>
    );
  };

  const nomModule = (g, m) => (g.id === 'fonctions' ? m.label : getLabelForModule(m.id, m.label));
  const ficheModules = (etab) => {
    const allumes = modulesAllumes(etab.modulesActifs);
    const ouverts = (g) => g.modules.filter((m) => allumes.includes(m.permKey));
    if (!canEdit) {
      return (
        <section className="groupe" aria-label="Modules">
          <div className="groupe-tete"><h2 className="groupe-titre">Modules</h2></div>
          <div className="bandeau">
            <dl className="donnees">
              {GROUPES_MODULES.filter((g) => ouverts(g).length).map((g) => (
                <React.Fragment key={g.id}>
                  <dt>{g.label}</dt>
                  <dd>{ouverts(g).map((m, i) => <React.Fragment key={m.id}>{i > 0 && ', '}<span>{nomModule(g, m)}</span></React.Fragment>)}</dd>
                </React.Fragment>
              ))}
            </dl>
            <p className="phrase" style={{ paddingBottom: 0 }}>Votre consultant active ou désactive les modules.</p>
          </div>
        </section>
      );
    }
    if (!modulesReady) {
      return <p className="phrase">Pour choisir les modules par établissement, demandez la mise à jour 20260927_etablissements_modules_actifs.</p>;
    }
    return (
      <>
        <div className="roles-depart">
          <p className="phrase">Allumez un module pour le mettre dans le menu de l’équipe. Chacun le voit ensuite selon ses droits.</p>
        </div>
        {GROUPES_MODULES.map((g) => (
          <GroupeListe key={g.id} titre={<Compte titre={g.label} n={ouverts(g).length} />}>
            {g.modules.map((m) => {
              const nom = nomModule(g, m);
              return (
                <div key={m.permKey} className="roles-module ligne-libre">
                  <span className="rangee-corps">
                    <span className="rangee-titre">{nom}</span>
                    {g.id === 'fonctions' && m.detail && <span className="rangee-detail">{m.detail}</span>}
                  </span>
                  <Interrupteur checked={allumes.includes(m.permKey)} label={nom} onChange={() => basculerModule(etab, m.permKey)} />
                </div>
              );
            })}
          </GroupeListe>
        ))}
        <Precisions titre="Modules et désactivation">
          <p>Un module éteint quitte le menu de toute l’équipe. Ses données restent enregistrées.</p>
          <p>Un établissement inactif ne s’ouvre plus pour son équipe. Vous le voyez toujours, et vous pouvez le réactiver.</p>
          <p>Ses cartes en ligne, ses QR codes et la connexion de nouveaux appareils sont fermés.</p>
          <p>La réservation en ligne et la borne de pointage restent ouvertes. Vous pouvez les arrêter dans leurs réglages.</p>
        </Precisions>
      </>
    );
  };

  const fiche = affiche && (
    <div className="roles-seule" key={affiche.id}>
      <div className="roles-tete">
        <h2 className="roles-tete-nom" tabIndex={-1} data-no-translate>{affiche.nom}</h2>
        {canEdit ? (
          <div className="roles-actif" role="group" aria-label="Établissement">
            <span>{affiche.actif === false ? 'Établissement inactif' : 'Établissement actif'}</span>
            {interrupteurEtablissement(affiche)}
          </div>
        ) : affiche.actif === false && <Etat>Établissement inactif</Etat>}
      </div>
      <InformationsEtablissement
        etab={affiche} equipe={equipeDe(affiche)} consultant={canEdit} modulesReady={modulesReady}
        getLabel={getLabelForModule} onEnregistre={poserLigne}
      />
      <CompteEtablissement user={user} etab={affiche} />
      {ficheModules(affiche)}
    </div>
  );

  return (
    <div className="roles-page pm-page" ref={rootRef}>
      <div className="pile">
      {ecran === ECRAN_ACCUEIL && (
        <>
          {enFiche && (
            <Btn style={{ alignSelf: 'flex-start', marginLeft: -8 }} onClick={revenirListe}>
              <ArrowLeft size={18} strokeWidth={1.75} aria-hidden="true" /><span>Tous les établissements</span>
            </Btn>
          )}
          {fiche || (
            <>
              {canEdit && (
                <div className="pile-tete no-print tete-courte">
                  <ChampRecherche value={recherche} onChange={setRecherche} placeholder="Chercher un établissement" />
                  <Btn variant="primary" onClick={() => setCreation(true)}><Plus size={18} strokeWidth={1.75} aria-hidden="true" /><span>Ajouter un établissement</span></Btn>
                </div>
              )}
              {cases.length === 0 && <p className="phrase">{recherche ? 'Nous n’avons trouvé aucun établissement.' : 'Vous n’avez aucun établissement pour le moment.'}</p>}
              {cases.length > 0 && (
                <section className="roles-groupe" aria-label="Établissements">
                  <h2 className="groupe-titre"><Compte titre="Établissements" n={cases.length} /></h2>
                  <div className="roles-tuiles">{cases.map(caseDe)}</div>
                </section>
              )}
              {canEditLabels && !recherche && (
                <GroupeListe titre="Pour tous les établissements">
                  <Rangee
                    titre="Noms des modules"
                    detail={nbNomsPerso > 0 ? <><span data-no-translate>{nbNomsPerso}</span> <span>{nbNomsPerso > 1 ? 'personnalisés' : 'personnalisé'}</span></> : null}
                    avant={<PencilLine className="pm-signe" size={20} strokeWidth={1.6} aria-hidden="true" />}
                    onClick={() => setEcran('noms')}
                  />
                  <Rangee
                    titre="Copie de cet appareil"
                    avant={<HardDrive className="pm-signe" size={20} strokeWidth={1.6} aria-hidden="true" />}
                    onClick={() => setEcran('donnees')}
                  />
                </GroupeListe>
              )}
            </>
          )}
        </>
      )}

      {/* Personnalisation des modules */}
      {ecran === 'noms' && canEditLabels && (
        <EcranTache titre="Noms des modules" onRetour={retourAccueil}>
          <p className="phrase">Toute l’équipe verra le nouveau nom dans le menu de chaque établissement.</p>
          <GroupeListe titre={<Compte titre="Modules" n={NAV_ITEMS.length} />}>
            {NAV_ITEMS.map((item) => {
              const customLabel = customLabels[item.id];
              if (editingLabelKey === item.id) {
                return (
                  <form key={item.id} className="rangee" style={{ flexWrap: 'wrap' }} onSubmit={(e) => { e.preventDefault(); saveLabelEdit(); }}>
                    <input
                      type="text"
                      value={editingLabelValue}
                      onChange={(e) => setEditingLabelValue(e.target.value)}
                      onKeyDown={(e) => { if (e.key === 'Escape') setEditingLabelKey(null); }}
                      autoFocus
                      aria-label={`Nouveau nom de ${item.label}`}
                      style={{ ...st.champ, flex: '1 1 200px', width: 'auto', maxWidth: 320 }}
                    />
                    <span className="rangee-gestes" style={{ marginLeft: 'auto' }}>
                      <Btn onClick={() => setEditingLabelKey(null)}>Annuler</Btn>
                      <Btn type="submit" variant="success" disabled={labelSaving}>{labelSaving ? 'Enregistrement…' : 'Enregistrer'}</Btn>
                    </span>
                  </form>
                );
              }
              return (
                <Rangee
                  key={item.id}
                  titre={customLabel || item.label}
                  detail={customLabel ? <><span>À l’origine :</span> <span>{item.label}</span></> : null}
                  geste={(
                    <span className="rangee-gestes">
                      {customLabel && <Btn onClick={() => resetLabelItem(item.id)}>Rétablir</Btn>}
                      <Btn onClick={() => startEditLabel(item)}>Renommer</Btn>
                    </span>
                  )}
                />
              );
            })}
          </GroupeListe>
        </EcranTache>
      )}

      {/* Ce bouton n'a jamais effacé que les copies gardées par le navigateur : la
          base n'est pas touchée (scResetAllData, src/data/legacyData.js). */}
      {ecran === 'donnees' && (
        <EcranTache titre="Copie de cet appareil" onRetour={retourAccueil}>
          <section className="bandeau" style={{ marginTop: 18 }}>
            <p className="phrase" style={{ paddingTop: 0 }}>
              Jouanet garde une copie de quelques données sur cet appareil. Videz-la si un écran affiche d’anciennes informations. Vos données enregistrées ne changent pas.
            </p>
            <Btn style={{ marginLeft: -8 }} onClick={handleReset}>Vider la copie</Btn>
          </section>
        </EcranTache>
      )}
      </div>

      {creation && <FenetreEtablissement consultant modulesReady={modulesReady} getLabel={getLabelForModule} onEnregistrer={creer} onFermer={() => setCreation(false)} />}
    </div>
  );
};

export default Parametres;
