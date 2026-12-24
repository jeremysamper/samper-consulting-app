import React from 'react';
import { Btn } from '../../../components/ui/index.jsx';
import { notify } from '../../../components/toast/index.js';
import { pdfUtils } from '../../../services/pdf.js';
import { REGLAGES_QR_DEFAUT, ecrireReglagesQr, lireReglagesQr } from '../../../services/commandeQrService.js';
import { PLAGES_MAX, aleaSlug, estAdresseDemo, plageValide, slugDepuisNom } from '../../../commande/regles.js';
import { estDirection } from '../../comptabilite/gardesCompta.js';
import Interrupteur from '../../roles/Interrupteur.jsx';
import { Ligne, ui } from '../../compte/sections/reglagesUi.jsx';
import QrLien from './QrLien.jsx';

// ─────────────────────────────────────────────────────────────────────────────
// Réglages de la caisse, onglet « Commande par QR » (lot L3, 22.11.2026).
//
// La direction (consultant, patron : la base refuse les autres rôles) y règle
// la commande de boissons par QR : active ou non, les catégories de caisse
// ouvertes au QR, les plages horaires (heure de Zurich, tous les jours), et le
// QR fixe de l'établissement, à afficher ou imprimer. Les autres rôles qui
// ouvrent les réglages de la caisse voient l'état sans pouvoir le changer.
//
// Chaque geste écrit tout de suite ; une écriture refusée remet l'écran dans
// l'état d'avant. L'adresse /commande/<adresse> se crée à la première mise en
// route, tirée du nom de la maison et d'un suffixe au hasard. « Changer
// l'adresse » en tire une autre : les QR déjà imprimés ne marchent plus.
// Les noms de catégories et l'adresse sont des données : data-no-translate.
//
// Lot 3 de la carte par QR (02.12.2026) : deux gestes de la carte ouverte par
// le QR d'une table, « Appel du serveur » et « Demande d'addition », éteints
// d'origine. L'appel arrive à l'accueil de la caisse.
// ─────────────────────────────────────────────────────────────────────────────

// « 17 h 00 » : l'heure d'une plage, dans son propre nœud.
const heureLisible = (hhmm) => `${Number(String(hhmm).slice(0, 2))} h ${String(hhmm).slice(3, 5)}`;

// Les deux gestes de la table, dans l'ordre de la carte.
const GESTES_CARTE = [
  { cle: 'appel_serveur', libelle: 'Appel du serveur depuis la carte', aide: "Un bouton sur la carte de la table. L’appel arrive en caisse et sur le plan." },
  { cle: 'demande_addition', libelle: "Demande d’addition depuis la carte", aide: 'Un bouton pour demander à payer.' },
];

