import React from 'react';
import { createRoot } from 'react-dom/client';
import CartePublique from './CartePublique.jsx';
import '../styles/fonts.css';

// Carte interactive publique (/carte/<adresse>). Entrée à part (carte.html) :
// ni le bundle de l'app, ni app.css, ni session.
createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <CartePublique />
  </React.StrictMode>
);
