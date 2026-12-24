import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, CircleAlert, CircleHelp, Eye, EyeOff, FileText, LockKeyhole, Store, UserPlus } from 'lucide-react';
import LanguageToggle from '../../components/LanguageToggle.jsx';
import SigneBeta from '../../components/brand/SigneBeta.jsx';
import logoCourt from '../../components/brand/logos/Jouanet-150-Creme.svg';
import logoComplet from '../../components/brand/logos/Jouanet-HOS-Creme.svg';
import { readText } from '../../utils/storage.js';
import './connexion.css';

// ─────────────────────────────────────────────────────────────────────────────
// Le cadre des écrans de connexion : le logo sur l'aplat pétrole, la zone de
// connexion à côté (ou dessous), et les gestes qui l'entourent. Les étapes
// (Auth, QuiEtesVous, ResetPassword) ne rendent que leur contenu ; la
// disposition est toute dans connexion.css.
// ─────────────────────────────────────────────────────────────────────────────

const PICTO = { size: 20, strokeWidth: 1.75, 'aria-hidden': true };

// Téléphone : le petit côté de l'ÉCRAN de l'appareil. Ni la rotation, ni le
// clavier, ni un écran partagé ne le changent : une tablette garde le logo
// complet, même dans une fenêtre étroite. sc_shell force le choix (essais).
export function surTelephone() {
  const force = readText('sc_shell', '');
  if (force) return force === 'telephone';
  try {
    const petit = Math.min(window.screen.width, window.screen.height);
    return petit > 0 && petit < 600;
  } catch {
    return false;
  }
}

// etape : la clé du contenu ; en changer remet le lecteur d'écran sur le titre.
// retour : { libelle, court, onClick, desactive, enBas }. En haut à gauche
// (« Changer de profil ») ou au pied (« Retour à la connexion ») ; dans
// l'en-tête au téléphone, avec son nom court.
// onAide : « Besoin d'aide ? » au pied, « Aide » dans l'en-tête du téléphone.
export default function CadreConnexion({ etape = '', retour = null, onAide = null, pied = null, large = false, children }) {
  const [telephone] = useState(surTelephone);
  const bloc = useRef(null);
  const etapeVue = useRef(etape);
  useEffect(() => {
    if (etapeVue.current === etape) return;
    etapeVue.current = etape;
    if (bloc.current?.contains(document.activeElement)) return;
    bloc.current?.closest('.cx')?.scrollIntoView({ block: 'start' });
    bloc.current?.querySelector('.cx-titre')?.focus({ preventScroll: true });
  }, [etape]);

  const gesteRetour = retour && (
    <button type="button" className="cx-geste" onClick={retour.onClick} disabled={retour.desactive}>
      <ChevronLeft {...PICTO} size={18} />
      <span>{telephone ? retour.court : retour.libelle}</span>
    </button>
  );
  const gesteAide = onAide && (
    <button type="button" className="cx-geste cx-geste--doux" onClick={onAide}>
      <CircleHelp {...PICTO} size={18} />
      <span>{telephone ? 'Aide' : "Besoin d’aide ?"}</span>
    </button>
  );
  const langue = <LanguageToggle compact enMot versLeHaut={telephone} />;

  return (
    <div className={`cx ${telephone ? 'cx--telephone' : 'cx--ecran'}`}>
      <div className="cx-marque">
        <span className="cx-logo">
          <img src={telephone ? logoCourt : logoComplet} alt="Jouanet" data-no-translate="" decoding="sync" />
          <SigneBeta />
        </span>
        {telephone && (gesteRetour || gesteAide)}
      </div>
      <main className="cx-zone">
        {!telephone && <div className="cx-haut">{retour && !retour.enBas ? gesteRetour : <span />}{langue}</div>}
        <div className="cx-corps">
          <div key={etape} ref={bloc} className={`cx-bloc mvt-naissance${large ? ' cx-bloc--large' : ''}`}>{children}</div>
        </div>
        {pied && telephone && <div className="cx-bas">{pied}</div>}
        <div className="cx-bas">{telephone ? langue : pied || (retour?.enBas ? gesteRetour : gesteAide)}</div>
      </main>
    </div>
  );
}

export function Titre({ children, ...props }) {
  return <h1 className="cx-titre" tabIndex={-1} {...props}>{children}</h1>;
}

export function Erreur({ children }) {
  if (!children) return null;
  return <p className="cx-erreur" role="alert"><CircleAlert {...PICTO} size={18} /><span>{children}</span></p>;
}

export function Champ({ id, libelle, refChamp, ...props }) {
  return (
    <div className="cx-champ">
      <label htmlFor={id}>{libelle}</label>
      <span className="cx-saisie"><input id={id} ref={refChamp} {...props} /></span>
    </div>
  );
}

// Le mot de passe se montre et se cache par son œil ; rien n'est gardé.
export function ChampMotDePasse({ id, libelle, visible, onVisible, refChamp, ...props }) {
  const Oeil = visible ? EyeOff : Eye;
  return (
    <div className="cx-champ">
      <label htmlFor={id}>{libelle}</label>
      <span className="cx-saisie cx-saisie--oeil">
        <input id={id} ref={refChamp} type={visible ? 'text' : 'password'} autoCapitalize="none" autoCorrect="off" spellCheck={false} {...props} />
        <button type="button" className="cx-oeil" aria-pressed={visible} aria-label="Afficher le mot de passe" onClick={() => onVisible(!visible)}>
          <Oeil {...PICTO} size={21} />
        </button>
      </span>
    </div>
  );
}

// ─── Aide ───────────────────────────────────────────────────────────────────
// Des réponses vraies : une ligne se touche quand un écran existe derrière.
export const AIDE = {
  etablissement: { Icone: Store, titre: "Identifiant de l’établissement", texte: "Demandez vos identifiants au responsable. Il peut les créer dans Réglages › Comptes › Établissement." },
  deconnecter: { Icone: Store, titre: "Déconnecter l'établissement", texte: "Avec votre compte personnel de responsable, ouvrez Réglages › Comptes › Établissement." },
  pinOublie: { Icone: LockKeyhole, titre: 'Code PIN oublié', texte: "Demandez un nouveau code d’invitation à votre responsable. Vous pouvez aussi changer votre PIN dans Réglages › Mon compte, avec votre compte personnel." },
  // titre-libre : formulation validée par Jérémy, 24.12.2026.
  compte: { Icone: UserPlus, titre: 'Vous n’avez pas encore de compte ?', texte: 'Votre responsable peut demander au consultant de créer votre compte.' },
  confidentialite: { Icone: FileText, titre: 'Confidentialité', texte: "Découvrez vos droits et les données que Jouanet conserve.", href: '/confidentialite/' },
};

export function AideConnexion({ lignes }) {
  return (
    <>
      <Titre>Aide</Titre>
      <div className="cx-aide">
        {lignes.map(({ Icone, titre, texte, onClick, href }) => {
          const contenu = (
            <>
              <Icone {...PICTO} />
              <span><b>{titre}</b><span>{texte}</span></span>
              {(onClick || href) && <ChevronRight {...PICTO} size={18} />}
            </>
          );
          if (href) return <a key={titre} className="cx-aide-ligne" href={href} target="_blank" rel="noopener">{contenu}</a>;
          if (onClick) return <button key={titre} type="button" className="cx-aide-ligne" onClick={onClick}>{contenu}</button>;
          return <div key={titre} className="cx-aide-ligne">{contenu}</div>;
        })}
      </div>
    </>
  );
}
