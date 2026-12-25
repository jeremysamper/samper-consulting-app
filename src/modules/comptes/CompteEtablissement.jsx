import { useCallback, useEffect, useState } from 'react';
import { MoreHorizontal } from 'lucide-react';
import { notify } from '../../components/toast/index.js';
import { Btn, Compte, Etat, GroupeListe, Rangee } from '../../components/ui/index.jsx';
import { BoutonActions } from '../../components/ui/Fenetres.jsx';
import { usePostePartage } from '../../hooks/usePostePartage.js';
import { ouvrirCompte } from '../../services/navigationService.js';
import { lireAccesEtablissement, lireComptesMasques, lireMasquesPlanning, listerPostes, oublierPoste, renouvelerPoste } from '../../services/postePartage.js';
import { zurichDateHeure } from '../../utils/zurichTime.js';
import { messageRpcPin, phraseGesteRefuse } from '../auth/messagesPin.js';
import { appareilsConnectes } from './acces.js';
import { lireEquipePin, nomPersonne } from './equipePin.js';
import FenetreComptes from './FenetreComptes.jsx';
import FenetreIdentifiants from './FenetreIdentifiants.jsx';
import { FenetreDeconnecter, FenetreRenommer } from './FenetresAppareil.jsx';
import { useGestesPermis } from './useGestesPermis.js';

// ─────────────────────────────────────────────────────────────────────────────
// Compte d'un établissement (Réglages > Comptes > Établissement, 24.12.2026) :
// son identifiant et son mot de passe, les comptes affichés, puis les appareils
// connectés. L'onglet Établissement de la page de connexion demande les
// premiers ; l'appareil montre ensuite tous les comptes de l'établissement
// pendant 30 jours, patrons compris, sauf ceux qu'on masque ici ou dans le
// Planning, et chacun entre par son code PIN. La borne de pointage propose les mêmes. Consultant et patrons de l'établissement (gardes des RPC
// etablissement_acces_* et poste_*) ; changer l'identifiant, renouveler et
// déconnecter demandent au consultant la double authentification, au patron une
// session ouverte par mot de passe. La base refuse d'elle-même.
// ─────────────────────────────────────────────────────────────────────────────

function jour(iso) {
  if (!iso) return '';
  try { return zurichDateHeure(iso).date; } catch { return ''; }
}

