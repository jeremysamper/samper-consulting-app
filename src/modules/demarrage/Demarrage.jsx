import React from 'react';
import { Btn } from '../../components/ui/index.jsx';
import { notify } from '../../components/toast/index.js';
import { getPermissionsForRole } from '../../data/demoData.js';
import { confirmLegacy } from '../../legacy/legacyApi.js';
import { dbService } from '../../services/dbService.js';
import { ouvrirCompte } from '../../services/navigationService.js';
import { messageErreur } from '../../utils/messageErreur.js';
import { etabToggleableModules, isModuleActiveForEtab, isPageActiveForEtab, navItems, peutLireFichesParIA } from '../moduleConfig.js';
import { EVENEMENT_DEMARRAGE } from './CarteDemarrage.jsx';
import { lireMiseEnRoute, marquerEtapes } from './demarrageService.js';
import { chargerExemple, effacerExemple, telechargerModele } from './exempleService.js';
import { prendreDemandeParcours } from './configurationService.js';
import PremiereConfiguration from './PremiereConfiguration.jsx';
import { useMenuConfig } from '../../hooks/useMenuConfig.js';

// L'importeur de recettes lit aussi les photos par l'IA : ouvert au patron
// depuis le 18.11.2026 (décision de Jérémy, lot A1), comme au consultant.
// La page elle-même ne s'ouvre qu'à eux deux (peutOuvrirDemarrage).
const ImportLauncher = React.lazy(() => import('../recettes/import/ImportLauncher.jsx'));

// ─────────────────────────────────────────────────────────────────────────────
// Page « Mise en route » (hors menu, consultant et patron) : d'abord la
// première configuration (PremiereConfiguration, quatre étapes), que l'on passe
// ou reprend quand on veut, puis les premiers contenus, cinq étapes, une
// action en deux gestes au plus pour chacune. On y arrive par la carte du
// tableau de bord. Les étapes 2 à 4 se constatent dans les données
// (demarrageService) ; l'étape 1 se confirme ; « Terminer la mise en route »
// écrit la ligne « termine » à tout moment.
//
// Le type d'établissement, les modules et l'équipe restent dans les mains du
// consultant (Compte, Paramètres) tant que le patron n'y a pas accès.
// ─────────────────────────────────────────────────────────────────────────────

