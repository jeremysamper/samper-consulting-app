import React from 'react';
import { Btn } from '../components/ui/index.jsx';
import { rechargerApp } from '../pwa/registerPwa.js';

class ModuleErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  // Le message brut part dans la console seulement : à l'écran, la brigade
  // n'en tirerait rien.
  componentDidCatch(error, info) {
    console.error(`[SafeModule] ${this.props.name || 'module'}`, error, info?.componentStack);
  }

  render() {
    if (this.state.error) {
      return (
        <section className="module-placeholder">
          <p>Ce module n&apos;a pas pu s&apos;afficher. Rechargez la page. Si le problème revient, prévenez votre consultant.</p>
          <div>
            <Btn variant="primary" onClick={rechargerApp}>Recharger la page</Btn>
          </div>
        </section>
      );
    }

    return this.props.children;
  }
}

export default function SafeModule({ name, children }) {
  return <ModuleErrorBoundary name={name}>{children}</ModuleErrorBoundary>;
}
