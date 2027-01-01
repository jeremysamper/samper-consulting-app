// Lancer : node --test src/carteDigitale/pageCarte.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { brotliCompressSync, gzipSync } from 'node:zlib';
import { HOTE_IMAGES, allergenesParPlat, encreDouce, langueComplete, pageCarte, textesDuJour, vueDeLecture } from './pageCarte.js';
import { contraste } from './identite.js';
import { lireCarte, reponseMenu } from './routeMenu.js';

const article = (id, nom, extra = {}) => ({ id, plat_id: null, nom, description: '', prix: [{ libelle: '', chf: 24 }], photo: null, regimes: [], en_avant: false, ...extra });

function lecture(extra = {}) {
  return lireCarte({
    statut: 'ok', espace: 'maison-a', langue: 'fr', jour: '2026-12-16',
    maison: { nom: 'Maison A', site: 'https://maison-a.ch/', logo: null, reservation: true },
    identite: null,
    version: { id: 'v', titre: 'Carte d\'hiver', mise_en_ligne_le: '2026-12-16T10:00:00+00:00', contenu: { volets: [
      { id: 'v1', titre: 'La carte', du: null, au: null, rubriques: [
        { id: 'r1', titre: 'Entrées', articles: [
          article('a1', 'Velouté de courge', { plat_id: 'p1', description: 'Graines torréfiées.', regimes: ['vegetarien'] }),
          article('a2', 'Langoustines rôties', { plat_id: 'p2', prix: [{ libelle: '3 pièces', chf: 38 }, { libelle: '5 pièces', chf: 56 }] }),
          article('a3', 'Plat caché', { plat_id: 'p3' }),
        ] },
        { id: 'r2', titre: 'Fondues', articles: [article('a4', 'Moitié-moitié', { plat_id: 'p4', prix: [{ libelle: '', chf: 29 }] })] },
      ] },
      { id: 'v2', titre: 'Menu de Noël', du: '2026-12-24', au: '2026-12-26', rubriques: [{ id: 'r3', titre: 'Noël', articles: [article('a5', 'Bûche')] }] },
    ] } },
    etats: { a2: { epuise: true, masque: false }, a3: { epuise: false, masque: true } },
    epuises_caisse: ['p4'],
    suggestions: [{ id: 's1', titre: 'Civet de chevreuil', description: 'Spätzli maison.', prix_chf: 42, plat_id: 'p5' }],
    allergenes: { plats: { p1: ['rc1'], p2: ['rc2', 'rc-archivee'], p4: [], p5: ['rc3'] }, recettes: { rc1: [], rc2: ['crustaces', 'lactose'], rc3: ['gluten', 'celeri', 'moutarde-maison'] } },
    traductions: {},
    ...extra,
  });
}

const tout = {
  'La carte': 'The menu', Entrées: 'Starters', Fondues: 'Fondues', 'Velouté de courge': 'Pumpkin soup', 'Graines torréfiées.': 'Roasted seeds.',
  'Langoustines rôties': 'Roasted langoustines', '3 pièces': '3 pieces', '5 pièces': '5 pieces', 'Moitié-moitié': 'Half and half',
  'Civet de chevreuil': 'Venison stew', 'Spätzli maison.': 'Homemade spätzli.',
};