export default function SectionCommandeQr({ etablissementId, nomEtablissement, categories = [], role }) {
  const peutEcrire = estDirection(role);
  const [etat, setEtat] = React.useState('lecture'); // lecture | lue | echec
  const [reglages, setReglages] = React.useState(REGLAGES_QR_DEFAUT);
  const [occupe, setOccupe] = React.useState(false);
  const [changerAdresse, setChangerAdresse] = React.useState(false);

  const lire = React.useCallback(async () => {
    if (!etablissementId) return;
    setEtat('lecture');
    const { data, error } = await lireReglagesQr(etablissementId);
    if (error) { setEtat('echec'); return; }
    setReglages(data);
    setEtat('lue');
  }, [etablissementId]);
  React.useEffect(() => { lire(); }, [lire]);

  const maison = React.useMemo(
    () => [...(categories || [])].sort((a, b) => (a.ordre - b.ordre) || String(a.nom).localeCompare(String(b.nom))),
    [categories],
  );

  async function ecrire(partiel, { tentatives = 2 } = {}) {
    if (!peutEcrire || occupe) return false;
    const avant = reglages;
    const apres = { ...avant, ...partiel };
    setReglages(apres);
    setOccupe(true);
    try {
      const { data, error, code } = await ecrireReglagesQr(etablissementId, apres);
      if (error) {
        // Adresse déjà prise (très rare) : on en tire une autre.
        if (code === '23505' && partiel.slug && tentatives > 0) {
          setOccupe(false);
          return ecrire({ ...partiel, slug: slugDepuisNom(nomEtablissement, aleaSlug()) }, { tentatives: tentatives - 1 });
        }
        setReglages(avant);
        notify(error, 'error');
        return false;
      }
      setReglages({ ...REGLAGES_QR_DEFAUT, ...data });
      return true;
    } finally {
      setOccupe(false);
    }
  }

  function basculerActif(actif) {
    if (actif && !reglages.slug) return ecrire({ actif, slug: slugDepuisNom(nomEtablissement, aleaSlug()) });
    return ecrire({ actif });
  }

  function basculerCategorie(id) {
    const liste = reglages.categories || [];
    ecrire({ categories: liste.includes(id) ? liste.filter((x) => x !== id) : [...liste, id] });
  }

  const [nouvelle, setNouvelle] = React.useState({ de: '17:00', a: '23:00' });
  function ajouterPlage() {
    if (!plageValide(nouvelle)) { notify("Le début et la fin d’une plage doivent différer.", 'warning'); return; }
    ecrire({ plages: [...(reglages.plages || []), { ...nouvelle }] });
  }
  function retirerPlage(i) {
    ecrire({ plages: (reglages.plages || []).filter((_, j) => j !== i) });
  }

  const adresse = reglages.slug ? `${window.location.origin}/commande/${reglages.slug}` : null;
  // Démo publique : l'adresse « demo » mène à la carte de la démo, sans base ;
  // elle ne se change pas.
  const adresseDemo = estAdresseDemo(reglages.slug);

  async function copier() {
    try {
      await navigator.clipboard.writeText(adresse);
      notify('L’adresse a été copiée.', 'success');
    } catch {
      notify("La copie n’a pas abouti : sélectionnez l’adresse à la main.", 'warning');
    }
  }

  function imprimer() {
    pdfUtils.printElement('commande-qr-affiche', 'QR de commande', { noHeader: true });
  }

  if (etat === 'lecture') return <p className="phrase">Nous chargeons les réglages du QR…</p>;
  if (etat === 'echec') {
    return (
      <div className="regl-gestes"><p className="phrase" data-ton="danger">Nous n’avons pas pu récupérer les réglages du QR code.</p><Btn onClick={lire}>Réessayer</Btn></div>
    );
  }

  const ouvertes = new Set(reglages.categories || []);
  return (
    <div style={ui.liste} data-reglages-commande-qr="">
      <p className="phrase">
        Le client scanne le QR et commande depuis son téléphone. La commande arrive en caisse, à valider.
      </p>
      {!peutEcrire && <p className="phrase">Seule la direction peut modifier ces réglages.</p>}

      <Ligne
        titre="Commande par QR"
        aide={!reglages.actif && adresse ? 'Si vous désactivez cette option, le QR code invite vos clients à commander auprès de l’équipe.' : null}
      >
        <Interrupteur checked={Boolean(reglages.actif)} disabled={!peutEcrire || occupe} onChange={() => basculerActif(!reglages.actif)} label="Commande par QR" />
      </Ligne>

      <Ligne
        colonne titre="Catégories ouvertes au QR"
        aide="Boissons : QR de l’établissement. Plats : carte de la table. Un produit épuisé n’est jamais proposé."
      >
        {maison.length === 0 ? (
          <p className="phrase">Créez d’abord les catégories de la caisse, puis ouvrez ici les boissons.</p>
        ) : (
          <div className="cases" role="group" aria-label="Catégories ouvertes au QR">
            {maison.map((c) => (
              <label key={c.id}>
                <input type="checkbox" checked={ouvertes.has(c.id)} disabled={!peutEcrire || occupe} onChange={() => basculerCategorie(c.id)} />
                <span data-no-translate="">{c.nom}</span>
              </label>
            ))}
          </div>
        )}
      </Ligne>

      <Ligne
        colonne titre="Heures d'ouverture"
        aide={(reglages.plages || []).length === 0
          ? 'À toute heure, tant que la commande par QR est active.'
          : 'Chaque jour, heure de Zurich. Une plage peut passer minuit, de 18 h à 1 h par exemple.'}
      >
        {(reglages.plages || []).length > 0 && (
          <ul style={s.plages}>
            {reglages.plages.map((p, i) => (
              <li key={`${p.de}-${p.a}-${i}`} style={s.plage}>
                <span>
                  <span>de</span> <span data-no-translate="">{heureLisible(p.de)}</span>{' '}
                  <span>à</span> <span data-no-translate="">{heureLisible(p.a)}</span>
                </span>
                {peutEcrire && <Btn onClick={() => retirerPlage(i)} disabled={occupe}>Retirer</Btn>}
              </li>
            ))}
          </ul>
        )}
        {peutEcrire && (reglages.plages || []).length < PLAGES_MAX && (
          <div style={s.rang}>
            <label style={s.heure}>
              <span>De</span>
              <input type="time" value={nouvelle.de} onChange={(e) => setNouvelle((n) => ({ ...n, de: e.target.value }))} style={s.champ} />
            </label>
            <label style={s.heure}>
              <span>à</span>
              <input type="time" value={nouvelle.a} onChange={(e) => setNouvelle((n) => ({ ...n, a: e.target.value }))} style={s.champ} />
            </label>
            <Btn onClick={ajouterPlage} disabled={occupe}>Ajouter une plage</Btn>
          </div>
        )}
      </Ligne>

      {GESTES_CARTE.map((g) => (
        <div key={g.cle} data-geste-carte={g.cle}>
          <Ligne titre={g.libelle} aide={g.aide}>
            <Interrupteur checked={Boolean(reglages[g.cle])} disabled={!peutEcrire || occupe} onChange={() => ecrire({ [g.cle]: !reglages[g.cle] })} label={g.libelle} />
          </Ligne>
        </div>
      ))}

      <Ligne
        colonne titre="QR de l'établissement"
        aide={!adresse ? 'Le QR apparaît à la première mise en route de la commande.'
          : changerAdresse ? <span style={{ color: 'var(--warning-text)' }}>Pensez à remplacer les QR codes que vous avez déjà imprimés. Ils ne fonctionneront plus.</span>
            : 'À afficher au bar ou sur les tables.'}
      >
      {adresse && (
        <>
          <section id="commande-qr-affiche" data-cadre="" style={s.affiche}>
            <p style={s.afficheNom} data-no-translate="">{nomEtablissement}</p>
            <QrLien texte={adresse} label="QR de commande" />
            <p style={s.afficheTexte}>Scannez pour commander vos boissons</p>
            <p style={s.adresse} data-no-translate="">{adresse}</p>
          </section>
          <div style={s.gestes}>
            {changerAdresse ? (
              <>
                <Btn
                  variant="danger"
                  onClick={async () => { setChangerAdresse(false); await ecrire({ slug: slugDepuisNom(nomEtablissement, aleaSlug()) }); }}
                  disabled={occupe}
                >
                  Confirmer le changement
                </Btn>
                <Btn onClick={() => setChangerAdresse(false)}>Garder l'adresse</Btn>
              </>
            ) : (
              <>
                <Btn onClick={imprimer}>Imprimer le QR</Btn>
                <Btn onClick={copier}>Copier l'adresse</Btn>
                {peutEcrire && !adresseDemo && <Btn onClick={() => setChangerAdresse(true)} disabled={occupe}>Changer l'adresse</Btn>}
              </>
            )}
          </div>
        </>
      )}
      </Ligne>
    </div>
  );
}

const s = {
  rang: { display: 'flex', flexWrap: 'wrap', gap: '8px 14px', alignItems: 'center' },
  gestes: { display: 'flex', flexWrap: 'wrap', gap: '0 18px', alignItems: 'center', paddingTop: 10 },
  plages: { listStyle: 'none', margin: '0 0 8px', padding: 0, display: 'flex', flexDirection: 'column' },
  plage: {
    display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 44, maxWidth: 360,
    fontSize: 'var(--t2)', color: 'var(--text)', fontVariantNumeric: 'tabular-nums',
  },
  heure: { display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 'var(--t2)', color: 'var(--text2)' },
  champ: {
    minHeight: 44, minWidth: 120, padding: '0 10px', borderRadius: 'var(--r)', boxSizing: 'border-box',
    borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--champ-bord)', background: 'var(--surface)',
    color: 'var(--text)', fontFamily: 'var(--font-num)', fontSize: 'var(--t2)',
  },
  affiche: {
    display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10, padding: '20px 24px',
    background: 'var(--zone)', borderRadius: 'var(--r-lg)', boxShadow: 'var(--sh)',
    borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--rule-soft)', width: 'fit-content', maxWidth: '100%', boxSizing: 'border-box',
  },
  afficheNom: { margin: 0, fontSize: 'var(--t4)', fontWeight: 'var(--g2)', color: 'var(--text)', textAlign: 'center' },
  afficheTexte: { margin: 0, fontSize: 'var(--t3)', color: 'var(--text)', textAlign: 'center' },
  adresse: { margin: 0, fontSize: 'var(--t1)', color: 'var(--text2)', textAlign: 'center', overflowWrap: 'anywhere' },
};
