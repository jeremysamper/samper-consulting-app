import { MapPin, Minus, Phone, Plus, X } from 'lucide-react';
import './pagesPubliques.css';

// ─────────────────────────────────────────────────────────────────────────────
// Pièces communes des pages vues par les clients (pagesPubliques.css) :
// l'en-tête, les étapes, un champ, le réglage d'une quantité, la coche et le
// pied de page.
// ─────────────────────────────────────────────────────────────────────────────

// Le nom de la maison, ce que l'on fait sur la page, et où la joindre.
//   nom    : le nom de la maison, jamais traduit, ni par l'app ni par le
//            téléphone (translate="no") ; sans lui, `titre`
//   sous   : ce que l'on fait ici (« Réserver une table »)
//   Sans nom ni titre, la page se charge : une case vide respire à la place.
export function EnTete({ nom, titre, sous, message, adresse, tel, onFermer, libelleFermer = 'Fermer', children }) {
  return (
    <header className="pub-rang pub-tete">
      <div className="pub-tete-rang">
        {nom ? <h1 data-no-translate translate="no">{nom}</h1> : titre ? <h1>{titre}</h1> : <div className="pub-attente" />}
        {onFermer && (
          <button type="button" className="pub-picto" aria-label={libelleFermer} onClick={onFermer}>
            <X size={22} strokeWidth={1.8} aria-hidden="true" />
          </button>
        )}
      </div>
      {sous && <p className="pub-sous">{sous}</p>}
      {message && <p className="pub-phrase">{tenir(message)}</p>}
      {(adresse || tel) && (
        <div className="pub-ou">
          {adresse && <span data-no-translate><MapPin size={16} strokeWidth={1.8} aria-hidden="true" />{adresse}</span>}
          {tel && <a href={lienTel(tel)} data-no-translate><Phone size={16} strokeWidth={1.8} aria-hidden="true" />{tel}</a>}
        </div>
      )}
      {children}
    </header>
  );
}

// « e-mail » ne se coupe pas après son trait : un liant sans largeur l'y tient.
const tenir = (texte) => String(texte).replace(/\b(e-)(mail)/gi, '$1\u2060$2');

export const lienTel = (tel) => `tel:${String(tel).replace(/\s+/g, '')}`;

// Où l'on en est : des mots, celui de l'étape en cours souligné. Une étape
// passée se rouvre en la touchant.
//   liste : [[id, libellé], …]
export function Etapes({ liste, etape, onAller }) {
  const rang = Math.max(0, liste.findIndex(([id]) => id === etape));
  return (
    <nav className="pub-rang" aria-label={`Étape ${rang + 1} sur ${liste.length}`}>
      <ol className="pub-mots">
        {liste.map(([id, libelle], i) => (
          <li key={id} aria-current={i === rang ? 'step' : undefined}>
            {i < rang && onAller
              ? <button type="button" className="pub-mot" onClick={() => onAller(id)}>{libelle}</button>
              : <span className="pub-mot">{libelle}</span>}
          </li>
        ))}
      </ol>
    </nav>
  );
}

// Une bande qui glisse (mots, jours) garde ce qui est choisi en vue. Elle seule
// défile : jamais la page ni le site qui l'affiche.
export function montrerMot(bande, comportement) {
  const mot = bande?.querySelector('[aria-current="true"], [aria-pressed="true"], [aria-selected="true"]');
  if (!mot) return;
  const { offsetLeft: gauche, offsetWidth: largeur } = mot;
  if (gauche < bande.scrollLeft || gauche + largeur > bande.scrollLeft + bande.clientWidth) {
    bande.scrollTo({ left: Math.max(0, gauche - 20), behavior: comportement || 'auto' });
  }
}

// Espace fine insécable devant « ? » : le signe ne part jamais seul à la ligne.
export const FINE = '\u202f';
// Décalage d'entrée des éléments d'une liste, borné : le dernier arrive vite,
// même quand il y en a vingt.
export const delai = (i, pas = 22) => ({ '--delai': `${Math.min(i * pas, 260)}ms` });

// Un champ, son libellé, et sous lui ce qui manque ou une aide.
//   children : le champ lui-même, avec le même `id`
export function Champ({ id, libelle, facultatif = false, aide, erreur, children }) {
  return (
    <div>
      <label htmlFor={id} className="pub-label">
        {libelle}{facultatif && <span className="pub-facultatif"> (facultatif)</span>}
      </label>
      {children}
      {erreur ? <p id={`${id}-refus`} role="alert" className="pub-refus">{erreur}</p> : aide ? <p className="pub-sous-champ">{aide}</p> : null}
    </div>
  );
}
// Ce que porte un champ refusé pour le lecteur d'écran.
export const refuse = (id, erreur) => (erreur ? { 'aria-invalid': true, 'aria-describedby': `${id}-refus` } : null);

// Moins, nombre, plus. À zéro, le « plus » reste seul.
export function Pas({ n, onMoins, onPlus, moins = 'Retirer', plus = 'Ajouter', plein = false, className = '' }) {
  return (
    <div className={`pub-pas ${className}`.trim()}>
      {n > 0 && (
        <>
          <button type="button" aria-label={moins} onClick={onMoins}><Minus size={20} strokeWidth={2} aria-hidden="true" /></button>
          <span aria-live="polite" data-no-translate>{n}</span>
        </>
      )}
      <button type="button" aria-label={plus} onClick={onPlus} disabled={plein}><Plus size={20} strokeWidth={2} aria-hidden="true" /></button>
    </div>
  );
}

// Des touches vides qui respirent, à la place de celles qui arrivent.
export function AttenteTouches({ n = 8, libelle }) {
  return (
    <div className="pub-touches" aria-label={libelle}>
      {Array.from({ length: n }, (_, i) => <div key={i} className="pub-attente" style={{ animationDelay: `${i * 60}ms` }} />)}
    </div>
  );
}

// La coche d'un envoi réussi, tracée à côté de son titre.
export function Coche({ taille = 34 }) {
  return (
    <svg className="pub-coche" width={taille} height={taille} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4.5 12.6l5 5L19.5 7" pathLength="1" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function Pied() {
  return (
    <footer className="pub-rang pub-pied">
      <a href="/confidentialite/" target="_blank" rel="noopener" data-no-translate="">Confidentialité</a>
    </footer>
  );
}
