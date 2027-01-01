import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { dureeLisible, formatPrix } from '../modules/spa/calculsSpa.js';
import { accentDuSite } from '../publique/accent.js';
import { manqueContact } from '../publique/contact.js';
import { jourLong, jourSuivant, premierJour } from '../publique/jours.js';
import { appeler, defilement, lireParametres, parlerAuSite } from '../publique/page.js';
import { Champ, Coche, EnTete, Etapes, FINE, Pied, delai } from '../publique/pieces.jsx';
import { AvantPage, BandeJours, ChampsContact, Heures, Piege, Recap, useHauteur, useRefus } from '../publique/reservation.jsx';
import { FONDS_SOIN } from './fondsSoin.js';
import './soin.css';

// ─────────────────────────────────────────────────────────────────────────────
// Réservation d'un soin en ligne (/reserver/<adresse> ou ?spa=<adresse>), vue
// par le client du spa.
//
// Dans l'ordre d'un appel au spa : le soin, le moment, les coordonnées. La
// demande part « à confirmer » : le spa répond par e-mail. Paiement sur place.
//
// Son apparence, ses pièces et ses paramètres d'adresse viennent de
// src/publique/, partagés avec la réservation d'une table (ReservationTable.jsx).
// soin.css porte la palette du spa et la liste des soins.
// ─────────────────────────────────────────────────────────────────────────────

const ADRESSE = /\/reserver\/([a-z0-9-]+)\/?$/i;
const ETAPES = [['soin', 'Soin'], ['moment', 'Moment'], ['coordonnees', 'Coordonnées']];
const prevenirParent = parlerAuSite('spa-reservation');
// « 60 min, CHF 130.- »
const dureeEtPrix = (x) => [dureeLisible(x.dureeMin), formatPrix(x.prix)].filter(Boolean).join(', ');

