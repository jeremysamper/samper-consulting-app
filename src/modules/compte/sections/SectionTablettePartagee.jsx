import { useCallback, useEffect, useRef, useState } from 'react';
import { notify } from '../../../components/toast/index.js';
import { Btn, GroupeListe, Input, Rangee, encadreStyle } from '../../../components/ui/index.jsx';
import { BoutonActions, Fenetre, st as fst } from '../../../components/ui/Fenetres.jsx';
import { usePostePartage } from '../../../hooks/usePostePartage.js';
import FenetreCodePin, { raisonSansCodePin } from '../../auth/FenetreCodePin.jsx';
import { messageRpcPin, phraseGesteRefuse } from '../../auth/messagesPin.js';
import { ouvrirCompte } from '../../../services/navigationService.js';
import {
  definirComptesAffiches,
  gestesPermis,
  listerPostes,
  niveauSession,
  oublierPoste,
  personnesPinMaison,
  renommerPoste,
  renouvelerPoste,
  revoquerPoste,
  verrouillerCetteTablette,
} from '../../../services/postePartage.js';
import { estSessionPin } from '../../../services/sessionAppareil.js';
import { profileService } from '../../../services/supabase.js';
import { zurichDateHeure } from '../../../utils/zurichTime.js';
import { Ligne, ui } from './reglagesUi.jsx';

// ─────────────────────────────────────────────────────────────────────────────
// Section « Connexion de l'établissement » (Établissement et équipe, « Tablette
// partagée » jusqu'au 24.12.2026), pour le consultant et les patrons : ouvrir
// sur cet appareil, pour 30 jours, la connexion de l'équipe que propose
// l'onglet Établissement de la page de connexion ; la renouveler, renommer
// l'appareil, la fermer, choisir les comptes affichés ; les autres appareils de
// la maison ; les codes PIN de l'équipe, proposés pour qui la base laisse
// inviter (peut_inviter). Ouvrir, renouveler, fermer et créer un code : le
// consultant avec la double authentification, le patron connecté par mot de
// passe (gestesPermis). En base et dans postePartage.js, l'appareil ouvert
// s'appelle un poste ; l'ouvrir se dit verrouiller, le fermer révoquer. En
// session PIN, ces gestes ne sont pas proposés (la base répond SESSION_PIN) ;
// une ligne dit pourquoi.
// Contrat : § 5 du document d'architecture du mode PIN (10.12.2026) et ses
// précisions (11.12.2026). La base refuse d'elle-même ce que l'écran ne
// propose pas. Une fenêtre se ferme toujours, même pendant une écriture :
// l'écriture continue et dit son issue par un message.
// ─────────────────────────────────────────────────────────────────────────────

function jour(iso) {
  if (!iso) return '';
  try { return zurichDateHeure(iso).date; } catch { return ''; }
}

function nomPersonne(p) {
  return [p?.prenom, p?.nom].filter(Boolean).join(' ') || p?.email || '';
}

function etatPoste(p) {
  if (p.revoque_le) return { texte: 'Fermée le', valeur: jour(p.revoque_le) };
  const fin = Date.parse(p.expire_le);
  if (Number.isFinite(fin) && fin <= Date.now()) return { texte: 'Échue le', valeur: jour(p.expire_le) };
  return { texte: "Ouverte jusqu'au", valeur: jour(p.expire_le) };
}

// Vrai tant que la fenêtre est montée : une écriture finie après sa fermeture
// dit son issue par un message et ne touche plus l'écran.
function useOuvert() {
  const ouvert = useRef(true);
  useEffect(() => {
    ouvert.current = true;
    return () => { ouvert.current = false; };
  }, []);
  return ouvert;
}

function Valeur({ texte, valeur }) {
  return (
    <>
      <span>{texte}</span>{valeur ? <> <span data-no-translate="">{valeur}</span></> : null}
    </>
  );
}

