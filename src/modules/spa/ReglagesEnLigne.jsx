import { useEffect, useMemo, useState } from 'react';
import { Check, Copy, Download, ExternalLink, Plus, QrCode, Trash2 } from 'lucide-react';
import { Btn, Etat } from '../../components/ui/index.jsx';
import { notify } from '../../components/toast/index.js';
import { useSpaParametres } from './spaData.js';
import { Champ, Encart, TitreSection, st } from './spaUi.jsx';
import {
  COULEUR_DEFAUT, codeBouton, codeIntegre, lienGmail, lienGuide, lienMailto, lienReservation, messageWebmaster,
} from './integration.js';

// ─────────────────────────────────────────────────────────────────────────────
// Réservation en ligne (direction : consultant et patron).
//
// Le spa ouvre ses créneaux sur son propre site : une ligne de code à coller
// (bouton « Réserver un soin » qui ouvre la réservation par-dessus le site, ou
// réservation intégrée dans la page). Les visiteurs choisissent un soin et un
// créneau ; leur demande arrive dans l'agenda « à confirmer ».
//
// Un créneau est proposé s'il tient dans les horaires du jour, après le délai
// minimal, et si au moins un praticien « en ligne » est libre sur toute la
// durée du soin (calcul et réservation côté serveur, spa-mailer).
// ─────────────────────────────────────────────────────────────────────────────

const JOURS = [
  [1, 'Lundi'], [2, 'Mardi'], [3, 'Mercredi'], [4, 'Jeudi'], [5, 'Vendredi'], [6, 'Samedi'], [7, 'Dimanche'],
];
const HORAIRES_DEFAUT = Object.fromEntries([1, 2, 3, 4, 5, 6].map((j) => [String(j), [{ de: '09:00', a: '19:00' }]]));

function versSlug(nom) {
  return String(nom || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '');
}
const SLUG_OK = /^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/;

