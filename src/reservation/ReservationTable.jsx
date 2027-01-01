import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ALLERGENES } from '../utils/allergenes.js';
import ChoixAllergenes from '../components/fiches/ChoixAllergenes.jsx';
import { accentDuSite } from '../publique/accent.js';
import { manqueContact } from '../publique/contact.js';
import { jourLong, jourSuivant, premierJour } from '../publique/jours.js';
import { URL_BASE, appeler, defilement, lireParametres, parlerAuSite } from '../publique/page.js';
import { Champ, Coche, EnTete, Etapes, FINE, Pied, delai, lienTel } from '../publique/pieces.jsx';
import { AvantPage, BandeJours, ChampsContact, Heures, Piege, Recap, useHauteur, useRefus } from '../publique/reservation.jsx';
import PlanChoixTable from './PlanChoixTable.jsx';
import { composerMessage, ligneAllergies, lignesReponses, nettoyerQuestions, questionsSansReponse } from './questionsEnLigne.js';
import './reservationTable.css';

// ─────────────────────────────────────────────────────────────────────────────
// Réservation d'une table en ligne (/table/<adresse>), vue par le visiteur
// (module Prévisions).
//
// Dans l'ordre d'un appel au restaurant : combien, quand, puis les coordonnées.
// Quand le restaurant le permet (lot L9), le visiteur choisit sa table sur le
// plan après l'heure, ou laisse le restaurant choisir.
// Selon le réglage du restaurant, la réservation est confirmée tout de suite
// ou arrive « À confirmer » dans le module Prévisions.
//
// Son apparence, ses pièces et ses paramètres d'adresse viennent de
// src/publique/, partagés avec la réservation d'un soin (ReservationEnLigne.jsx).
// reservationTable.css ne porte que le plan de la salle.
// ─────────────────────────────────────────────────────────────────────────────

const ADRESSE = /\/table\/([a-z0-9-]+)\/?$/i;
const prevenirParent = parlerAuSite('table-reservation');
// Plan des tables (lot L9) : RPC anonyme table_en_ligne_plan, appelée avec la
// clé publique du projet (la même que l'app). Elle ne rend que la géométrie
// des tables et un booléen « libre ».
const URL_PLAN = `${URL_BASE}/rest/v1/rpc/table_en_ligne_plan`;
const CLE_PUBLIQUE = import.meta.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_Vp4K1VX34PBe4lID0qFS1w_JD2sc5Ov';
const SERVICES = { midi: 'Midi', soir: 'Soir', brunch: 'Brunch' };

// Questions à choix de la maison (lot 18) : RPC anonyme
// table_en_ligne_questions, appelée comme le plan. Elle ne rend que le
// libellé, les choix et le caractère obligatoire de chaque question.
const URL_QUESTIONS = `${URL_BASE}/rest/v1/rpc/table_en_ligne_questions`;

// Toute erreur (fonction absente, réseau, réponse illisible) rend [] : la
// page marche alors comme avant, sans question et sans message.
async function lireQuestions(slug) {
  try {
    const r = await fetch(URL_QUESTIONS, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: CLE_PUBLIQUE },
      body: JSON.stringify({ p_adresse: slug }),
    });
    if (!r.ok) return [];
    return nettoyerQuestions(await r.json());
  } catch {
    return [];
  }
}
const personnes = (n) => `${n} personne${n > 1 ? 's' : ''}`;

async function lirePlan(charge) {
  const r = await fetch(URL_PLAN, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: CLE_PUBLIQUE },
    body: JSON.stringify(charge),
  });
  if (!r.ok) throw new Error(String(r.status));
  return r.json();
}

