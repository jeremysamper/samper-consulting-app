import React from 'react';
import { Btn, Panneau } from '../components/ui/index.jsx';
import { Fenetre, Options, st as fst } from '../components/ui/Fenetres.jsx';
import Interrupteur from '../modules/roles/Interrupteur.jsx';
import { notify } from '../components/toast/index.js';
import { zurichDateHeure } from '../utils/zurichTime.js';
import { adressePermanente, matriceQr, svgQr } from './dessinQr.js';
import {
  adresseMenuMaison, carteDuLien, cartesInteractives, domaineDe, etatLien, lireDestination, messageRefus, motValide, peutCreerQr,
  peutModifierQr, morceauxHistorique, typeCible, urlCarteInteractive, versMot,
} from './liensQr.js';
import {
  creerEspaceQr, creerLienQr, lireCartesInteractives, lireHistoriqueQr, lireNomsAuteurs, lireQrMaison, modifierLienQr, modifierSiteOfficiel,
} from './liensQrService.js';

const AtelierQr = React.lazy(() => import('./AtelierQr.jsx'));
const FenetreIdentite = React.lazy(() => import('./FenetreIdentite.jsx'));

// ─────────────────────────────────────────────────────────────────────────────
// Réglages > QR codes et liens > Carte digitale et QR codes (lot 1b, Q-17).
// Un QR imprimé code une adresse permanente, jouanet.com/q/<espace>/<code> ;
// sa destination se change ici, sans réimprimer. Consultant et patron de la
// maison changent la destination, le nom, désactivent et réactivent, mettent
// un lien en maintenance (page « En cours de maintenance » au scan) ; le
// consultant crée l'espace de la maison et les liens. Personne ne supprime.
// Une destination peut être une carte interactive de la maison (19.12.2026) :
// choisie par son nom, gardée en base comme adresse web (liensQr.js).
// ─────────────────────────────────────────────────────────────────────────────

