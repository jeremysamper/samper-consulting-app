import React, { useEffect, useState } from 'react';
import BoiteEnvoiReservations from './BoiteEnvoiReservations.jsx';
import ChoixTableReglage from './ChoixTableReglage.jsx';
import QuestionsEnLigneReglage from './QuestionsEnLigneReglage.jsx';
import { erreurQuestion } from '../../reservation/questionsEnLigne.js';
import { Btn, Rangee } from '../../components/ui/index.jsx';
import { Fenetre, st as fst } from '../../components/ui/Fenetres.jsx';
import { notify } from '../../components/toast/index.js';
import { formatDateLongue } from '../../utils/dateHelpers.js';
import { zurichToday } from '../../utils/zurichTime.js';
import { useReglagesMaison } from '../../hooks/useReglagesMaison.js';
import { maisonFermee } from '../../utils/reglagesMaison.js';
import { ouvrirCompte } from '../../services/navigationService.js';
import Interrupteur, { LigneInterrupteur } from '../roles/Interrupteur.jsx';
import { ChoixPilules, Ligne, ui } from '../compte/sections/reglagesUi.jsx';
import { JOURS_SEMAINE_TYPE, PareilPour } from '../compte/sections/semaineType.jsx';
import { joursFermesEnLigne } from './fermeturesEnLigne.js';
import {
  COULEUR_DEFAUT, SLUG_OK, codeBouton, codeIntegre, lienGmail, lienMailto, lienReservation, messageWebmaster,
  useParametresEnLigne, versSlug,
} from './reservationEnLigne.js';
import './reglagesEnLigne.css';

// ─────────────────────────────────────────────────────────────────────────────
// Réservation d'une table en ligne : réglages (patron et consultant).
// Depuis le 12.11.2026, une section de la page des réglages
// (SectionReservationEnLigne.jsx). Dans Réservations, la tuile « Réglages » y
// mène.
//
// Le restaurant choisit ses heures d'arrivée par service, le nombre de couverts
// qu'il ouvre en ligne et s'il confirme lui-même chaque réservation. Il partage
// ensuite un lien (ou un QR code, ou un bouton à coller sur son site).
//
// La semaine se lit dans un seul tableau : un jour par rangée, un service par
// colonne, ses heures et ses couverts dans la case. Toucher une case ouvre son
// réglage, qui se reporte sur d'autres jours. Rien ne part avant
// « Enregistrer », dans la barre qui apparaît au premier changement.
//
// La capacité compte TOUTES les réservations du service, celles prises au
// téléphone comprises : c'est le seul chiffre qui évite de surbooker.
// ─────────────────────────────────────────────────────────────────────────────

const SERVICES = [
  ['midi', 'Midi', { de: '12:00', a: '13:30' }],
  ['soir', 'Soir', { de: '19:00', a: '21:00' }],
  ['brunch', 'Brunch', { de: '10:00', a: '12:00' }],
];
const DELAIS = [0, 1, 2, 3, 4, 12, 24, 48];
const HORIZONS = [14, 30, 60, 90, 180, 365];
const PAS = [15, 30, 60];

const enMin = (hhmm) => { const [h, m] = String(hhmm || '0:0').split(':').map(Number); return (h || 0) * 60 + (m || 0); };
const enH = (min) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
const finDemiHeure = (h) => enH(enMin(h) + 29);
const nombre = (n) => <span data-no-translate="">{n}</span>;
// Deux états du formulaire se comparent sans distinguer 60 de « 60 ».
const empreinte = (x) => JSON.stringify(x, (cle, v) => (typeof v === 'number' ? String(v) : v));
// La valeur enregistrée reste proposée, même hors de la liste.
const avecValeur = (liste, v) => (liste.includes(Number(v)) ? liste : [...liste, Number(v)].sort((a, b) => a - b));

