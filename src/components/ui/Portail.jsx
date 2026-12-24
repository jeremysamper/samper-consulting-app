import { createPortal } from 'react-dom';
import { usePageActive } from '../parcours/pageActive.js';

// Ce qu'un module pose au bout du document : une fenêtre, une photo en grand. Un
// module quitté reste monté (App.jsx) : ce qu'il a posé se cache avec lui, et
// revient avec ce qui y était écrit quand on rouvre le module. Sans cela, sa
// fenêtre couvrirait l'écran ouvert par une notification ou un raccourci.
export default function Portail({ children }) {
  const visible = usePageActive();
  return createPortal(<div style={{ display: visible ? 'contents' : 'none' }}>{children}</div>, document.body);
}
