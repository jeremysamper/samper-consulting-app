import React from 'react';
import { CalendarDays, ClipboardList, LayoutGrid, NotebookText, X } from 'lucide-react';
import SamperMark from '../../components/brand/SamperMark.jsx';
import './modeService.css';

const ONGLETS = [
  { id: 'tables', label: 'Tables', Icone: LayoutGrid },
  { id: 'reservations', label: 'Réservations', Icone: CalendarDays },
  { id: 'fiches', label: 'Fiches salle', Icone: NotebookText },
  { id: 'commande', label: 'Commande', Icone: ClipboardList },
];

export default function ModeServiceCoque({ actif, onChanger, onQuitter, auxiliaire, children }) {
  const [masque, setMasque] = React.useState(false);
  const dernier = React.useRef({ cible: null, y: 0, somme: 0 });
  const ecran = React.useRef(null);
  const navigation = React.useRef(null);
  const fermer = React.useRef(null);
  React.useLayoutEffect(() => {
    fermer.current?.focus({ preventScroll: true });
  }, []);
  React.useEffect(() => {
    dernier.current = { cible: null, y: 0, somme: 0 };
    setMasque(false);
    if (ecran.current) ecran.current.scrollTop = 0;
  }, [actif]);

  const lireDefilement = (event) => {
    const cible = event.target;
    if (cible.closest?.('[role="dialog"], [data-caisse-plan-fenetre]')) return;
    const precedent = dernier.current;
    if (precedent.cible !== cible) {
      dernier.current = { cible, y: cible.scrollTop, somme: 0 };
      return;
    }
    const delta = cible.scrollTop - precedent.y;
    precedent.y = cible.scrollTop;
    if (!delta) return;
    if (cible.scrollTop < 8) { precedent.somme = 0; setMasque(false); return; }
    precedent.somme = Math.sign(precedent.somme) === Math.sign(delta) ? precedent.somme + delta : delta;
    if (precedent.somme > 18) setMasque(true);
    if (precedent.somme < -12) setMasque(false);
  };

  function reflet(ev) {
    const dock = navigation.current?.getBoundingClientRect();
    if (dock?.width) navigation.current.style.setProperty('--service-reflet', Math.max(0, Math.min(100, (ev.clientX - dock.left) * 100 / dock.width)) + '%');
  }

  return (
    <section className="jouanet-service" aria-label="Mode Service mobile">
      <header className="service-en-tete" data-masque={masque || undefined}>
        <span className="service-marque" data-no-translate=""><SamperMark size={26} title={null} /><span>Jouanet</span></span>
        <button type="button" ref={fermer} aria-label="Quitter le mode Service" onClick={onQuitter}><X size={22} aria-hidden="true" /></button>
      </header>
      <div className="service-ecran" ref={ecran} onScrollCapture={lireDefilement}>
        <div className="service-caisse" hidden={Boolean(auxiliaire)}>{children}</div>
        {auxiliaire && <section key={actif} className="service-aux" aria-label={ONGLETS.find((o) => o.id === actif)?.label}>{auxiliaire}</section>}
      </div>
      <nav className="service-dock" ref={navigation} aria-label="Navigation du mode Service" onPointerDown={reflet} onPointerMove={(e) => { if (e.buttons) reflet(e); }}
        style={{ '--service-index': ONGLETS.findIndex((o) => o.id === actif) }}>
        <span className="service-dock-lentille" aria-hidden="true" />
        <span className="service-dock-selection" aria-hidden="true" />
        {ONGLETS.map(({ id, label, Icone }) => (
          <button key={id} type="button" aria-current={id === actif ? 'page' : undefined}
            onClick={() => onChanger(id)}>
            <Icone size={19} strokeWidth={1.8} aria-hidden="true" /><span>{label}</span>
          </button>
        ))}
      </nav>
    </section>
  );
}
