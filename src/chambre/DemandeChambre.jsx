import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ChevronRight } from 'lucide-react';
import { envoyerDemande, idAppareil, ouvrirChambre, suivreDemandes } from './api.js';
import { LIMITES, estJetonDemo, jetonValide, notePropre } from './regles.js';
import { LANGUES, NOMS_LANGUES, TEXTES, langueDe } from './textes.js';
import { Champ, Coche, EnTete } from '../publique/pieces.jsx';
import './chambre.css';

// Demande de l'hôte par le QR de la chambre (lot 17 du panel, 25.11.2026).
//
// Chaque chambre porte un QR à elle : /chambre/<jeton>. L'hôte voit les
// demandes que la maison a ouvertes aux hôtes, en touche une, ajoute un mot
// s'il le veut et envoie. La demande arrive dans Demandes au bon pôle ; l'hôte
// suit ensuite son état (Reçue, Prise en charge, Faite).
//
// Page autonome, sans app.css ni session : apparence de l'app, en bandeaux, par
// la feuille commune des pages publiques (src/publique/), en plus grand
// (chambre.css). Thème du téléphone, ou ?theme=dark | light. Phrases fixes en
// trois langues (textes.js) ; les libellés de la maison s'affichent tels quels.

const RELEVE_MS = 20000;
// Le point de couleur d'un état ; une demande reçue ou annulée garde le gris.
const TON_ETAT = { prise: 'info', faite: 'success' };
const ERREURS_ENVOI = ['reseau', 'trop_vite', 'en_attente', 'occupe', 'demande', 'hors_sejour'];

function lireParametres() {
  const q = new URLSearchParams(window.location.search);
  const chemin = window.location.pathname.match(/\/chambre\/([^/]+)\/?$/);
  const prefere = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-color-scheme: dark)').matches;
  const theme = q.get('theme') === 'dark' || q.get('theme') === 'light' ? q.get('theme') : (prefere ? 'dark' : 'light');
  return { jeton: chemin?.[1] || '', theme };
}

const enCours = (liste) => (liste || []).some((d) => d.etat === 'recue' || d.etat === 'prise');