test('page : sans script, masqué retiré, volet daté hors du jour retiré, épuisés marqués', () => {
  const html = pageCarte(lecture());
  assert.ok(html.startsWith('<!DOCTYPE html><html lang="fr">'));
  assert.doesNotMatch(html, /<script/i);
  assert.doesNotMatch(html, /\son[a-z]+=/i, 'aucun gestionnaire en ligne');
  assert.doesNotMatch(html, /Plat caché/);
  assert.doesNotMatch(html, /Bûche|Menu de Noël/);
  assert.match(html, /<li class="a ep">.*?Langoustines rôties/s);
  assert.match(html, /Moitié-moitié<\/h3>.*?Épuisé aujourd’hui/s, 'épuisé par la caisse');
  assert.match(html, /<span class="pl">3 pièces<\/span> <span class="pc">38.00<\/span>/);
  assert.match(html, /Végétarien/);
  assert.match(html, /<p class="k">Carte d&#39;hiver<\/p><h1 translate="no">Maison A<\/h1><p class="j">Mercredi 16 décembre<\/p>/);
});

test('allergènes : depuis les fiches, recette archivée écartée, sans fiche, libellés de la langue', () => {
  const parPlat = allergenesParPlat(lecture().allergenes);
  assert.deepEqual([...parPlat.get('p2').ids].sort(), ['crustaces', 'lactose'], 'recette archivée sans effet');
  assert.equal(parPlat.get('p4').sansFiche, true, 'plat sans recette');
  assert.equal(parPlat.get('p1').sansFiche, false);
  const fr = pageCarte(lecture());
  assert.match(fr, /Velouté de courge.*?<summary>Allergènes<\/summary><p>Nos fiches ne mentionnent aucun allergène.<\/p>/s);
  assert.match(fr, /Moitié-moitié.*?<summary>Allergènes<\/summary><p>Avant de commander, posez la question à notre équipe.<\/p>/s);
  assert.match(fr, /Civet de chevreuil.*?Gluten, Céleri, moutarde-maison/s, 'valeur libre gardée telle quelle');
  const en = pageCarte(lecture({ langue: 'en', traductions: tout }), { langue: 'en' });
  assert.match(en, /<html lang="en">/);
  assert.match(en, /Roasted langoustines.*?<summary>Allergens<\/summary><p>Milk, Crustaceans<\/p>/s);
  assert.match(en, /Venison stew.*?Gluten, Celery, moutarde-maison/s);
});

test('langues : complète seulement si chaque texte du jour est traduit, sinon français et phrase courte', () => {
  const en = lecture({ langue: 'en', traductions: tout });
  assert.equal(langueComplete(en), true);
  assert.equal(langueComplete(lecture()), true, 'le français est toujours complet');
  const { 'Moitié-moitié': _x, ...presque } = tout;
  const incomplete = lecture({ langue: 'en', traductions: presque });
  assert.equal(langueComplete(incomplete), false);
  const html = pageCarte(incomplete, { langue: 'en', langues: ['fr'] });
  assert.match(html, /<html lang="fr">/);
  assert.match(html, /<p class="rp" lang="en">This menu is not available in English yet. Here it is in French.<\/p>/);
  assert.match(html, /Velouté de courge/);
  assert.doesNotMatch(html, /hreflang="en"/, 'pas de lien vers une langue incomplète');
  const de = pageCarte(lecture({ langue: 'de' }), { langue: 'de', langues: ['fr', 'en'] });
  assert.match(de, /lang="de">Diese Karte gibt es noch nicht auf Deutsch/);
  assert.match(de, /<a href="\/menu\/maison-a\/en" hreflang="en" lang="en">English<\/a>/);
  assert.doesNotMatch(de, /hreflang="de"/);
  assert.ok(textesDuJour(vueDeLecture(lecture())).includes('Civet de chevreuil'));
  assert.ok(!textesDuJour(vueDeLecture(lecture())).includes('Bûche'), 'volet hors du jour : rien à traduire');
});

test('échappement : tout texte de la base, aucune balise ni attribut ne passe', () => {
  const piege = '<img src=x onerror=alert(1)>"\'&';
  const l = lecture({ maison: { nom: piege, site: 'https://maison-a.ch/"><script>', logo: null, reservation: false } });
  l.version.contenu.volets[0].rubriques[0].articles[0].nom = piege;
  l.version.contenu.volets[0].rubriques[0].titre = piege;
  l.suggestions[0].description = piege;
  const html = pageCarte(l);
  assert.doesNotMatch(html, /<img src=x/);
  assert.doesNotMatch(html, /<script/i);
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;&quot;&#39;&amp;/);
  assert.doesNotMatch(html, /reservation\?depuis=carte/, 'pas de réservation sans lien de réservation');
});

test('pied : réservation par le QR de la maison, site, prix et allergies ; images du stockage seulement', () => {
  const l = lecture({ maison: { nom: 'Maison A', site: 'https://maison-a.ch/', logo: `https://${HOTE_IMAGES}/storage/v1/object/public/logos/a.png`, reservation: true } });
  l.version.contenu.volets[0].rubriques[0].articles[0].photo = 'https://ailleurs.example/photo.jpg';
  l.version.contenu.volets[0].rubriques[1].articles[0].photo = `https://${HOTE_IMAGES}/storage/v1/object/public/recette-photos/f.jpg`;
  const html = pageCarte(l);
  assert.match(html, /<a class="b" href="\/q\/maison-a\/reservation\?depuis=carte">Réserver une table<\/a>/);
  assert.match(html, /<a class="b" href="https:\/\/maison-a.ch\/" rel="noopener">Voir le site<\/a>/);
  assert.doesNotMatch(html, /ailleurs\.example/);
  assert.match(html, /<img class="ph" src="https:\/\/ppmtoiqgajwcdkbnrcll.supabase.co\/storage\/v1\/object\/public\/recette-photos\/f.jpg" alt="" width="640" height="360" loading="lazy"/);
  assert.match(html, /<header><img src="https:\/\/ppmtoiqgajwcdkbnrcll[^"]+a.png" alt="" height="64">/);
  assert.match(html, /Prix en CHF\. Pour toute allergie/);
  assert.doesNotMatch(html, /https?:\/\/(?!ppmtoiqgajwcdkbnrcll|maison-a\.ch)[a-z]/, 'aucune adresse tierce');
});

test('identité : couleurs de la maison, encre douce lisible, police auto-hébergée préchargée', () => {
  const l = lecture({ identite: { police: 'inconnue', papier: '#ffffff', encre: '#102030', accent: '#003042' } });
  const html = pageCarte(l);
  assert.match(html, /--papier:#ffffff;--encre:#102030;--accent:#003042/);
  assert.match(html, /<link rel="preload" href="\/fonts\/menu\/Lora-latin-400.woff2" as="font" type="font\/woff2" crossorigin>/);
  assert.match(html, /font-family:'carte-lora'/);
  for (const [encre, papier] of [['#25291f', '#f6f1e6'], ['#102030', '#ffffff'], ['#5a5a5a', '#ffffff']]) {
    assert.ok(contraste(encreDouce(encre, papier), papier) >= 4.5, `${encre} sur ${papier}`);
  }
});

test('zones de toucher : ancres, Allergènes, langues et boutons à 44 px au moins', () => {
  const html = pageCarte(lecture({ langue: 'fr' }), { langues: ['fr', 'en'] });
  assert.match(html, /nav a\{[^}]*min-height:48px/);
  assert.match(html, /summary\{[^}]*min-height:44px;padding:10px 0/);
  assert.match(html, /\.lg a,\.lg span\{[^}]*min-height:44px/);
  assert.match(html, /\.b\{[^}]*min-height:48px/);
  assert.match(html, /<nav aria-label="Rubriques"><div class="in"><a href="#suggestions">Suggestions<\/a><a href="#r-1">Entrées<\/a><a href="#r-2">Fondues<\/a><\/div><\/nav>/);
});

test('budget D-10 : 40 plats, page compressée sous 30 Ko', () => {
  const l = lecture();
  const articles = Array.from({ length: 40 }, (_, i) => article(`b${i}`, `Plat numéro ${i} de la maison, sauce du marché`, {
    plat_id: `q${i}`, description: 'Une description de deux lignes environ, avec ses garnitures de saison et sa sauce.', regimes: i % 5 ? [] : ['vegetarien'],
    prix: i % 3 ? [{ libelle: '', chf: 20 + i }] : [{ libelle: 'Petite', chf: 18 }, { libelle: 'Grande', chf: 28 }],
  }));
  l.version.contenu.volets[0].rubriques = [0, 1, 2, 3, 4].map((k) => ({ id: `rb${k}`, titre: `Rubrique ${k}`, articles: articles.slice(k * 8, k * 8 + 8) }));
  l.allergenes = { plats: Object.fromEntries(articles.map((a, i) => [a.plat_id, [`rc${i}`]])), recettes: Object.fromEntries(articles.map((_, i) => [`rc${i}`, ['gluten', 'lactose', 'oeufs'].slice(0, i % 4)])) };
  const html = pageCarte(l);
  const gz = gzipSync(html).length;
  const br = brotliCompressSync(html).length;
  assert.ok(gz <= 30 * 1024, `gzip ${gz} octets`);
  assert.equal((html.match(/<li class="a/g) || []).length, 41);
  console.log(`# 40 plats : ${html.length} octets, gzip ${gz}, brotli ${br}`);
});

test('route : la page passe par reponseMenu avec ses langues, une lecture vide reste « bientôt »', () => {
  const r = reponseMenu({ adresse: { espace: 'maison-a', langue: 'fr' }, lecture: lecture(), rendre: pageCarte, langues: ['fr', 'en'] });
  assert.equal(r.statut, 200);
  assert.match(r.corps, /hreflang="en"/);
  const panne = reponseMenu({ adresse: { espace: 'maison-a', langue: 'fr' }, lecture: { ...lecture(), version: null }, rendre: pageCarte });
  assert.equal(panne.statut, 503, 'un rendu qui échoue donne la page de panne');
});

test('plusieurs volets du jour : les ancres mènent aux volets, rubriques un cran plus bas', () => {
  const l = lecture();
  l.version.contenu.volets[1] = { id: 'v2', titre: 'Menu de midi', du: null, au: null, rubriques: [{ id: 'r3', titre: 'Entrées', articles: [article('a6', 'Salade')] }] };
  const html = pageCarte(l);
  assert.match(html, /<nav aria-label="Rubriques"><div class="in"><a href="#suggestions">Suggestions<\/a><a href="#v-0">La carte<\/a><a href="#v-1">Menu de midi<\/a><\/div><\/nav>/);
  assert.match(html, /<h2 class="vt" id="v-1">Menu de midi<\/h2><section id="r-3" aria-labelledby="t-r-3"><h3 class="rt"/);
});