export default function Demarrage({ user, etablissement, setPage }) {
  const etabId = etablissement?.id || null;
  const consultant = user?.role === 'consultant';
  const perms = getPermissionsForRole(user?.role);
  const [etat, setEtat] = React.useState({ status: 'loading' });
  const [enCours, setEnCours] = React.useState(null);
  const [importOuvert, setImportOuvert] = React.useState(false);
  const { maisonBrut, lu } = useMenuConfig({ etabId, userId: user?.id });
  const configuree = Boolean(maisonBrut?.configuration?.le);
  const [parcours, setParcours] = React.useState(false);
  // La page reste montée : la demande des réglages se lit à chaque affichage.
  React.useEffect(() => { if (prendreDemandeParcours()) setParcours(true); });

  const relire = React.useCallback(async () => {
    if (!etabId) return;
    try {
      const e = await lireMiseEnRoute(etabId);
      setEtat({ status: 'ready', etabId, ...e });
    } catch (err) {
      setEtat((prec) => ({ ...prec, status: 'error', erreur: messageErreur(err, 'mise en route', "Nous n’avons pas pu afficher les étapes de la mise en route.") }));
    }
  }, [etabId]);

  React.useEffect(() => { setEtat({ status: 'loading' }); relire(); }, [relire]);

  const signaler = () => window.dispatchEvent(new CustomEvent(EVENEMENT_DEMARRAGE));

  const agir = async (cle, action) => {
    setEnCours(cle);
    try {
      await action();
      await relire();
      signaler();
    } catch (err) {
      notify(messageErreur(err, 'mise en route'), 'error');
    } finally {
      setEnCours(null);
    }
  };

  const peutOuvrir = (page) => {
    if (typeof setPage !== 'function' || !isPageActiveForEtab(etablissement, page)) return false;
    const permKey = navItems.find((item) => item.id === page)?.permKey || page;
    return perms[permKey] !== false;
  };

  const terminer = () => {
    if (etat.registre?.length && !confirmLegacy("Terminer la mise en route ? Vous garderez les exemples. Jouanet ne proposera plus cette étape.")) return;
    agir('termine', async () => {
      await marquerEtapes(etabId, ['termine']);
      if (typeof setPage === 'function') setPage('dashboard');
    });
  };

  const modele = (nom) => {
    telechargerModele(nom).catch((err) => notify(messageErreur(err, 'modèle Excel'), 'error'));
  };

  const charger = () => agir('exemple', async () => {
    const { echecs } = await chargerExemple(etabId);
    notify(echecs ? "Une partie de l’exemple n’a pas pu être chargée. Vous pouvez réessayer." : "Les données d’exemple sont prêtes. Vous pouvez les découvrir.", echecs ? 'warning' : 'success');
  });

  const effacer = () => {
    if (!confirmLegacy("Supprimer les recettes, la carte et les produits d’exemple ? Vos propres données seront conservées.")) return;
    agir('exemple', async () => {
      const { restes } = await effacerExemple(etabId);
      notify(restes ? "Vous utilisez déjà une partie de l’exemple ailleurs. Nous avons conservé ces éléments." : "Les données d’exemple ont été supprimées.", restes ? 'warning' : 'success');
    });
  };

  const pret = etat.status === 'ready' || (etat.status === 'error' && etat.faites);
  const faites = etat.faites || new Set();
  // Règle S1 : une seule action principale, celle de la prochaine étape à faire.
  // Tant que la configuration n'est pas faite, c'est elle.
  const principale = lu && !configuree ? null : ['etablissement', 'recettes', 'catalogue', 'planning', 'exemple'].find((e) => !faites.has(e)) || null;
  const modules = etabToggleableModules.filter((item) => isModuleActiveForEtab(etablissement, item.permKey));

  if (parcours && etat.status !== 'loading') {
    return (
      <PremiereConfiguration
        user={user} etablissement={etablissement} neuf={!etat.termine && !configuree}
        onFermer={() => setParcours(false)}
        onFini={(page) => { setParcours(false); relire(); signaler(); if (typeof setPage === 'function') setPage(page); }}
      />
    );
  }

  return (
    <div style={s.page}>
      <header>
        <div style={s.numero} data-no-translate>{etablissement?.nom || ''}</div>
        <h2 style={s.titre}>Mise en route</h2>
        <p style={s.intro}>Comptez une ou deux actions pour chacune des cinq étapes.</p>
      </header>

      {lu && (
        <section style={s.configuration} aria-labelledby="demarrage-configuration">
          <div style={{ minWidth: 0, flex: '1 1 280px' }}>
            <h3 id="demarrage-configuration" style={s.etapeTitre}>Configurer l'établissement</h3>
            <p style={s.texte}>{configuree ? 'Tout est prêt. Vous pouvez modifier vos réglages à tout moment.' : "En moins de cinq minutes, choisissez vos priorités, modules et espaces. Vous pouvez reprendre plus tard."}</p>
          </div>
          <Btn variant={configuree ? undefined : 'primary'} onClick={() => setParcours(true)}>{configuree ? 'Revoir' : 'Commencer ou reprendre'}</Btn>
        </section>
      )}

      {etat.status === 'loading' && <p style={s.info} aria-live="polite">Nous chargeons la mise en route…</p>}
      {etat.status === 'error' && (
        <div style={s.erreur} role="alert">
          <span>{etat.erreur}</span>
          <Btn small onClick={relire}>Réessayer</Btn>
        </div>
      )}

      {pret && etat.termine && (
        <div style={s.termine}>
          <span>Vous avez terminé la mise en route de cet établissement.</span>
          {typeof setPage === 'function' && <Btn small onClick={() => setPage('dashboard')}>Tableau de bord</Btn>}
        </div>
      )}

      {pret && (
        <ol style={s.liste}>
          <Etape numero={1} titre="Établissement" fait={faites.has('etablissement')}>
            <p style={s.texte}>
              Type : <span>{etablissement?.type || 'non renseigné'}</span>.
              {' '}Modules actifs :{' '}
              {modules.map((item, i) => (
                <React.Fragment key={item.id}>{i ? ', ' : ''}<span>{item.label}</span></React.Fragment>
              ))}
              .
            </p>
            {!consultant && <p style={s.texte}>Votre consultant a fait ce réglage pour vous.</p>}
            <div style={s.actions}>
              {consultant && <Btn onClick={() => ouvrirCompte('parametres')}>Ouvrir les réglages</Btn>}
              {!faites.has('etablissement') && (
                <Btn variant={principale === 'etablissement' ? 'primary' : undefined} disabled={enCours === 'etablissement'} onClick={() => agir('etablissement', () => marquerEtapes(etabId, ['etablissement']))}>
                  Valider
                </Btn>
              )}
            </div>
          </Etape>

          <Etape numero={2} titre="Recettes" fait={faites.has('recettes')}>
            <p style={s.texte}>Ajoutez une photo de vos fiches, un fichier Excel ou un PDF. Vérifiez le résultat avant d’enregistrer.</p>
            <p style={s.texte}>Ajoutez une seule fiche pour valider cette étape.</p>
            <div style={s.actions}>
              <Btn variant={principale === 'recettes' ? 'primary' : undefined} onClick={() => setImportOuvert(true)}>Importer des fiches</Btn>
              {peutOuvrir('cartes') && <Btn onClick={() => setPage('cartes')}>Ouvrir Cartes & Recettes</Btn>}
              <Btn onClick={() => modele('modele-recettes.xlsx')}>Modèle Excel des recettes</Btn>
            </div>
          </Etape>

          <Etape numero={3} titre="Catalogue" fait={faites.has('catalogue')}>
            <p style={s.texte}>Un seul produit suffit. Dans le catalogue, choisissez « Importer », puis « Fichier Excel ».</p>
            <div style={s.actions}>
              {peutOuvrir('catalogue')
                ? <Btn variant={principale === 'catalogue' ? 'primary' : undefined} onClick={() => setPage('catalogue')}>Ouvrir le catalogue</Btn>
                : <span style={s.texte}>Le catalogue n’est pas activé pour votre établissement.</span>}
              <Btn onClick={() => modele('modele-catalogue.xlsx')}>Modèle Excel du catalogue</Btn>
            </div>
          </Etape>

          <Etape numero={4} titre="Planning" fait={faites.has('planning')}>
            <p style={s.texte}>Un seul horaire suffit. Dans le planning, choisissez « Faire le planning », puis la semaine suivante.</p>
            <div style={s.actions}>
              {peutOuvrir('planning')
                ? <Btn variant={principale === 'planning' ? 'primary' : undefined} onClick={() => setPage('planning')}>Ouvrir le planning</Btn>
                : <span style={s.texte}>Le planning n’est pas activé pour votre établissement.</span>}
            </div>
          </Etape>

          <Etape numero={5} titre="Données d'exemple" fait={faites.has('exemple')} dernier>
            <p style={s.texte}>Testez Jouanet avec douze recettes, une carte et trente produits. Vous pourrez retirer ces exemples sans perdre vos données.</p>
            <div style={s.actions}>
              {etat.registre?.length
                ? <Btn variant="danger" disabled={enCours === 'exemple'} onClick={effacer}>Effacer l'exemple</Btn>
                : <Btn variant={principale === 'exemple' ? 'primary' : undefined} disabled={enCours === 'exemple'} onClick={charger}>Charger l'exemple</Btn>}
              {enCours === 'exemple' && <span style={s.texte} aria-live="polite">Un instant…</span>}
            </div>
          </Etape>
        </ol>
      )}

      {pret && !etat.termine && (
        <footer style={s.pied}>
          <Btn disabled={enCours === 'termine'} onClick={terminer}>Terminer la mise en route</Btn>
          <span style={s.texte}>Vous pouvez retirer « Mise en route » de votre tableau de bord.</span>
        </footer>
      )}

      {importOuvert && (
        <React.Suspense fallback={null}>
          <ImportLauncher
            etabId={etabId}
            legacySB={dbService.getBridge()}
            user={user}
            iaPermise={peutLireFichesParIA(user)}
            onClose={() => setImportOuvert(false)}
            onImported={() => { relire(); signaler(); }}
          />
        </React.Suspense>
      )}
    </div>
  );
}

function Etape({ numero, titre, fait, dernier, children }) {
  return (
    <li style={dernier ? { ...s.etape, borderBottom: 'none' } : s.etape}>
      <div style={s.etapeTete}>
        <div style={{ minWidth: 0 }}>
          <div style={s.numero}>Étape <span>{numero}</span></div>
          <h3 style={s.etapeTitre}>{titre}</h3>
        </div>
        <span style={fait ? s.fait : s.aFaire}>{fait ? 'Fait' : 'À faire'}</span>
      </div>
      {children}
    </li>
  );
}

const s = {
  page: { display: 'flex', flexDirection: 'column', gap: 24, maxWidth: 880, margin: '0 auto', width: '100%', minWidth: 0 },
  titre: { margin: 0, fontFamily: 'var(--font)', fontWeight: 'var(--g2)', fontSize: 'var(--t6)', lineHeight: 1.2, color: 'var(--text)' },
  intro: { margin: '6px 0 0', fontSize: 'var(--t2)', lineHeight: 1.55, color: 'var(--text2)' },
  info: { margin: 0, fontSize: 'var(--t2)', color: 'var(--text2)' },
  erreur: { display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', padding: '12px 16px', borderRadius: 'var(--r)', background: 'var(--danger-bg-soft)', color: 'var(--danger-text)', fontSize: 'var(--t2)' },
  termine: { display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', padding: '12px 16px', borderRadius: 'var(--r)', background: 'var(--success-bg-soft)', color: 'var(--success-text)', fontSize: 'var(--t2)' },
  liste: {
    listStyle: 'none', margin: 0, padding: '4px 24px', background: 'var(--zone)', borderRadius: 'var(--r-lg)',
    boxShadow: 'inset 0 0 0 1px var(--rule-soft), var(--sh)',
  },
  configuration: {
    display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap', padding: '20px 24px',
    background: 'var(--zone)', borderRadius: 'var(--r-lg)', boxShadow: 'inset 0 0 0 1px var(--rule-soft), var(--sh)',
  },
  etape: { padding: '20px 0', borderBottom: '1px solid var(--rule-soft)', display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 },
  etapeTete: { display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 },
  numero: { fontSize: 'var(--t1)', color: 'var(--text3)' },
  etapeTitre: { margin: '2px 0 0', fontFamily: 'var(--font)', fontWeight: 'var(--g3)', fontSize: 'var(--t3)', lineHeight: 1.25, color: 'var(--text)' },
  fait: { fontSize: 'var(--t2)', fontWeight: 'var(--g3)', color: 'var(--success-text)', whiteSpace: 'nowrap' },
  aFaire: { fontSize: 'var(--t2)', color: 'var(--text2)', whiteSpace: 'nowrap' },
  texte: { margin: 0, fontSize: 'var(--t2)', lineHeight: 1.55, color: 'var(--text2)', overflowWrap: 'anywhere' },
  actions: { display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
  pied: { display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' },
};
