import React from 'react';
import { Play } from 'lucide-react';
import { Btn, GroupeListe, Rangee } from '../../components/ui/index.jsx';
import { Fenetre } from '../../components/ui/Fenetres.jsx';
import { PAGES_TUTORIEL } from '../../components/tutoriel/pagesTutoriel.js';
import { TUTORIELS } from '../../components/tutoriel/registre.js';
import { aplatir, lierGuillemets } from '../../components/tutoriel/tutorielLogique.js';
import { VIDEOS } from '../../components/tutoriel/videos.js';
import { useShell } from '../../layouts/ShellContext.js';
import { getModuleIcon } from '../moduleIcons.js';
import { phraseA, tutorielsParEspace } from './parEspace.js';
import './tutoriels.css';

// ─────────────────────────────────────────────────────────────────────────────
// Tutoriels (25.12.2026, demande de Jérémy) : tous les tutoriels au même
// endroit, rangés par espace. Chaque personne y trouve les modules que son menu
// montre. Une ligne ouvre la vidéo du module ; « Essayer pas à pas » joue le tutoriel
// sur le vrai écran.
//
// Une vidéo ne porte aucun texte : la phrase se lit dessous, donc en grand au
// téléphone et dans la langue de la personne.
// ─────────────────────────────────────────────────────────────────────────────

const fichier = (page, type) => `/tutoriels/${page}.${type}`;

export default function Tutoriels() {
  const shell = useShell();
  const [ouvert, setOuvert] = React.useState(null);
  const nom = (item) => shell?.getLabelForModule?.(item.id, item.label) || item.label;
  const espaces = React.useMemo(() => tutorielsParEspace(shell?.visibleNav, PAGES_TUTORIEL), [shell?.visibleNav]);
  const commencer = (item) => { setOuvert(null); shell?.lancerTutoriel?.(item.id); };

  return (
    <div className="tutos-page">
      <div className="pile">
        {espaces.length ? espaces.map((e) => (
          <GroupeListe key={e.id} titre={e.label} data-tutos-espace={e.id}>
            {e.modules.map((item) => {
              const Icone = getModuleIcon(item.id);
              const video = VIDEOS[item.id];
              return (
                <Rangee
                  key={item.id} data-tutos-page={item.id} titre={nom(item)}
                  detail={video ? <><span>Vidéo de</span> <span data-no-translate="">{video.duree}</span> <span>secondes</span></> : null}
                  avant={video ? <Vignette page={item.id} /> : <span className="tutos-vignette"><Icone size={20} strokeWidth={1.75} aria-hidden="true" /></span>}
                  onClick={() => (video ? setOuvert(item) : commencer(item))}
                />
              );
            })}
          </GroupeListe>
        )) : <p className="phrase">Vous n’avez pas encore de tutoriel. Ils apparaîtront ici avec vos modules.</p>}
      </div>
      {ouvert && (
        <Fenetre
          id="tutoriel-video" titre={nom(ouvert)} largeur={880} onClose={() => setOuvert(null)}
          pied={<Btn variant="primary" onClick={() => commencer(ouvert)}>Essayer pas à pas</Btn>}
        >
          <Video key={ouvert.id} page={ouvert.id} />
        </Fenetre>
      )}
    </div>
  );
}

function Vignette({ page }) {
  return (
    <span className="tutos-vignette">
      <img src={fichier(page, 'jpg')} alt="" loading="lazy" decoding="async" width="96" height="67" />
      <Play size={18} strokeWidth={2} fill="currentColor" aria-hidden="true" />
    </span>
  );
}

function Video({ page }) {
  const { phrases } = VIDEOS[page];
  const textes = React.useMemo(() => new Map(aplatir(TUTORIELS[page]).map((e) => [e.titre, e.texte])), [page]);
  const [rang, setRang] = React.useState(0);
  const [echec, setEchec] = React.useState(false);
  const lecteur = React.useRef(null);

  const suivre = () => setRang(phraseA(phrases, lecteur.current?.currentTime || 0));
  const reessayer = () => { setEchec(false); setRang(0); };

  if (echec) {
    return (
      <div className="tutos-echec">
        <p className="phrase">Nous n’avons pas pu lire la vidéo. Vérifiez votre connexion, puis réessayez.</p>
        <Btn onClick={reessayer}>Réessayer</Btn>
      </div>
    );
  }
  return (
    <div className="tutos-video">
      {/* Muette : la phrase dessous dit tout, et l'appareil accepte de la lancer. */}
      <video
        ref={lecteur} src={fichier(page, 'mp4')} poster={fichier(page, 'jpg')} width="1280" height="896"
        controls muted autoPlay playsInline disablePictureInPicture preload="auto"
        onTimeUpdate={suivre} onSeeked={suivre} onError={() => setEchec(true)}
      />
      <p className="tutos-phrase" aria-live="polite">{lierGuillemets(textes.get(phrases[rang][1]))}</p>
    </div>
  );
}