export default function ReglagesEnLigne({ etablissement, soins, praticiens, onModifierSoin }) {
  const etabId = etablissement?.id;
  const { parametres, status, enregistrer } = useSpaParametres(etabId);
  const [form, setForm] = useState(null);
  const [enCours, setEnCours] = useState(false);
  const [nouveauPraticien, setNouveauPraticien] = useState('');
  const [couleur, setCouleur] = useState(COULEUR_DEFAUT);
  const [qr, setQr] = useState(null);
  const slugForm = form?.slug || '';

  // Premier réglage : adresse tirée du nom, semaine type lundi-samedi 9 h-19 h.
  useEffect(() => {
    if (status !== 'ready') return;
    setForm({
      ...parametres,
      slug: parametres.slug || versSlug(etablissement?.nom),
      horaires: Object.keys(parametres.horaires || {}).length ? parametres.horaires : HORAIRES_DEFAUT,
    });
  }, [parametres, status, etablissement?.nom]);

  // QR code du lien de réservation (carte en cabine, flyer, vitrine). La
  // bibliothèque n'est chargée qu'ici.
  useEffect(() => {
    if (!SLUG_OK.test(slugForm)) { setQr(null); return undefined; }
    let vivant = true;
    const minuterie = setTimeout(async () => {
      try {
        const lib = await import('qrcode');
        const versDataUrl = lib.toDataURL || lib.default?.toDataURL;
        const url = await versDataUrl(lienReservation(slugForm), { margin: 2, width: 1024, color: { dark: '#25302c', light: '#ffffff' } });
        if (vivant) setQr(url);
      } catch (e) {
        console.error('[spa] QR code', e);
        if (vivant) setQr(null);
      }
    }, 300);
    return () => { vivant = false; clearTimeout(minuterie); };
  }, [slugForm]);

  const soinsActifs = useMemo(() => soins.filter((x) => x.actif), [soins]);
  const praticiensConnus = useMemo(
    () => [...new Set([...(praticiens || []), ...((form?.praticiensEnLigne) || [])])].sort((a, b) => a.localeCompare(b, 'fr')),
    [praticiens, form?.praticiensEnLigne]
  );

  if (status === 'absent') return <Encart ton="alerte">Vous n’avez pas encore accès à cette fonction.</Encart>;
  if (!form) return <p className="spa-note">Chargement…</p>;

  const set = (cle, valeur) => setForm((p) => ({ ...p, [cle]: valeur }));
  const slugValide = SLUG_OK.test(form.slug || '');
  const joursOuverts = Object.values(form.horaires || {}).filter((pl) => (pl || []).some((x) => x.de && x.a && x.de < x.a)).length;
  const soinsEnLigne = soinsActifs.filter((x) => x.enLigne).length;
  const checklist = [
    { ok: slugValide, texte: 'Une adresse de réservation' },
    { ok: form.praticiensEnLigne.length > 0, texte: 'Au moins un praticien ouvert en ligne' },
    { ok: joursOuverts > 0, texte: 'Au moins un jour d’ouverture' },
    { ok: soinsEnLigne > 0, texte: 'Au moins un soin réservable en ligne' },
  ];
  const pret = checklist.every((c) => c.ok);
  const modifie = JSON.stringify(form) !== JSON.stringify({
    ...parametres,
    slug: parametres.slug || versSlug(etablissement?.nom),
    horaires: Object.keys(parametres.horaires || {}).length ? parametres.horaires : HORAIRES_DEFAUT,
  });
  const publie = parametres.enLigneActif && parametres.slug;
  const lienPage = lienReservation(form.slug);
  const apercu = `${window.location.origin}/reserver/${form.slug}`;
  const guide = lienGuide(form.slug, couleur);
  const slugModifie = Boolean(parametres.slug) && form.slug !== parametres.slug;
  const mailWebmaster = messageWebmaster({ nomSpa: etablissement?.nom, slug: form.slug, couleur });

  function telechargerQr() {
    if (!qr) return;
    const a = document.createElement('a');
    a.href = qr;
    a.download = `reservation-${form.slug}-qr.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  function majJour(jour, plages) {
    setForm((p) => ({ ...p, horaires: { ...p.horaires, [String(jour)]: plages } }));
  }

  function ajouterPraticien() {
    const nom = nouveauPraticien.trim();
    if (!nom) return;
    if (!form.praticiensEnLigne.some((x) => x.toLowerCase() === nom.toLowerCase())) {
      set('praticiensEnLigne', [...form.praticiensEnLigne, nom]);
    }
    setNouveauPraticien('');
  }

  async function sauver(activer = form.enLigneActif) {
    if (!slugValide) { notify('Utilisez 3 à 40 caractères pour l’adresse. Minuscules, chiffres et tirets sont acceptés.', 'error'); return; }
    if (activer && !pret) { notify('Complétez la liste avant d’ouvrir la réservation en ligne.', 'error'); return; }
    setEnCours(true);
    try {
      const { error } = await enregistrer({ ...form, enLigneActif: activer }, 'en_ligne');
      if (error) { notify(error, 'error'); return; }
      notify(activer ? 'Réservation en ligne ouverte.' : 'Vos réglages ont été enregistrés.', 'success');
    } finally {
      setEnCours(false);
    }
  }

  async function copier(texte, message = 'Copié. Collez-le sur le site du spa.') {
    try {
      await navigator.clipboard.writeText(texte);
      notify(message, 'success');
    } catch {
      notify('Nous n’avons pas pu copier le texte. Vous pouvez le sélectionner et le copier vous-même.', 'warning');
    }
  }

  async function basculerSoin(x) {
    const { error } = await onModifierSoin(x.id, { en_ligne: !x.enLigne });
    if (error) notify(error, 'error');
  }

  return (
    <div className="spa-liaisons">
      {/* ── État ── */}
      <div className="spa-liaison">
        <div className="spa-liaison-texte">
          <Etat ton={publie ? 'success' : undefined}>{publie ? 'Réservation en ligne ouverte' : 'Réservation en ligne fermée'}</Etat>
          <p className="spa-note">
            {publie
              ? <><span>Demandes à confirmer dans l’agenda. Votre page :</span> <a href={apercu} target="_blank" rel="noreferrer" style={{ color: 'var(--lien)', fontWeight: 'var(--g3)' }} data-no-translate>{lienPage.replace('https://', '')}</a></>
              : 'Choisissez les horaires, les praticiens et les soins, puis touchez « Ouvrir la réservation ».'}
          </p>
          {!publie && (
            <ul className="spa-reste">
              {checklist.map((c) => (
                <li key={c.texte} data-fait={c.ok ? '' : undefined}>
                  <Check size={17} strokeWidth={2} aria-hidden="true" /> <span>{c.texte}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="spa-liaison-gestes">
          {publie
            ? <Btn onClick={() => sauver(false)} disabled={enCours}>Fermer la réservation</Btn>
            : <Btn variant="primary" onClick={() => sauver(true)} disabled={enCours || !pret}>Ouvrir la réservation</Btn>}
        </div>
      </div>

      <div className="spa-deux">
        {/* ── Réglages ── */}
        <div className="spa-liaisons">
          <section>
            <TitreSection>Adresse de réservation</TitreSection>
            <div style={{ display: 'flex', alignItems: 'center', gap: 0, minWidth: 0 }}>
              <span style={s.prefixe} data-no-translate>jouanet.com/reserver/</span>
              <input
                aria-label="Adresse de réservation"
                style={{ ...st.champ, flex: '1 1 120px', minWidth: 0 }}
                value={form.slug}
                onChange={(e) => set('slug', e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))}
                autoComplete="off"
              />
            </div>
            <div style={st.aide}>{slugValide ? 'Fin de votre lien de réservation : minuscules, chiffres et tirets.' : '3 à 40 caractères : minuscules, chiffres et tirets.'}</div>
          </section>

          <section>
            <TitreSection>Horaires de réservation</TitreSection>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {JOURS.map(([jour, nom]) => {
                const plages = form.horaires[String(jour)] || [];
                const ouvert = plages.length > 0;
                return (
                  <div key={jour} style={s.jour}>
                    <label style={{ ...st.caseLabel, width: 130, flexShrink: 0, alignItems: 'center' }}>
                      <input
                        type="checkbox"
                        checked={ouvert}
                        onChange={(e) => majJour(jour, e.target.checked ? [{ de: '09:00', a: '19:00' }] : [])}
                        style={{ ...st.case, margin: 0 }}
                      />
                      <span style={{ fontWeight: 'var(--g3)' }}>{nom}</span>
                    </label>
                    {ouvert ? (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, flex: '1 1 auto', minWidth: 0 }}>
                        {plages.map((pl, i) => (
                          <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                            <input type="time" step="900" aria-label={`${nom}, ouverture`} value={pl.de} style={s.heure}
                              onChange={(e) => majJour(jour, plages.map((x, k) => (k === i ? { ...x, de: e.target.value } : x)))} />
                            <span style={{ color: 'var(--text2)' }}>à</span>
                            <input type="time" step="900" aria-label={`${nom}, fermeture`} value={pl.a} style={s.heure}
                              onChange={(e) => majJour(jour, plages.map((x, k) => (k === i ? { ...x, a: e.target.value } : x)))} />
                            {plages.length > 1 && (
                              <button type="button" className="picto" onClick={() => majJour(jour, plages.filter((_, k) => k !== i))} aria-label={`Retirer cette plage du ${nom.toLowerCase()}`}>
                                <Trash2 size={18} strokeWidth={1.75} aria-hidden="true" />
                              </button>
                            )}
                            {i === plages.length - 1 && plages.length < 2 && (
                              <Btn onClick={() => majJour(jour, [...plages, { de: '14:00', a: '19:00' }])} style={{ marginInline: 0 }}>
                                <Plus size={17} strokeWidth={1.75} aria-hidden="true" /> <span>Pause de midi</span>
                              </Btn>
                            )}
                          </div>
                        ))}
                      </div>
                    ) : <span style={{ color: 'var(--text2)', alignSelf: 'center' }}>Fermé en ligne</span>}
                  </div>
                );
              })}
            </div>
          </section>

          <section>
            <TitreSection>Praticiens ouverts en ligne</TitreSection>
            <p className="spa-note" style={{ marginBottom: 6 }}>
              Un horaire est proposé tant qu’un praticien est libre. Le praticien reste modifiable ensuite.
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', marginBottom: 10 }}>
              {praticiensConnus.map((x) => {
                const actif = form.praticiensEnLigne.includes(x);
                return (
                  <label key={x} style={{ ...st.caseLabel, alignItems: 'center' }}>
                    <input
                      type="checkbox" checked={actif} style={{ ...st.case, margin: 0 }}
                      onChange={() => set('praticiensEnLigne', actif ? form.praticiensEnLigne.filter((y) => y !== x) : [...form.praticiensEnLigne, x])}
                    />
                    <span data-no-translate>{x}</span>
                  </label>
                );
              })}
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <input
                aria-label="Ajouter un praticien"
                placeholder="Ajouter un praticien"
                style={{ ...st.champ, flex: '1 1 auto', minWidth: 0 }}
                value={nouveauPraticien}
                onChange={(e) => setNouveauPraticien(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); ajouterPraticien(); } }}
                autoComplete="off"
              />
              <Btn onClick={ajouterPraticien}>Ajouter</Btn>
            </div>
          </section>

          <section>
            <TitreSection>Règles</TitreSection>
            <div style={st.grille2}>
              <Champ label="Délai minimal" htmlFor="en-ligne-delai">
                <select id="en-ligne-delai" style={st.champ} value={form.delaiMinHeures} onChange={(e) => set('delaiMinHeures', Number(e.target.value))}>
                  {[0, 1, 2, 4, 12, 24, 48].map((h) => <option key={h} value={h}>{h === 0 ? 'Aucun' : `${h} h avant`}</option>)}
                </select>
              </Champ>
              <Champ label="Réservable jusqu'à" htmlFor="en-ligne-horizon">
                <select id="en-ligne-horizon" style={st.champ} value={form.horizonJours} onChange={(e) => set('horizonJours', Number(e.target.value))}>
                  {[14, 30, 60, 90, 180].map((j) => <option key={j} value={j}>{j} jours à l'avance</option>)}
                </select>
              </Champ>
              <Champ label="Créneaux toutes les" htmlFor="en-ligne-pas">
                <select id="en-ligne-pas" style={st.champ} value={form.pasMinutes} onChange={(e) => set('pasMinutes', Number(e.target.value))}>
                  {[15, 30, 60].map((m) => <option key={m} value={m}>{m === 60 ? '1 heure' : `${m} minutes`}</option>)}
                </select>
              </Champ>
            </div>
            <div style={{ marginTop: 14 }}>
              <Champ label="Message d’accueil" htmlFor="en-ligne-message" aide="Affiché en haut de la page de réservation.">
                <textarea id="en-ligne-message" style={{ ...st.zone, minHeight: 64 }} value={form.messageEnLigne} placeholder="Choisissez votre soin et votre moment, nous vous confirmons le rendez-vous par e-mail." onChange={(e) => set('messageEnLigne', e.target.value)} />
              </Champ>
            </div>
          </section>

          <div className="spa-gestes-fin">
            <Btn variant={publie || modifie ? 'primary' : 'ghost'} onClick={() => sauver()} disabled={enCours || !modifie}>Enregistrer les réglages</Btn>
          </div>
        </div>

        {/* ── Soins et intégration ── */}
        <div className="spa-liaisons">
          <section>
            <TitreSection>Soins proposés en ligne</TitreSection>
            {!soinsActifs.length && <p className="spa-note">Aucun soin pour le moment. Vous pouvez ajouter vos soins dans l’onglet Carte des soins.</p>}
            {soinsActifs.map((x) => (
              <label key={x.id} style={{ ...st.caseLabel, alignItems: 'center' }}>
                <input type="checkbox" checked={x.enLigne} onChange={() => basculerSoin(x)} style={{ ...st.case, margin: 0 }} />
                <span style={{ flex: '1 1 auto', minWidth: 0 }} data-no-translate>{x.nom}</span>
                <span style={{ color: 'var(--text2)' }} data-no-translate>{x.dureeMin} min</span>
              </label>
            ))}
          </section>

          <section className="spa-liaisons">
            {!publie && <Encart>Le lien fonctionne déjà. La page indique que la réservation est fermée.</Encart>}
            {slugModifie && <Encart ton="alerte">Adresse modifiée. Enregistrez avant de partager le lien.</Encart>}

            {/* ── Le lien : rien à installer ── */}
            <div data-reglage-ancre="diffusion">
              <TitreSection>Lien de réservation</TitreSection>
              <p className="spa-note">
                À coller sur votre site, Google ou Instagram.
              </p>
              <div style={{ display: 'flex', gap: '12px 24px', alignItems: 'center', flexWrap: 'wrap', paddingTop: 8 }}>
                <div style={{ flex: '1 1 220px', minWidth: 0 }}>
                  <b style={{ display: 'block', fontSize: 'var(--t3)', fontWeight: 'var(--g3)', overflowWrap: 'anywhere' }} data-no-translate>{lienPage.replace('https://', '')}</b>
                  <div className="spa-liaison-gestes" style={{ paddingTop: 4 }}>
                    <Btn onClick={() => copier(lienPage, 'Le lien a été copié.')}>
                      <Copy size={17} strokeWidth={1.75} aria-hidden="true" /> <span>Copier le lien</span>
                    </Btn>
                    <a href={apercu} target="_blank" rel="noreferrer" className="spa-contact">
                      <ExternalLink size={17} strokeWidth={1.75} aria-hidden="true" /> <span>Voir la page</span>
                    </a>
                  </div>
                </div>
                <button type="button" onClick={telechargerQr} disabled={!qr} style={s.qr} aria-label="Télécharger le QR code de réservation">
                  {qr ? <img src={qr} alt="" width={92} height={92} style={{ display: 'block' }} /> : <QrCode size={32} strokeWidth={1.5} aria-hidden="true" />}
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 13, fontWeight: 'var(--g3)' }}>
                    <Download size={15} strokeWidth={1.75} aria-hidden="true" /> QR code
                  </span>
                </button>
              </div>
            </div>

            {/* ── Envoi à la personne qui gère le site ── */}
            <div>
              <TitreSection>Responsable du site</TitreSection>
              <p className="spa-note">
                E-mail prêt à envoyer, avec le lien et les explications.
              </p>
              <div className="spa-liaison-gestes" style={{ columnGap: 22 }}>
                <a href={lienGmail(mailWebmaster)} target="_blank" rel="noreferrer" className="spa-contact">Préparer l'e-mail dans Gmail</a>
                <a href={lienMailto(mailWebmaster)} className="spa-contact">Autre messagerie</a>
                <Btn onClick={() => copier(guide, 'Le lien du guide a été copié.')} style={{ marginInline: -8 }}>Copier le lien du guide</Btn>
              </div>
            </div>

            {/* ── Le code, pour installer soi-même ── */}
            <details>
              <summary style={{ cursor: 'pointer', fontWeight: 'var(--g3)', fontSize: 'var(--t2)', minHeight: 44, lineHeight: '44px' }}>
                Code à coller sur le site
              </summary>
              <div style={{ paddingTop: 6 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 14, flexWrap: 'wrap' }}>
                  <label htmlFor="en-ligne-couleur" style={{ color: 'var(--text2)', fontSize: 'var(--t2)' }}>Couleur du bouton</label>
                  <input id="en-ligne-couleur" type="color" value={couleur} onChange={(e) => setCouleur(e.target.value)} style={s.couleur} />
                  {couleur !== COULEUR_DEFAUT && (
                    <Btn onClick={() => setCouleur(COULEUR_DEFAUT)} style={{ marginInline: 0 }}>Couleur par défaut</Btn>
                  )}
                </div>
                <BlocCode
                  titre="Bouton « Réserver un soin »"
                  texte="Vos clients peuvent réserver sans quitter votre site."
                  code={codeBouton(form.slug, couleur)}
                  onCopier={copier}
                />
                <BlocCode
                  titre="Réservation intégrée dans une page"
                  texte="La réservation affichée directement dans une page du site."
                  code={codeIntegre(form.slug, couleur)}
                  onCopier={copier}
                />
                <a href={guide} target="_blank" rel="noreferrer" className="spa-contact">Guide d&apos;installation</a>
              </div>
            </details>
          </section>
        </div>
      </div>
    </div>
  );
}

function BlocCode({ titre, texte, code, onCopier }) {
  return (
    <div style={{ marginBottom: 18 }}>
      <b style={{ fontSize: 'var(--t2)', fontWeight: 'var(--g3)' }}>{titre}</b>
      <p className="spa-note">{texte}</p>
      <pre style={s.code} data-no-translate>{code}</pre>
      <Btn onClick={() => onCopier(code)} style={{ marginLeft: -8 }}>
        <Copy size={17} strokeWidth={1.75} aria-hidden="true" /> <span>Copier</span>
      </Btn>
    </div>
  );
}

const s = {
  // Le début de l'adresse et le champ qui la termine se touchent.
  prefixe: {
    flexShrink: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
    paddingRight: 8, color: 'var(--text2)', fontSize: 'var(--t2)',
  },
  jour: { display: 'flex', alignItems: 'flex-start', gap: '4px 12px', flexWrap: 'wrap', minWidth: 0 },
  heure: { ...st.champ, width: 'auto' },
  code: {
    margin: '6px 0 2px', padding: '12px 14px', borderRadius: 'var(--r)', overflowX: 'auto',
    background: 'var(--zone-demi)', color: 'var(--text)',
    fontFamily: 'ui-monospace, "SF Mono", Menlo, Consolas, monospace', fontSize: 12, lineHeight: 1.6,
    whiteSpace: 'pre-wrap', wordBreak: 'break-all',
  },
  couleur: { width: 44, height: 44, padding: 0, borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--champ-bord)', borderRadius: 'var(--r)', background: 'none', cursor: 'pointer' },
  // Fond blanc dans les deux thèmes : un QR code se lit sur fond clair.
  qr: {
    display: 'inline-flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 6, flexShrink: 0,
    width: 116, minHeight: 130, padding: 10, borderWidth: 0, borderRadius: 'var(--r)', cursor: 'pointer',
    background: '#ffffff', color: '#25302c', fontFamily: 'var(--font)',
  },
};