export default function SectionTablettePartagee({ user, etablissement }) {
  const { poste } = usePostePartage();
  const etabId = etablissement?.id != null ? String(etablissement.id) : null;
  const [niveau, setNiveau] = useState(null);
  const [postes, setPostes] = useState(null);
  const [pins, setPins] = useState([]);
  const [equipe, setEquipe] = useState([]);
  const [erreur, setErreur] = useState(null);
  const [nom, setNom] = useState('');
  const [fenetre, setFenetre] = useState(null);
  const sessionPin = estSessionPin(user?.id);
  const permis = gestesPermis(user?.role, niveau, sessionPin);
  const fermer = useCallback(() => setFenetre(null), []);

  const charger = useCallback(async () => {
    if (!etabId) return;
    setErreur(null);
    try {
      const [listePostes, listePins, profils] = await Promise.all([
        listerPostes(etabId),
        personnesPinMaison(etabId),
        profileService.listProfiles(),
      ]);
      setPostes(listePostes);
      setPins(listePins);
      setEquipe((profils || [])
        .filter((p) => p && p.actif !== false && p.role !== 'consultant' && (p.etablissementIds || []).map(String).includes(etabId))
        .sort((a, b) => nomPersonne(a).localeCompare(nomPersonne(b), 'fr')));
    } catch (err) {
      setErreur(messageRpcPin(err));
      setPostes([]);
    }
  }, [etabId]);

  useEffect(() => {
    let actif = true;
    niveauSession().then((n) => { if (actif) setNiveau(n); });
    charger();
    return () => { actif = false; };
  }, [charger]);

  // Cette tablette révoquée ailleurs : elle n'est plus une tablette partagée.
  useEffect(() => {
    if (!poste || !postes) return;
    const local = postes.find((p) => String(p.id) === String(poste.posteId));
    if (local?.revoque_le) oublierPoste();
  }, [poste, postes]);

  if (!etabId) {
    return <div style={ui.liste}><div style={ui.aide}>Choisissez d&apos;abord une maison dans la barre du haut.</div></div>;
  }

  const posteLocal = poste && postes ? postes.find((p) => String(p.id) === String(poste.posteId)) || null : null;
  const autresPostes = (postes || []).filter((p) => !p.revoque_le && (!poste || String(p.id) !== String(poste.posteId)));
  const pinDe = (userId) => pins.find((x) => String(x.user_id) === String(userId)) || null;

  const refuserGeste = () => {
    notify(phraseGesteRefuse(user?.role), 'warning');
  };

  const renouveler = async (p) => {
    if (!permis) { refuserGeste(); return; }
    try {
      const fin = await renouvelerPoste(p.id);
      notify(fin ? 'Connexion renouvelée pour 30 jours.' : 'Connexion renouvelée.', 'success');
      charger();
    } catch (err) {
      notify(messageRpcPin(err, user?.role), 'error');
    }
  };

  const gerer = (p) => (
    <BoutonActions
      id={`poste-${p.id}`}
      label="Gérer"
      style={fst.secondaire}
      titre="Gérer l'appareil"
      sousTitre={<span data-no-translate="">{p.nom || 'Tablette'}</span>}
      sections={[{
        // En session PIN, la base refuse renouveler et révoquer : le menu les retire.
        items: [
          !sessionPin && { titre: 'Renouveler pour 30 jours', detail: "Les 30 jours repartent d'aujourd'hui.", onClick: () => renouveler(p) },
          { titre: 'Renommer', detail: 'Le nom affiché à la connexion et dans les réglages.', onClick: () => setFenetre({ type: 'renommer', poste: p }) },
          { titre: 'Comptes affichés', detail: 'Les prénoms proposés sur cet appareil.', onClick: () => setFenetre({ type: 'comptes', poste: p }) },
          !sessionPin && { titre: 'Fermer la connexion', detail: "L'appareil revient à la connexion par mot de passe.", danger: true, onClick: () => (permis ? setFenetre({ type: 'revoquer', poste: p }) : refuserGeste()) },
        ].filter(Boolean),
      }]}
    />
  );

  const ligneGesteRefuse = (
    <div style={s.alerte}>
      <span>{phraseGesteRefuse(user?.role)}</span>
      {user?.role === 'consultant' && (
        <div style={{ marginTop: 6 }}>
          <Btn onClick={() => ouvrirCompte('mon_compte')} style={{ marginLeft: -8 }}>Ouvrir Mon compte</Btn>
        </div>
      )}
    </div>
  );

  return (
    <>
      <div style={ui.liste}>
      {erreur && <p className="phrase" data-ton="danger" role="alert">{erreur}</p>}

      {/* Cet appareil */}
      {poste ? (
        <Ligne
          titre="Connexion ouverte sur cet appareil"
          aide={(
            <>
              <span data-no-translate="">{posteLocal?.nom || poste.nom || 'Tablette'}</span>
              <br />
              <Valeur {...(posteLocal ? etatPoste(posteLocal) : { texte: "Ouverte jusqu'au", valeur: jour(poste.expireLe) })} />
            </>
          )}
        >
          {gerer(posteLocal || { id: poste.posteId, nom: poste.nom, expire_le: poste.expireLe, comptes_affiches: null })}
        </Ligne>
      ) : sessionPin ? null : (
        <Ligne
          colonne
          titre="Ouvrir sur cet appareil"
          aide="L'équipe se connecte ici pendant 30 jours. Chacun choisit son prénom, puis saisit son code à 4 chiffres."
        >
          {niveau === null ? null : permis ? (
            <form
              style={s.formulaire}
              onSubmit={(e) => { e.preventDefault(); setFenetre({ type: 'verrouiller' }); }}
            >
              <label style={fst.label} htmlFor="tablette-nom">Nom de l&apos;appareil</label>
              <div style={s.rangee}>
                <Input id="tablette-nom" value={nom} onChange={(e) => setNom(e.target.value.slice(0, 60))} placeholder="Tablette cuisine" style={{ flex: '1 1 220px', minHeight: 44, fontSize: 'var(--t2)' }} />
                <Btn type="submit" variant="primary" style={ui.btn44}>Ouvrir la connexion</Btn>
              </div>
            </form>
          ) : ligneGesteRefuse}
        </Ligne>
      )}

      {sessionPin && (
        <div style={{ ...ui.aide, padding: '12px 0' }}>
          Connectez-vous avec votre mot de passe pour gérer les codes et les appareils.
        </div>
      )}
      </div>

      {/* Autres appareils de la maison */}
      {autresPostes.length > 0 && (
        <GroupeListe titre="Autres appareils de la maison">
          {autresPostes.map((p) => (
            <Rangee key={p.id} brut titre={p.nom || 'Tablette'} detail={<Valeur {...etatPoste(p)} />} geste={gerer(p)} />
          ))}
        </GroupeListe>
      )}

      {/* Codes PIN de l'équipe */}
      <GroupeListe titre="Codes PIN de l'équipe">
        {postes === null && <p role="status">Chargement…</p>}
        {postes !== null && equipe.length === 0 && <p>Aucune personne de l&apos;équipe dans cette maison.</p>}
        {postes !== null && equipe.map((p) => {
          const etat = pinDe(p.id);
          const peutInviter = !sessionPin && etat?.peut_inviter === true;
          const invitation = etat?.invitation_expire_le && Date.parse(etat.invitation_expire_le) > Date.now()
            ? zurichDateHeure(etat.invitation_expire_le)
            : null;
          const etatCode = etat?.a_un_pin
            ? <span>Code actif</span>
            : invitation
              ? <Valeur texte="Invitation valable jusqu'au" valeur={`${invitation.date}, ${invitation.heure}`} />
              : <span>Aucun code</span>;
          return (
            <Rangee
              key={p.id} brut titre={nomPersonne(p)}
              detail={peutInviter || sessionPin ? etatCode : <>{etatCode}<br /><span>{raisonSansCodePin(p, user)}</span></>}
              geste={peutInviter
                ? <Btn onClick={() => setFenetre({ type: 'pin', personne: p, aPin: Boolean(etat?.a_un_pin) })}>Code PIN</Btn>
                : null}
            />
          );
        })}
      </GroupeListe>

      {fenetre?.type === 'verrouiller' && <FenetreVerrouiller etabId={etabId} nom={nom} role={user?.role} onClose={fermer} />}
      {fenetre?.type === 'revoquer' && <FenetreRevoquer key={fenetre.poste.id} poste={fenetre.poste} role={user?.role} onClose={fermer} onFait={charger} />}
      {fenetre?.type === 'renommer' && <FenetreRenommer key={fenetre.poste.id} poste={fenetre.poste} onClose={fermer} onFait={charger} />}
      {fenetre?.type === 'comptes' && (
        <FenetreComptes key={fenetre.poste.id} poste={fenetre.poste} equipe={equipe} pinDe={pinDe} onClose={fermer} onFait={charger} />
      )}

      {fenetre?.type === 'pin' && (
        <FenetreCodePin
          personne={fenetre.personne}
          etablissementId={etabId}
          aPin={fenetre.aPin}
          permis={permis}
          role={user?.role}
          onClose={fermer}
          onCree={charger}
        />
      )}
    </>
  );
}

