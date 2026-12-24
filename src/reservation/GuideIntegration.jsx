import { useEffect, useMemo, useRef, useState } from 'react';
import {
  COULEUR_DEFAUT, codeBouton, codeIntegre, codeLiens, lienReservation,
} from '../modules/spa/integration.js';
import { appeler } from '../publique/page.js';
import { EnTete, montrerMot } from '../publique/pieces.jsx';
import './soin.css';

// ─────────────────────────────────────────────────────────────────────────────
// Guide public d'installation (/reserver/<adresse>/integrer).
//
// Pour la personne qui gère le site du spa : le spa lui envoie ce lien depuis
// l'app. Du plus simple au plus complet : le lien sur le bouton existant, le
// bouton prêt à coller, la réservation dans une page, puis « garder ses
// propres boutons ». Instructions par type de site en dessous.
//
// Rien de privé ici : l'adresse de réservation et des codes publics. Le nom du
// spa vient de public_infos quand la réservation est ouverte.
// ─────────────────────────────────────────────────────────────────────────────

const SITES = [
  {
    id: 'wordpress', nom: 'WordPress',
    lien: 'Sélectionnez le bloc Bouton, cliquez sur l\'icône de lien et collez l\'adresse.',
    page: 'Modifier la page, bouton « + », bloc « HTML personnalisé » : collez le code, puis « Mettre à jour ».',
    site: 'Installez l\'extension gratuite « WPCode », puis Code Snippets, Header & Footer : collez le code dans la zone « Footer » et enregistrez.',
  },
  {
    id: 'wix', nom: 'Wix',
    lien: 'Cliquez sur le bouton, puis sur l\'icône de lien : « Adresse web », collez l\'adresse. C\'est la solution conseillée sur Wix.',
    page: 'Ajouter (+), « Intégrer du code », « Intégrer HTML » : « Saisir le code », collez le code de la réservation dans une page, puis agrandissez le cadre (environ 750 px de haut).',
    site: 'Paramètres du site, « Code personnalisé » : « + Ajouter du code », collez le code, « Toutes les pages », emplacement « Corps : fin ». Demande un forfait Premium avec nom de domaine.',
  },
  {
    id: 'squarespace', nom: 'Squarespace',
    lien: 'Modifiez le bouton, champ « Lien » : collez l\'adresse.',
    page: 'Modifier la page, « Ajouter un bloc », bloc « Code » : collez le code.',
    site: 'Outils du site, « Injection de code » (Code Injection), zone « Footer » : collez le code et enregistrez. Demande un forfait payant.',
  },
  {
    id: 'webflow', nom: 'Webflow',
    lien: 'Sélectionnez le bouton, réglages de l\'élément, « Link » en URL : collez l\'adresse, puis « Publish ».',
    page: 'Ajouter (+), élément « Code Embed » : collez le code, « Save & Close », puis « Publish ».',
    site: 'Site settings, « Custom code », zone « Footer code » : collez le code, « Save », puis « Publish ».',
  },
  {
    id: 'jimdo', nom: 'Jimdo',
    lien: 'Modifiez le bouton et choisissez un lien vers une adresse web externe : collez l\'adresse.',
    page: 'Jimdo Creator : « Ajouter un élément », « Widget/HTML », collez le code. Sur Jimdo Dolphin, utilisez le lien sur un bouton.',
    site: 'Jimdo Creator : Paramètres, « Modifier l\'en-tête » (Edit Head), collez le code. Sur Jimdo Dolphin, utilisez le lien.',
  },
  {
    id: 'mesure', nom: 'Site sur mesure',
    lien: 'Sur le bouton ou le lien du menu : href vers l\'adresse de réservation.',
    page: 'Collez le code à l\'endroit voulu dans le HTML de la page.',
    site: 'Collez le code une fois, juste avant la balise </body> du gabarit commun à toutes les pages.',
  },
];

function lireParametres() {
  const chemin = window.location.pathname.match(/\/reserver\/([a-z0-9-]+)\/integrer\/?$/i);
  const c = (new URLSearchParams(window.location.search).get('couleur') || '').replace('#', '');
  return {
    slug: (chemin?.[1] || '').toLowerCase(),
    couleur: /^[0-9a-f]{6}$/i.test(c) ? `#${c.toLowerCase()}` : COULEUR_DEFAUT,
  };
}

// « Réserver » ne se coupe jamais en bout de ligne : espaces insécables dans les
// guillemets et devant les deux-points.
const lier = (t) => t.replace(/« /g, '«\u00a0').replace(/ ([»:])/g, '\u00a0$1');
const Titre = ({ children }) => <h2 className="pub-titre">{lier(children)}</h2>;
const Phrase = ({ children }) => <p className="pub-phrase">{lier(children)}</p>;