// Demi-heures couvertes par un service, tous jours confondus : de la
// demi-heure de la première arrivée à celle de la dernière.
function demiHeuresDuService(horaires, service) {
  let min = Infinity;
  let max = -Infinity;
  Object.values(horaires || {}).forEach((jour) => {
    const p = jour?.[service];
    if (p?.de && p?.a && p.de <= p.a) { min = Math.min(min, enMin(p.de)); max = Math.max(max, enMin(p.a)); }
  });
  if (!Number.isFinite(min)) return [];
  const liste = [];
  for (let t = Math.floor(min / 30) * 30; t <= max; t += 30) liste.push(enH(t));
  return liste;
}

export default function ReglagesTableEnLigne({ etablissement, consultant = false }) {
  const etabId = etablissement?.id;
  const { parametres, existe, status, enregistrer } = useParametresEnLigne(etabId);
  const [form, setForm] = useState(null);
  const [base, setBase] = useState(null); // le formulaire tel qu'enregistré
  const [enCours, setEnCours] = useState(false);
  const [edition, setEdition] = useState(null); // { jour, nom, sid, libelle, defaut }
  const [brunchVoulu, setBrunchVoulu] = useState(false);
  const [jourFerme, setJourFerme] = useState('');
  const [serviceFerme, setServiceFerme] = useState('midi');
  // Jours et périodes de fermeture : Réglages > Horaires et fermetures
  // seulement (plan 15, lot 2). Ils sont recopiés dans jours_fermes, que lit
  // la page publique.
  const maison = useReglagesMaison(etabId || null);
  const [couleur, setCouleur] = useState(COULEUR_DEFAUT);
  const [qr, setQr] = useState(null);
  const [sansAdresse, setSansAdresse] = useState(false);
  const slugForm = form?.slug || '';

  useEffect(() => {
    if (status !== 'ready' || !parametres) return;
    const lus = { ...parametres, slug: parametres.slug || versSlug(etablissement?.nom) };
    setForm(lus);
    setBase(lus);
  }, [parametres, status, etablissement?.nom]);

  // QR code du lien (carte, vitrine, table) ; bibliothèque chargée ici seulement.
  useEffect(() => {
    if (!SLUG_OK.test(slugForm)) { setQr(null); return undefined; }
    let vivant = true;
    const minuterie = setTimeout(async () => {
      try {
        const lib = await import('qrcode');
        const versDataUrl = lib.toDataURL || lib.default?.toDataURL;
        const url = await versDataUrl(lienReservation(slugForm), { margin: 2, width: 1024, color: { dark: '#003042', light: '#ffffff' } });
        if (vivant) setQr(url);
      } catch (e) {
        console.error('[resa en ligne] QR code', e);
        if (vivant) setQr(null);
      }
    }, 300);
    return () => { vivant = false; clearTimeout(minuterie); };
  }, [slugForm]);

  // Un e-mail ne part que si l'adresse du restaurant est reliée, ou si une
  // adresse de secours existe.
  const surEtatBoite = React.useCallback((etat) => {
    setSansAdresse(Boolean(etat) && !etat.resend && etat.boite?.statut !== 'actif');
  }, []);

  if (status === 'absent') return <p className="phrase">La réservation en ligne n'est pas encore activée sur la base de données.</p>;
  if (status === 'error') return <p className="phrase" data-ton="danger">Les réglages n'ont pas pu être lus. Réessayez dans un instant.</p>;
  if (!form) return <p className="phrase">Chargement…</p>;

  const set = (cle, valeur) => setForm((p) => ({ ...p, [cle]: valeur }));
  const horaires = form.horaires || {};
  const plageDe = (jour, sid) => {
    const p = horaires[String(jour)]?.[sid];
    return p?.de && p?.a ? p : null;
  };

  // Un service, pour un ou plusieurs jours : ses heures et ses couverts. Fermé,
  // il garde le nombre de couverts saisi, repris à la réouverture.
  function reglerService(jours, sid, plage, couverts) {
    setForm((p) => {
      const semaine = { ...p.horaires };
      const capacites = { ...(p.capaciteJours || {}) };
      jours.map(String).forEach((cle) => {
        const jour = { ...(semaine[cle] || {}) };
        if (plage) jour[sid] = plage; else delete jour[sid];
        if (Object.keys(jour).length) semaine[cle] = jour; else delete semaine[cle];
        if (plage) {
          const cases = { ...(capacites[cle] || {}) };
          if (couverts === '') delete cases[sid]; else cases[sid] = couverts;
          if (Object.keys(cases).length) capacites[cle] = cases; else delete capacites[cle];
        }
      });
      return { ...p, horaires: semaine, capaciteJours: capacites };
    });
  }

  function majRythme(service, h, valeur) {
    setForm((p) => {
      const cases = { ...((p.rythme || {})[service] || {}) };
      if (valeur === '') delete cases[h]; else cases[h] = valeur;
      return { ...p, rythme: { ...(p.rythme || {}), [service]: cases } };
    });
  }

  const slugValide = SLUG_OK.test(form.slug || '');
  const joursOuverts = Object.values(horaires).filter((j) => Object.values(j || {}).some((x) => x?.de && x?.a && x.de <= x.a)).length;
  const pret = slugValide && joursOuverts > 0;
  const publie = Boolean(existe && parametres.enLigneActif && parametres.slug);
  const modifie = Boolean(base) && empreinte(form) !== empreinte(base);
  const lienPage = lienReservation(form.slug);
  const lienCourt = lienPage.replace('https://', '');
  const apercu = `${window.location.origin}/table/${form.slug}`;
  const slugModifie = Boolean(parametres.slug) && form.slug !== parametres.slug;
  const mailWebmaster = messageWebmaster({ nomEtab: etablissement?.nom, slug: form.slug, couleur });
  const aujourdhui = zurichToday();
  const avecBrunch = brunchVoulu || JOURS_SEMAINE_TYPE.some(([jour]) => plageDe(jour, 'brunch'));
  const services = SERVICES.filter(([sid]) => sid !== 'brunch' || avecBrunch);

  async function sauver(activer = form.enLigneActif) {
    if (!slugValide) { notify('Adresse invalide : lettres minuscules, chiffres et tirets (3 à 40 caractères).', 'error'); return; }
    if (activer && !pret) { notify('Choisissez au moins un jour et un service avant d\'ouvrir la réservation.', 'error'); return; }
    const incoherent = Object.values(horaires).some((j) => Object.values(j || {}).some((x) => x && x.de > x.a));
    if (incoherent) { notify('Une heure de fin est avant l\'heure de début : corrigez les horaires.', 'error'); return; }
    const erreurQuestions = form.questionsDispo === false ? null
      : (form.questionsEnLigne || []).map(erreurQuestion).find(Boolean);
    if (erreurQuestions) { notify(erreurQuestions, 'error'); return; }
    setEnCours(true);
    try {
      const joursFermes = joursFermesEnLigne(maison.fermetures, joursHerites, aujourdhui);
      const { error } = await enregistrer({ ...form, joursFermes, enLigneActif: activer });
      if (error) { notify(error, 'error'); return; }
      notify(activer && !publie ? 'Réservation en ligne ouverte.' : !activer && publie ? 'Réservation en ligne fermée.' : 'Réglages enregistrés.', 'success');
    } finally {
      setEnCours(false);
    }
  }

  async function copier(texte, message = 'Copié.') {
    try {
      await navigator.clipboard.writeText(texte);
      notify(message, 'success');
    } catch {
      notify('Copie impossible : sélectionnez le texte et copiez-le à la main.', 'warning');
    }
  }

  function telechargerQr() {
    if (!qr) return;
    const a = document.createElement('a');
    a.href = qr;
    a.download = `reservation-${form.slug}-qr.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  // Un seul service d'une date se ferme ici ; un jour entier se ferme dans
  // Horaires et fermetures.
  function ajouterServiceFerme() {
    if (!jourFerme || jourFerme < aujourdhui) return;
    if (form.joursFermes.includes(jourFerme)) { notify('Ce jour est déjà fermé toute la journée.', 'info'); return; }
    const deja = (form.servicesFermes || {})[jourFerme] || [];
    set('servicesFermes', {
      ...(form.servicesFermes || {}),
      [jourFerme]: SERVICES.map(([sid]) => sid).filter((sid) => sid === serviceFerme || deja.includes(sid)),
    });
    setJourFerme('');
  }

  function retirerServiceFerme(date, service) {
    const fermes = { ...(form.servicesFermes || {}) };
    const reste = (fermes[date] || []).filter((x) => x !== service);
    if (reste.length) fermes[date] = reste; else delete fermes[date];
    set('servicesFermes', fermes);
  }

  const rangService = (sid) => SERVICES.findIndex(([x]) => x === sid);
  // Jours fermés posés ici avant le plan 15 : ils restent jusqu'à ce qu'on
  // les retire. Les jours fermés de la maison n'y figurent pas.
  const joursHerites = form.joursFermes.filter((d) => d >= aujourdhui && !maisonFermee(maison.fermetures, d));
  const fermetures = [
    ...joursHerites.map((d) => ({ date: d, service: null })),
    ...Object.entries(form.servicesFermes || {}).filter(([d]) => d >= aujourdhui)
      .flatMap(([d, liste]) => (liste || []).map((service) => ({ date: d, service }))),
  ].sort((a, b) => a.date.localeCompare(b.date) || rangService(a.service) - rangService(b.service));
  const libelleService = (sid) => SERVICES.find(([x]) => x === sid)?.[1] || sid;

  return (
    <div role="region" aria-label="Réservation en ligne" data-reglages-resa-en-ligne="">
      {/* ── État ── */}
      <div style={ui.liste}>
        <Ligne
          titre="Réservation en ligne"
          aide={publie ? (
            <>
              <span>{form.mode === 'demande' ? 'Réservations à confirmer par vos soins. Votre page :' : 'Réservations confirmées automatiquement. Votre page :'}</span>{' '}
              <a href={apercu} target="_blank" rel="noreferrer" className="lien-geste resl-lien" data-no-translate="">{lienCourt}</a>
            </>
          ) : pret
            ? 'Vérifiez les heures et les couverts, puis ouvrez la réservation.'
            : 'Choisissez une adresse et au moins un service.'}
        >
          <Interrupteur checked={publie} disabled={enCours || (!publie && !pret)} onChange={() => sauver(!publie)} label="Réservation en ligne" />
        </Ligne>
        {sansAdresse && (
          <p className="phrase" data-ton="warning" style={{ paddingTop: 0 }}>
            Vos clients ne reçoivent aucun e-mail. Reliez l&apos;adresse du restaurant en bas de cette page.
          </p>
        )}
      </div>

      {/* ── La semaine : heures et couverts ── */}
      <section className="groupe" aria-label="Heures et couverts">
        <div className="groupe-tete">
          <h2 className="groupe-titre">Heures et couverts</h2>
          {!avecBrunch && <Btn onClick={() => setBrunchVoulu(true)}>Ajouter le brunch</Btn>}
        </div>
        <p className="phrase" style={{ paddingTop: 0 }}>
          Touchez une case pour la régler. Ces heures valent aussi pour les réservations saisies par l&apos;équipe.
        </p>
        <div className="resl-semaine" style={{ '--services': services.length }}>
          <div className="q-tete" aria-hidden="true">
            <span />
            {services.map(([sid, libelle]) => <span key={sid}>{libelle}</span>)}
          </div>
          <div className="quadrille">
            {JOURS_SEMAINE_TYPE.map(([jour, nom]) => (
              <div key={jour} className="q-rang">
                <div className="q-case resl-jour">{nom}</div>
                {services.map(([sid, libelle, defaut]) => {
                  const plage = plageDe(jour, sid);
                  const propre = (form.capaciteJours || {})[String(jour)]?.[sid];
                  const regle = propre !== undefined && propre !== '';
                  const couverts = Number(regle ? propre : form.capaciteService) || 0;
                  return (
                    <button
                      key={sid} type="button" className="q-case resl-case" data-service-type={`${jour}-${sid}`}
                      onClick={() => setEdition({ jour, nom, sid, libelle, defaut })}
                    >
                      <span className="regl-compte"><span>{nom}</span>, <span>{libelle}</span> : </span>
                      {plage ? (
                        <>
                          <span className="resl-heures">{nombre(plage.de)} <span>à</span> {nombre(plage.a)}</span>
                          <span className="resl-couverts" data-regle={regle ? '' : undefined}>
                            {couverts > 0
                              ? <>{nombre(couverts)} <span>{couverts > 1 ? 'couverts' : 'couvert'}</span></>
                              : <span>Rien en ligne</span>}
                          </span>
                        </>
                      ) : <span className="resl-ferme">Fermé</span>}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── Couverts ── */}
      <section className="groupe" aria-label="Couverts ouverts en ligne">
        <div className="groupe-tete"><h2 className="groupe-titre">Couverts ouverts en ligne</h2></div>
        <div style={ui.liste}>
          <Ligne titre="Maximum par service" aide="Réservations par téléphone comprises. Modifiable jour par jour dans le tableau.">
            <Nombre label="Maximum par service" min={1} max={2000} valeur={form.capaciteService} onChange={(v) => set('capaciteService', v)} />
          </Ligne>
          <Ligne titre="Maximum par demi-heure" aide="Pour étaler les arrivées. Vide, il n'y a pas de limite.">
            <Nombre label="Maximum par demi-heure" min={1} max={2000} valeur={form.capaciteDemiHeure ?? ''} onChange={(v) => set('capaciteDemiHeure', v === '' ? null : v)} />
          </Ligne>
          <RythmeDuService form={form} onChange={majRythme} />
          <Ligne titre="Table la plus grande en ligne" aide="Au-delà, le client est invité à appeler.">
            <Nombre label="Table la plus grande en ligne" min={1} max={50} valeur={form.maxCouverts} onChange={(v) => set('maxCouverts', v)} />
          </Ligne>
        </div>
      </section>

      {/* ── Règles ── */}
      <section className="groupe" aria-label="Règles">
        <div className="groupe-tete"><h2 className="groupe-titre">Règles</h2></div>
        <div style={ui.liste}>
          <Ligne
            colonne titre="Confirmation"
            aide={form.mode === 'auto'
              ? "Réservation immédiate tant qu'il reste des couverts."
              : 'Vous confirmez chaque réservation. Le client reçoit la réponse par e-mail.'}
          >
            <ChoixPilules
              label="Confirmation" valeur={form.mode} onChange={(v) => set('mode', v)}
              options={[{ id: 'demande', label: 'À confirmer par l\'équipe' }, { id: 'auto', label: 'Confirmée tout de suite' }]}
            />
          </Ligne>
          {/* Choix de la table (lot L9), quand la base connaît le réglage. */}
          {form.choixTableDispo !== false && (
            <ChoixTableReglage
              etablissementId={etabId}
              actif={Boolean(form.choixTable)}
              salles={form.sallesChoixTable || []}
              onActif={(v) => set('choixTable', v)}
              onSalles={(v) => set('sallesChoixTable', v)}
            />
          )}
          <Ligne colonne titre="Délai minimal" aide="Entre la réservation et l'arrivée.">
            <ChoixPilules
              label="Délai minimal" valeur={Number(form.delaiMinHeures)} onChange={(v) => set('delaiMinHeures', v)}
              options={avecValeur(DELAIS, form.delaiMinHeures).map((h) => ({ id: h, label: h === 0 ? 'Aucun' : <>{nombre(h)} <span>h</span></> }))}
            />
          </Ligne>
          <Ligne colonne titre="Réservable jusqu'à" aide="Le nombre de jours à l'avance.">
            <ChoixPilules
              label="Réservable jusqu'à" valeur={Number(form.horizonJours)} onChange={(v) => set('horizonJours', v)}
              options={avecValeur(HORIZONS, form.horizonJours).map((j) => ({ id: j, label: <>{nombre(j)} <span>jours</span></> }))}
            />
          </Ligne>
          <Ligne colonne titre="Heures proposées toutes les" aide="En ligne et dans la saisie d'une réservation.">
            <ChoixPilules
              label="Heures proposées toutes les" valeur={Number(form.pasMinutes)} onChange={(v) => set('pasMinutes', v)}
              options={avecValeur(PAS, form.pasMinutes).map((m) => ({ id: m, label: m === 60 ? <>{nombre(1)} <span>heure</span></> : <>{nombre(m)} <span>minutes</span></> }))}
            />
          </Ligne>
          <Ligne colonne titre="Message d'accueil" aide="Affiché en haut de la page de réservation.">
            <textarea
              aria-label="Message d'accueil" value={form.messageEnLigne} style={{ ...fst.champ, minHeight: 76, resize: 'vertical' }}
              placeholder="Terrasse ouverte dès les beaux jours. Pour un groupe, appelez-nous."
              onChange={(e) => set('messageEnLigne', e.target.value)}
            />
          </Ligne>
          {/* Questions au client (lot 18), quand la base connaît le réglage. */}
          {form.questionsDispo !== false && (
            <QuestionsEnLigneReglage questions={form.questionsEnLigne || []} onChange={(v) => set('questionsEnLigne', v)} />
          )}
        </div>
      </section>

      {/* ── Services fermés ── */}
      <section className="groupe" aria-label="Services fermés">
        <div className="groupe-tete">
          <h2 className="groupe-titre">Services fermés</h2>
          <Btn onClick={() => ouvrirCompte('horaires_fermetures')}>Ouvrir Horaires et fermetures</Btn>
        </div>
        <p className="phrase" style={{ paddingTop: 0 }}>
          Pour fermer un midi ou un soir en ligne. Les autres fermetures se règlent dans Horaires et fermetures.
        </p>
        {fermetures.length > 0 && (
          <div className="bandes">
            {fermetures.map(({ date: d, service }) => (
              <Rangee
                key={`${d}|${service || 'jour'}`} brut titre={formatDateLongue(d)}
                detail={service ? <span>{libelleService(service)}</span> : <span>Toute la journée</span>}
                geste={(
                  <Btn onClick={() => (service ? retirerServiceFerme(d, service) : set('joursFermes', form.joursFermes.filter((x) => x !== d)))}>Retirer</Btn>
                )}
              />
            ))}
          </div>
        )}
        <div className="resl-ajout">
          <input type="date" aria-label="Jour de fermeture" min={aujourdhui} value={jourFerme} onChange={(e) => setJourFerme(e.target.value)} style={{ ...fst.champ, width: 180 }} />
          <ChoixPilules
            label="Moment fermé" valeur={serviceFerme} onChange={setServiceFerme}
            options={services.map(([sid, libelle]) => ({ id: sid, label: libelle }))}
          />
          <Btn onClick={ajouterServiceFerme} disabled={!jourFerme}>Ajouter</Btn>
        </div>
      </section>

      {/* ── Partager ── */}
      <section className="groupe" data-reglage-ancre="diffusion" aria-label="Lien de réservation">
        <div className="groupe-tete"><h2 className="groupe-titre">Lien de réservation</h2></div>
        {!publie && <p className="phrase" style={{ paddingTop: 0 }}>Le lien fonctionne déjà. La page indique que la réservation est fermée.</p>}
        {slugModifie && <p className="phrase" data-ton="warning" style={{ paddingTop: 0 }}>Adresse modifiée. Enregistrez avant de partager le lien.</p>}
        <div style={ui.liste}>
          <Ligne
            colonne titre="Adresse de réservation"
            aide={slugValide ? 'La fin de votre lien de réservation.' : <span style={{ color: 'var(--danger-text)' }}>3 à 40 caractères : minuscules, chiffres et tirets.</span>}
          >
            <div className="resl-adresse">
              <span data-no-translate="">jouanet.com/table/</span>
              <input
                type="text" aria-label="Adresse de réservation" value={form.slug} autoComplete="off" autoCapitalize="none" spellCheck={false} style={fst.champ}
                onChange={(e) => set('slug', e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))}
              />
            </div>
          </Ligne>
          <Ligne colonne titre="Lien à partager" aide="À coller sur votre site, Google ou Instagram.">
            <div className="resl-partage">
              {qr && (
                <button type="button" onClick={telechargerQr}>
                  <img src={qr} alt="QR code de réservation" />
                  <span>Télécharger</span>
                </button>
              )}
              <div>
                <b data-no-translate="">{lienCourt}</b>
                <div className="regl-gestes">
                  <Btn onClick={() => copier(lienPage, 'Lien copié.')}>Copier le lien</Btn>
                  <a href={apercu} target="_blank" rel="noreferrer" className="lien-geste">Voir la page</a>
                </div>
              </div>
            </div>
          </Ligne>
          <Ligne colonne titre="Responsable du site" aide="E-mail prêt à envoyer, avec le lien et le code à coller.">
            <div className="regl-gestes">
              <a href={lienGmail(mailWebmaster)} target="_blank" rel="noreferrer" className="lien-geste">Préparer l'e-mail dans Gmail</a>
              <a href={lienMailto(mailWebmaster)} className="lien-geste">Autre messagerie</a>
            </div>
          </Ligne>
        </div>
        <details className="precisions">
          <summary>Code à installer soi-même</summary>
          <div className="resl-codes">
            <label className="resl-couleur">
              <span>Couleur du bouton</span>
              <input type="color" value={couleur} onChange={(e) => setCouleur(e.target.value)} />
            </label>
            <BlocCode titre="Bouton « Réserver une table »" texte="Ouvre la réservation par-dessus le site, sans le quitter." code={codeBouton(form.slug, couleur)} onCopier={copier} />
            <BlocCode titre="Réservation dans une page" texte="La réservation affichée directement dans une page du site." code={codeIntegre(form.slug, couleur)} onCopier={copier} />
          </div>
        </details>
      </section>

      {/* ── Boîte d'envoi : d'où partent les confirmations de réservation ── */}
      <section className="groupe" aria-label="E-mails et SMS aux clients">
        <BoiteEnvoiReservations etablissementId={etablissement?.id} consultant={consultant} onEtat={surEtatBoite} />
      </section>

      {modifie && (
        <div className="barre-bas" data-resa-enregistrer="">
          <span role="status">Changements pas encore enregistrés</span>
          <Btn onClick={() => setForm(base)} disabled={enCours}>Annuler</Btn>
          <Btn variant="primary" onClick={() => sauver()} disabled={enCours}>Enregistrer</Btn>
        </div>
      )}

      {edition && (
        <FenetreService
          key={`${edition.jour}-${edition.sid}`}
          edition={edition}
          plage={plageDe(edition.jour, edition.sid)}
          couverts={(form.capaciteJours || {})[String(edition.jour)]?.[edition.sid] ?? ''}
          parDefaut={form.capaciteService}
          onAppliquer={(jours, plage, couverts) => { reglerService(jours, edition.sid, plage, couverts); setEdition(null); }}
          onClose={() => setEdition(null)}
        />
      )}
    </div>
  );
}

// Un service d'un jour : ouvert ou non, ses heures, ses couverts, et les autres
// jours qui prennent les mêmes. Une case fermée s'ouvre sur les heures
// proposées : il ne reste qu'à valider.
function FenetreService({ edition, plage, couverts, parDefaut, onAppliquer, onClose }) {
  const [ouvert, setOuvert] = useState(true);
  const [heures, setHeures] = useState(plage || edition.defaut);
  const [nb, setNb] = useState(String(couverts));
  const [aussi, setAussi] = useState([]);
  const incoherent = ouvert && (!heures.de || !heures.a || heures.de > heures.a);
  return (
    <Fenetre
      id="resa-service" titre={edition.nom} sousTitre={edition.libelle} largeur={520} onClose={onClose}
      pied={(
        <>
          <Btn onClick={onClose}>Annuler</Btn>
          <Btn variant="primary" disabled={incoherent} onClick={() => onAppliquer([edition.jour, ...aussi], ouvert ? heures : null, nb)}>Appliquer</Btn>
        </>
      )}
    >
      <LigneInterrupteur checked={ouvert} onChange={() => setOuvert(!ouvert)} label="Service ouvert">Service ouvert</LigneInterrupteur>
      {ouvert && (
        <div className="resl-champs">
          <label style={fst.section}>
            <span style={fst.label}>Première arrivée</span>
            <input type="time" step="60" value={heures.de} onChange={(e) => setHeures({ ...heures, de: e.target.value })} style={fst.champ} />
          </label>
          <label style={fst.section}>
            <span style={fst.label}>Dernière arrivée</span>
            <input type="time" step="60" value={heures.a} onChange={(e) => setHeures({ ...heures, a: e.target.value })} style={fst.champ} />
          </label>
          <label style={fst.section}>
            <span style={fst.label}>Couverts au plus</span>
            <input type="number" min="0" max="2000" inputMode="numeric" value={nb} placeholder={String(parDefaut || '')} onChange={(e) => setNb(e.target.value)} style={fst.champ} />
          </label>
        </div>
      )}
      {incoherent && <p className="phrase" data-ton="danger" role="alert" style={{ padding: 0 }}>La dernière arrivée est avant la première.</p>}
      {ouvert && <p style={fst.remarque}>Vide : nombre habituel. 0 : service fermé en ligne.</p>}
      <PareilPour jour={edition.jour} valeurs={aussi} onChange={setAussi} />
    </Fenetre>
  );
}

// Couverts par demi-heure, un champ chacune : replié tant qu'aucun n'est saisi.
function RythmeDuService({ form, onChange }) {
  const [deplie] = useState(() => Object.values(form.rythme || {}).some((cases) => Object.keys(cases || {}).length > 0));
  const services = SERVICES.map(([sid, libelle]) => ({ sid, libelle, heures: demiHeuresDuService(form.horaires, sid) })).filter((x) => x.heures.length);
  if (!services.length) return null;
  return (
    <details className="precisions" open={deplie} style={{ paddingTop: 0 }}>
      <summary>Régler chaque demi-heure</summary>
      <div className="resl-rythme">
        <p>
          <span>Couverts au plus par demi-heure, téléphone compris.</span>{' '}
          {form.capaciteDemiHeure
            ? <><span>Vide :</span> {nombre(form.capaciteDemiHeure)}.</>
            : <span>Vide : pas de limite.</span>}{' '}
          <span>À 0, rien n'est proposé en ligne.</span>
        </p>
        {services.map(({ sid, libelle, heures }) => (
          <div key={sid} role="group" aria-label={libelle}>
            <b>{libelle}</b>
            <div>
              {heures.map((h) => (
                <label key={h}>
                  <span data-no-translate="">{h}</span>
                  <input
                    type="number" min="0" max="2000" inputMode="numeric" aria-label={`${libelle}, couverts entre ${h} et ${finDemiHeure(h)}`}
                    placeholder={form.capaciteDemiHeure ? String(form.capaciteDemiHeure) : ''}
                    value={(form.rythme || {})[sid]?.[h] ?? ''} onChange={(e) => onChange(sid, h, e.target.value)}
                    style={{ ...fst.champ, padding: '8px 6px', textAlign: 'center' }}
                  />
                </label>
              ))}
            </div>
          </div>
        ))}
      </div>
    </details>
  );
}

function Nombre({ label, valeur, min, max, onChange }) {
  return (
    <input
      type="number" min={min} max={max} inputMode="numeric" aria-label={label} value={valeur}
      onChange={(e) => onChange(e.target.value)} style={{ ...fst.champ, width: 96, textAlign: 'right' }}
    />
  );
}

function BlocCode({ titre, texte, code, onCopier }) {
  return (
    <div>
      <b>{titre}</b>
      <p>{texte}</p>
      <pre data-no-translate="">{code}</pre>
      <div className="regl-gestes"><Btn onClick={() => onCopier(code, 'Code copié.')}>Copier</Btn></div>
    </div>
  );
}