export default function DemandeChambre() {
  const { jeton, theme } = useMemo(lireParametres, []);
  const formeOk = jetonValide(jeton) || estJetonDemo(jeton);
  const appareil = useMemo(idAppareil, []);
  const [langue, setLangue] = useState(() => langueDe(typeof navigator !== 'undefined' ? navigator.language : 'fr'));
  const t = TEXTES[langue];

  const [etat, setEtat] = useState(formeOk ? 'chargement' : 'introuvable'); // chargement | introuvable | reseau | hors_sejour | pret
  const [chambre, setChambre] = useState(null);
  const [vue, setVue] = useState('liste'); // liste | confirmer | suivi
  const [choix, setChoix] = useState(null);
  const [note, setNote] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState(null);
  const [annonce, setAnnonce] = useState(null); // envoyee | deja
  const [suivi, setSuivi] = useState(null);
  const [suiviEnEchec, setSuiviEnEchec] = useState(false);
  const verrou = useRef(false);

  useEffect(() => { document.documentElement.lang = langue; }, [langue]);
  useEffect(() => { document.title = t.titre; }, [t]);
  useEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);

  const releverSuivi = useCallback(async () => {
    const r = await suivreDemandes({ jeton, appareil });
    if (r?.erreur === 'introuvable') { setEtat('introuvable'); return; }
    if (!r || r.erreur || !Array.isArray(r.demandes)) { setSuiviEnEchec(true); return; }
    setSuiviEnEchec(false);
    setSuivi(r.demandes);
  }, [jeton, appareil]);

  const charger = useCallback(async () => {
    if (!formeOk) { setEtat('introuvable'); return; }
    setEtat('chargement');
    const r = await ouvrirChambre(jeton);
    if (r?.erreur === 'introuvable') { setEtat('introuvable'); return; }
    if (!r || r.erreur || typeof r.chambre !== 'string') { setEtat('reseau'); return; }
    setChambre(r);
    setEtat(r.hors_sejour ? 'hors_sejour' : 'pret');
    if (!r.hors_sejour) releverSuivi();
  }, [formeOk, jeton, releverSuivi]);

  useEffect(() => { charger(); }, [charger]);

  // Relevé du suivi toutes les 20 secondes tant que l'onglet est visible et
  // qu'une demande n'est ni faite ni annulée (ou que le dernier relevé a
  // échoué : le suivant réessaie). S'arrête sinon.
  const doitRelever = etat === 'pret' && (enCours(suivi) || suiviEnEchec);
  useEffect(() => {
    if (!doitRelever) return undefined;
    let minuterie = null;
    const lancer = () => {
      window.clearInterval(minuterie);
      minuterie = document.visibilityState === 'visible' ? window.setInterval(releverSuivi, RELEVE_MS) : null;
    };
    const auRetour = () => {
      if (document.visibilityState === 'visible') releverSuivi();
      lancer();
    };
    lancer();
    document.addEventListener('visibilitychange', auRetour);
    return () => {
      window.clearInterval(minuterie);
      document.removeEventListener('visibilitychange', auRetour);
    };
  }, [doitRelever, releverSuivi]);

  const choisir = (libelle) => {
    setChoix(libelle);
    setNote('');
    setErreur(null);
    setVue('confirmer');
    window.scrollTo({ top: 0 });
  };

  const envoyer = async () => {
    if (verrou.current || !choix) return;
    verrou.current = true;
    setEnvoi(true);
    setErreur(null);
    const r = await envoyerDemande({ jeton, libelle: choix, note: notePropre(note), appareil });
    verrou.current = false;
    setEnvoi(false);
    if (r?.ok) {
      setAnnonce(r.deja ? 'deja' : 'envoyee');
      setNote('');
      setVue('suivi');
      window.scrollTo({ top: 0 });
      releverSuivi();
      return;
    }
    if (r?.erreur === 'introuvable') { setEtat('introuvable'); return; }
    if (r?.erreur === 'hors_sejour') { setErreur('hors_sejour'); return; }
    setErreur(ERREURS_ENVOI.includes(r?.erreur) ? r.erreur : 'reseau');
    if (r?.erreur === 'demande') charger();
  };

  const heure = (iso) => {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleTimeString(`${langue}-CH`, { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Zurich' });
  };

  const demandes = chambre?.demandes || [];
  const nbSuivi = suivi?.length || 0;
  return (
    <div className="pub ch-page" data-theme={theme}>
      <main>
        <EnTete
          titre={chambre?.chambre ? `${t.chambre} ${chambre.chambre}` : t.titre}
          sous={chambre?.etablissement && <span translate="no">{chambre.etablissement}</span>}
        />
        {/* Les trois langues en haut : l'hôte qui ne lit pas celle-ci les voit d'abord. */}
        <div className="pub-rang">
          <div className="pub-mots" role="group" aria-label={t.langue}>
            {LANGUES.map((l) => (
              <button key={l} type="button" lang={l} className="pub-mot" aria-pressed={l === langue} onClick={() => setLangue(l)}>
                {NOMS_LANGUES[l]}
              </button>
            ))}
          </div>
        </div>

        {etat === 'chargement' && (
          <div className="pub-bande ch-attente" aria-busy="true">
            <span className="pub-roue" aria-hidden="true" />
            <p className="pub-phrase">{t.chargement}</p>
          </div>
        )}

        {etat === 'introuvable' && <Message titre={t.introuvable} detail={t.introuvableDetail} />}
        {etat === 'hors_sejour' && <Message titre={t.horsSejour} detail={t.horsSejourDetail} />}
        {etat === 'reseau' && (
          <Message alerte titre={t.reseau} detail={t.reseauDetail}>
            <button type="button" className="pub-plein" onClick={charger}>{t.reessayer}</button>
          </Message>
        )}

        {etat === 'pret' && vue === 'liste' && (
          <div key="liste" className="pub-entre">
            {demandes.length === 0 ? <Message titre={t.aucune} detail={t.aucuneDetail} /> : (
              <>
                <h2 className="pub-rang pub-titre ch-question">{t.choisir}</h2>
                <ul className="pub-liste">
                  {demandes.map((d) => (
                    <li key={d.libelle} className="pub-ouvre">
                      <button type="button" className="pub-ligne ch-demande" onClick={() => choisir(d.libelle)}>
                        <span className="pub-ligne-corps pub-ligne-titre">{d.libelle}</span>
                        <ChevronRight size={22} strokeWidth={1.8} aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {nbSuivi > 0 && (
              <div className="pub-rang ch-voir">
                <button type="button" className="pub-texte" onClick={() => { setAnnonce(null); setVue('suivi'); }}>
                  {t.voirSuivi} ({nbSuivi})
                </button>
              </div>
            )}
          </div>
        )}

        {etat === 'pret' && vue === 'confirmer' && choix && (
          <div key="confirmer" className="pub-entre">
            <div className="pub-rang">
              <button type="button" className="pub-texte" onClick={() => { setVue('liste'); setErreur(null); }}>
                <ArrowLeft size={18} strokeWidth={2} aria-hidden="true" />{t.retour}
              </button>
            </div>
            <div className="pub-bande">
              <h2 className="pub-titre ch-choix">{choix}</h2>
              <Champ id="ch-mot" libelle={t.mot} aide={t.motAide}>
                <textarea
                  id="ch-mot"
                  className="pub-champ"
                  value={note}
                  onChange={(e) => setNote(e.target.value.slice(0, LIMITES.note * 2))}
                  rows={3}
                  maxLength={LIMITES.note}
                  enterKeyHint="send"
                />
              </Champ>
              {erreur && <p key={erreur} className="pub-refus pub-entre" role="alert">{t[`err_${erreur}`]}</p>}
              <div className="pub-gestes">
                <button type="button" className="pub-plein ch-envoyer" onClick={envoyer} disabled={envoi}>
                  {envoi && <span className="pub-roue" aria-hidden="true" />}
                  {envoi ? t.envoi : t.envoyer}
                </button>
              </div>
            </div>
          </div>
        )}

        {etat === 'pret' && vue === 'suivi' && (
          <div key="suivi" className="pub-entre">
            {annonce && (
              <div className="pub-bande ch-annonce" aria-live="polite">
                <Coche />
                <p>{annonce === 'deja' ? t.deja : t.envoyee}</p>
              </div>
            )}
            <h2 className="pub-rang pub-titre ch-question">{t.suivi}</h2>
            {nbSuivi === 0 && !suiviEnEchec && <p className="pub-rang pub-phrase ch-suivi-vide">{t.suiviVide}</p>}
            {nbSuivi > 0 && (
              <ul className="pub-liste">
                {suivi.map((d) => (
                  <li key={`${d.libelle}-${d.at}`} className="pub-ligne ch-suivi-ligne">
                    <div className="pub-ligne-corps">
                      <span className="pub-ligne-titre">{d.libelle}</span>
                      <span className="pub-ligne-detail">{heure(d.at)}</span>
                    </div>
                    <span className="pub-etat" data-ton={TON_ETAT[d.etat]}>{t[`etat_${d.etat}`] || d.etat}</span>
                  </li>
                ))}
              </ul>
            )}
            {suiviEnEchec && <p className="pub-rang pub-note ch-voir" role="status">{t.suiviErreur}</p>}
            <div className="pub-rang ch-voir">
              <button type="button" className="pub-texte" onClick={() => { setAnnonce(null); setVue('liste'); }}>{t.autre}</button>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

// Ce que la page répond quand il n'y a rien à toucher : la chose, puis quoi faire.
function Message({ titre, detail, alerte = false, children }) {
  return (
    <div className="pub-bande pub-entre" role={alerte ? 'alert' : undefined}>
      <h2 className="pub-titre pub-titre--serre">{titre}</h2>
      <p className="pub-phrase">{detail}</p>
      {children && <div className="pub-gestes">{children}</div>}
    </div>
  );
}