const sq = {
  page: { display: 'flex', flexDirection: 'column', gap: 16, minWidth: 0 },
  entete: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' },
  texte: { fontSize: 'var(--t2)', color: 'var(--text2)', lineHeight: 1.5, margin: 0 },
  note: { fontSize: 'var(--t1)', color: 'var(--text3)', lineHeight: 1.5, margin: 0 },
  carte: { padding: '18px 20px', display: 'flex', flexDirection: 'column', gap: 14, minWidth: 0 },
  haut: { display: 'flex', gap: 16, alignItems: 'flex-start', minWidth: 0, flexWrap: 'wrap' },
  vignette: { width: 96, height: 96, flexShrink: 0, borderRadius: 'var(--r-sm)', boxSizing: 'border-box', borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--rule-soft)' },
  infos: { flex: '1 1 220px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 6 },
  nom: { fontSize: 'var(--t3)', fontWeight: 'var(--g3)', color: 'var(--text)', margin: 0, overflowWrap: 'anywhere' },
  champ: { display: 'flex', flexDirection: 'column', gap: 1, minWidth: 0 },
  etiquette: { fontSize: 'var(--t1)', color: 'var(--text3)' },
  valeur: { fontSize: 'var(--t2)', color: 'var(--text)', overflowWrap: 'anywhere' },
  domaine: { fontWeight: 'var(--g3)' },
  statut: { display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 'var(--t2)', color: 'var(--text)' },
  point: (actif) => ({ width: 8, height: 8, borderRadius: '50%', background: actif ? 'var(--success-strong)' : 'var(--text3)', flexShrink: 0 }),
  // Pastille d'alerte dite en texte coloré, comme toute étiquette de statut (« Pastilles en texte » d'app.css).
  pastilleMaintenance: { display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 'var(--t2)', fontWeight: 'var(--g2)', color: 'var(--warning-text)' },
  pointMaintenance: { width: 8, height: 8, borderRadius: '50%', background: 'var(--warning-strong)', flexShrink: 0 },
  bascule: { display: 'inline-flex', alignItems: 'center', gap: 2, minHeight: 44, paddingLeft: 14, borderRadius: 'var(--r-full)', background: 'var(--piste)', fontSize: 'var(--t2)', color: 'var(--text)', cursor: 'pointer' },
  actions: { display: 'flex', gap: 8, flexWrap: 'wrap' },
  bouton: { minHeight: 44 },
  historique: { display: 'flex', flexDirection: 'column', minWidth: 0 },
  ligneHisto: { display: 'flex', flexDirection: 'column', gap: 2, padding: '10px 0', borderBottom: '1px solid var(--rule-soft)' },
  domaineAvant: { fontSize: 'var(--t2)', color: 'var(--text)', padding: '10px 12px', borderRadius: 'var(--r)', background: 'var(--piste)', overflowWrap: 'anywhere' },
  erreur: { fontSize: 'var(--t1)', color: 'var(--danger-text)', lineHeight: 1.5 },
};

const quand = (iso) => {
  if (!iso) return '';
  const z = zurichDateHeure(iso);
  return `${z.date} à ${z.heure}`;
};

function Vignette({ espace, code }) {
  const src = React.useMemo(() => {
    const svg = svgQr(matriceQr(adressePermanente(espace, code)), { marge: 2 });
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  }, [espace, code]);
  return <img src={src} alt={`QR code ${code}`} style={sq.vignette} />;
}

// Fenêtre d'écriture : la fermeture n'est jamais bloquée pendant
// l'enregistrement ; une écriture finie après fermeture le dit par un message.
function useEcriture(onClose) {
  const [enCours, setEnCours] = React.useState(false);
  const ouvert = React.useRef(true);
  React.useEffect(() => () => { ouvert.current = false; }, []);
  const fermer = React.useCallback(() => { ouvert.current = false; onClose(); }, [onClose]);
  return { enCours, setEnCours, ouvert, fermer };
}

// cartes : les cartes interactives de la maison, null quand la lecture a échoué.
function FenetreDestination({ lien, etabId, cartes, onFait, onClose }) {
  const { enCours, setEnCours, ouvert, fermer } = useEcriture(onClose);
  const courante = carteDuLien(lien, cartes);
  const [type, setType] = React.useState(courante ? 'carte_interactive' : typeCible(lien));
  const [choix, setChoix] = React.useState(courante?.adresse || (cartes?.length === 1 ? cartes[0].adresse : ''));
  const [saisie, setSaisie] = React.useState(lien.cible_url || '');
  const [actif, setActif] = React.useState(lien.actif !== false);
  const [erreur, setErreur] = React.useState('');
  const versCarte = type === 'carte_digitale';
  const versInteractive = type === 'carte_interactive';
  const carteChoisie = versInteractive ? (cartes || []).find((c) => c.adresse === choix) || null : null;
  // Amendement D-6 : vers la carte digitale, l'adresse web reste gardée, pour revenir
  // à « Une adresse web » d'un geste.
  const lue = versCarte ? { href: lien.cible_url ?? null }
    : versInteractive ? (carteChoisie ? { href: urlCarteInteractive(carteChoisie.adresse), domaine: 'jouanet.com' } : { erreur: 'Choisissez une carte.' })
      : lireDestination(saisie);

  async function enregistrer(e) {
    e?.preventDefault();
    if (lue.erreur) { setErreur(lue.erreur); return; }
    setErreur('');
    setEnCours(true);
    const r = await modifierLienQr(lien.id, etabId, { type_cible: versInteractive ? 'url' : type, cible_url: lue.href, actif });
    setEnCours(false);
    if (r.erreur) {
      if (ouvert.current) setErreur(messageRefus(r.erreur));
      else notify(messageRefus(r.erreur), 'error');
      return;
    }
    const carteLiee = carteDuLien(r.lien, cartes);
    notify(typeCible(r.lien) === 'carte_digitale'
      ? `Le QR « ${lien.nom} » mène maintenant à la carte digitale.`
      : carteLiee
        ? `Le QR « ${lien.nom} » mène maintenant à la carte « ${carteLiee.nom} ».`
        : `Le QR « ${lien.nom} » mène maintenant à ${domaineDe(r.lien.cible_url)}.`, 'success');
    onFait(r.lien);
    if (ouvert.current) fermer();
  }

  return (
    <Fenetre id="qr-destination" titre="Modifier la destination" sousTitre={lien.nom} onClose={fermer}
      pied={(
        <>
          <button type="button" style={fst.secondaire} onClick={fermer}>{enCours ? 'Fermer' : 'Annuler'}</button>
          <button type="submit" form="qr-destination-form" style={{ ...fst.primaire, opacity: enCours || lue.erreur ? 0.65 : 1 }} disabled={enCours || Boolean(lue.erreur)}>
            {enCours ? 'Enregistrement…' : 'Enregistrer'}
          </button>
        </>
      )}>
      <form id="qr-destination-form" onSubmit={enregistrer} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <Options nom="Destination" valeur={type} onChange={(v) => { setType(v); setErreur(''); }} options={[
          { v: 'url', label: 'Une adresse web', detail: 'Le site du restaurant, une page de réservation ou toute autre adresse.' },
          { v: 'carte_interactive', label: 'Une carte interactive', detail: 'La vraie carte de la maison, en images : chaque plat ouvre sa fiche. Le téléphone choisit la langue.' },
          { v: 'carte_digitale', label: 'La carte digitale (la version en ligne)', detail: 'La carte publiée dans Cartes & Recettes, à jour de ses épuisés et de ses suggestions.' },
        ]} />
        {versInteractive ? (
          cartes === null ? (
            <div style={sq.erreur}>Les cartes interactives n'ont pas pu être lues. Vérifiez la connexion, puis rouvrez cet écran.</div>
          ) : cartes.length === 0 ? (
            <div style={sq.domaineAvant}>Aucune carte interactive pour le moment. Créez-la dans Cartes & Recettes, menu Gérer, Carte interactive.</div>
          ) : (
            <div style={fst.section}>
              <span style={fst.label}>Carte</span>
              <Options nom="Carte" valeur={choix} onChange={(v) => { setChoix(v); setErreur(''); }} options={cartes.map((c) => ({
                v: c.adresse,
                label: <span data-no-translate="">{c.nom}</span>,
                detail: c.enLigne
                  ? (c.langues > 1 ? `En ligne, en ${c.langues} langues.` : 'En ligne.')
                  : 'Pas encore en ligne. Le QR l\'ouvrira dès sa publication.',
              }))} />
            </div>
          )
        ) : versCarte ? (
          <div style={sq.domaineAvant} data-qr-vers-carte="">
            Le QR mènera à la carte digitale. Sans version en ligne, il mène à la page neutre, avec le lien du site de l'établissement.
          </div>
        ) : (
          <>
            <label style={fst.section}>
              <span style={fst.label}>Adresse de destination</span>
              <input type="url" inputMode="url" autoComplete="off" spellCheck={false} value={saisie}
                onChange={(e) => { setSaisie(e.target.value); setErreur(''); }} style={fst.champ} placeholder="https://" />
            </label>
            {lue.domaine
              ? <div style={sq.domaineAvant}>Le QR mènera à <span style={sq.domaine} data-no-translate="">{lue.domaine}</span></div>
              : saisie.trim() ? <div style={sq.erreur}>{lue.erreur}</div> : null}
          </>
        )}
        <Options nom="Statut du lien" valeur={actif ? 'actif' : 'inactif'} onChange={(v) => setActif(v === 'actif')} options={[
          { v: 'actif', label: 'Actif', detail: 'Le QR mène à cette adresse.' },
          { v: 'inactif', label: 'Désactivé', detail: "Le QR mène à une page neutre, avec le lien du site de l'établissement." },
        ]} />
        <div style={fst.remarque}>Le changement vaut dès le prochain scan. Le QR imprimé ne change pas. L'historique garde l'ancienne destination.</div>
        {erreur && <div style={sq.erreur} role="alert">{erreur}</div>}
      </form>
    </Fenetre>
  );
}

function FenetreEspace({ etabId, etablissement, espace, onFait, onClose }) {
  const { enCours, setEnCours, ouvert, fermer } = useEcriture(onClose);
  const creation = !espace;
  const [mot, setMot] = React.useState(espace?.espace || versMot(etablissement?.nom));
  const [site, setSite] = React.useState(espace?.site_officiel || '');
  const [erreur, setErreur] = React.useState('');
  const siteLu = site.trim() ? lireDestination(site) : { href: null };
  const motOk = !creation || motValide(mot);

  async function enregistrer(e) {
    e?.preventDefault();
    if (!motOk) { setErreur('Le mot doit faire 3 à 40 caractères : minuscules, chiffres et tirets, sans tiret au début ni à la fin.'); return; }
    if (siteLu.erreur) { setErreur(siteLu.erreur); return; }
    setErreur('');
    setEnCours(true);
    const r = creation ? await creerEspaceQr(etabId, mot, siteLu.href) : await modifierSiteOfficiel(etabId, siteLu.href);
    setEnCours(false);
    if (r.erreur) {
      if (ouvert.current) setErreur(messageRefus(r.erreur)); else notify(messageRefus(r.erreur), 'error');
      return;
    }
    notify(creation ? "L'espace de l'établissement est créé." : "Le site de l'établissement est enregistré.", 'success');
    onFait(r.espace);
    if (ouvert.current) fermer();
  }

  return (
    <Fenetre id="qr-espace" titre={creation ? "Créer l'espace de l'établissement" : "Site de l'établissement"} onClose={fermer}
      pied={(
        <>
          <button type="button" style={fst.secondaire} onClick={fermer}>{enCours ? 'Fermer' : 'Annuler'}</button>
          <button type="submit" form="qr-espace-form" style={{ ...fst.primaire, opacity: enCours ? 0.65 : 1 }} disabled={enCours}>{enCours ? 'Enregistrement…' : 'Enregistrer'}</button>
        </>
      )}>
      <form id="qr-espace-form" onSubmit={enregistrer} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        {creation && (
          <label style={fst.section}>
            <span style={fst.label}>Mot de l'établissement dans les adresses</span>
            <input value={mot} onChange={(e) => { setMot(e.target.value.toLowerCase()); setErreur(''); }} style={fst.champ} autoComplete="off" spellCheck={false} />
            <span style={fst.remarque}>Les QR mèneront à <span data-no-translate="">{adressePermanente(mot || '…', 'carte')}</span>. Ce mot ne pourra plus changer.</span>
          </label>
        )}
        <label style={fst.section}>
          <span style={fst.label}>Site de l'établissement (facultatif)</span>
          <input type="url" inputMode="url" value={site} onChange={(e) => { setSite(e.target.value); setErreur(''); }} style={fst.champ} placeholder="https://" autoComplete="off" spellCheck={false} />
          <span style={fst.remarque}>Proposé sur la page qui s'affiche quand un lien est désactivé.</span>
        </label>
        {erreur && <div style={sq.erreur} role="alert">{erreur}</div>}
      </form>
    </Fenetre>
  );
}

function FenetreNouveauLien({ etabId, liens, onFait, onClose }) {
  const { enCours, setEnCours, ouvert, fermer } = useEcriture(onClose);
  const [nom, setNom] = React.useState('');
  const [code, setCode] = React.useState('');
  const [codeTouche, setCodeTouche] = React.useState(false);
  const [saisie, setSaisie] = React.useState('');
  const [erreur, setErreur] = React.useState('');
  const codeFinal = codeTouche ? code : versMot(nom);
  const lue = lireDestination(saisie);

  async function enregistrer(e) {
    e?.preventDefault();
    if (!nom.trim()) { setErreur('Donnez un nom au lien.'); return; }
    if (!motValide(codeFinal)) { setErreur('Le code doit faire 3 à 40 caractères : minuscules, chiffres et tirets.'); return; }
    if (liens.some((l) => l.code === codeFinal)) { setErreur('Ce code est déjà pris. Choisissez-en un autre.'); return; }
    if (lue.erreur) { setErreur(lue.erreur); return; }
    setErreur('');
    setEnCours(true);
    const r = await creerLienQr(etabId, { code: codeFinal, nom: nom.trim(), cible_url: lue.href });
    setEnCours(false);
    if (r.erreur) {
      if (ouvert.current) setErreur(messageRefus(r.erreur)); else notify(messageRefus(r.erreur), 'error');
      return;
    }
    notify(`Le lien « ${nom.trim()} » est créé.`, 'success');
    onFait(r.lien);
    if (ouvert.current) fermer();
  }

  return (
    <Fenetre id="qr-nouveau" titre="Créer un lien" onClose={fermer}
      pied={(
        <>
          <button type="button" style={fst.secondaire} onClick={fermer}>{enCours ? 'Fermer' : 'Annuler'}</button>
          <button type="submit" form="qr-nouveau-form" style={{ ...fst.primaire, opacity: enCours ? 0.65 : 1 }} disabled={enCours}>{enCours ? 'Enregistrement…' : 'Créer'}</button>
        </>
      )}>
      <form id="qr-nouveau-form" onSubmit={enregistrer} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <label style={fst.section}>
          <span style={fst.label}>Nom</span>
          <input value={nom} maxLength={80} onChange={(e) => { setNom(e.target.value); setErreur(''); }} style={fst.champ} />
        </label>
        <label style={fst.section}>
          <span style={fst.label}>Code dans l'adresse</span>
          <input value={codeFinal} onChange={(e) => { setCode(e.target.value.toLowerCase()); setCodeTouche(true); setErreur(''); }} style={fst.champ} autoComplete="off" spellCheck={false} />
          <span style={fst.remarque}>Ce code ne pourra plus changer.</span>
        </label>
        <label style={fst.section}>
          <span style={fst.label}>Adresse de destination</span>
          <input type="url" inputMode="url" value={saisie} onChange={(e) => { setSaisie(e.target.value); setErreur(''); }} style={fst.champ} placeholder="https://" autoComplete="off" spellCheck={false} />
        </label>
        {lue.domaine && <div style={sq.domaineAvant}>Le QR mènera à <span style={sq.domaine} data-no-translate="">{lue.domaine}</span></div>}
        {erreur && <div style={sq.erreur} role="alert">{erreur}</div>}
      </form>
    </Fenetre>
  );
}

function Historique({ etabId, lien, noms }) {
  const [etat, setEtat] = React.useState({ statut: 'lecture' });
  React.useEffect(() => {
    let vivant = true;
    (async () => {
      const r = await lireHistoriqueQr(etabId, lien.id);
      if (!vivant) return;
      if (r.erreur) { setEtat({ statut: 'erreur' }); return; }
      const manquants = r.lignes.map((l) => l.par).filter((id) => id && !noms.has(id));
      const autres = manquants.length ? await lireNomsAuteurs(manquants) : new Map();
      if (vivant) setEtat({ statut: 'pret', lignes: r.lignes, autres });
    })();
    return () => { vivant = false; };
  }, [etabId, lien.id, lien.updated_at, noms]);
  if (etat.statut === 'lecture') return <p style={sq.note}>Lecture en cours</p>;
  if (etat.statut === 'erreur') return <p style={sq.note}>L'historique n'a pas pu être lu.</p>;
  if (!etat.lignes.length) return <p style={sq.note}>Aucun changement enregistré.</p>;
  const auteur = (id) => (id ? noms.get(id) || etat.autres.get(id) || "Un membre de l'équipe" : 'Mise en place');
  return (
    <div style={sq.historique}>
      {etat.lignes.map((l) => (
        <div key={l.id} style={sq.ligneHisto} data-qr-historique="">
          <span style={sq.valeur}>{morceauxHistorique(l).map((change, i) => (
            <React.Fragment key={i}>{i > 0 && ' ; '}{change.map((m, j) => (
              <React.Fragment key={j}>{j > 0 && ' '}{m.d !== undefined ? <span data-no-translate="">{m.d}</span> : <span>{m.t}</span>}</React.Fragment>
            ))}</React.Fragment>
          ))}</span>
          <span style={sq.etiquette}><span data-no-translate="">{quand(l.created_at)}</span>, <span data-no-translate="">{auteur(l.par)}</span></span>
        </div>
      ))}
    </div>
  );
}

function CarteLien({ espace, lien, etabId, cartes, peutModifier, noms, onDestination, onTelecharger, onMaj }) {
  const [histoOuvert, setHistoOuvert] = React.useState(false);
  const carteLiee = carteDuLien(lien, cartes);
  const adresse = adressePermanente(espace.espace, lien.code);
  const etat = etatLien(lien);
  const [enCours, setEnCours] = React.useState(false);
  async function basculerMaintenance() {
    if (enCours) return;
    const voulu = !lien.maintenance;
    setEnCours(true);
    const r = await modifierLienQr(lien.id, etabId, { maintenance: voulu });
    setEnCours(false);
    if (r.erreur) { notify(messageRefus(r.erreur), 'error'); return; }
    onMaj(r.lien);
    notify(voulu
      ? `Le QR « ${lien.nom} » affiche maintenant « En cours de maintenance ».`
      : `Le QR « ${lien.nom} » mène de nouveau à sa destination.`, 'success');
  }
  async function copier() {
    try {
      await navigator.clipboard.writeText(adresse);
      notify('Le lien est copié.', 'success');
    } catch {
      notify("Le lien n'a pas pu être copié. Sélectionnez-le à la main.", 'warning');
    }
  }
  const auteur = lien.updated_by ? noms.get(lien.updated_by) || "Un membre de l'équipe" : 'Mise en place';
  return (
    <Panneau style={sq.carte}>
      <div style={sq.haut} data-qr-lien={lien.code}>
        <Vignette espace={espace.espace} code={lien.code} />
        <div style={sq.infos}>
          <h3 style={sq.nom}><span data-no-translate="">{lien.nom}</span></h3>
          {etat === 'maintenance'
            ? <span style={sq.pastilleMaintenance} data-qr-etat="maintenance"><span aria-hidden="true" style={sq.pointMaintenance} />En maintenance</span>
            : <span style={sq.statut} data-qr-etat={etat}><span aria-hidden="true" style={sq.point(etat === 'actif')} />{etat === 'actif' ? 'Actif' : 'Désactivé'}</span>}
          <div style={sq.champ}>
            <span style={sq.etiquette}>Adresse imprimée</span>
            <span style={sq.valeur} data-no-translate="">{adresse}</span>
          </div>
          <div style={sq.champ}>
            <span style={sq.etiquette}>Destination</span>
            {typeCible(lien) === 'carte_digitale' ? (
              <>
                <span style={sq.valeur}><span style={sq.domaine}>La carte digitale</span></span>
                <span style={{ ...sq.note, overflowWrap: 'anywhere' }} data-no-translate="">{adresseMenuMaison(espace.espace)}</span>
              </>
            ) : carteLiee ? (
              <>
                <span style={sq.valeur}><span style={sq.domaine}>Carte interactive :</span> <span data-no-translate="">{carteLiee.nom}</span></span>
                {!carteLiee.enLigne && <span style={sq.note}>Pas encore en ligne : le QR l'ouvrira dès sa publication.</span>}
                <span style={{ ...sq.note, overflowWrap: 'anywhere' }} data-no-translate="">{lien.cible_url}</span>
              </>
            ) : (
              <>
                <span style={sq.valeur}><span style={sq.domaine} data-no-translate="">{domaineDe(lien.cible_url)}</span></span>
                <span style={{ ...sq.note, overflowWrap: 'anywhere' }} data-no-translate="">{lien.cible_url}</span>
              </>
            )}
          </div>
          <span style={sq.etiquette}>Modifié le <span data-no-translate="">{quand(lien.updated_at)}</span> par <span data-no-translate="">{auteur}</span></span>
        </div>
      </div>
      <div style={sq.actions}>
        {peutModifier && <Btn onClick={() => onDestination(lien)} style={sq.bouton}>Modifier la destination</Btn>}
        {peutModifier && (
          <label style={sq.bascule} data-qr-maintenance="">
            <span>En maintenance</span>
            <Interrupteur checked={lien.maintenance === true} disabled={enCours} onChange={basculerMaintenance} label="En maintenance" />
          </label>
        )}
        <Btn onClick={copier} style={sq.bouton}>Copier le lien</Btn>
        <Btn onClick={() => onTelecharger(lien)} style={sq.bouton}>Télécharger</Btn>
        <Btn onClick={() => window.open(`${adresse}?essai`, '_blank', 'noopener')} style={sq.bouton}>Tester</Btn>
        <Btn variant="tab" onClick={() => setHistoOuvert((v) => !v)} style={sq.bouton} ariaLabel={histoOuvert ? "Masquer l'historique" : "Afficher l'historique"}>
          {histoOuvert ? "Masquer l'historique" : 'Historique'}
        </Btn>
      </div>
      {histoOuvert && <Historique etabId={etabId} lien={lien} noms={noms} />}
    </Panneau>
  );
}

export default function EcranQr({ user, etablissement }) {
  const etabId = etablissement?.id || null;
  const role = user?.role;
  const peutModifier = peutModifierQr(role);
  const peutCreer = peutCreerQr(role);
  const [etat, setEtat] = React.useState({ statut: 'lecture' });
  const [noms, setNoms] = React.useState(() => new Map());
  const [fenetre, setFenetre] = React.useState(null);
  // Cartes interactives de la maison : null tant qu'elles ne sont pas lues.
  const [cartes, setCartes] = React.useState(null);

  const lire = React.useCallback(async () => {
    if (!etabId) return;
    setEtat({ statut: 'lecture' });
    const [r, c] = await Promise.all([lireQrMaison(etabId), lireCartesInteractives(etabId)]);
    setCartes(c.erreur ? null : cartesInteractives(c.cartes));
    if (r.erreur) { setEtat({ statut: 'erreur' }); return; }
    setEtat({ statut: 'pret', espace: r.espace, liens: r.liens });
    setNoms(await lireNomsAuteurs(r.liens.map((l) => l.updated_by)));
  }, [etabId]);
  React.useEffect(() => { lire(); }, [lire]);

  const majLien = (lien) => {
    setEtat((p) => ({ ...p, liens: p.liens.some((l) => l.id === lien.id) ? p.liens.map((l) => (l.id === lien.id ? lien : l)) : [...p.liens, lien] }));
    if (lien.updated_by && !noms.has(lien.updated_by)) lireNomsAuteurs([lien.updated_by]).then((n) => setNoms((p) => new Map([...p, ...n])));
  };
  const fermer = React.useCallback(() => setFenetre(null), []);

  if (!etabId) return <p style={sq.texte}>Choisissez un établissement.</p>;
  if (etat.statut === 'lecture') return <p style={sq.texte}>Lecture en cours</p>;
  if (etat.statut === 'erreur') {
    return (
      <Panneau style={sq.carte}>
        <p style={sq.texte}>Les QR codes n'ont pas pu être lus. Vérifiez la connexion puis réessayez.</p>
        <div><Btn onClick={lire} style={sq.bouton}>Réessayer</Btn></div>
      </Panneau>
    );
  }

  const { espace, liens } = etat;
  return (
    <div style={sq.page} data-ecran-qr="">
      <div style={sq.entete}>
        <p style={sq.texte}>
          Chaque QR imprimé mène à une adresse qui ne change jamais. Vous choisissez ici où elle conduit, sans réimprimer.
        </p>
        {peutCreer && espace && <Btn variant="primary" onClick={() => setFenetre({ type: 'nouveau' })} style={sq.bouton}>Créer un lien</Btn>}
      </div>

      {!espace ? (
        <Panneau style={sq.carte}>
          <p style={sq.texte}>Aucun QR permanent pour cet établissement.</p>
          {peutCreer
            ? <div><Btn variant="primary" onClick={() => setFenetre({ type: 'espace' })} style={sq.bouton}>Créer l'espace de l'établissement</Btn></div>
            : <p style={sq.note}>Le consultant les met en place.</p>}
        </Panneau>
      ) : (
        <>
          {liens.length === 0 && (
            <Panneau style={sq.carte}><p style={sq.texte}>Aucun lien pour le moment.</p></Panneau>
          )}
          {liens.map((l) => (
            <CarteLien key={l.id} espace={espace} lien={l} etabId={etabId} cartes={cartes} peutModifier={peutModifier} noms={noms}
              onDestination={(lien) => setFenetre({ type: 'destination', lien })}
              onTelecharger={(lien) => setFenetre({ type: 'atelier', lien })} onMaj={majLien} />
          ))}
          <p style={sq.note}>
            Site de l'établissement : <span data-no-translate="">{espace.site_officiel ? domaineDe(espace.site_officiel) : 'aucun'}</span>
          </p>
          {peutModifier && (
            <div style={sq.actions}>
              <Btn onClick={() => setFenetre({ type: 'espace' })} style={sq.bouton}>Modifier le site de l'établissement</Btn>
              <Btn onClick={() => setFenetre({ type: 'identite' })} style={sq.bouton}>Apparence de la carte digitale</Btn>
            </div>
          )}
        </>
      )}

      {fenetre?.type === 'destination' && <FenetreDestination lien={fenetre.lien} etabId={etabId} cartes={cartes} onFait={majLien} onClose={fermer} />}
      {fenetre?.type === 'espace' && (
        <FenetreEspace etabId={etabId} etablissement={etablissement} espace={espace} onClose={fermer}
          onFait={(e) => setEtat((p) => ({ ...p, espace: e }))} />
      )}
      {fenetre?.type === 'nouveau' && <FenetreNouveauLien etabId={etabId} liens={liens} onFait={majLien} onClose={fermer} />}
      {fenetre?.type === 'identite' && (
        <React.Suspense fallback={null}>
          <FenetreIdentite etabId={etabId} espace={espace} nomMaison={etablissement?.nom} couleurMaison={etablissement?.couleur} onClose={fermer}
            onFait={(e) => setEtat((p) => ({ ...p, espace: e }))} />
        </React.Suspense>
      )}
      {fenetre?.type === 'atelier' && (
        <React.Suspense fallback={null}>
          <AtelierQr espace={espace.espace} lien={fenetre.lien} onClose={fermer} />
        </React.Suspense>
      )}
    </div>
  );
}
