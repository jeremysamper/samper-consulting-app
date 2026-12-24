import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, ChevronLeft, Delete, Info, X } from 'lucide-react';
import { useLanguage } from '../../../hooks/useLanguage.js';
import { zurichClock } from '../../../utils/zurichTime.js';
import { ajouterChiffre, codeComplet, LONGUEUR_CODE, lireReponse, nomBorne, normaliserPersonnes, retirerChiffre } from './borneLogique.js';
import {
  borneDeCetAppareil, etatDeLaBorne, fermerSessionLocale, fileDeLaBorne, oublierBorne, pointerALaBorne, rejouerFile, retenirBorne, sortirDeLaBorne,
} from './borneService.js';
import './borne.css';

// ─────────────────────────────────────────────────────────────────────────────
// Écran de la borne de pointage (lot L6, 22.11.2026) : l'heure en grand sur le
// bandeau nuit, l'équipe à côté (au-dessous au téléphone). La personne touche
// son nom, tape son code PIN, le même que pour entrer dans l'app (24.12.2026),
// et lit sa confirmation. Il s'ouvre en plein écran au lancement de l'app sur
// l'appareil déclaré (main.jsx), sans session.
//
// Il ne montre de l'équipe que le prénom et l'initiale, comme la page de
// connexion de l'établissement, et les mêmes comptes qu'elle. La liste reste sur
// la borne : elle s'affiche aussi sans réseau.
// ─────────────────────────────────────────────────────────────────────────────

const DUREE_REPONSE_MS = 5000;
// Un nom touché puis laissé : la borne revient d'elle-même à la liste.
const DUREE_PAVE_MS = 20000;
const RELECTURE_MS = 5 * 60 * 1000;
const LOCALES = { fr: 'fr-CH', en: 'en-GB', es: 'es-ES', de: 'de-CH', it: 'it-CH', pt: 'pt-PT' };
const TOUCHES = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'effacer', '0', 'corriger'];

const initiales = (p) => `${p.prenom.trim().charAt(0)}${p.initiale.charAt(0)}`.toUpperCase() || '?';

const dateDuJour = (lang) => {
  const d = new Intl.DateTimeFormat(LOCALES[lang] || 'fr-CH', {
    timeZone: 'Europe/Zurich', weekday: 'long', day: 'numeric', month: 'long',
  }).format(new Date());
  return d.charAt(0).toUpperCase() + d.slice(1);
};

function Resultat({ reponse }) {
  const Icone = reponse.ton === 'succes' ? Check : reponse.ton === 'info' ? Info : X;
  return (
    <div className={`borne-resultat borne-resultat--${reponse.ton}`} role="status" aria-live="assertive">
      <span className="borne-resultat-picto" aria-hidden="true"><Icone size={40} strokeWidth={2} /></span>
      {reponse.nom ? <p className="borne-resultat-nom" data-no-translate>{reponse.nom}</p> : null}
      <p className="borne-resultat-titre">{reponse.titre}</p>
      {reponse.heure ? <p className="borne-resultat-heure" data-no-translate>{reponse.heure}</p> : null}
      {reponse.detail ? (
        <p className="borne-resultat-detail">
          <span>{reponse.detail}</span>
          {reponse.valeur ? <span data-no-translate> {reponse.valeur}</span> : null}
        </p>
      ) : null}
    </div>
  );
}

