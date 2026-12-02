// ─────────────────────────────────────────────────────────────────────────────
// Focus des fenêtres bloquantes (02.12.2026), installé une fois au démarrage
// comme installerAppui : aucune ligne dans les modules.
//
// Une fenêtre bloquante est un dialogue modal ([role="dialog"] ou
// [role="alertdialog"] avec aria-modal="true") ou une fenêtre aux classes
// partagées (.modal-sheet, .modal-full).
//   À l'ouverture : si rien dedans n'a déjà le focus (un champ en autoFocus,
//     la palette « Aller à »), le focus va à la fenêtre elle-même. Aucun champ
//     n'est choisi d'office : au téléphone, il ouvrirait le clavier.
//   Pendant : Tab et Maj + Tab tournent dans la fenêtre du dessus. Une
//     fenêtre qui gère Tab elle-même (preventDefault) garde sa gestion.
//   À la fermeture : le focus revient au contrôle qui l'a ouverte, s'il est
//     encore là ; sinon à la fenêtre restée dessous.
// Les règles de fermeture (voile, croix, Échap) restent celles de chaque
// fenêtre : ce gestionnaire ne ferme rien.
//
// Le déclencheur est le dernier élément qui a pris le focus ou reçu un
// toucher avant l'ouverture : Safari ne donne pas le focus à un bouton
// touché, le toucher prend le relais.
//
// Tout échec laisse l'app comme avant : rien ne lève.
// ─────────────────────────────────────────────────────────────────────────────

const SELECTEUR = [
  '[role="dialog"][aria-modal="true"]',
  '[role="alertdialog"][aria-modal="true"]',
  '.modal-sheet',
  '.modal-full',
].join(', ');

const FOCUSABLES = [
  'a[href]', 'area[href]', 'button:not([disabled])', 'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])', 'textarea:not([disabled])', 'iframe', 'summary',
  '[contenteditable=""]', '[contenteditable="true"]', '[tabindex]:not([tabindex="-1"])',
].join(', ');

let installe = false;

const visible = (el) => Boolean(el && el.isConnected && el.getClientRects().length);

// Les fenêtres ouvertes, la plus haute en dernier. Une fenêtre contenue dans
// une autre fenêtre aux mêmes marques (une .modal-sheet qui porte un
// dialogue) compte une fois, par son enveloppe.
function fenetresOuvertes() {
  const toutes = Array.from(document.querySelectorAll(SELECTEUR))
    .filter((el) => visible(el) && !el.closest('.pdf-render-root'));
  return toutes.filter((el) => !toutes.some((autre) => autre !== el && autre.contains(el)));
}

function focusables(fenetre) {
  return Array.from(fenetre.querySelectorAll(FOCUSABLES))
    .filter((el) => visible(el) && !el.closest('[inert]') && getComputedStyle(el).visibility !== 'hidden');
}

function poserSur(el) {
  try {
    if (!el.hasAttribute('tabindex')) {
      el.setAttribute('tabindex', '-1');
      el.setAttribute('data-focus-fenetre', '');
    }
    el.focus({ preventScroll: true });
  } catch { /* le focus reste où il est */ }
}

export function installerFocusFenetres() {
  if (installe || typeof document === 'undefined' || typeof MutationObserver === 'undefined') return;
  installe = true;
  try {
    let pile = []; // { el, declencheur }
    let declencheur = null;
    let planifie = false;

    const connue = (el) => pile.some((f) => f.el === el);
    // Un focus pris dans une fenêtre qui vient d'apparaître (autoFocus) ne
    // compte pas comme déclencheur de cette même fenêtre.
    const retenir = (cible) => {
      if (!(cible instanceof Element) || cible === document.body) return;
      const fenetre = cible.closest(SELECTEUR);
      if (fenetre && !connue(fenetre)) return;
      declencheur = cible;
    };
    document.addEventListener('focusin', (e) => retenir(e.target), true);
    document.addEventListener('pointerdown', (e) => {
      const cible = e.target instanceof Element ? e.target.closest(FOCUSABLES) : null;
      if (cible) retenir(cible);
    }, true);

    const dessus = () => {
      for (let i = pile.length - 1; i >= 0; i -= 1) {
        const f = pile[i];
        if (f.el.isConnected && !f.el.closest('[data-sortie]')) return f;
      }
      return null;
    };

    const relire = () => {
      planifie = false;
      const ouvertes = fenetresOuvertes();
      const parties = pile.filter((f) => !ouvertes.includes(f.el));
      const neuves = ouvertes.filter((el) => !connue(el));
      if (!parties.length && !neuves.length) return;
      pile = pile.filter((f) => ouvertes.includes(f.el));

      neuves.forEach((el) => {
        // Le contrôle qui a le focus juste avant l'ouverture d'abord ; le
        // dernier focus ou toucher retenu quand le focus est déjà dans la
        // fenêtre (autoFocus) ou n'a jamais quitté la page (Safari).
        const avant = document.activeElement;
        const retenu = avant && avant !== document.body && !el.contains(avant) ? avant : declencheur;
        pile.push({ el, declencheur: retenu && !el.contains(retenu) ? retenu : null });
        if (!el.contains(document.activeElement)) poserSur(el);
      });

      if (parties.length && !neuves.length) {
        const actif = document.activeElement;
        const perdu = !actif || actif === document.body || !actif.isConnected
          || parties.some((f) => f.el.contains(actif));
        if (!perdu) return;
        const haut = dessus();
        const cible = parties[parties.length - 1].declencheur;
        if (cible && visible(cible) && (!haut || haut.el.contains(cible))) {
          try { cible.focus({ preventScroll: true }); } catch { /* rien */ }
        } else if (haut) {
          poserSur(haut.el);
        }
      }
    };

    const planifier = () => {
      if (planifie) return;
      planifie = true;
      queueMicrotask(relire);
    };
    new MutationObserver(planifier).observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['aria-modal', 'role', 'hidden', 'data-sortie'],
    });

    // Tab tourne dans la fenêtre du dessus.
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Tab' || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
      const haut = dessus();
      if (!haut) return;
      const liste = focusables(haut.el);
      if (!liste.length) { e.preventDefault(); poserSur(haut.el); return; }
      const premier = liste[0];
      const dernier = liste[liste.length - 1];
      const actif = document.activeElement;
      if (!haut.el.contains(actif)) {
        e.preventDefault();
        (e.shiftKey ? dernier : premier).focus();
      } else if (e.shiftKey && (actif === premier || actif === haut.el)) {
        e.preventDefault();
        dernier.focus();
      } else if (!e.shiftKey && (actif === dernier || actif === haut.el)) {
        e.preventDefault();
        premier.focus();
      }
    });
  } catch { /* l'app reste comme avant */ }
}
