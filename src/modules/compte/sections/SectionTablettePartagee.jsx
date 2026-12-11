import { useCallback, useEffect, useRef, useState } from 'react';
import { notify } from '../../../components/toast/index.js';
import { Btn, Input } from '../../../components/ui/index.jsx';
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
// Section « Tablette partagée » (Cet appareil), pour le consultant et les
// patrons : verrouiller cette tablette pour 30 jours, la renouveler, la
// renommer, la révoquer, choisir les comptes qu'elle affiche ; les autres
// tablettes de la maison ; les codes PIN de l'équipe, proposés pour qui la
// base laisse inviter (peut_inviter). Verrouiller, renouveler, révoquer et
// créer un code : le consultant avec la double authentification, le patron
// connecté par mot de passe (gestesPermis). En session PIN, ces gestes ne
// sont pas proposés (la base répond SESSION_PIN) ; une ligne dit pourquoi.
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
  if (p.revoque_le) return { texte: 'Révoquée le', valeur: jour(p.revoque_le) };
  const fin = Date.parse(p.expire_le);
  if (Number.isFinite(fin) && fin <= Date.now()) return { texte: 'Échue le', valeur: jour(p.expire_le) };
  return { texte: "Verrouillée jusqu'au", valeur: jour(p.expire_le) };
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
      notify(fin ? 'Verrouillage renouvelé pour 30 jours.' : 'Verrouillage renouvelé.', 'success');
      charger();
    } catch (err) {
      notify(messageRpcPin(err, user?.role), 'error');
    }
  };

  const gerer = (p) => (
    <BoutonActions
      id={`poste-${p.id}`}
      label="Gérer"
      style={{ ...fst.secondaire, minHeight: 40, padding: '0 16px' }}
      titre="Gérer la tablette"
      sousTitre={<span data-no-translate="">{p.nom || 'Tablette'}</span>}
      sections={[{
        // En session PIN, la base refuse renouveler et révoquer : le menu les retire.
        items: [
          !sessionPin && { titre: 'Renouveler pour 30 jours', detail: 'Le verrouillage repart de ce jour.', onClick: () => renouveler(p) },
          { titre: 'Renommer', detail: 'Le nom affiché sur la tablette et dans les réglages.', onClick: () => setFenetre({ type: 'renommer', poste: p }) },
          { titre: 'Comptes affichés', detail: 'Les prénoms que la tablette propose.', onClick: () => setFenetre({ type: 'comptes', poste: p }) },
          !sessionPin && { titre: 'Révoquer', detail: 'La tablette revient à la connexion par mot de passe.', danger: true, onClick: () => (permis ? setFenetre({ type: 'revoquer', poste: p }) : refuserGeste()) },
        ].filter(Boolean),
      }]}
    />
  );

  const ligneGesteRefuse = (
    <div style={s.alerte}>
      <span>{phraseGesteRefuse(user?.role)}</span>
      {user?.role === 'consultant' && (
        <div style={{ marginTop: 10 }}>
          <Btn variant="ghost" onClick={() => ouvrirCompte('mon_compte')} style={ui.btn44}>Ouvrir Mon compte</Btn>
        </div>
      )}
    </div>
  );

  return (
    <div style={ui.liste}>
      {erreur && <div style={{ ...s.alerte, marginBottom: 8 }} role="alert">{erreur}</div>}

      {/* Cette tablette */}
      {poste ? (
        <Ligne
          titre="Cette tablette est verrouillée"
          aide={(
            <>
              <span data-no-translate="">{posteLocal?.nom || poste.nom || 'Tablette'}</span>
              <br />
              <Valeur {...(posteLocal ? etatPoste(posteLocal) : { texte: "Verrouillée jusqu'au", valeur: jour(poste.expireLe) })} />
            </>
          )}
        >
          {gerer(posteLocal || { id: poste.posteId, nom: poste.nom, expire_le: poste.expireLe, comptes_affiches: null })}
        </Ligne>
      ) : sessionPin ? null : (
        <Ligne
          colonne
          titre="Verrouiller cette tablette"
          aide="Pendant 30 jours, la tablette affiche les prénoms de l'équipe. Chacun entre avec son code à 4 chiffres. Votre session se ferme aussitôt."
        >
          {niveau === null ? null : permis ? (
            <form
              style={s.formulaire}
              onSubmit={(e) => { e.preventDefault(); setFenetre({ type: 'verrouiller' }); }}
            >
              <label style={fst.label} htmlFor="tablette-nom">Nom de la tablette</label>
              <div style={s.rangee}>
                <Input id="tablette-nom" value={nom} onChange={(e) => setNom(e.target.value.slice(0, 60))} placeholder="Tablette cuisine" style={{ flex: '1 1 220px', minHeight: 44, fontSize: 'var(--t2)' }} />
                <Btn type="submit" variant="primary" style={ui.btn44}>Verrouiller pour 30 jours</Btn>
              </div>
            </form>
          ) : ligneGesteRefuse}
        </Ligne>
      )}

      {sessionPin && (
        <div style={{ ...ui.aide, padding: '12px 0' }}>
          Cette session est ouverte par code. Pour créer un code, renouveler ou révoquer une tablette, connectez-vous avec votre mot de passe.
        </div>
      )}

      {/* Autres tablettes de la maison */}
      {autresPostes.length > 0 && (
        <>
          <div style={s.sousTitre}>Tablettes de la maison</div>
          {autresPostes.map((p) => (
            <Ligne key={p.id} titre={<span data-no-translate="">{p.nom || 'Tablette'}</span>} aide={<Valeur {...etatPoste(p)} />}>
              {gerer(p)}
            </Ligne>
          ))}
        </>
      )}

      {/* Codes PIN de l'équipe */}
      <div style={s.sousTitre}>Codes PIN de l&apos;équipe</div>
      {postes === null ? (
        <div style={{ ...ui.aide, padding: '12px 0' }} role="status">Chargement…</div>
      ) : equipe.length === 0 ? (
        <div style={{ ...ui.aide, padding: '12px 0' }}>Aucune personne de l&apos;équipe dans cette maison.</div>
      ) : equipe.map((p, i) => {
        const etat = pinDe(p.id);
        const peutInviter = !sessionPin && etat?.peut_inviter === true;
        const invitation = etat?.invitation_expire_le && Date.parse(etat.invitation_expire_le) > Date.now()
          ? zurichDateHeure(etat.invitation_expire_le)
          : null;
        const etatCode = etat?.a_un_pin
          ? 'Code actif'
          : invitation
            ? <Valeur texte="Invitation valable jusqu'au" valeur={`${invitation.date}, ${invitation.heure}`} />
            : 'Aucun code';
        return (
          <Ligne
            key={p.id}
            derniere={i === equipe.length - 1}
            titre={<span data-no-translate="">{nomPersonne(p)}</span>}
            aide={peutInviter || sessionPin ? etatCode : <>{etatCode}<br /><span>{raisonSansCodePin(p, user)}</span></>}
          >
            {peutInviter && (
              <Btn variant="ghost" onClick={() => setFenetre({ type: 'pin', personne: p, aPin: Boolean(etat?.a_un_pin) })} style={ui.btn44}>Code PIN</Btn>
            )}
          </Ligne>
        );
      })}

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
    </div>
  );
}