export default function ReservationTable() {
  const parametres = useMemo(() => lireParametres(ADRESSE), []);
  const [infos, setInfos] = useState(null);
  const [etatChargement, setEtatChargement] = useState('chargement'); // chargement | pret | ferme | erreur
  const [etape, setEtape] = useState('moment'); // moment | table | coordonnees | envoye
  const [couverts, setCouverts] = useState(2);
  const [date, setDate] = useState(null);
  const [creneaux, setCreneaux] = useState({ cle: null, services: [], etat: 'attente' }); // attente | pret | vide | echec
  const [choix, setChoix] = useState(null); // { service, heure }
  // Table choisie sur le plan (lot L9) : { id, nom, places, reperes } ; null =
  // peu importe. Le visiteur ne voit jamais le numéro (nom), seulement ses
  // repères (« Près de la baie vitrée ») ; l'équipe le retrouve sur le plan.
  const [table, setTable] = useState(null);
  const [plan, setPlan] = useState({ cle: null, donnees: null, chargement: false, erreur: false });
  const [versionPlan, setVersionPlan] = useState(0);
  const [form, setForm] = useState({ prenom: '', nom: '', email: '', telephone: '', message: '', siteWeb: '', actus: false, allergenes: [] });
  const basculerAllergene = (id) => setForm((p) => ({
    ...p, allergenes: p.allergenes.includes(id) ? p.allergenes.filter((x) => x !== id) : [...p.allergenes, id],
  }));
  // Questions de la maison et réponses du visiteur ({ [id question]: choix }).
  const [questions, setQuestions] = useState([]);
  const [reponses, setReponses] = useState({});
  const basculerReponse = (q, c) => setReponses((p) => {
    if (p[q.id] === c) {
      if (q.obligatoire) return p;
      const { [q.id]: _retire, ...reste } = p;
      return reste;
    }
    return { ...p, [q.id]: c };
  });
  const [envoi, setEnvoi] = useState(false);
  const [resultat, setResultat] = useState(null);
  const { erreur, fautif, dire, refuser, corriger, effacer, refusDe } = useRefus();
  const debutSaisie = useRef(performance.now());
  const haut = useRef(null);

  useEffect(() => {
    document.documentElement.dataset.theme = parametres.theme;
    document.title = 'Réserver une table';
    if (!parametres.slug) { setEtatChargement('ferme'); return; }
    appeler('public_table_infos', { slug: parametres.slug })
      .then(({ ok, statut, corps }) => {
        if (ok) {
          setInfos(corps);
          // Premier jour ouvert choisi d'office : le visiteur voit tout de suite
          // des heures, sans devoir d'abord comprendre le calendrier.
          setDate(premierJour(corps));
          setCouverts((n) => Math.min(n, corps.maxCouverts || n));
          setEtatChargement('pret');
          document.title = `Réserver une table, ${corps.etablissement?.nom || 'restaurant'}`;
        } else setEtatChargement(statut === 404 ? 'ferme' : 'erreur');
      })
      .catch(() => setEtatChargement('erreur'));
  }, [parametres]);

  // Questions lues une fois, quand l'adresse est ouverte. Lentes ou en échec,
  // elles ne bloquent rien : la page s'affiche et s'envoie sans elles.
  const adresseOuverte = etatChargement === 'pret';
  useEffect(() => {
    if (!adresseOuverte) return undefined;
    let vivant = true;
    lireQuestions(parametres.slug).then((q) => { if (vivant) setQuestions(q); });
    return () => { vivant = false; };
  }, [adresseOuverte, parametres.slug]);

  useHauteur(prevenirParent);

  const chargerCreneaux = useCallback(async (iso, n) => {
    const cle = `${iso}|${n}`;
    setCreneaux({ cle, services: [], etat: 'attente' });
    const { ok, corps } = await appeler('public_table_creneaux', { slug: parametres.slug, date: iso, couverts: n })
      .catch(() => ({ ok: false, corps: {} }));
    const services = (ok && corps.services) || [];
    const etat = !ok ? 'echec' : services.some((x) => x.creneaux.length) ? 'pret' : 'vide';
    setCreneaux((avant) => (avant.cle === cle ? { cle, services, etat } : avant));
  }, [parametres.slug]);

  useEffect(() => {
    if (date && etape === 'moment') chargerCreneaux(date, couverts);
  }, [date, couverts, etape, chargerCreneaux]);

  // Plan des tables, relu à chaque entrée dans l'étape (une table a pu être
  // prise entre-temps) et après un refus « table prise » (versionPlan).
  useEffect(() => {
    if (etape !== 'table' || !choix || !date) return undefined;
    const cle = `${date}|${choix.service}|${choix.heure}|${couverts}|${versionPlan}`;
    let vivant = true;
    setPlan({ cle, donnees: null, chargement: true, erreur: false });
    lirePlan({ p_adresse: parametres.slug, p_jour: date, p_heure: choix.heure, p_personnes: couverts, p_service: choix.service })
      .then((donnees) => { if (vivant) setPlan({ cle, donnees, chargement: false, erreur: false }); })
      .catch(() => { if (vivant) setPlan({ cle, donnees: null, chargement: false, erreur: true }); });
    return () => { vivant = false; };
  }, [etape, choix, date, couverts, versionPlan, parametres.slug]);

  // `garder` : l'erreur qui ramène à cette étape reste à lire.
  function allerA(nouvelle, garder = false) {
    setEtape(nouvelle);
    if (!garder) effacer();
    haut.current?.scrollIntoView({ block: 'start', behavior: defilement() });
  }

  function choisirJour(iso) {
    effacer();
    setChoix(null);
    setTable(null);
    setDate(iso);
  }

  async function envoyer(e) {
    e.preventDefault();
    const f = form;
    const manque = manqueContact(f);
    if (manque) { refuser(manque.texte, `t-${manque.suffixe}`); return; }
    const manquante = questionsSansReponse(questions, reponses)[0];
    if (manquante) { refuser('Choisissez une réponse.', `t-q-${manquante.id}`); return; }
    setEnvoi(true);
    effacer();
    try {
      const { ok, statut, corps } = await appeler('public_table_reserver', {
        slug: parametres.slug, date, service: choix.service, heure: choix.heure, couverts,
        prenom: f.prenom, nom: f.nom, email: f.email, telephone: f.telephone,
        // Allergènes cochés : une ligne « Allergies : … » en tête du message.
        // La base en tire les tags de la réservation (déclencheur
        // resa_tags_allergenes_en_ligne, migration 20261117), que la caisse
        // croise avec les fiches des plats commandés. L'équipe la lit aussi
        // dans les notes et dans l'e-mail. Les réponses aux questions de la
        // maison suivent, en lignes « Libellé : Choix » (déclencheur
        // resa_tags_questions_en_ligne, migration 20261125), puis le mot.
        message: composerMessage({
          ligneAllergies: ligneAllergies(f.allergenes),
          lignes: lignesReponses(questions, reponses),
          mot: f.message,
        }),
        // Table choisie sur le plan : revérifiée par la base à l'envoi.
        ...(table ? { table: table.id } : {}),
        // Accord pour les actualités et bons cadeaux : décoché par défaut,
        // seul un geste du client le donne (nLPD / RGPD).
        consentement: f.actus === true,
        siteWeb: f.siteWeb, dureeSaisie: Math.round(performance.now() - debutSaisie.current),
      });
      if (ok) {
        setResultat(corps.statut === 'confirme' ? 'confirmee' : 'demande');
        allerA('envoye');
        prevenirParent('envoyee');
        return;
      }
      dire(corps.error || 'Nous n’avons pas pu transmettre votre réservation. Réessayez dans un instant.');
      if (statut === 409 && corps.code === 'table_prise') {
        // La table vient d'être prise : le plan relu, une autre table ou
        // « peu importe ».
        setTable(null);
        setVersionPlan((v) => v + 1);
        allerA('table', true);
      } else if (statut === 409) {
        setChoix(null);
        setTable(null);
        allerA('moment', true);
      }
    } catch {
      dire('Nous n’avons pas pu établir la connexion. Vérifiez votre réseau et réessayez.');
    } finally {
      setEnvoi(false);
    }
  }

  function recommencer() {
    setChoix(null);
    setTable(null);
    setResultat(null);
    setForm((p) => ({ ...p, message: '', allergenes: [] }));
    setReponses({});
    debutSaisie.current = performance.now();
    allerA('moment');
  }

  const max = infos?.maxCouverts || 8;
  const tel = infos?.etablissement?.tel;
  const auto = infos?.mode === 'auto';
  const cleCreneaux = `${date}|${couverts}`;
  const heuresLues = creneaux.cle === cleCreneaux;
  const choixTable = infos?.choixTable === true;
  const sallesPlan = plan.donnees?.ouvert ? (plan.donnees.salles || []).filter((x) => x.tables?.length) : [];
  const aucuneLibre = sallesPlan.length > 0 && !sallesPlan.some((x) => x.tables.some((t) => t.libre));
  const planPret = !plan.chargement && sallesPlan.length > 0 && !aucuneLibre;
  // Sans table à toucher, le restaurant place : la phrase le dit, le bouton continue.
  const phrasePlan = plan.chargement || planPret ? null
    : plan.erreur ? 'Plan indisponible. Si vous ne choisissez pas de table, nous vous placerons à votre arrivée.'
      : aucuneLibre ? 'Il ne reste plus de table à choisir en ligne pour votre groupe à cette heure. Nous vous placerons à votre arrivée.'
        : plan.donnees ? 'À cette heure, vous ne pouvez pas choisir votre table en ligne. Notre équipe vous placera à votre arrivée.' : null;
  // Dix nombres au plus en touches, puis une liste : deux rangées au téléphone,
  // une seule dès 560 px.
  const nombres = Math.min(max, 10) + (max > 10 ? 1 : 0);
  const choisirNombre = (n) => { setChoix(null); setTable(null); setCouverts(n); };
  const fermer = parametres.mode === 'modal' ? () => prevenirParent('fermer') : null;

  return (
    <div className="pub" data-theme={parametres.theme} data-mode={parametres.mode} style={accentDuSite(parametres.accent, parametres.theme === 'dark')} ref={haut}>
      <main>
        {etatChargement !== 'pret' && (
          <AvantPage
            etat={etatChargement}
            ferme="Les réservations en ligne sont fermées pour le moment. Vous pouvez réserver directement auprès du restaurant."
            onFermer={fermer}
          />
        )}

        {etatChargement === 'pret' && infos && (
          <>
            {/* Le mot du restaurant et son adresse à la première étape : ensuite,
                la place est à ce que le visiteur remplit. */}
            <EnTete
              nom={infos.etablissement?.nom}
              sous="Réserver une table"
              message={etape === 'moment' ? infos.message : null}
              adresse={etape === 'moment' || etape === 'envoye' ? infos.etablissement?.adresse : null}
              tel={etape === 'moment' || etape === 'envoye' ? tel : null}
              onFermer={fermer}
            />

            {etape !== 'envoye' && <Etapes liste={choixTable ? ETAPES_TABLE : ETAPES} etape={etape} onAller={allerA} />}

            {erreur && !fautif && etape !== 'coordonnees' && <p key={erreur} role="alert" className="pub-bande pub-bande--danger pub-entre">{erreur}</p>}

            {/* ── 1. Combien et quand ── */}
            {etape === 'moment' && !date && (
              <p className="pub-bande pub-phrase">La réservation en ligne est fermée. Appelez le restaurant pour réserver.</p>
            )}
            {etape === 'moment' && date && (
              <section key="moment" className="pub-entre">
                <div className="pub-bande">
                  <h2 className="pub-titre">Combien serez-vous{FINE}?</h2>
                  <div className="pub-touches" style={{ '--n': nombres > 5 ? Math.ceil(nombres / 2) : nombres, '--n-large': nombres }} role="radiogroup" aria-label="Nombre de personnes">
                    {Array.from({ length: Math.min(max, 10) }, (_, i) => i + 1).map((n) => (
                      <button key={n} type="button" role="radio" aria-checked={couverts === n} aria-label={personnes(n)} className="pub-touche" onClick={() => choisirNombre(n)}>
                        {n}
                      </button>
                    ))}
                    {max > 10 && (
                      <select
                        aria-label="Plus de 10 personnes"
                        value={couverts > 10 ? couverts : ''}
                        data-actif={couverts > 10 ? '1' : undefined}
                        className="pub-touche"
                        onChange={(e) => { if (e.target.value) choisirNombre(Number(e.target.value)); }}
                      >
                        <option value="">11+</option>
                        {Array.from({ length: max - 10 }, (_, i) => i + 11).map((n) => <option key={n} value={n}>{n}</option>)}
                      </select>
                    )}
                  </div>
                  <p className="pub-note rt-groupe">
                    Vous serez plus de {personnes(max)}{FINE}?{' '}
                    {tel ? <a href={lienTel(tel)}>Appelez-nous</a> : 'Contactez-nous'} pour un groupe.
                  </p>
                </div>

                <div className="pub-bande pub-bande--doux">
                  <h2 className="pub-titre">Quel jour souhaitez-vous venir{FINE}?</h2>
                  <BandeJours infos={infos} date={date} onChoisir={choisirJour} />
                </div>

                <div className="pub-bande">
                  <h2 className="pub-titre">{jourLong(date)}, à quelle heure souhaitez-vous venir{FINE}?</h2>
                  <div aria-live="polite">
                    <Heures
                      etat={heuresLues ? creneaux.etat : 'attente'}
                      attente="Recherche des tables libres"
                      vide={`Il ne reste plus de table réservable en ligne ce jour-là pour ${personnes(couverts)}.`}
                      suivant={jourSuivant(infos, date)}
                      onJour={choisirJour}
                      onReessayer={() => chargerCreneaux(date, couverts)}
                    >
                      {creneaux.services.map((x, iService) => (
                        <div key={`${cleCreneaux}|${x.service}`} className="rt-service">
                          <h3 className="pub-sous-titre">{SERVICES[x.service] || x.service}</h3>
                          {x.creneaux.length ? (
                            <div className="pub-touches pub-touches--libres">
                              {x.creneaux.map((h, i) => (
                                <button
                                  key={h}
                                  type="button"
                                  data-actif={choix?.service === x.service && choix?.heure === h ? '1' : undefined}
                                  className="pub-touche pub-entre"
                                  style={delai(i + iService * 4)}
                                  onClick={() => { setChoix({ service: x.service, heure: h }); setTable(null); allerA(choixTable ? 'table' : 'coordonnees'); }}
                                >
                                  {h}
                                </button>
                              ))}
                            </div>
                          ) : (
                            <p className="pub-note">{x.complet ? 'Complet' : 'Il ne reste plus de créneau libre.'}</p>
                          )}
                        </div>
                      ))}
                    </Heures>
                  </div>
                </div>
              </section>
            )}

            {/* ── 2. La table, sur le plan (si le restaurant le permet) ── */}
            {etape === 'table' && choix && (
              <section key="table" className="pub-etape pub-entre">
                <Choix date={date} choix={choix} couverts={couverts} onChanger={() => allerA('moment')} />
                <div className="pub-bande">
                  <h2 className="pub-titre pub-titre--serre">Où souhaitez-vous vous asseoir{FINE}?</h2>
                  <p className="pub-note">{planPret || plan.chargement ? 'Touchez la table libre qui vous convient.' : phrasePlan}</p>
                  <div aria-live="polite">
                    {plan.chargement && <div aria-label="Nous chargeons le plan de salle…" className="pub-attente rt-plan-attente" />}
                    {planPret && <PlanChoixTable key={plan.cle} salles={sallesPlan} choisie={table?.id || null} onChoisir={(t) => { effacer(); setTable(t); }} />}
                  </div>
                  <div className="pub-gestes">
                    {phrasePlan && <button type="button" className="pub-plein" onClick={() => { setTable(null); allerA('coordonnees'); }}>Continuer</button>}
                    {plan.erreur && <button type="button" className="pub-texte" onClick={() => setVersionPlan((v) => v + 1)}>Réessayer</button>}
                    {!phrasePlan && <button type="button" className="pub-texte" onClick={() => { setTable(null); allerA('coordonnees'); }}>Peu importe la table</button>}
                  </div>
                </div>
                {table && planPret && (
                  <div className="pub-barre pub-barre--monte">
                    <p className="pub-barre-texte" aria-live="polite">
                      <strong>Votre table</strong>
                      <span data-no-translate>{table.places}</span> {table.places > 1 ? 'places' : 'place'}
                      {[...table.reperes, ...(table.demandee ? ['Très demandée'] : [])].map((p) => <span key={p}>, {enPhrase(p)}</span>)}
                    </p>
                    <button type="button" className="pub-plein" onClick={() => allerA('coordonnees')}>Continuer</button>
                  </div>
                )}
              </section>
            )}

            {/* ── 3. Les coordonnées ── */}
            {etape === 'coordonnees' && choix && (
              <form key="coordonnees" className="pub-entre" onSubmit={envoyer} noValidate>
                <Choix date={date} choix={choix} couverts={couverts} table={table} onChanger={() => allerA(choixTable ? 'table' : 'moment')} />
                <div className="pub-bande">
                  <h2 className="pub-titre">Vos coordonnées</h2>
                  <ChampsContact prefixe="t" form={form} refusDe={refusDe} onChange={(cle, valeur, id) => { setForm({ ...form, [cle]: valeur }); corriger(id); }} />
                </div>

                <div className="pub-bande pub-bande--doux">
                  <h2 className="pub-titre pub-titre--serre">Voulez-vous nous signaler des allergies{FINE}? <span className="pub-facultatif">(facultatif)</span></h2>
                  <p className="pub-note">Sélectionnez les allergies des personnes à votre table. Le restaurant les recevra avec votre réservation.</p>
                  <ChoixAllergenes choisis={form.allergenes} onBasculer={basculerAllergene} libelle="Avez-vous des allergies à nous signaler ?" />
                </div>

                {/* Questions de la maison (lot 18) : un toucher, choix unique.
                    Libellés et choix sont des données de la maison. */}
                {questions.length > 0 && (
                  <div className="pub-bande">
                    {questions.map((q) => {
                      const id = `t-q-${q.id}`;
                      return (
                        <fieldset key={q.id} id={id} tabIndex={-1} className="rt-question">
                          <legend className="pub-titre">
                            <span data-no-translate>{q.libelle}</span>{!q.obligatoire && <span className="pub-facultatif"> (facultatif)</span>}
                          </legend>
                          <div role="radiogroup" aria-label={q.libelle} aria-describedby={refusDe(id) ? `${id}-refus` : undefined} data-no-translate className="pub-touches pub-touches--pleines">
                            {q.choix.map((c) => (
                              <button key={c} type="button" role="radio" aria-checked={reponses[q.id] === c} className="pub-touche" onClick={() => { basculerReponse(q, c); corriger(id); }}>
                                {c}
                              </button>
                            ))}
                          </div>
                          {refusDe(id) && <p id={`${id}-refus`} role="alert" className="pub-refus">{erreur}</p>}
                        </fieldset>
                      );
                    })}
                  </div>
                )}

                <div className={`pub-bande${questions.length ? ' pub-bande--doux' : ''}`}>
                  <Champ libelle="Un mot pour le restaurant" facultatif id="t-message">
                    <textarea id="t-message" className="pub-champ" value={form.message} placeholder="Précision sur une allergie, anniversaire, chaise haute…" onChange={(e) => setForm({ ...form, message: e.target.value })} />
                  </Champ>

                  <label htmlFor="t-actus" className="pub-accord rt-actus">
                    <input id="t-actus" type="checkbox" checked={form.actus} onChange={(e) => setForm({ ...form, actus: e.target.checked })} />
                    <span>
                      J’accepte les actualités et bons cadeaux de <span data-no-translate translate="no">{infos.etablissement?.nom}</span> par e-mail. Je peux me désinscrire à tout moment.
                    </span>
                  </label>

                  <Piege id="t-site" valeur={form.siteWeb} onChange={(siteWeb) => setForm({ ...form, siteWeb })} />

                  {erreur && !fautif && <p key={erreur} role="alert" className="pub-refus pub-entre">{erreur}</p>}
                  <div className="pub-gestes">
                    <button type="submit" disabled={envoi} className="pub-plein">
                      {envoi && <span className="pub-roue" aria-hidden="true" />}
                      {envoi ? 'Envoi…' : auto ? 'Réserver' : 'Envoyer ma demande'}
                    </button>
                    <p className="pub-note">
                      Vos coordonnées servent à gérer votre réservation auprès de <span data-no-translate translate="no">{infos.etablissement?.nom}</span>{form.actus ? ' et à vous envoyer ses actualités' : ''}. Nous ne les partageons pas.
                    </p>
                  </div>
                </div>
              </form>
            )}

            {/* ── Envoyée ── */}
            {etape === 'envoye' && choix && (
              <section key="envoye" className="pub-entre" aria-live="polite">
                <div className="pub-bande">
                  <div className="pub-envoye">
                    <Coche />
                    <h2>{resultat === 'confirmee' ? 'Table réservée' : 'Votre demande a été envoyée.'}</h2>
                  </div>
                  <p className="pub-phrase">
                    {resultat === 'confirmee'
                      ? <>Merci {form.prenom.trim()}, nous avons bien enregistré votre réservation.</>
                      : <>Merci {form.prenom.trim()}, nous avons bien reçu votre demande de réservation.</>}
                  </p>
                </div>
                {/* Le bon de réservation, tel que le restaurant le notera. */}
                <dl className="pub-liste pub-liste--suite">
                  {/* [clé, libellé, valeur, données de la maison ou du client] */}
                  {[
                    ['couverts', 'Table pour', personnes(couverts)],
                    ['jour', 'Le', jourLong(date)],
                    ['heure', 'À', choix.heure],
                    ...(table ? [['table', 'Table', table.reperes?.[0] || 'Choisie sur le plan']] : []),
                    ['nom', 'Au nom de', `${form.prenom.trim()} ${form.nom.trim()}`, 'valeur'],
                    ...(form.allergenes.length
                      ? [['allergies', 'Allergies', ALLERGENES.filter((a) => form.allergenes.includes(a.id)).map((a) => a.label).join(', ')]]
                      : []),
                    // Réponses aux questions : clé bâtie sur l'id de la question,
                    // libellé et choix jamais traduits.
                    ...questions.filter((q) => q.choix.includes(reponses[q.id]))
                      .map((q) => [`question-${q.id}`, q.libelle, reponses[q.id], 'tout']),
                  ].map(([cle, label, valeur, brut]) => (
                    <div key={cle} className="pub-ligne">
                      <dt data-no-translate={brut === 'tout' ? true : undefined}>{label}</dt>
                      <dd data-no-translate={brut ? true : undefined}>{valeur}</dd>
                    </div>
                  ))}
                </dl>
                <div className="pub-rang rt-autre-resa">
                  <button type="button" onClick={recommencer} className="pub-texte">Faire une autre réservation</button>
                </div>
              </section>
            )}
          </>
        )}
      </main>
      <Pied />
    </div>
  );
}

// Deux étapes avant l'envoi, trois avec le choix de la table.
const ETAPES = [['moment', 'Moment'], ['coordonnees', 'Coordonnées']];
const ETAPES_TABLE = [['moment', 'Moment'], ['table', 'Table'], ['coordonnees', 'Coordonnées']];

// « Près de l'entrée » devient « près de l'entrée » au milieu d'une phrase.
const enPhrase = (t) => t.charAt(0).toLowerCase() + t.slice(1);
// Ce que le visiteur a choisi, et qu'il confirme en remplissant ses coordonnées.
function Choix({ date, choix, couverts, table = null, onChanger }) {
  return (
    <Recap titre={`${jourLong(date)}, ${choix.heure}`} onChanger={onChanger}>
      <span>{personnes(couverts)}</span>
      {table && <span>, {table.reperes?.[0] ? enPhrase(table.reperes[0]) : 'table choisie sur le plan'}</span>}
    </Recap>
  );
}
