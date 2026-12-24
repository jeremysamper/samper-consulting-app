import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import EcranTache from '../../../components/parcours/EcranTache.jsx';
import ChoixAllergenes from '../../../components/fiches/ChoixAllergenes.jsx';
import { Btn, Etat, Rangee } from '../../../components/ui/index.jsx';
import { Fenetre } from '../../../components/ui/Fenetres.jsx';
import { notify } from '../../../components/toast/index.js';
import { useBackLayer } from '../../../hooks/useBackLayer.js';
import { momentDuMenu, relierDeroule } from '../deroule.js';
import { NUMEROS_MENU, typeMenu } from '../typesGroupe.js';
import { useLargeur } from '../useLargeur.js';
import {
  aRevoir, baseDeLecture, brouillonDe, changerDeJours, corriger, differences, ecritures, effetsDuSejour, empechements, joursDuGroupe,
  lireDansLeBrouillon, reprendreSaisie,
} from './changement.js';
import { jourChoisi, menuApresType } from './demande.js';
import { DemandeBrigade, DemandeClient, DemandeEssentiel, DemandeNote, Resume } from './DemandeChamps.jsx';
import DemandeDate, { motEtat } from './DemandeDate.jsx';
import DemandeDeroule from './DemandeDeroule.jsx';
import DemandePrix from './DemandePrix.jsx';
import { ReponsesMaison } from './DemandeQuestions.jsx';
import { FenetreEnsuite } from './DemandeSuite.jsx';
import { joursDe, optionValable, sansReserve, serviceDe } from './disponibilite.js';
import { cleNeuve } from './jours.js';
import { chargerLectureChangement } from './lecture.js';
import { ACompleter, DateLue, Liste, montrerManques, Mots, TexteLibre } from './piecesDemande.jsx';
import { choixDesMenus } from './menusProposes.js';
import { useDisponibilite } from './useDisponibilite.js';
import { useTablesDuGroupe } from './useLecturesDemande.js';
import './demande.css';

// ─────────────────────────────────────────────────────────────────────────────
// Modifier un groupe confirmé, pendant que le client rappelle : « finalement 45,
// et décalé d'une semaine ». La même saisie qu'une demande. Les jours d'un séjour
// se modifient ensemble. Avant d'enregistrer, l'écran dit ce qui serait perdu ;
// après, ce qu'il reste à faire.
// ─────────────────────────────────────────────────────────────────────────────

const EXEMPLE = "Notez le changement ou collez le message du client. Exemple : finalement 45 personnes, décalé d’une semaine";
const AUCUN = { fiches: [], ancien: null, connue: null };

// Ce qui change, l'ancienne valeur barrée.
const AUTRES = {
  type: 'type de groupe', occasion: "nom de l'événement", deroule: 'déroulé', nom: 'nom', contact: 'contact', allergies: 'allergies', modifications: 'modifications du menu', brigade: 'note pour la brigade',
};
const COMPTES = { duree: ['jour', 'jours'], nombre: ['personne', 'personnes'], enfants: ['enfant', 'enfants'], vegetariens: ['végétarien', 'végétariens'] };
function Change({ champ, avant, apres }) {
  if (champ === 'date') return <><del><DateLue date={avant} annee={false} /></del> <DateLue date={apres} annee={avant.slice(0, 4) !== apres.slice(0, 4)} /></>;
  if (champ === 'heure') return <>{avant && <><del data-no-translate="">{avant}</del> </>}{apres ? <span data-no-translate="">{apres}</span> : <span>sans heure</span>}</>;
  if (champ === 'menu') return <>{avant && <><del>{avant}</del> </>}<span>{apres || 'menu à définir'}</span></>;
  const mot = COMPTES[champ];
  if (mot) return <>{avant > 0 && <><del data-no-translate="">{avant}</del> </>}<span data-no-translate="">{apres}</span> <span>{apres > 1 ? mot[1] : mot[0]}</span></>;
  return <span>{AUTRES[champ]}</span>;
}
function Changements({ liste }) {
  if (!liste.length) return null;
  return <p className="dmg-change">{liste.map((x, i) => <Fragment key={x.champ}>{i > 0 && ', '}<Change {...x} /></Fragment>)}</p>;
}