// Verrouiller : en cas de réussite, la session se ferme et la tablette passe à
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
      titre="Verrouiller cette tablette ?"
      onClose={onClose}
      pied={(
        <>
          <button type="button" style={fst.secondaire} onClick={onClose}>{enCours ? 'Fermer' : 'Annuler'}</button>
          <button type="button" style={fst.primaire} disabled={enCours} onClick={verrouiller}>{enCours ? 'Verrouillage…' : 'Verrouiller'}</button>
        </>
      )}
    >
      <div style={s.texte}>
        <span>Nom de la tablette :</span> <span data-no-translate="">{nom.trim() || 'Tablette'}</span>
      </div>
      <div style={fst.remarque}>Votre session se ferme. La tablette affiche ensuite la liste des prénoms pendant 30 jours.</div>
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
      notify('Tablette révoquée.', 'success');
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
      titre="Révoquer cette tablette ?"
      sousTitre={<span data-no-translate="">{poste.nom || 'Tablette'}</span>}
      onClose={onClose}
      pied={(
        <>
          <button type="button" style={fst.secondaire} onClick={onClose}>{enCours ? 'Fermer' : 'Annuler'}</button>
          <button
            type="button"
            style={{ ...fst.primaire, background: 'var(--danger-bg-soft)', color: 'var(--danger-text)' }}
            disabled={enCours}
            onClick={revoquer}
          >
            {enCours ? 'Révocation…' : 'Révoquer'}
          </button>
        </>
      )}
    >
      <div style={s.texte}>La liste des prénoms disparaît de cette tablette, et les sessions ouvertes par code s&apos;y ferment.</div>
      <div style={fst.remarque}>Pour s&apos;y connecter ensuite, il faudra un mot de passe, jusqu&apos;au prochain verrouillage.</div>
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
      notify('Tablette renommée.', 'success');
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
      titre="Renommer la tablette"
      sousTitre={<span data-no-translate="">{poste.nom || 'Tablette'}</span>}
      onClose={onClose}
      pied={(
        <>
          <button type="button" style={fst.secondaire} onClick={onClose}>{enCours ? 'Fermer' : 'Annuler'}</button>
          <button type="submit" form="tablette-renommer-form" style={fst.primaire} disabled={enCours}>{enCours ? 'Enregistrement…' : 'Enregistrer'}</button>
        </>
      )}
    >
      <form id="tablette-renommer-form" style={s.formulaire} onSubmit={enregistrer}>
        <label style={fst.label} htmlFor="tablette-renommer-nom">Nom de la tablette</label>
        <Input id="tablette-renommer-nom" value={nom} onChange={(e) => setNom(e.target.value.slice(0, 60))} placeholder="Tablette cuisine" style={{ minHeight: 44, fontSize: 'var(--t2)' }} />
      </form>
    </Fenetre>
  );
}