// Ouvrir : en cas de réussite, la session se ferme et l'appareil passe à
// la liste des prénoms ; la fenêtre disparaît avec l'écran.
function FenetreVerrouiller({ etabId, nom, role, onClose }) {
  const ouvert = useOuvert();
  const [enCours, setEnCours] = useState(false);
  const verrouiller = async () => {
    if (enCours) return;
    setEnCours(true);
    try {
      await verrouillerCetteTablette(etabId, nom);
    } catch (err) {
      if (ouvert.current) setEnCours(false);
      notify(messageRpcPin(err, role), 'error');
    }
  };
  return (
    <Fenetre
      id="tablette-verrouiller"
      titre="Ouvrir la connexion de l'établissement ?"
      onClose={onClose}
      pied={(
        <>
          <Btn onClick={onClose}>{enCours ? 'Fermer' : 'Annuler'}</Btn>
          <Btn variant="primary" disabled={enCours} onClick={verrouiller}>{enCours ? 'Ouverture…' : 'Ouvrir'}</Btn>
        </>
      )}
    >
      <div style={s.texte}>
        <span>Nom de l&apos;appareil :</span> <span data-no-translate="">{nom.trim() || 'Tablette'}</span>
      </div>
      <div style={fst.remarque}>Votre session se ferme. L&apos;appareil affiche ensuite les prénoms de l&apos;équipe pendant 30 jours.</div>
    </Fenetre>
  );
}