// Ce qui serait perdu en enregistrant.
function Perte({ x }) {
  if (x.id === 'choix') return <span>Les plats choisis par le client seront effacés.</span>;
  if (x.id === 'ajuste') return <><span>Le menu du devis sera remplacé</span>{x.devis && <> : <span data-no-translate="">{x.devis}</span></>}</>;
  if (x.id === 'retires') return <><span>{x.dates.length > 1 ? 'Jours annulés' : 'Jour annulé'}</span> : {x.dates.map((date, i) => <Fragment key={date}>{i > 0 && ', '}<DateLue date={date} annee={false} /></Fragment>)}</>;
  return <><span>Plats hors saison à cette date</span> : <Liste de={x.plats} /></>;
}

function Allergies({ d, onPoser }) {
  const [ouvert, setOuvert] = useState(false);
  const ids = d.allergenesIds;
  const basculer = (id) => onPoser({ allergenesIds: ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id] });
  return (
    <section className="dmg-allergies" aria-labelledby="dmg-allergies-titre">
      <div className="dmg-tete">
        <h3 id="dmg-allergies-titre">Allergies et régimes</h3>
        {!ouvert && !ids.length && <Btn onClick={() => setOuvert(true)}>Cocher les allergènes</Btn>}
      </div>
      {(ouvert || ids.length > 0) && <ChoixAllergenes choisis={ids} onBasculer={basculer} />}
      <TexteLibre valeur={d.allergiesNote} onChange={(t) => onPoser({ allergiesNote: t })} rows={1} aria-label="Allergies et régimes, en clair" placeholder="Nombre de personnes et régimes" />
    </section>
  );
}