export default function Borne() {
  const [borne, setBorne] = useState(() => borneDeCetAppareil());
  const { lang } = useLanguage(borne?.etablissementId || null);
  const [personne, setPersonne] = useState(null);
  const [lecture, setLecture] = useState(true);
  const [code, setCode] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const [reponse, setReponse] = useState(null);
  const [oubliee, setOubliee] = useState(null);
  const [attenteJusqua, setAttenteJusqua] = useState(0);
  const [enFile, setEnFile] = useState(() => fileDeLaBorne().length);
  const [maintenant, setMaintenant] = useState(() => Date.now());
  const [quitter, setQuitter] = useState(false);
  const minuteur = useRef(null);
  const codeRef = useRef('');
  const jeton = borne?.jeton || null;
  const personnes = normaliserPersonnes(borne?.personnes);

  const perdreLaBorne = useCallback((raison) => {
    oublierBorne();
    setBorne(null);
    setOubliee(lireReponse({ raison }));
  }, []);

  // La borne relit son nom et ses comptes : révoquée ou inconnue, elle s'efface.
  // Sans réseau, elle garde sa dernière liste. Rend la liste à jour, ou null.
  const idBorne = borne?.id || null;
  const relire = useCallback(async () => {
    if (!jeton) return null;
    try {
      const r = await etatDeLaBorne(jeton);
      if (r.raison === 'revoquee' || r.raison === 'borne_inconnue') { perdreLaBorne(r.raison); return null; }
      if (!r.ok) return null;
      retenirBorne({ id: idBorne, jeton, nom: r.nom, etablissement_id: r.etablissement_id, etablissementNom: r.etablissement_nom || '', personnes: r.personnes });
      setBorne(borneDeCetAppareil());
      return normaliserPersonnes(r.personnes);
    } catch {
      return null;
    } finally {
      setLecture(false);
    }
  }, [jeton, idBorne, perdreLaBorne]);

  // Aucune session sur une borne.
  useEffect(() => { fermerSessionLocale(); }, []);

  useEffect(() => {
    relire();
    const t = setInterval(relire, RELECTURE_MS);
    window.addEventListener('online', relire);
    return () => { clearInterval(t); window.removeEventListener('online', relire); };
  }, [relire]);

  // L'horloge (heure de Zurich), à la seconde pour tomber juste sur la minute.
  useEffect(() => {
    const t = setInterval(() => setMaintenant(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  // File hors ligne : rejouée au retour du réseau et toutes les 30 secondes.
  const rejouer = useCallback(async () => {
    if (!jeton || !fileDeLaBorne().length) return;
    const suite = await rejouerFile(jeton);
    if (suite === 'oublier') perdreLaBorne('revoquee');
    setEnFile(fileDeLaBorne().length);
  }, [jeton, perdreLaBorne]);

  useEffect(() => {
    rejouer();
    const t = setInterval(rejouer, 30000);
    window.addEventListener('online', rejouer);
    return () => { clearInterval(t); window.removeEventListener('online', rejouer); };
  }, [rejouer]);

  useEffect(() => () => clearTimeout(minuteur.current), []);

  const enAttente = attenteJusqua > maintenant;

  const viderCode = () => { codeRef.current = ''; setCode(''); };
  const versLaListe = useCallback(() => { viderCode(); setPersonne(null); }, []);

  const montrer = useCallback((lu) => {
    setReponse(lu);
    clearTimeout(minuteur.current);
    minuteur.current = setTimeout(() => setReponse(null), DUREE_REPONSE_MS);
  }, []);

  // Sans code connu de la borne : elle relit la liste avant de le dire, la
  // personne vient peut-être de le choisir.
  const choisir = async (p) => {
    if (envoi || enAttente || !jeton) return;
    viderCode();
    let choisie = p;
    if (!p.a_un_pin) {
      setEnvoi(true);
      const liste = await relire();
      setEnvoi(false);
      if (liste) choisie = liste.find((x) => x.id === p.id) || p;
    }
    if (choisie.a_un_pin) setPersonne(choisie);
    else montrer({ ...lireReponse({ ok: false, raison: 'sans_code' }), nom: nomBorne(p) });
  };

  const envoyer = useCallback(async (saisi) => {
    if (!jeton || !personne) return;
    setEnvoi(true);
    const r = await pointerALaBorne(jeton, personne.id, saisi);
    const lu = lireReponse(r);
    setEnvoi(false);
    viderCode();
    setEnFile(fileDeLaBorne().length);
    if (lu.oublier) { perdreLaBorne(r.raison); return; }
    if (lu.attenteSecondes) setAttenteJusqua(Date.now() + lu.attenteSecondes * 1000);
    // Un code mal tapé se retape : la personne reste choisie.
    if (r.raison !== 'code_faux') setPersonne(null);
    if (r.raison === 'sans_code' || r.raison === 'personne_refusee') relire();
    montrer(lu.nom || r.ok ? lu : { ...lu, nom: nomBorne(personne) });
  }, [jeton, personne, perdreLaBorne, relire, montrer]);

  useEffect(() => {
    if (!personne || envoi || reponse) return undefined;
    const t = setTimeout(versLaListe, DUREE_PAVE_MS);
    return () => clearTimeout(t);
  }, [personne, code, envoi, reponse, versLaListe]);

  const toucher = useCallback((t) => {
    if (envoi || enAttente || !jeton || !personne) return;
    if (reponse) { clearTimeout(minuteur.current); setReponse(null); }
    // Le code courant vit dans une référence : deux touches rapides ne lisent
    // jamais un état en retard, et l'envoi part une fois, hors du rendu.
    const avant = codeRef.current;
    const suivant = t === 'effacer' ? '' : t === 'corriger' ? retirerChiffre(avant) : ajouterChiffre(avant, t);
    codeRef.current = suivant;
    setCode(suivant);
    if (/^[0-9]$/.test(t) && codeComplet(suivant) && suivant !== avant) envoyer(suivant);
  }, [envoi, enAttente, jeton, personne, reponse, envoyer]);

  // Clavier (ordinateur, clavier relié à la tablette).
  useEffect(() => {
    const surTouche = (e) => {
      if (quitter) return;
      if (/^[0-9]$/.test(e.key)) toucher(e.key);
      else if (e.key === 'Backspace') toucher('corriger');
      else if (e.key === 'Escape') { if (codeRef.current) toucher('effacer'); else versLaListe(); }
    };
    window.addEventListener('keydown', surTouche);
    return () => window.removeEventListener('keydown', surTouche);
  }, [toucher, quitter, versLaListe]);

  const ouvrirApp = async () => {
    sortirDeLaBorne();
    await fermerSessionLocale();
    window.location.reload();
  };

  const secondesRestantes = Math.max(0, Math.ceil((attenteJusqua - maintenant) / 1000));
  const enListe = !quitter && !oubliee && !reponse && (!personne || enAttente);
  const attente = enAttente ? (
    <p className="borne-pave-attente">
      <span>Réessayez dans</span>
      <span data-no-translate> {Math.ceil(secondesRestantes / 60)} min</span>
    </p>
  ) : null;

  return (
    <main className="borne" aria-label="Borne de pointage">
      <section className="borne-heure">
        <p className="borne-lieu" data-no-translate>
          {[borne?.etablissementNom, borne?.nom].filter(Boolean).join(', ')}
        </p>
        <div>
          <p className="borne-horloge" data-no-translate>{zurichClock()}</p>
          <p className="borne-date" data-no-translate>{dateDuJour(lang)}</p>
        </div>
        <div className="borne-pied">
          <p className="borne-consigne">Touchez votre nom, puis saisissez votre code PIN pour pointer votre arrivée ou votre départ.</p>
          {enFile > 0 ? (
            <p className="borne-file">
              <span>Pointages en attente du réseau :</span>
              <span data-no-translate> {enFile}</span>
            </p>
          ) : null}
          <button type="button" className="borne-quitter" onClick={() => setQuitter(true)}>Quitter la borne</button>
        </div>
      </section>

      <section className="borne-pave" data-etape={enListe ? 'liste' : undefined}>
        {quitter ? (
          <div className="borne-quitter-fenetre" role="dialog" aria-modal="true" aria-labelledby="borne-quitter-titre">
            <p id="borne-quitter-titre" className="borne-pave-titre">Voulez-vous ouvrir l’application sur cet appareil ?</p>
            <p className="borne-quitter-texte">Une connexion sera demandée. La borne revient au prochain lancement.</p>
            <div className="borne-quitter-actions">
              <button type="button" className="borne-btn" onClick={() => setQuitter(false)}>Rester sur la borne</button>
              <button type="button" className="borne-btn borne-btn--principal" onClick={ouvrirApp}>Ouvrir l'application</button>
            </div>
          </div>
        ) : oubliee ? (
          <div className="borne-oubliee">
            <Resultat reponse={oubliee} />
            <button type="button" className="borne-btn borne-btn--principal" onClick={ouvrirApp}>Ouvrir l'application</button>
          </div>
        ) : reponse ? (
          <button type="button" className="borne-resultat-zone" onClick={() => { clearTimeout(minuteur.current); setReponse(null); }} aria-label="Fermer">
            <Resultat reponse={reponse} />
          </button>
        ) : enListe ? (
          <>
            <p className="borne-pave-titre">{enAttente ? "Trop d'essais" : 'Votre nom'}</p>
            {attente}
            {!personnes.length ? (
              <p className="borne-vide" role="status">{lecture ? 'Chargement…' : 'Aucun compte affiché. Vérifiez votre connexion ou prévenez la direction.'}</p>
            ) : (
              <div className="borne-noms" role="group" aria-label="Équipe">
                {personnes.map((p, i) => (
                  <button key={p.id} type="button" className="borne-nom" onClick={() => choisir(p)} disabled={envoi || enAttente}>
                    <span className="borne-avatar" data-teinte={(i % 6) + 1} data-no-translate="" aria-hidden="true">{initiales(p)}</span>
                    <span data-no-translate="">{nomBorne(p)}</span>
                  </button>
                ))}
              </div>
            )}
          </>
        ) : (
          <>
            <div className="borne-choisie">
              <p className="borne-pave-titre" data-no-translate="">{nomBorne(personne)}</p>
              <p className="borne-pave-aide" role="status">{envoi ? 'Un instant' : 'Votre code PIN'}</p>
            </div>
            <div className="borne-points" aria-hidden="true">
              {Array.from({ length: LONGUEUR_CODE }, (_, i) => (
                <i key={i} className={i < code.length ? 'on' : ''} />
              ))}
            </div>
            <div className="borne-touches" role="group" aria-label="Pavé numérique">
              {TOUCHES.map((t) => (
                <button
                  key={t}
                  type="button"
                  className={`borne-touche${/^[0-9]$/.test(t) ? '' : ' borne-touche--texte'}`}
                  onClick={() => toucher(t)}
                  disabled={envoi || enAttente}
                  aria-label={t === 'corriger' ? 'Corriger' : undefined}
                >
                  {t === 'effacer' ? 'Effacer' : t === 'corriger' ? <Delete size={26} aria-hidden="true" /> : <span data-no-translate>{t}</span>}
                </button>
              ))}
            </div>
            <button type="button" className="borne-btn borne-changer" onClick={versLaListe} disabled={envoi}>
              <ChevronLeft size={20} strokeWidth={1.75} aria-hidden="true" />
              <span>Changer de personne</span>
            </button>
          </>
        )}
      </section>
    </main>
  );
}
