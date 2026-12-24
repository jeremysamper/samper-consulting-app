import { useState } from 'react';
import { notify } from '../../components/toast/index.js';
import { Btn } from '../../components/ui/index.jsx';
import { Fenetre, st } from '../../components/ui/Fenetres.jsx';
import { definirAccesEtablissement, retirerAccesEtablissement } from '../../services/postePartage.js';
import { messageRpcPin } from '../auth/messagesPin.js';
import { genererMotDePasse, identifiantPropose } from './acces.js';
import { useOuvert } from './useOuvert.js';

// Identifiant et mot de passe d'un établissement. Le mot de passe n'est jamais
// relu : la base n'en garde que l'empreinte. Un mot de passe neuf se montre donc
// une dernière fois, à recopier ou à copier, une fois enregistré.
// La fenêtre se ferme toujours, même pendant l'écriture, qui continue et dit son
// issue par un message.
export default function FenetreIdentifiants({ etab, acces, role, onClose, onFait }) {
  const ouvert = useOuvert();
  const [identifiant, setIdentifiant] = useState(acces?.identifiant || identifiantPropose(etab.nom));
  const [motDePasse, setMotDePasse] = useState('');
  const [etape, setEtape] = useState('saisie'); // saisie, fait ou retrait
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState(null);

  const jouer = async (ecrire, reussite) => {
    if (enCours) return;
    setEnCours(true);
    setErreur(null);
    try {
      onFait(await ecrire());
      reussite();
    } catch (err) {
      if (ouvert.current) setErreur(messageRpcPin(err, role));
      else notify(messageRpcPin(err, role), 'error');
    } finally {
      if (ouvert.current) setEnCours(false);
    }
  };

  const enregistrer = (e) => {
    e.preventDefault();
    jouer(() => definirAccesEtablissement(etab.id, identifiant, motDePasse), () => {
      if (ouvert.current && motDePasse) { setEtape('fait'); return; }
      notify('Les identifiants ont été enregistrés.', 'success');
      if (ouvert.current) onClose();
    });
  };
  const supprimer = () => jouer(async () => { await retirerAccesEtablissement(etab.id); return null; }, () => {
    notify('L’identifiant a été supprimé.', 'success');
    if (ouvert.current) onClose();
  });
  const copier = async () => {
    try {
      await navigator.clipboard.writeText(`Identifiant : ${identifiant.trim().toLowerCase()}\nMot de passe : ${motDePasse}`);
      notify('Les identifiants ont été copiés.', 'success');
    } catch {
      notify('Nous n’avons pas pu copier le contenu. Notez les identifiants.', 'warning');
    }
  };

  const pied = {
    saisie: (
      <>
        {acces && <Btn variant="danger" style={{ marginRight: 'auto', marginLeft: -8 }} disabled={enCours} onClick={() => { setErreur(null); setEtape('retrait'); }}>Supprimer</Btn>}
        <Btn onClick={onClose}>{enCours ? 'Fermer' : 'Annuler'}</Btn>
        <Btn type="submit" form="etab-identifiants" variant="primary" disabled={enCours}>{enCours ? 'Enregistrement…' : 'Enregistrer'}</Btn>
      </>
    ),
    retrait: (
      <>
        <Btn onClick={() => { setErreur(null); setEtape('saisie'); }}>Retour</Btn>
        <Btn variant="danger" disabled={enCours} onClick={supprimer}>{enCours ? 'Suppression…' : "Supprimer l’identifiant"}</Btn>
      </>
    ),
    fait: (
      <>
        <Btn onClick={copier}>Copier</Btn>
        <Btn variant="primary" onClick={onClose}>Fermer</Btn>
      </>
    ),
  }[etape];

  return (
    <Fenetre id="etab-identifiants-fenetre" titre="Identifiants de connexion" sousTitre={<span data-no-translate="">{etab.nom}</span>} onClose={onClose} pied={pied}>
      {etape === 'saisie' && (
        <form id="etab-identifiants" onSubmit={enregistrer} style={s.formulaire}>
          <div style={s.champ}>
            <label style={st.label} htmlFor="etab-identifiant">Identifiant</label>
            <input
              id="etab-identifiant" style={st.champ} value={identifiant} onChange={(e) => setIdentifiant(e.target.value)} maxLength={40} required
              type="text" autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} data-no-translate=""
            />
          </div>
          <div style={s.champ}>
            <label style={st.label} htmlFor="etab-mot-de-passe">{acces ? 'Nouveau mot de passe' : 'Mot de passe'}</label>
            <div style={s.rangee}>
              <input
                id="etab-mot-de-passe" style={{ ...st.champ, flex: '1 1 180px', width: 'auto', minWidth: 0 }} value={motDePasse} onChange={(e) => setMotDePasse(e.target.value)}
                type="text" autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} required={!acces}
                placeholder={acces ? 'Laissez ce champ vide pour garder la valeur actuelle.' : '10 caractères au moins'}
              />
              <Btn onClick={() => setMotDePasse(genererMotDePasse())}>Générer</Btn>
            </div>
          </div>
          {acces && <p style={s.texte}>Les appareils déjà connectés le restent. Déconnectez-les dans la liste des appareils.</p>}
        </form>
      )}
      {etape === 'retrait' && (
        <p style={s.texte}>Cet identifiant n’ouvrira plus l’application. Les appareils déjà connectés le restent.</p>
      )}
      {etape === 'fait' && (
        <>
          <dl className="donnees">
            <dt>Identifiant</dt><dd data-no-translate="">{identifiant.trim().toLowerCase()}</dd>
            <dt>Mot de passe</dt><dd data-no-translate="" style={s.secret}>{motDePasse}</dd>
          </dl>
          <p style={s.texte}>Notez le mot de passe. Il ne s’affichera plus. Pour vous connecter, choisissez « Établissement », puis entrez votre identifiant et ce mot de passe.</p>
        </>
      )}
      {erreur && <p className="phrase" data-ton="danger" role="alert" style={{ paddingBlock: 0 }}>{erreur}</p>}
    </Fenetre>
  );
}

const s = {
  formulaire: { display: 'flex', flexDirection: 'column', gap: 16, minWidth: 0 },
  champ: { display: 'grid', gap: 6, minWidth: 0 },
  rangee: { display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '4px 12px', minWidth: 0 },
  texte: { ...st.remarque, margin: 0 },
  secret: { fontFamily: 'var(--font-num)', fontSize: 'var(--t3)' },
};