// Comptes affichés sur une tablette : « Tout le monde » par défaut (null), ou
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
          <button type="button" style={fst.secondaire} onClick={onClose}>{enCours ? 'Fermer' : 'Annuler'}</button>
          <button type="button" style={fst.primaire} onClick={enregistrer} disabled={enCours}>{enCours ? 'Enregistrement…' : 'Enregistrer'}</button>
        </>
      )}
    >
      <label style={s.case}>
        <input type="checkbox" checked={tous} onChange={(e) => { setTous(e.target.checked); setMessage(null); }} style={s.coche} />
        <span style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <span style={s.caseTitre}>Tout le monde</span>
          <span style={fst.remarque}>Chaque personne de la maison qui a un code.</span>
        </span>
      </label>
      {!tous && (
        <div style={s.listeCases}>
          {equipe.map((p) => {
            const sansCode = !pinDe(p.id)?.a_un_pin;
            return (
              <label key={p.id} style={s.case}>
                <input type="checkbox" checked={choisis.has(String(p.id))} onChange={() => { basculer(String(p.id)); setMessage(null); }} style={s.coche} />
                <span style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
                  <span style={s.caseTitre} data-no-translate="">{nomPersonne(p)}</span>
                  {sansCode && <span style={fst.remarque}>Pas encore de code</span>}
                </span>
              </label>
            );
          })}
        </div>
      )}
      {message && <div style={s.alerte} role="alert">{message}</div>}
    </Fenetre>
  );
}

const s = {
  sousTitre: { fontSize: 'var(--t1)', fontWeight: 'var(--g2)', color: 'var(--text2)', marginTop: 22, paddingBottom: 2 },
  formulaire: { display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 },
  rangee: { display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' },
  texte: { fontSize: 'var(--t2)', color: 'var(--text)', lineHeight: 1.5 },
  alerte: { borderLeftWidth: 2, borderLeftStyle: 'solid', borderLeftColor: 'var(--warning-bd)', paddingLeft: 12, fontSize: 'var(--t2)', color: 'var(--text)', lineHeight: 1.5 },
  listeCases: { display: 'flex', flexDirection: 'column', borderTopWidth: 1, borderTopStyle: 'solid', borderTopColor: 'var(--rule-soft)' },
  case: { display: 'flex', alignItems: 'flex-start', gap: 12, minHeight: 44, padding: '10px 2px', cursor: 'pointer', borderBottomWidth: 1, borderBottomStyle: 'solid', borderBottomColor: 'var(--rule-soft)', boxSizing: 'border-box' },
  coche: { width: 20, height: 20, marginTop: 1, flexShrink: 0, accentColor: 'var(--accent)' },
  caseTitre: { fontSize: 'var(--t2)', fontWeight: 'var(--g2)', color: 'var(--text)' },
};