export default function CompteEtablissement({ user, etab }) {
  const etabId = String(etab.id);
  const role = user?.role;
  const { poste } = usePostePartage();
  const { permis, sessionPin } = useGestesPermis(user);
  const [acces, setAcces] = useState(undefined); // undefined : pas lu ; null : aucun identifiant
  const [postes, setPostes] = useState(null);
  const [comptes, setComptes] = useState(null); // { equipe, masques, auPlanning }
  const [erreur, setErreur] = useState(null);
  const [fenetre, setFenetre] = useState(null);
  const fermer = useCallback(() => setFenetre(null), []);

  const charger = useCallback(async () => {
    try {
      const [a, p, equipe, masques, auPlanning] = await Promise.all([
        lireAccesEtablissement(etabId), listerPostes(etabId), lireEquipePin(etabId), lireComptesMasques(etabId), lireMasquesPlanning(etabId),
      ]);
      setAcces(a?.identifiant ? a : null);
      setPostes(p);
      setComptes({ equipe, masques, auPlanning });
      setErreur(null);
    } catch (err) {
      setErreur(messageRpcPin(err));
    }
  }, [etabId]);
  useEffect(() => { charger(); }, [charger]);

  // Cet appareil déconnecté ailleurs : il n'est plus celui de l'établissement.
  useEffect(() => {
    if (poste && postes?.some((p) => String(p.id) === String(poste.posteId) && p.revoque_le)) oublierPoste();
  }, [poste, postes]);

  if (erreur && acces === undefined) {
    return (
      <section className="groupe" aria-label="Connexion">
        <div className="groupe-tete"><h2 className="groupe-titre">Connexion</h2><Btn onClick={charger}>Réessayer</Btn></div>
        <div className="bandeau"><p className="phrase" data-ton="danger" role="alert">{erreur}</p></div>
      </section>
    );
  }

  const renouveler = async (p) => {
    try {
      await renouvelerPoste(p.id);
      notify('Appareil renouvelé pour 30 jours.', 'success');
      charger();
    } catch (err) {
      notify(messageRpcPin(err, role), 'error');
    }
  };
  // Un geste gardé est proposé, puis refusé avec sa raison, sauf dans une
  // session ouverte par code : la base ne l'y accepte jamais.
  const garde = (geste) => () => (permis ? geste() : notify(phraseGesteRefuse(role), 'warning'));

  const connectes = appareilsConnectes(postes);
  const cachesPlanning = comptes ? comptes.equipe.filter((p) => comptes.auPlanning.includes(String(p.id))) : [];
  const caches = comptes ? comptes.equipe.filter((p) => comptes.masques.includes(String(p.id)) && !cachesPlanning.includes(p)) : [];
  const gerer = (p) => (
    <BoutonActions
      id={`appareil-${p.id}`} className="picto" ariaLabel="Gérer l’appareil"
      label={<MoreHorizontal size={20} strokeWidth={1.75} aria-hidden="true" />}
      titre="Gérer l’appareil" sousTitre={<span data-no-translate="">{p.nom || 'Tablette'}</span>}
      sections={[{
        items: [
          { titre: 'Renommer', onClick: () => setFenetre({ type: 'renommer', poste: p }) },
          !sessionPin && { titre: 'Renouveler pour 30 jours', detail: "Les 30 jours repartent d’aujourd’hui.", onClick: garde(() => renouveler(p)) },
          !sessionPin && { titre: 'Déconnecter', detail: "Les prénoms ne s’y affichent plus.", danger: true, onClick: garde(() => setFenetre({ type: 'deconnecter', poste: p })) },
        ],
      }]}
    />
  );

  return (
    <>
      <section className="groupe" aria-label="Connexion">
        <div className="groupe-tete">
          <h2 className="groupe-titre">Connexion</h2>
          {acces && permis && <Btn onClick={() => setFenetre({ type: 'identifiants' })}>Modifier les identifiants</Btn>}
        </div>
        <div className="bandeau">
          {acces === undefined && <p className="phrase" role="status">Chargement…</p>}
          {acces && (
            <dl className="donnees">
              <dt>Identifiant</dt><dd data-no-translate="">{acces.identifiant}</dd>
              <dt>Mot de passe</dt><dd><span>Enregistré le</span> <span data-no-translate="">{jour(acces.maj_le)}</span></dd>
              <dt>Dernière connexion</dt><dd>{acces.derniere_ouverture_le ? <span data-no-translate="">{jour(acces.derniere_ouverture_le)}</span> : 'Aucune'}</dd>
            </dl>
          )}
          {acces === null && <p className="phrase" style={{ paddingTop: 0 }}>Créez un identifiant pour que l’équipe puisse ouvrir Jouanet sur les appareils de l’établissement.</p>}
          {acces === null && permis && (
            <Btn variant={role === 'consultant' ? 'ghost' : 'primary'} style={role === 'consultant' ? { marginLeft: -8 } : undefined} onClick={() => setFenetre({ type: 'identifiants' })}>Créer l&apos;identifiant</Btn>
          )}
          {acces && <p className="phrase" style={{ paddingBottom: 0 }}>Sur la page de connexion, chacun choisit ensuite son prénom et saisit son code PIN.</p>}
          {permis === false && (
            <p className="phrase" data-ton="warning" style={{ paddingBottom: 0 }}>{sessionPin ? 'Connectez-vous avec votre mot de passe pour modifier les identifiants.' : phraseGesteRefuse(role)}</p>
          )}
          {permis === false && role === 'consultant' && <Btn style={{ marginLeft: -8 }} onClick={() => ouvrirCompte('mon_compte')}>Ouvrir Mon compte</Btn>}
        </div>
      </section>

      {comptes && (
        <section className="groupe" aria-label="Comptes affichés">
          <div className="groupe-tete">
            <h2 className="groupe-titre"><Compte titre="Comptes affichés" n={comptes.equipe.length - caches.length - cachesPlanning.length} /></h2>
            {comptes.equipe.length > 0 && <Btn onClick={() => setFenetre({ type: 'comptes' })}>Choisir les comptes</Btn>}
          </div>
          <div className="bandeau">
            <p className="phrase" style={{ paddingBlock: 0 }}>Tous les comptes de l’établissement s’affichent à la connexion et à la borne de pointage, sauf ceux que vous masquez ici ou dans le Planning.</p>
            {caches.length + cachesPlanning.length > 0 && (
              <dl className="donnees" style={{ marginTop: 12 }}>
                {caches.length > 0 && <><dt>Comptes masqués</dt><dd data-no-translate="">{caches.map(nomPersonne).join(', ')}</dd></>}
                {cachesPlanning.length > 0 && <><dt>Masqués dans le Planning</dt><dd data-no-translate="">{cachesPlanning.map(nomPersonne).join(', ')}</dd></>}
              </dl>
            )}
          </div>
        </section>
      )}

      {postes && (
        <GroupeListe titre={<Compte titre="Appareils connectés" n={connectes.length} />}>
          {connectes.length === 0 && <p>Vous n’avez aucun appareil connecté.</p>}
          {connectes.map((p) => (
            <Rangee
              key={p.id} brut titre={p.nom || 'Tablette'}
              detail={<><span>Connecté jusqu’au</span> <span data-no-translate="">{jour(p.expire_le)}</span></>}
              droite={poste && String(poste.posteId) === String(p.id) ? <Etat ton="success">Cet appareil</Etat> : null}
              geste={gerer(p)}
            />
          ))}
        </GroupeListe>
      )}

      {fenetre?.type === 'identifiants' && <FenetreIdentifiants etab={etab} acces={acces} role={role} onClose={fermer} onFait={(a) => setAcces(a?.identifiant ? a : null)} />}
      {fenetre?.type === 'renommer' && <FenetreRenommer poste={fenetre.poste} onClose={fermer} onFait={charger} />}
      {fenetre?.type === 'comptes' && comptes && (
        <FenetreComptes etab={etab} equipe={comptes.equipe} masques={comptes.masques} auPlanning={comptes.auPlanning} onClose={fermer} onFait={(masques) => setComptes((c) => ({ ...c, masques }))} />
      )}
      {fenetre?.type === 'deconnecter' && <FenetreDeconnecter poste={fenetre.poste} role={role} onClose={fermer} onFait={charger} />}
    </>
  );
}