export default function ReservationEnLigne() {
  const parametres = useMemo(() => lireParametres(ADRESSE, 'spa'), []);
  const [infos, setInfos] = useState(null);
  const [etatChargement, setEtatChargement] = useState('chargement'); // chargement | pret | ferme | erreur
  const [etape, setEtape] = useState('soin'); // soin | moment | coordonnees | envoye
  const [soin, setSoin] = useState(null);
  const [date, setDate] = useState(null);
  const [heure, setHeure] = useState(null);
  const [creneaux, setCreneaux] = useState({ cle: null, heures: [], etat: 'attente' }); // attente | pret | vide | echec
  const [form, setForm] = useState({ prenom: '', nom: '', email: '', telephone: '', message: '', consentement: false, dateNaissance: '', siteWeb: '' });
  const [envoi, setEnvoi] = useState(false);
  const { erreur, fautif, dire, refuser, corriger, effacer, refusDe } = useRefus();
  const debutSaisie = useRef(performance.now());
  const haut = useRef(null);

  useEffect(() => {
    document.documentElement.dataset.theme = parametres.theme;
    document.title = 'Réserver un soin';
    if (!parametres.slug) { setEtatChargement('ferme'); return; }
    appeler('public_infos', { slug: parametres.slug })
      .then(({ ok, statut, corps }) => {
        if (ok) {
          setInfos(corps);
          setDate(premierJour(corps));
          setEtatChargement('pret');
          document.title = `Réserver un soin, ${corps.etablissement?.nom || 'spa'}`;
        } else setEtatChargement(statut === 404 ? 'ferme' : 'erreur');
      })
      .catch(() => setEtatChargement('erreur'));
  }, [parametres]);

  useHauteur(prevenirParent);

  const chargerCreneaux = useCallback(async (soinId, iso) => {
    const cle = `${soinId}|${iso}`;
    setCreneaux({ cle, heures: [], etat: 'attente' });
    const { ok, corps } = await appeler('public_creneaux', { slug: parametres.slug, soinId, date: iso })
      .catch(() => ({ ok: false, corps: {} }));
    const heures = (ok && corps.creneaux) || [];
    setCreneaux((avant) => (avant.cle === cle ? { cle, heures, etat: !ok ? 'echec' : heures.length ? 'pret' : 'vide' } : avant));
  }, [parametres.slug]);

  // Relues à chaque entrée dans l'étape : une heure a pu être prise entre-temps.
  useEffect(() => {
    if (etape === 'moment' && soin && date) chargerCreneaux(soin.id, date);
  }, [etape, soin, date, chargerCreneaux]);

  // `garder` : l'erreur qui ramène à cette étape reste à lire.
  function allerA(nouvelle, garder = false) {
    setEtape(nouvelle);
    if (!garder) effacer();
    haut.current?.scrollIntoView({ block: 'start', behavior: defilement() });
  }

  function choisirSoin(x) {
    setSoin(x);
    setHeure(null);
    allerA('moment');
  }

  function choisirJour(iso) {
    effacer();
    setHeure(null);
    setDate(iso);
  }

  async function envoyer(e) {
    e.preventDefault();
    const f = form;
    const manque = manqueContact(f);
    if (manque) { refuser(manque.texte, `r-${manque.suffixe}`); return; }
    setEnvoi(true);
    effacer();
    try {
      const { ok, statut, corps } = await appeler('public_reserver', {
        slug: parametres.slug, soinId: soin.id, date, heure,
        prenom: f.prenom, nom: f.nom, email: f.email, telephone: f.telephone, message: f.message,
        consentement: f.consentement, dateNaissance: f.consentement ? f.dateNaissance : '',
        siteWeb: f.siteWeb, dureeSaisie: Math.round(performance.now() - debutSaisie.current),
      });
      if (ok) {
        allerA('envoye');
        prevenirParent('envoyee');
        return;
      }
      dire(corps.error || 'Nous n’avons pas pu envoyer la demande. Réessayez dans un instant.');
      // L'heure vient d'être prise : retour au choix du moment.
      if (statut === 409) {
        setHeure(null);
        allerA('moment', true);
      }
    } catch {
      dire('Nous n’avons pas pu établir la connexion. Vérifiez votre réseau et réessayez.');
    } finally {
      setEnvoi(false);
    }
  }

  function recommencer() {
    setSoin(null);
    setHeure(null);
    setDate(premierJour(infos));
    setForm((p) => ({ ...p, message: '' }));
    debutSaisie.current = performance.now();
    allerA('soin');
  }

  const fermer = parametres.mode === 'modal' ? () => prevenirParent('fermer') : null;
  const maison = infos?.etablissement;
  const ouSommesNous = etape === 'soin' || etape === 'envoye';

  return (
    <div className="pub soin" data-theme={parametres.theme} data-mode={parametres.mode} style={accentDuSite(parametres.accent, parametres.theme === 'dark', FONDS_SOIN[parametres.theme])} ref={haut}>
      <main>
        {etatChargement !== 'pret' && (
          <AvantPage
            etat={etatChargement}
            ferme="La réservation en ligne est fermée pour le moment. Vous pouvez prendre rendez-vous directement auprès du spa."
            onFermer={fermer}
          />
        )}

        {etatChargement === 'pret' && infos && (
          <>
            {/* Le mot du spa et son adresse à la première étape : ensuite, la
                place est à ce que le client remplit. */}
            <EnTete
              nom={maison?.nom}
              sous="Réserver un soin"
              message={etape === 'soin' ? infos.message : null}
              adresse={ouSommesNous ? maison?.adresse : null}
              tel={ouSommesNous ? maison?.tel : null}
              onFermer={fermer}
            />

            {etape !== 'envoye' && <Etapes liste={ETAPES} etape={etape} onAller={allerA} />}

            {erreur && !fautif && etape !== 'coordonnees' && <p key={erreur} role="alert" className="pub-bande pub-bande--danger pub-entre">{erreur}</p>}

            {/* ── 1. Le soin ── */}
            {etape === 'soin' && <ChoixSoin soins={infos.soins || []} onChoisir={choisirSoin} />}

            {/* ── 2. Le moment ── */}
            {etape === 'moment' && soin && (
              <section key="moment" className="pub-entre">
                <Recap titre={soin.nom} libelle="Changer de soin" onChanger={() => allerA('soin')} data-no-translate="">
                  <span>{dureeEtPrix(soin)}</span>
                </Recap>
                {date ? (
                  <>
                    <div className="pub-bande">
                      <h2 className="pub-titre">Quel jour souhaitez-vous venir{FINE}?</h2>
                      <BandeJours infos={infos} date={date} onChoisir={choisirJour} />
                    </div>
                    <div className="pub-bande pub-bande--doux">
                      <h2 className="pub-titre">{jourLong(date)}, à quelle heure souhaitez-vous venir{FINE}?</h2>
                      <div aria-live="polite">
                        <Heures
                          etat={creneaux.cle === `${soin.id}|${date}` ? creneaux.etat : 'attente'}
                          attente="Recherche des heures libres"
                          vide="Il ne reste plus de créneau libre ce jour-là. Choisissez une autre date."
                          suivant={jourSuivant(infos, date)}
                          onJour={choisirJour}
                          onReessayer={() => chargerCreneaux(soin.id, date)}
                        >
                          <div className="pub-touches pub-touches--libres">
                            {creneaux.heures.map((h, i) => (
                              <button key={h} type="button" data-actif={heure === h ? '1' : undefined} className="pub-touche pub-entre" style={delai(i)} onClick={() => { setHeure(h); allerA('coordonnees'); }}>
                                {h}
                              </button>
                            ))}
                          </div>
                        </Heures>
                      </div>
                    </div>
                  </>
                ) : (
                  <p className="pub-bande pub-phrase">La réservation en ligne est fermée. Appelez le spa pour réserver.</p>
                )}
              </section>
            )}

            {/* ── 3. Les coordonnées ── */}
            {etape === 'coordonnees' && soin && heure && (
              <form key="coordonnees" className="pub-entre" onSubmit={envoyer} noValidate>
                <Recap titre={soin.nom} libelle="Changer l'heure" onChanger={() => allerA('moment')} data-no-translate="">
                  <span>{jourLong(date)}, {heure}</span>
                  <span className="soin-detail">{dureeEtPrix(soin)}</span>
                </Recap>
                <div className="pub-bande">
                  <h2 className="pub-titre">Vos coordonnées</h2>
                  <ChampsContact
                    prefixe="r"
                    form={form}
                    refusDe={refusDe}
                    aides={{ email: 'Nous vous enverrons la confirmation à cette adresse.' }}
                    onChange={(cle, valeur, id) => { setForm({ ...form, [cle]: valeur }); corriger(id); }}
                  />
                </div>

                <div className="pub-bande pub-bande--doux">
                  <Champ libelle="Un mot pour le spa" facultatif id="r-message">
                    <textarea id="r-message" className="pub-champ" value={form.message} placeholder="Allergie, grossesse, préférence de praticien…" onChange={(e) => setForm({ ...form, message: e.target.value })} />
                  </Champ>

                  <label htmlFor="r-accord" className="pub-accord soin-accord">
                    <input id="r-accord" type="checkbox" checked={form.consentement} onChange={(e) => setForm({ ...form, consentement: e.target.checked })} />
                    <span>
                      J’accepte les actualités du spa et une attention pour mon anniversaire.
                      <span className="soin-detail">Ce choix est facultatif. Chaque e-mail me permet de me désinscrire.</span>
                    </span>
                  </label>
                  {form.consentement && (
                    <div className="soin-naissance pub-entre">
                      <Champ libelle="Date de naissance" facultatif id="r-naissance">
                        <input id="r-naissance" type="date" max={infos.aujourdhui} className="pub-champ" value={form.dateNaissance} onChange={(e) => setForm({ ...form, dateNaissance: e.target.value })} />
                      </Champ>
                    </div>
                  )}

                  <Piege id="r-site" valeur={form.siteWeb} onChange={(siteWeb) => setForm({ ...form, siteWeb })} />

                  {erreur && !fautif && <p key={erreur} role="alert" className="pub-refus pub-entre">{erreur}</p>}
                  <div className="pub-gestes">
                    <button type="submit" disabled={envoi} className="pub-plein">
                      {envoi && <span className="pub-roue" aria-hidden="true" />}
                      {envoi ? 'Envoi…' : 'Envoyer ma demande'}
                    </button>
                    <p className="pub-note">
                      Vous paierez sur place. Vos coordonnées servent à gérer votre rendez-vous avec <span data-no-translate translate="no">{maison?.nom}</span>{form.consentement ? ' et à vous envoyer ses actualités' : ''}. Nous ne les partageons pas.
                    </p>
                  </div>
                </div>
              </form>
            )}

            {/* ── Envoyée ── */}
            {etape === 'envoye' && soin && (
              <section key="envoye" className="pub-entre" aria-live="polite">
                <div className="pub-bande">
                  <div className="pub-envoye">
                    <Coche />
                    <h2>Votre demande a été envoyée.</h2>
                  </div>
                  <p className="pub-phrase">
                    Merci {form.prenom.trim()}. Le spa vous confirmera votre rendez-vous par e-mail à l’adresse <strong className="soin-adresse" data-no-translate>{form.email.trim()}</strong>.
                  </p>
                </div>
                {/* Le rendez-vous demandé, tel que le spa le notera. */}
                <dl className="pub-liste pub-liste--suite">
                  {[
                    ['soin', 'Soin', soin.nom, true],
                    ['jour', 'Le', jourLong(date)],
                    ['heure', 'À', heure],
                    ['duree', 'Durée', dureeLisible(soin.dureeMin)],
                    ...(formatPrix(soin.prix) ? [['prix', 'Vous réglerez sur place.', formatPrix(soin.prix)]] : []),
                    ['nom', 'Au nom de', `${form.prenom.trim()} ${form.nom.trim()}`, true],
                  ].map(([cle, libelle, valeur, brut]) => (
                    <div key={cle} className="pub-ligne">
                      <dt>{libelle}</dt>
                      <dd data-no-translate={brut}>{valeur}</dd>
                    </div>
                  ))}
                </dl>
                <div className="pub-rang soin-autre">
                  <button type="button" onClick={recommencer} className="pub-texte">Réserver un autre soin</button>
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

// Les soins par famille, une ligne sur deux : ce que c'est à gauche, le prix et
// la durée à droite. La ligne entière se touche.
function ChoixSoin({ soins, onChoisir }) {
  if (!soins.length) return <p className="pub-bande pub-phrase">Aucun soin n’est disponible en ligne pour le moment. Contactez le spa pour réserver.</p>;
  const familles = [...new Set(soins.map((x) => x.categorie || ''))];
  return (
    <section className="pub-entre" aria-label="Choisir un soin">
      {familles.map((f) => (
        <div key={f} className="soin-famille">
          {familles.length > 1 && <h2 className="pub-rang pub-titre">{f || 'Autres soins'}</h2>}
          <ul className="pub-liste">
            {soins.filter((x) => (x.categorie || '') === f).map((x) => (
              <li key={x.id} className="pub-ouvre">
                <button type="button" className="pub-ligne soin-ligne" onClick={() => onChoisir(x)}>
                  <span className="pub-ligne-corps">
                    <span className="pub-ligne-titre" data-no-translate>{x.nom}</span>
                    {x.description && <span className="pub-ligne-detail" data-no-translate>{x.description}</span>}
                  </span>
                  <span className="soin-mesure">
                    {formatPrix(x.prix) && <b>{formatPrix(x.prix)}</b>}
                    <span>{dureeLisible(x.dureeMin)}</span>
                  </span>
                  <ChevronRight size={20} strokeWidth={1.8} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}