export default function GuideIntegration() {
  const { slug, couleur } = useMemo(lireParametres, []);
  const [spa, setSpa] = useState(null); // { nom, ouverte } ; ouverte null = inconnu
  const [choisi, setChoisi] = useState('wordpress');
  const apercu = useRef(null);
  const sites = useRef(null);

  useEffect(() => {
    document.documentElement.dataset.theme = 'light';
    document.title = 'Installer la réservation en ligne';
    if (!slug) return;
    appeler('public_infos', { slug })
      .then(({ ok, statut, corps }) => {
        const nom = (ok && corps.etablissement?.nom) || null;
        setSpa({ nom, ouverte: ok ? true : statut === 404 ? false : null });
        if (nom) document.title = `Installer la réservation, ${nom}`;
      })
      .catch(() => setSpa({ nom: null, ouverte: null }));
  }, [slug]);

  // Aperçu : le vrai bouton, chargé comme sur le site du spa.
  useEffect(() => {
    const zone = apercu.current;
    if (!slug || !zone || zone.dataset.pret) return;
    zone.dataset.pret = '1';
    const script = document.createElement('script');
    script.src = '/widget-spa.js';
    script.async = true;
    script.dataset.spa = slug;
    script.dataset.cible = '#apercu-bouton';
    if (couleur !== COULEUR_DEFAUT) script.dataset.couleur = couleur;
    document.body.appendChild(script);
  }, [slug, couleur]);

  useEffect(() => { montrerMot(sites.current); }, [choisi]);

  if (!slug) {
    return (
      <div className="pub soin guide" data-theme="light">
        <main>
          <EnTete titre="Lien incomplet" />
          <p className="pub-bande pub-phrase">Ouvrez le lien d'installation envoyé par le spa, tel quel.</p>
        </main>
      </div>
    );
  }

  const lien = lienReservation(slug);
  const p = SITES.find((x) => x.id === choisi) || SITES[0];

  return (
    <div className="pub soin guide" data-theme="light">
      <main>
        <EnTete
          nom={spa?.nom}
          titre={spa ? 'Installer la réservation en ligne' : null}
          sous={spa?.nom ? 'Installer la réservation en ligne' : null}
          message="Pour la personne qui gère le site internet du spa. Trois façons de faire, de la plus simple à la plus complète. La première se fait en deux minutes, sans rien installer."
        />
        {spa?.ouverte === false && (
          <p className="pub-bande pub-bande--ciel pub-entre">{lier("Le spa n'a pas encore ouvert sa réservation en ligne. Vous pouvez tout installer dès maintenant : la page indiquera qu'elle est fermée jusqu'à l'ouverture.")}</p>
        )}

        <section className="pub-bande">
          <Titre>1. Le lien, sur le bouton « Réserver » du site</Titre>
          <Phrase>
            Copiez ce lien et mettez-le sur le bouton « Réserver » du site, et dans le menu. La réservation s'ouvre dans un nouvel onglet.
          </Phrase>
          <p className="guide-code guide-lien" data-no-translate>{lien}</p>
          <div className="pub-gestes">
            <Copier texte={lien} libelle="Copier le lien" plein />
            {/* Un bouton, pas un lien : le bouton d'aperçu, plus bas, ouvre
                lui-même tout lien de la page vers cette réservation. */}
            <button type="button" className="pub-texte" onClick={() => window.open(lien, '_blank', 'noopener')}>Voir la page de réservation</button>
          </div>
          <p className="pub-note">{lier('Le même lien sert partout : bio Instagram, fiche Google de l\'établissement, signature d\'e-mail.')}</p>
        </section>

        <section className="pub-bande pub-bande--doux">
          <Titre>2. Un bouton prêt à coller</Titre>
          <Phrase>
            Collez ce code là où le bouton doit apparaître. Il affiche « Réserver un soin » et ouvre la réservation par-dessus le site.
          </Phrase>
          <div className="guide-apercu">
            <span className="pub-note">Aperçu, à essayer :</span>
            <div id="apercu-bouton" ref={apercu} />
          </div>
          <Code code={codeBouton(slug, couleur)} />
        </section>

        <section className="pub-bande">
          <Titre>3. La réservation dans une page</Titre>
          <Phrase>
            Collez ce code dans une page « Réserver » : la réservation s'affiche directement dans la page.
          </Phrase>
          <Code code={codeIntegre(slug, couleur)} />
        </section>

        <section className="pub-bande pub-bande--doux">
          <Titre>Garder les boutons du site, avec l'ouverture par-dessus</Titre>
          <Phrase>
            Une fois le lien posé sur vos boutons (étape 1), collez aussi ce code une seule fois, en bas du site
            (« pied de page » ou « footer »). Rien ne change à l'écran, mais vos boutons ouvriront la réservation par-dessus le site.
          </Phrase>
          <Code code={codeLiens(slug, couleur)} />
        </section>

        <section className="pub-bande">
          <Titre>Où coller, selon le site</Titre>
          <div ref={sites} className="pub-mots pub-mots--glisse guide-sites" role="group" aria-label="Type de site" data-no-translate>
            {SITES.map((x) => (
              <button key={x.id} type="button" className="pub-mot" aria-pressed={choisi === x.id} onClick={() => setChoisi(x.id)}>{x.nom}</button>
            ))}
          </div>
          <dl className="guide-consignes" aria-live="polite">
            <dt>Le lien (étape 1)</dt>
            <dd>{lier(p.lien)}</dd>
            <dt>Le bouton ou la réservation dans une page (étapes 2 et 3)</dt>
            <dd>{lier(p.page)}</dd>
            <dt>Pour tout le site (dernier code)</dt>
            <dd>{lier(p.site)}</dd>
          </dl>
        </section>

        <p className="pub-rang pub-note guide-fin">
          Pour toute question, répondez à l'e-mail du spa qui vous a transmis ce guide.
        </p>
      </main>
    </div>
  );
}

function Copier({ texte, libelle, plein = false }) {
  const [fait, setFait] = useState(false);
  async function copier() {
    try {
      await navigator.clipboard.writeText(texte);
      setFait(true);
      setTimeout(() => setFait(false), 1800);
    } catch {
      window.prompt('Copiez ce texte :', texte);
    }
  }
  return <button type="button" onClick={copier} className={plein ? 'pub-plein' : 'pub-texte'} aria-live="polite">{fait ? 'Copié' : libelle}</button>;
}

function Code({ code }) {
  return (
    <>
      <pre className="guide-code" data-no-translate>{code}</pre>
      <div className="pub-gestes"><Copier texte={code} libelle="Copier le code" /></div>
    </>
  );
}