function FenetreRevoquer({ poste, role, onClose, onFait }) {
  const ouvert = useOuvert();
  const [enCours, setEnCours] = useState(false);
  const revoquer = async () => {
    if (enCours) return;
    setEnCours(true);
    try {
      await revoquerPoste(poste.id);
      notify('Connexion fermée.', 'success');
      onFait();
      if (ouvert.current) onClose();
    } catch (err) {
      if (ouvert.current) setEnCours(false);
      notify(messageRpcPin(err, role), 'error');
    }
  };
  return (
    <Fenetre
      id="tablette-revoquer"
      titre="Fermer la connexion de l'établissement ?"
      sousTitre={<span data-no-translate="">{poste.nom || 'Tablette'}</span>}
      onClose={onClose}
      pied={(
        <>
          <Btn onClick={onClose}>{enCours ? 'Fermer' : 'Annuler'}</Btn>
          <Btn variant="danger" disabled={enCours} onClick={revoquer}>{enCours ? 'Fermeture…' : 'Fermer la connexion'}</Btn>
        </>
      )}
    >
      <div style={s.texte}>Les prénoms ne s&apos;affichent plus et les sessions ouvertes par code se ferment.</div>
      <div style={fst.remarque}>La connexion se fait ensuite avec un mot de passe.</div>
    </Fenetre>
  );
}