// `saisie` : une demande commencée pour ce groupe, ou une note.
export default function ChangerGroupe({ groupe, saisie = null, ctx, onChoix, onDevis, onAnnuler, onFermer }) {
  const {
    etabId, etablissementNom, aujourdhui, enLigne, groupes, demandes, menus, menuDe, menusPrets, voirPrix, maison, cuisine, lieux,
    creerGroupe, modifierGroupe, annulerGroupe, documentsDe, onFacture,
  } = ctx;

  // Les jours du séjour, figés à l'ouverture : une écriture coupée au milieu se
  // reprend au même point.
  const [ids] = useState(() => joursDuGroupe(groupe, groupes).map((g) => g.id));
  const [seul, setSeul] = useState(false);
  const joursVus = (unSeul) => {
    const lus = unSeul ? [groupe] : ids.map((id) => (id === groupe.id ? groupe : groupes.find((g) => g.id === id))).filter(Boolean);
    return lus;
  };
  const jours = joursVus(seul);
  const [premier] = jours;
  const duree = jours.length;

  const [d, setD] = useState(() => reprendreSaisie(premier, saisie, duree));
  const [manquants, setManquants] = useState([]);
  const [enCours, setEnCours] = useState(false);
  const [avis, setAvis] = useState(false);
  const [quitter, setQuitter] = useState(false);
  const [retour, setRetour] = useState(0);
  const [fin, setFin] = useState(null);
  const racine = useRef(null);
  const cles = useRef({});
  const [mesure, largeur] = useLargeur();

  // Les menus du type et ceux des autres ; sans aucun menu composé dans la
  // maison, leurs numéros. Celui du groupe y est toujours.
  const choix = useMemo(() => choixDesMenus(menus, d.type, d), [menus, d]);

  // ── La note ──────────────────────────────────────────────────────────────
  const lire = useRef(null);
  const termine = useRef(false);
  const relire = useCallback((p) => {
    if (!lire.current) return p;
    const composes = choixDesMenus(menus, typeMenu(premier)).siens;
    const menusDits = composes.length ? composes.map((m) => ({ numero: m.numero, prix: m.prixPax })) : NUMEROS_MENU.map((numero) => ({ numero, prix: null }));
    const lu = lire.current(p.note, { aujourdhui, base: baseDeLecture(premier, menusDits, duree) });
    return lireDansLeBrouillon(p, seul ? { ...lu, nbJours: undefined } : lu, premier, duree);
  }, [premier, duree, seul, menus, aujourdhui]);
  const changer = useCallback((f) => { setManquants([]); setD(f); }, []);
  const noter = (texte) => changer((p) => relire({ ...p, note: texte }));
  const poser = useCallback((champs) => {
    // Un autre type de groupe a d'autres menus.
    changer((p) => corriger(p, 'type' in champs && champs.type !== p.type ? { ...champs, ...menuApresType(p, champs.type, choixDesMenus(menus, champs.type).siens.length > 0) } : champs));
  }, [changer, menus]);
  // Un menu qui n'est pas dans la liste s'écrit dans le déroulé.
  const [aEcrire, setAEcrire] = useState({ id: null, fois: 0 });
  const ecrireMenu = () => {
    const { deroule, id } = momentDuMenu(d);
    // Le menu écrit remplace celui de la maison : la cuisine ne prépare pas les
    // deux.
    poser({ ...(deroule !== d.deroule ? { deroule } : {}), menuNumero: null, menuType: null });
    setAEcrire((p) => ({ id, fois: p.fois + 1 }));
  };
  const choisirJours = (unSeul) => {
    const vus = joursVus(unSeul);
    setSeul(unSeul);
    changer((p) => changerDeJours(vus[0], p, vus.length, premier));
  };

  // La lecture arrive après l'écran ; un collègue peut aussi modifier le groupe
  // pendant la saisie. Dans les deux cas, seules les cases que l'on n'a pas
  // remplies soi-même se recalculent.
  const [prete, setPrete] = useState(false);
  useEffect(() => {
    let vivant = true;
    chargerLectureChangement().then((f) => { if (vivant && f) { lire.current = f; setPrete(true); } });
    return () => { vivant = false; };
  }, []);
  const vue = useRef(premier);
  useEffect(() => {
    if (termine.current) return;
    if (vue.current.id === premier.id && vue.current.modifieAt !== premier.modifieAt) notify('Un collègue a modifié ce groupe. Vous voyez les choix à jour.', 'info');
    vue.current = premier;
    // Sans la lecture, ce que la note disait à la reprise reste à savoir pour elle.
    setD((p) => (lire.current ? relire(p) : { ...lireDansLeBrouillon(p, {}, premier, duree), repere: p.repere, dejaDits: p.dejaDits }));
  }, [premier, duree, relire, prete]);

  // ── La date ──────────────────────────────────────────────────────────────
  const siens = jours.map((g) => g.id).join(' ');
  const autres = useMemo(() => groupes.filter((g) => !siens.split(' ').includes(g.id)), [groupes, siens]);
  const sesPlaces = useMemo(() => groupes.filter((g) => siens.split(' ').includes(g.id))
    .map((g) => ({ date: g.dateEvenement, service: serviceDe(g.heure), nb: g.nbPax })), [groupes, siens]);
  const gardees = useMemo(() => demandes.filter((x) => optionValable(x, aujourdhui)), [demandes, aujourdhui]);
  const { mois, setMois, etatDe, possibles } = useDisponibilite(d, { etabId, aujourdhui, groupes: autres, options: gardees, sesPlaces });
  const retenir = (jour) => poser({ dates: [jourChoisi(d, jour)] });

  // ── Ce qui change ────────────────────────────────────────────────────────
  const liste = differences(d, premier, duree);
  const touche = new Set(liste.map((x) => x.champ));
  const dates = d.dates.length === 1 && d.dates[0].date ? joursDe(d.dates[0]) : [];
  const entraine = effetsDuSejour(d, jours, { menuDe, menus, ...documentsDe(ids) });
  const retires = dates.length ? jours.slice(dates.length).map((g) => g.dateEvenement) : [];
  const pertes = [
    ...(retires.length ? [{ id: 'retires', dates: retires }] : []),
    ...entraine.filter((x) => ['choix', 'ajuste', 'saison'].includes(x.id)),
  ];
  // Une date déjà à lui, au même service et sans personne de plus, ne demande
  // aucune place.
  const service = serviceDe(d.heure, d.moment);
  const reserves = dates.filter((date) => !jours.some((g) => g.dateEvenement === date && serviceDe(g.heure) === service && g.nbPax >= d.nbMax))
    .map(etatDe).filter((x) => !sansReserve(x.etat));
  const tables = useTablesDuGroupe(ids);

  // ── Quitter, enregistrer ─────────────────────────────────────────────────
  const partir = () => {
    if (!termine.current && liste.length) { setQuitter(true); return; }
    onFermer(null);
  };
  // La fenêtre d'abord : son entrée d'historique part avant celle de l'écran.
  const finir = (f) => { setFin(null); f(); };
  useBackLayer(true, partir, `groupes-formulaire-${retour}`);
  // Le geste retour a consommé son entrée : elle se repose si l'on reste.
  const rester = () => { setQuitter(false); setRetour((n) => n + 1); };

  const enregistrer = async (malgreTout = false) => {
    const absents = empechements(d);
    if (absents.length) { setManquants(absents); montrerManques(racine.current, absents); return; }
    if (!malgreTout && (reserves.length || pertes.length)) { setAvis(true); return; }
    setAvis(false);
    setEnCours(true);
    termine.current = true;
    let ecrit = null;
    // Les fiches se relient seules quand le déroulé change ; un numéro corrigé ne
    // remet pas le groupe « à lire ».
    for (const x of ecritures(touche.has('deroule') ? { ...d, deroule: relierDeroule(d.deroule, cuisine) } : d, jours, (i) => { cles.current[i] ||= cleNeuve(); return cles.current[i]; })) {
      const { data, error } = x.genre === 'modifier' ? await modifierGroupe(x.id, x.contenu)
        : x.genre === 'creer' ? await creerGroupe(x.groupe, x.convives) : await annulerGroupe(x.id, true);
      if (error) { setEnCours(false); termine.current = false; notify(error, 'error'); return; }
      ecrit = data;
    }
    setEnCours(false);
    const suite = aRevoir(entraine, ecrit, ['date', 'duree', 'nombre', 'heure'].some((c) => touche.has(c)) ? tables : []);
    if (!d.email && !d.telephone && !suite.choix && !suite.devis.length && !suite.factures.length && !suite.tables.length) {
      notify('Le changement a été enregistré.', 'success');
      onFermer(ecrit);
      return;
    }
    setFin({ suite: 'change', d, groupe: ecrit, aRevoir: suite });
  };

  return (
    <div className="dmg-page" ref={racine} data-saisie-libre="">
      <EcranTache
        titre="Modifier le groupe" etat={<><span data-no-translate="">{premier.nom}</span>, <Resume d={brouillonDe(premier, duree)} /></>}
        onRetour={partir} retour="Groupe"
      >
        <div className="dmg-cols" ref={mesure}>
          <div className="dmg-gauche">
            {ids.length > 1 && (
              <div className="dmg-sejour">
                <Mots libelle="Jours à modifier" choix={[{ id: 'tous', label: 'Tout le séjour' }, { id: 'seul', label: <DateLue date={groupe.dateEvenement} annee={false} /> }]} valeur={seul ? 'seul' : 'tous'} vidable={false} onChange={(v) => choisirJours(v === 'seul')} />
              </div>
            )}
            <DemandeNote note={d.note} onNote={noter} autoFocus libelle="Note du changement" exemple={EXEMPLE}>
              {d.annule && <Rangee titre="Annulation" detail="Le groupe reste dans la liste, barré." droite={<span className="dmg-geste">Annuler le groupe</span>} onClick={() => onAnnuler({ groupe, geste: 'annuler' })} />}
              {(d.reporte || (d.periode && !d.dates.length)) && <Rangee titre="Report sans date" detail="Le groupe attend sa date dans les demandes en cours." droite={<span className="dmg-geste">Reporter le groupe</span>} onClick={() => onAnnuler({ groupe, geste: 'reporter', note: d.note, periode: d.periode })} />}
            </DemandeNote>
            <DemandeEssentiel d={d} aujourdhui={aujourdhui} onPoser={poser} onRetenir={retenir} fourchette={false} unJour={seul} />
            <DemandeClient d={d} connu={AUCUN} onPoser={poser} />
            <DemandeDeroule d={d} cuisine={cuisine} lieux={lieux} aEcrire={aEcrire} onPoser={poser} />
            <Allergies d={d} onPoser={poser} />
            <section className="dmg-brigade" aria-labelledby="dmg-modifs-titre">
              <div className="dmg-tete"><h3 id="dmg-modifs-titre">Modifications du menu</h3></div>
              <TexteLibre valeur={d.modifications} onChange={(t) => poser({ modifications: t })} rows={1} aria-labelledby="dmg-modifs-titre" placeholder="Exemple : dessert remplacé par une pièce montée" />
            </section>
            <DemandeBrigade texte={d.brigade} propose={d.brigade} onTexte={(t) => poser({ brigade: t })} />
          </div>
          <div className="dmg-droite">
            <DemandeDate d={d} etatDe={etatDe} mois={mois} onMois={setMois} aujourdhui={aujourdhui} onRetenir={retenir} repliable={largeur > 0 && (largeur < 620 || (largeur < 900 && !d.dates.length && !possibles.length))} />
            <DemandePrix key={d.type} d={d} type={d.type} choix={choix} onMenu={poser} onEcrire={ecrireMenu} voirPrix={voirPrix} prets={menusPrets} />
            {d.demandes.length > 0 && <ReponsesMaison maison={maison} demandes={d.demandes} onEcrire={null} />}
          </div>
        </div>
        <div className="barre-bas dmg-barre">
          <div className="dmg-bilan">{manquants.length ? <ACompleter manquants={manquants} /> : <Changements liste={liste} />}</div>
          <Btn variant="primary" disabled={(!liste.length && d.dates.length === 1) || enCours || !enLigne} title={enLigne ? undefined : 'Disponible avec le réseau.'} onClick={() => enregistrer()}>Enregistrer le changement</Btn>
        </div>
      </EcranTache>

      {avis && (
        <Fenetre
          // titre-libre : formulation validée par Jérémy, 24.12.2026.
          id="groupe-avis" titre="Voulez-vous enregistrer ce changement ?" largeur={440} onClose={() => setAvis(false)}
          pied={<Btn variant="primary" onClick={() => enregistrer(true)}>Enregistrer quand même</Btn>}
        >
          <ul className="dmg-avis">
            {reserves.map((x) => <li key={x.date}><DateLue date={x.date} /><Etat ton={motEtat(x).ton}>{motEtat(x).mot}</Etat></li>)}
            {pertes.map((x) => <li key={x.id}><span><Perte x={x} /></span></li>)}
          </ul>
        </Fenetre>
      )}
      {quitter && (
        <Fenetre
          // titre-libre : formulation validée par Jérémy, 24.12.2026.
          id="groupe-quitter" titre="Voulez-vous quitter sans enregistrer ?" largeur={440} onClose={rester}
          pied={<><Btn onClick={rester}>Rester</Btn><Btn variant="danger" onClick={() => { setQuitter(false); onFermer(null); }}>Quitter sans enregistrer</Btn></>}
        >
          <Changements liste={liste} />
        </Fenetre>
      )}
      {fin && (
        <FenetreEnsuite
          fin={fin} contexte={{ suite: 'change', maison, etablissementNom }}
          onChoix={(g) => finir(() => onChoix(g))} onRevoirDevis={(x, g) => finir(() => onDevis(x, g))} onFacture={onFacture} onClose={() => finir(() => onFermer(fin.groupe))}
        />
      )}
    </div>
  );
}