// Renommer : 60 caractères au plus, nom vide : « Tablette » (comme la base).
function FenetreRenommer({ poste, onClose, onFait }) {
  const ouvert = useOuvert();
  const [nom, setNom] = useState(poste.nom || '');
  const [enCours, setEnCours] = useState(false);
  const enregistrer = async (e) => {
    e.preventDefault();
    if (enCours) return;
    setEnCours(true);
    try {
      await renommerPoste(poste.id, nom);
      notify('Appareil renommé.', 'success');
      onFait();
      if (ouvert.current) onClose();
    } catch (err) {
      if (ouvert.current) setEnCours(false);
      notify(messageRpcPin(err), 'error');
    }
  };
  return (
    <Fenetre
      id="tablette-renommer"
      titre="Renommer l'appareil"
      sousTitre={<span data-no-translate="">{poste.nom || 'Tablette'}</span>}
      onClose={onClose}
      pied={(
        <>
          <Btn onClick={onClose}>{enCours ? 'Fermer' : 'Annuler'}</Btn>
          <Btn type="submit" form="tablette-renommer-form" variant="primary" disabled={enCours}>{enCours ? 'Enregistrement…' : 'Enregistrer'}</Btn>
        </>
      )}
    >
      <form id="tablette-renommer-form" style={s.formulaire} onSubmit={enregistrer}>
        <label style={fst.label} htmlFor="tablette-renommer-nom">Nom de l&apos;appareil</label>
        <Input id="tablette-renommer-nom" value={nom} onChange={(e) => setNom(e.target.value.slice(0, 60))} placeholder="Tablette cuisine" style={{ minHeight: 44, fontSize: 'var(--t2)' }} />
      </form>
    </Fenetre>
  );
}

// Comptes affichés sur un appareil : « Tout le monde » par défaut (null), ou
// une liste choisie. La base ferme aussi l'entrée aux comptes non choisis.
function FenetreComptes({ poste, equipe, pinDe, onClose, onFait }) {
  const ouvert = useOuvert();
  const initiaux = Array.isArray(poste.comptes_affiches) ? poste.comptes_affiches.map(String) : null;
  const [tous, setTous] = useState(initiaux === null);
  const [choisis, setChoisis] = useState(() => new Set(initiaux || []));
  const [enCours, setEnCours] = useState(false);
  const [message, setMessage] = useState(null);

  const basculer = (id) => {
    setChoisis((avant) => {
      const suite = new Set(avant);
      if (suite.has(id)) suite.delete(id); else suite.add(id);
      return suite;
    });
  };

  const enregistrer = async () => {
    if (!tous && choisis.size === 0) {
      setMessage('Choisissez au moins une personne, ou « Tout le monde ».');
      return;
    }
    if (enCours) return;
    setEnCours(true);
    try {
      await definirComptesAffiches(poste.id, tous ? null : [...choisis]);
      notify('Comptes affichés enregistrés.', 'success');
      onFait();
      if (ouvert.current) onClose();
    } catch (err) {
      if (ouvert.current) setEnCours(false);
      notify(messageRpcPin(err), 'error');
    }
  };

  return (
    <Fenetre
      id="tablette-comptes"
      titre="Comptes affichés"
      sousTitre={<span data-no-translate="">{poste.nom || 'Tablette'}</span>}
      onClose={onClose}
      largeur={500}
      pied={(
        <>
          <Btn onClick={onClose}>{enCours ? 'Fermer' : 'Annuler'}</Btn>
          <Btn variant="primary" onClick={enregistrer} disabled={enCours}>{enCours ? 'Enregistrement…' : 'Enregistrer'}</Btn>
        </>
      )}
    >
      <div className="cases cases--une">
        <label>
          <input type="checkbox" checked={tous} onChange={(e) => { setTous(e.target.checked); setMessage(null); }} />
          <span>Tout le monde<span className="cases-aide">Chaque personne de la maison qui a un code.</span></span>
        </label>
      </div>
      {!tous && (
        <div className="cases">
          {equipe.map((p) => (
            <label key={p.id}>
              <input type="checkbox" checked={choisis.has(String(p.id))} onChange={() => { basculer(String(p.id)); setMessage(null); }} />
              <span>
                <span data-no-translate="">{nomPersonne(p)}</span>
                {!pinDe(p.id)?.a_un_pin && <span className="cases-aide">Pas encore de code</span>}
              </span>
            </label>
          ))}
        </div>
      )}
      {message && <p className="phrase" data-ton="danger" role="alert">{message}</p>}
    </Fenetre>
  );
}

const s = {
  formulaire: { display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 },
  rangee: { display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' },
  texte: { fontSize: 'var(--t2)', color: 'var(--text)', lineHeight: 1.5 },
  alerte: { ...encadreStyle('alerte'), fontSize: 'var(--t2)', lineHeight: 1.5 },
};
