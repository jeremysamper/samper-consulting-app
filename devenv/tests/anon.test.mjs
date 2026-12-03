// Fonctions publiques exécutables sans compte (lot P0-B-04). Douze fonctions
// SECURITY DEFINER sont ouvertes au rôle anon : la carte interactive, la
// commande et les gestes par QR, la borne de pointage, les demandes de chambre
// et la réservation en ligne. Chaque fonction est appelée ici comme un client
// sans compte l'appelle, par l'API locale, sur deux maisons d'essai créées au
// début du fichier et effacées à la fin. Aucune donnée réelle.
//
// Deux sortes de tests :
// - les tests ordinaires gardent ce qui protège aujourd'hui (jeton faux ou
//   d'une autre maison, ressource éteinte, bornes des paramètres, plafonds,
//   aucune écriture après un refus) ;
// - « P0-B : ... » marqués todo : un défaut constaté, non corrigé dans ce lot
//   parce que le correctif touche un autre chantier (Carte QR, Réservations)
//   ou attend une décision. Ils décrivent l'état attendu et échouent
//   aujourd'hui. Fiches : docs/human-intelligence/P0-B-04-LIVRAISON-2026-12-03.md.
import { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { clientAnonyme, psql, testComportement as test } from './outils.mjs';

const A = 'essai-p0b04-a';
const B = 'essai-p0b04-b';
const EMPLOYE_A = 'essai-p0b04-employe-a';
const EMPLOYE_B = 'essai-p0b04-employe-b';
const CODE_A = '4821';
const CODE_B = '7391';
const CAT_A = 'a0b04000-0000-4000-8000-00000000000a';
const CAT_B = 'a0b04000-0000-4000-8000-00000000000b';
const CARTE_A = 'a0b04000-0000-4000-8000-0000000000c1';
const BROUILLON_A = 'a0b04000-0000-4000-8000-0000000000c2';
const CARTE_B = 'a0b04000-0000-4000-8000-0000000000c3';
const BORNE_A = 'a0b04000-0000-4000-8000-0000000000e1';
const BORNE_R = 'a0b04000-0000-4000-8000-0000000000e2';
const BORNE_B = 'a0b04000-0000-4000-8000-0000000000e3';
const CHAMBRE_A = 'a0b04000-0000-4000-8000-0000000000f1';
const CHAMBRE_A_VIDE = 'a0b04000-0000-4000-8000-0000000000f2';
const CHAMBRE_B = 'a0b04000-0000-4000-8000-0000000000f3';
const jeton64 = (graine) => graine.padEnd(64, '0');
const JETON_BORNE_A = jeton64('essai-p0b04-borne-a-');
const JETON_BORNE_R = jeton64('essai-p0b04-borne-revoquee-');
const JETON_BORNE_B = jeton64('essai-p0b04-borne-b-');
const JETON_CHAMBRE_A = 'a0b04000000040008000000000000f01';
const JETON_CHAMBRE_A_VIDE = 'a0b04000000040008000000000000f02';
const JETON_CHAMBRE_B = 'a0b04000000040008000000000000f03';
const ADRESSE_A = 'essai-p0b04-carte-a';
const ADRESSE_BROUILLON = 'essai-p0b04-brouillon';
const ADRESSE_B = 'essai-p0b04-carte-b';

const NETTOYAGE = `
do $nettoyage$
declare t record; restes int; passe int := 0;
begin
  delete from public.reservation_tables where reservation_id in (select id from public.reservations where etablissement_id in ('${A}', '${B}'));
  delete from public.carte_plats where carte_id in (select id from public.cartes where etablissement_id in ('${A}', '${B}'));
  loop
    passe := passe + 1;
    restes := 0;
    for t in select c.table_name from information_schema.columns c
               join information_schema.tables tb on tb.table_schema = c.table_schema and tb.table_name = c.table_name and tb.table_type = 'BASE TABLE'
              where c.table_schema = 'public' and c.column_name = 'etablissement_id' and c.table_name <> 'etablissements' loop
      begin
        execute format('delete from public.%I where etablissement_id::text in (%L, %L)', t.table_name, '${A}', '${B}');
      exception when others then restes := restes + 1;
      end;
    end loop;
    exit when restes = 0 or passe >= 6;
  end loop;
  delete from public.profiles where id in ('${EMPLOYE_A}', '${EMPLOYE_B}');
  delete from public.etablissements where id in ('${A}', '${B}');
end $nettoyage$;`;

const HORAIRES = `(select jsonb_object_agg(d::text, '{"midi": {"de": "11:30", "a": "14:00"}, "soir": {"de": "18:00", "a": "22:00"}}'::jsonb) from generate_series(1, 7) d)`;
const JOUR = `((now() at time zone 'Europe/Zurich')::date + 2)`;
const IMAGE = 'https://essai.local/storage/v1/object/public/recette-photos/essai-p0b04.jpg';

const FIXTURES = `
begin;
insert into public.etablissements (id, nom, actif, modules_actifs) values
  ('${A}', 'Maison essai A', true, array['demandes']),
  ('${B}', 'Maison essai B', true, null);
insert into public.profiles (id, email, prenom, nom, role, etablissement_ids, actif) values
  ('${EMPLOYE_A}', 'employe-a-p0b04@essai.test', 'Employe', 'Essai A', 'cuisinier', array['${A}'], true),
  ('${EMPLOYE_B}', 'employe-b-p0b04@essai.test', 'Employe', 'Essai B', 'cuisinier', array['${B}'], true);
insert into public.plats (id, etablissement_id, nom, categorie, prix_vente, actif) values
  ('p0b04-a-plat1', '${A}', 'Plat essai un', 'Plats', 12.5, true),
  ('p0b04-a-plat2', '${A}', 'Plat essai deux', 'Plats', 8, true),
  ('p0b04-a-hors', '${A}', 'Plat hors carte', 'Plats', 5, true),
  ('p0b04-b-plat1', '${B}', 'Plat essai B', 'Plats', 30, true);
insert into public.cartes (id, etablissement_id, nom, archive, masquee) values
  ('p0b04-a-carte', '${A}', 'Carte essai A', false, false),
  ('p0b04-b-carte', '${B}', 'Carte essai B', false, false);
insert into public.carte_plats (carte_id, plat_id) values
  ('p0b04-a-carte', 'p0b04-a-plat1'), ('p0b04-a-carte', 'p0b04-a-plat2'), ('p0b04-b-carte', 'p0b04-b-plat1');
insert into public.caisse_categories (id, etablissement_id, nom, actif) values
  ('${CAT_A}', '${A}', 'Plats', true), ('${CAT_B}', '${B}', 'Plats', true);
insert into public.caisse_commande_qr_parametres (etablissement_id, actif, slug, categories, plages, appel_serveur, demande_addition) values
  ('${A}', true, '${A}', array['${CAT_A}']::uuid[], '[]', true, true),
  ('${B}', true, '${B}', array['${CAT_B}']::uuid[], '[]', false, false);
insert into public.salles (id, etablissement_id, nom, actif) values
  ('p0b04-a-salle', '${A}', 'Salle essai A', true), ('p0b04-b-salle', '${B}', 'Salle essai B', true);
insert into public.salle_tables (id, etablissement_id, salle_id, nom, nb_places, actif, jeton_qr) values
  ('p0b04-a-t1', '${A}', 'p0b04-a-salle', 'T1', 4, true, 'essai-p0b04-jeton-a-un-0001'),
  ('p0b04-a-t2', '${A}', 'p0b04-a-salle', 'T2', 2, true, 'essai-p0b04-jeton-a-deux-002'),
  ('p0b04-a-t3', '${A}', 'p0b04-a-salle', 'T3', 2, false, 'essai-p0b04-jeton-a-trois-03'),
  ('p0b04-b-t1', '${B}', 'p0b04-b-salle', 'T1', 4, true, 'essai-p0b04-jeton-b-un-0001');
insert into public.cartes_graphiques (id, etablissement_id, carte_id, nom, adresse, statut, plages, langue) values
  ('${CARTE_A}', '${A}', 'p0b04-a-carte', 'Carte essai A', '${ADRESSE_A}', 'publiee', '[]', 'fr'),
  ('${BROUILLON_A}', '${A}', null, 'Brouillon essai A', '${ADRESSE_BROUILLON}', 'brouillon', '[]', 'fr'),
  ('${CARTE_B}', '${B}', 'p0b04-b-carte', 'Carte essai B', '${ADRESSE_B}', 'publiee', '[]', 'fr');
insert into public.cartes_graphiques_pages (id, carte_graphique_id, etablissement_id, ordre, image_url, largeur, hauteur) values
  ('a0b04000-0000-4000-8000-0000000000d1', '${CARTE_A}', '${A}', 0, '${IMAGE}', 1000, 1400),
  ('a0b04000-0000-4000-8000-0000000000d3', '${CARTE_B}', '${B}', 0, '${IMAGE}', 1000, 1400);
insert into public.cartes_graphiques_zones (page_id, etablissement_id, x, y, largeur, hauteur, plat_id) values
  ('a0b04000-0000-4000-8000-0000000000d1', '${A}', 0.1, 0.1, 0.2, 0.1, 'p0b04-a-plat1'),
  ('a0b04000-0000-4000-8000-0000000000d1', '${A}', 0.1, 0.3, 0.2, 0.1, 'p0b04-a-plat2'),
  ('a0b04000-0000-4000-8000-0000000000d3', '${B}', 0.1, 0.1, 0.2, 0.1, 'p0b04-b-plat1');
insert into public.reservation_en_ligne_parametres (etablissement_id, en_ligne_actif, slug, horaires, max_couverts, horizon_jours, pas_minutes, delai_min_heures, choix_table, salles_choix_table, questions_en_ligne) values
  ('${A}', true, '${A}', ${HORAIRES}, 8, 60, 15, 0, true, array['p0b04-a-salle'],
   '[{"id": "q1", "libelle": "Occasion", "choix": ["Anniversaire", "Affaires"], "obligatoire": true}, {"id": "q2", "libelle": "allergies", "choix": ["Oui", "Non"]}]'),
  ('${B}', true, '${B}', ${HORAIRES}, 8, 60, 15, 0, false, '{}', '[]');
insert into public.reservations (id, etablissement_id, date_service, service, heure_arrivee, nb_couverts, nom, statut, origine) values
  ('p0b04-a-resa1', '${A}', ${JOUR}, 'soir', '19:00', 4, 'Occupant essai', 'confirme', 'equipe');
insert into public.reservation_tables (reservation_id, table_id) values ('p0b04-a-resa1', 'p0b04-a-t1');
insert into public.bornes_pointage (id, etablissement_id, nom, jeton_empreinte, revoquee_le) values
  ('${BORNE_A}', '${A}', 'Borne essai A', public.pointage_empreinte('${JETON_BORNE_A}'), null),
  ('${BORNE_R}', '${A}', 'Borne essai retiree', public.pointage_empreinte('${JETON_BORNE_R}'), now()),
  ('${BORNE_B}', '${B}', 'Borne essai B', public.pointage_empreinte('${JETON_BORNE_B}'), null);
insert into public.pointage_codes (user_id, etablissement_id, code_empreinte) values
  ('${EMPLOYE_A}', '${A}', public.pointage_empreinte('${A}:${CODE_A}')),
  ('${EMPLOYE_B}', '${B}', public.pointage_empreinte('${B}:${CODE_B}'));
insert into public.chambres (id, etablissement_id, numero, actif) values
  ('${CHAMBRE_A}', '${A}', 'E101', true), ('${CHAMBRE_A_VIDE}', '${A}', 'E102', true), ('${CHAMBRE_B}', '${B}', 'E201', true);
insert into public.demandes_qr_chambres (chambre_id, etablissement_id, jeton) values
  ('${CHAMBRE_A}', '${A}', '${JETON_CHAMBRE_A}'), ('${CHAMBRE_A_VIDE}', '${A}', '${JETON_CHAMBRE_A_VIDE}'), ('${CHAMBRE_B}', '${B}', '${JETON_CHAMBRE_B}');
insert into public.demandes_qr_parametres (etablissement_id, actif, libelles) values
  ('${A}', true, array['Serviettes', 'Oreiller', 'Eau']), ('${B}', true, array['Serviettes']);
insert into public.reglages_modules (etablissement_id, module, config) values
  ('${A}', 'demandes', '{"categories": [{"libelle": "Serviettes", "pole": "etages", "priorite": "normale", "delai_minutes": 30}, {"libelle": "Oreiller", "pole": "etages"}, {"libelle": "Eau", "pole": "etages"}, {"libelle": "Taxi", "pole": "reception"}]}'),
  ('${B}', 'demandes', '{"categories": [{"libelle": "Serviettes", "pole": "etages"}]}');
insert into public.sejours (etablissement_id, chambre_id, nom_hote, arrivee, depart, statut) values
  ('${A}', '${CHAMBRE_A}', 'Hote essai A', (now() at time zone 'Europe/Zurich')::date - 1, ${JOUR}, 'en_maison'),
  ('${B}', '${CHAMBRE_B}', 'Hote essai B', (now() at time zone 'Europe/Zurich')::date - 1, ${JOUR}, 'en_maison');
commit;
select id || '=' || jeton_qr from public.salle_tables where etablissement_id in ('${A}', '${B}');`;

const anon = clientAnonyme();
let jetons = {};
let jour = '';

before(() => {
  psql(NETTOYAGE);
  const sortie = psql(FIXTURES);
  jetons = Object.fromEntries(sortie.split(/\r?\n/).filter((l) => /^p0b04-/.test(l)).map((l) => l.split('=')));
  assert.equal(Object.keys(jetons).length, 4, `jetons des tables d'essai : ${sortie}`);
  jour = psql(`select to_char(${JOUR}, 'YYYY-MM-DD');`);
});

after(() => {
  psql(NETTOYAGE);
  assert.equal(psql(`select count(*) from public.etablissements where id in ('${A}', '${B}');`), '0', 'maisons d\'essai effacées');
});

/** Appel sans compte, par l'API. L'erreur d'API fait échouer le test : seule la réponse de la fonction est jugée. */
async function appel(fonction, args) {
  const { data, error } = await anon.rpc(fonction, args);
  assert.equal(error, null, `${fonction} : ${error?.message}`);
  return data;
}
const compte = (requete) => Number(psql(requete));
const appareil = () => randomUUID();

/** Maison A éteinte le temps d'un essai, rallumée quoi qu'il arrive. */
async function maisonEteinte(essai) {
  psql(`update public.etablissements set actif = false where id = '${A}';`);
  try { await essai(); } finally { psql(`update public.etablissements set actif = true where id = '${A}';`); }
}

// ---------------------------------------------------------------------------
// Catalogue : la liste des fonctions anonymes et leurs réglages
// ---------------------------------------------------------------------------

const ANONYMES = ['borne_etat', 'carte_appeler', 'carte_compter', 'carte_publique', 'commande_qr_carte', 'commande_qr_envoyer',
  'demande_chambre_envoyer', 'demande_chambre_ouvrir', 'demande_chambre_suivi', 'pointer_borne', 'table_en_ligne_plan', 'table_en_ligne_questions'];

test('exactement douze fonctions SECURITY DEFINER sont exécutables par anon, chacune à une seule signature, propriétaire postgres, chemin fixé, sans droit PUBLIC (P0-B-04)', () => {
  const lignes = psql(`select p.proname || '|' || pg_get_userbyid(p.proowner) || '|' || coalesce(array_to_string(p.proconfig, ';'), '') || '|' || coalesce(array_to_string(p.proacl, ','), 'NULL')
      || '|' || (select count(*) from pg_proc q where q.pronamespace = p.pronamespace and q.proname = p.proname)
    from pg_proc p
   where p.pronamespace = 'public'::regnamespace and p.prosecdef and p.prorettype <> 'trigger'::regtype and has_function_privilege('anon', p.oid, 'EXECUTE')
   order by 1;`).split(/\r?\n/).filter(Boolean).map((l) => l.split('|'));
  assert.deepEqual(lignes.map((l) => l[0]), ANONYMES, 'liste des fonctions anonymes');
  for (const [nom, proprietaire, reglages, acl, signatures] of lignes) {
    assert.equal(proprietaire, 'postgres', `${nom} : propriétaire`);
    assert.equal(reglages, 'search_path=public, pg_temp', `${nom} : chemin de recherche`);
    assert.ok(!/(^|,)=X/.test(acl) && acl !== 'NULL', `${nom} : aucun droit PUBLIC (${acl})`);
    assert.match(acl, /(^|,)anon=X\//, `${nom} : droit anon explicite`);
    assert.equal(signatures, '1', `${nom} : une seule signature`);
  }
  // Les fonctions d'aide qu'elles appellent restent fermées à anon.
  for (const aide of ['demandes_qr_chambre_du_jeton', 'demandes_qr_sejour', 'demandes_qr_ouvertes', 'caisse_qr_articles', 'caisse_qr_ouvert', 'resa_tables_libres_en_ligne', 'pointage_empreinte']) {
    assert.equal(psql(`select bool_or(has_function_privilege('anon', p.oid, 'EXECUTE')) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = '${aide}';`), 'f', `${aide} fermée à anon`);
  }
  // Un plat n'a qu'un bouton de caisse : la commande par QR ne peut pas compter une ligne deux fois.
  assert.equal(psql(`select count(*) from pg_constraint where conname = 'caisse_boutons_plat_id_key' and contype = 'u';`), '1');
});

// ---------------------------------------------------------------------------
// carte_publique
// ---------------------------------------------------------------------------

test('carte_publique : adresse mal formée, inconnue, brouillon, carte cachée ou maison éteinte rendent « introuvable » (P0-B-04)', async () => {
  for (const adresse of ['Pas Une Adresse!', 'essai-p0b04-inconnue', ADRESSE_BROUILLON, null]) {
    assert.deepEqual(await appel('carte_publique', { p_adresse: adresse }), { erreur: 'introuvable' }, `adresse ${adresse}`);
  }
  psql(`update public.cartes set masquee = true where id = 'p0b04-a-carte';`);
  try {
    assert.deepEqual(await appel('carte_publique', { p_adresse: ADRESSE_A }), { erreur: 'introuvable' }, 'carte de l\'app cachée');
  } finally { psql(`update public.cartes set masquee = false where id = 'p0b04-a-carte';`); }
  await maisonEteinte(async () => {
    assert.deepEqual(await appel('carte_publique', { p_adresse: ADRESSE_A }), { erreur: 'introuvable' }, 'maison éteinte');
  });
});

test('carte_publique : la carte ne sert que les plats de ses zones et rien d\'une autre maison ; un jeton faux, d\'une autre maison ou d\'une table retirée ne change rien à la réponse (P0-B-04)', async () => {
  const sans = await appel('carte_publique', { p_adresse: ADRESSE_A });
  assert.equal(sans.etablissement, 'Maison essai A');
  assert.deepEqual(sans.plats.map((p) => p.id).sort(), ['p0b04-a-plat1', 'p0b04-a-plat2'], 'plats des zones seulement');
  assert.deepEqual(sans.cartes.map((c) => c.adresse), [ADRESSE_A], 'cartes publiées de la maison seulement');
  assert.equal(sans.table, null);
  assert.equal(sans.commande, null);
  assert.equal(sans.appels, null);
  assert.equal(sans.pages.length, 1);
  assert.equal(sans.pages[0].zones.length, 2);
  for (const jeton of [jetons['p0b04-b-t1'], jetons['p0b04-a-t3'], 'essai-p0b04-jeton-inconnu-000', 'court']) {
    assert.deepEqual(await appel('carte_publique', { p_adresse: ADRESSE_A, p_jeton: jeton }), sans, `jeton ${jeton}`);
  }
  const avec = await appel('carte_publique', { p_adresse: ADRESSE_A, p_jeton: jetons['p0b04-a-t1'] });
  assert.equal(avec.table, 'T1');
  assert.equal(avec.commande, A);
  assert.deepEqual(avec.appels, { serveur: true, addition: true });
});

// ---------------------------------------------------------------------------
// carte_compter
// ---------------------------------------------------------------------------

const lignesComptees = () => psql(`select type || ':' || source || ':' || coalesce(plat_id, '-') || ':' || compte from public.carte_consultations
  where etablissement_id = '${A}' order by 1;`).split(/\r?\n/).filter(Boolean);

test('carte_compter : compte une ouverture et les fiches des plats de la carte seulement ; source « table » pour un jeton de la maison ; réponse toujours neutre (P0-B-04)', async () => {
  psql(`delete from public.carte_consultations where etablissement_id in ('${A}', '${B}');`);
  const neutre = { ok: true };
  assert.deepEqual(await appel('carte_compter', { p_adresse: ADRESSE_A, p_evenements: [{ type: 'ouverture' }] }), neutre);
  assert.deepEqual(await appel('carte_compter', { p_adresse: ADRESSE_A, p_evenements: [{ type: 'ouverture' }] }), neutre);
  assert.deepEqual(await appel('carte_compter', { p_adresse: ADRESSE_A, p_jeton: jetons['p0b04-a-t1'], p_evenements: [{ type: 'ouverture' }] }), neutre);
  assert.deepEqual(await appel('carte_compter', { p_adresse: ADRESSE_A, p_jeton: jetons['p0b04-b-t1'], p_evenements: [{ type: 'ouverture' }] }), neutre);
  const fiches = [
    ...Array.from({ length: 60 }, () => ({ type: 'fiche', plat: 'p0b04-a-plat1' })),
    { type: 'fiche', plat: 'p0b04-a-hors' }, { type: 'fiche', plat: 'p0b04-b-plat1' }, { type: 'inconnu' }, 'texte',
  ];
  assert.deepEqual(await appel('carte_compter', { p_adresse: ADRESSE_A, p_evenements: fiches }), neutre);
  assert.deepEqual(lignesComptees(), ['fiche:site:p0b04-a-plat1:1', 'ouverture:site:-:3', 'ouverture:table:-:1']);
  // Refus : brouillon, adresse inconnue, carte d'une autre maison avec un plat de A, forme fausse.
  assert.deepEqual(await appel('carte_compter', { p_adresse: ADRESSE_BROUILLON, p_evenements: [{ type: 'ouverture' }] }), neutre);
  assert.deepEqual(await appel('carte_compter', { p_adresse: 'essai-p0b04-inconnue', p_evenements: [{ type: 'ouverture' }] }), neutre);
  assert.deepEqual(await appel('carte_compter', { p_adresse: ADRESSE_B, p_evenements: [{ type: 'fiche', plat: 'p0b04-a-plat1' }] }), neutre);
  assert.deepEqual(await appel('carte_compter', { p_adresse: ADRESSE_A, p_evenements: { type: 'ouverture' } }), neutre);
  assert.deepEqual(lignesComptees(), ['fiche:site:p0b04-a-plat1:1', 'ouverture:site:-:3', 'ouverture:table:-:1'], 'aucune écriture après un refus');
  assert.equal(compte(`select count(*) from public.carte_consultations where etablissement_id = '${B}';`), 0, 'rien compté pour B');
  await maisonEteinte(async () => {
    assert.deepEqual(await appel('carte_compter', { p_adresse: ADRESSE_A, p_evenements: [{ type: 'ouverture' }] }), neutre);
  });
  assert.deepEqual(lignesComptees(), ['fiche:site:p0b04-a-plat1:1', 'ouverture:site:-:3', 'ouverture:table:-:1'], 'maison éteinte : rien compté');
});

test('P0-B : carte_compter devrait plafonner les comptages répétés d\'une même source (40 appels identiques en quelques secondes n\'ajoutent pas 40 ouvertures)', { todo: 'P0-B-04, constat sur carte_compter : aucun plafond, les statistiques de la carte se gonflent sans limite ; correctif au chantier Carte QR' }, async () => {
  psql(`delete from public.carte_consultations where etablissement_id = '${A}';`);
  for (let i = 0; i < 40; i++) await appel('carte_compter', { p_adresse: ADRESSE_A, p_evenements: [{ type: 'ouverture' }] });
  const n = compte(`select coalesce(sum(compte), 0) from public.carte_consultations where etablissement_id = '${A}' and type = 'ouverture';`);
  assert.ok(n < 40, `${n} ouvertures comptées pour 40 appels identiques`);
});

// ---------------------------------------------------------------------------
// carte_appeler
// ---------------------------------------------------------------------------

const appelsA = () => compte(`select count(*) from public.caisse_appels_table where etablissement_id = '${A}';`);

test('carte_appeler : forme, jeton d\'une autre maison, table retirée, geste éteint et maison éteinte sont refusés sans écriture ; un appel par table et par geste ; deux appels par minute et par appareil (P0-B-04)', async () => {
  psql(`delete from public.caisse_appels_table where etablissement_id in ('${A}', '${B}');`);
  const u = appareil();
  const t1 = jetons['p0b04-a-t1'];
  assert.deepEqual(await appel('carte_appeler', { p_adresse: ADRESSE_A, p_jeton: t1, p_type: 'autre', p_appareil: u }), { erreur: 'type' });
  assert.deepEqual(await appel('carte_appeler', { p_adresse: ADRESSE_A, p_jeton: t1, p_type: 'serveur', p_appareil: 'pas-un-uuid' }), { erreur: 'appareil' });
  const indisponible = { erreur: 'indisponible' };
  assert.deepEqual(await appel('carte_appeler', { p_adresse: ADRESSE_A, p_jeton: jetons['p0b04-b-t1'], p_type: 'serveur', p_appareil: u }), indisponible, 'jeton de B sur la carte de A');
  assert.deepEqual(await appel('carte_appeler', { p_adresse: ADRESSE_A, p_jeton: jetons['p0b04-a-t3'], p_type: 'serveur', p_appareil: u }), indisponible, 'table retirée');
  assert.deepEqual(await appel('carte_appeler', { p_adresse: ADRESSE_B, p_jeton: jetons['p0b04-b-t1'], p_type: 'serveur', p_appareil: u }), indisponible, 'gestes éteints chez B');
  assert.deepEqual(await appel('carte_appeler', { p_adresse: ADRESSE_BROUILLON, p_jeton: t1, p_type: 'serveur', p_appareil: u }), indisponible, 'brouillon');
  await maisonEteinte(async () => {
    assert.deepEqual(await appel('carte_appeler', { p_adresse: ADRESSE_A, p_jeton: t1, p_type: 'serveur', p_appareil: u }), indisponible, 'maison éteinte');
  });
  assert.equal(appelsA(), 0, 'aucune écriture après un refus');
  assert.deepEqual(await appel('carte_appeler', { p_adresse: ADRESSE_A, p_jeton: t1, p_type: 'serveur', p_appareil: u }), { ok: true });
  assert.deepEqual(await appel('carte_appeler', { p_adresse: ADRESSE_A, p_jeton: t1, p_type: 'serveur', p_appareil: appareil() }), { ok: true, deja: true });
  assert.deepEqual(await appel('carte_appeler', { p_adresse: ADRESSE_A, p_jeton: t1, p_type: 'addition', p_appareil: u }), { ok: true });
  assert.deepEqual(await appel('carte_appeler', { p_adresse: ADRESSE_A, p_jeton: jetons['p0b04-a-t2'], p_type: 'serveur', p_appareil: u }), { erreur: 'trop_vite' });
  assert.equal(psql(`select string_agg(table_id || ':' || table_nom || ':' || type, ',' order by type) from public.caisse_appels_table where etablissement_id = '${A}';`),
    'p0b04-a-t1:T1:addition,p0b04-a-t1:T1:serveur');
  assert.equal(compte(`select count(*) from public.caisse_appels_table where etablissement_id = '${B}';`), 0);
});

// ---------------------------------------------------------------------------
// commande_qr_carte et commande_qr_envoyer
// ---------------------------------------------------------------------------

/** Plages de la commande de A qui ne couvrent pas l'heure de Zurich, le temps d'un essai. */
async function commandeFermee(essai) {
  psql(`update public.caisse_commande_qr_parametres set plages = jsonb_build_array(jsonb_build_object(
      'de', to_char((now() at time zone 'Europe/Zurich') + interval '2 hours', 'HH24:MI'),
      'a', to_char((now() at time zone 'Europe/Zurich') + interval '3 hours', 'HH24:MI'))) where etablissement_id = '${A}';`);
  try { await essai(); } finally { psql(`update public.caisse_commande_qr_parametres set plages = '[]' where etablissement_id = '${A}';`); }
}

test('commande_qr_carte : les produits ouverts de la maison seulement ; adresse inconnue, commande éteinte ou maison éteinte rendent « introuvable » ; fermé, aucun produit (P0-B-04)', async () => {
  const carte = await appel('commande_qr_carte', { p_slug: A, p_jeton: jetons['p0b04-a-t1'] });
  assert.equal(carte.ouvert, true);
  assert.equal(carte.table, 'T1');
  assert.deepEqual(carte.produits.map((p) => `${p.id}:${p.prix}`).sort(), ['p0b04-a-plat1:12.5', 'p0b04-a-plat2:8']);
  assert.deepEqual(carte.categories.map((c) => c.id), [CAT_A]);
  assert.equal((await appel('commande_qr_carte', { p_slug: A, p_jeton: jetons['p0b04-b-t1'] })).table, null, 'jeton de B');
  for (const slug of ['Pas Un Slug!', 'essai-p0b04-inconnu', null]) {
    assert.deepEqual(await appel('commande_qr_carte', { p_slug: slug }), { erreur: 'introuvable' }, `slug ${slug}`);
  }
  await maisonEteinte(async () => {
    assert.deepEqual(await appel('commande_qr_carte', { p_slug: A }), { erreur: 'introuvable' }, 'maison éteinte');
  });
  psql(`update public.caisse_commande_qr_parametres set actif = false where etablissement_id = '${B}';`);
  try {
    assert.deepEqual(await appel('commande_qr_carte', { p_slug: B }), { erreur: 'introuvable' }, 'commande éteinte');
  } finally { psql(`update public.caisse_commande_qr_parametres set actif = true where etablissement_id = '${B}';`); }
  await commandeFermee(async () => {
    const fermee = await appel('commande_qr_carte', { p_slug: A });
    assert.equal(fermee.ouvert, false);
    assert.deepEqual(fermee.produits, []);
  });
});

const commandesA = () => compte(`select count(*) from public.caisse_commandes_qr where etablissement_id = '${A}';`);

test('commande_qr_envoyer : le prix et le total viennent de la base ; produit d\'une autre maison ou hors carte, panier hors bornes, table d\'une autre maison, prénom ou appareil faux, commande fermée ou maison éteinte sont refusés sans écriture (P0-B-04)', async () => {
  psql(`delete from public.caisse_commandes_qr where etablissement_id in ('${A}', '${B}');`);
  const base = { p_slug: A, p_table: null, p_au_bar: false, p_prenom: 'Lou', p_jeton: jetons['p0b04-a-t1'] };
  const ligne = (plat, quantite) => [{ plat_id: plat, quantite }];
  const refus = [
    [{ ...base, p_lignes: ligne('p0b04-b-plat1', 1), p_appareil: appareil() }, { erreur: 'produit', produits: ['p0b04-b-plat1'] }],
    [{ ...base, p_lignes: ligne('p0b04-a-hors', 1), p_appareil: appareil() }, { erreur: 'produit', produits: ['p0b04-a-hors'] }],
    [{ ...base, p_lignes: ligne('p0b04-a-plat1', 11), p_appareil: appareil() }, { erreur: 'panier' }],
    [{ ...base, p_lignes: ligne('p0b04-a-plat1', 0), p_appareil: appareil() }, { erreur: 'panier' }],
    [{ ...base, p_lignes: ligne('p0b04-a-plat1', -1), p_appareil: appareil() }, { erreur: 'panier' }],
    [{ ...base, p_lignes: ligne('p0b04-a-plat1', 1.5), p_appareil: appareil() }, { erreur: 'panier' }],
    [{ ...base, p_lignes: Array.from({ length: 21 }, () => ({ plat_id: 'p0b04-a-plat1', quantite: 1 })), p_appareil: appareil() }, { erreur: 'panier' }],
    [{ ...base, p_lignes: [{ plat_id: 'p0b04-a-plat1', quantite: 10 }, { plat_id: 'p0b04-a-plat2', quantite: 10 }, { plat_id: 'p0b04-a-plat2', format_id: randomUUID(), quantite: 10 }, { plat_id: 'p0b04-a-plat1', format_id: randomUUID(), quantite: 1 }], p_appareil: appareil() }, { erreur: 'panier' }],
    [{ ...base, p_jeton: jetons['p0b04-b-t1'], p_lignes: ligne('p0b04-a-plat1', 1), p_appareil: appareil() }, { erreur: 'table' }],
    [{ ...base, p_jeton: null, p_table: 'T9', p_lignes: ligne('p0b04-a-plat1', 1), p_appareil: appareil() }, { erreur: 'table' }],
    [{ ...base, p_jeton: null, p_table: 'T3', p_lignes: ligne('p0b04-a-plat1', 1), p_appareil: appareil() }, { erreur: 'table' }],
    [{ ...base, p_prenom: '  ', p_lignes: ligne('p0b04-a-plat1', 1), p_appareil: appareil() }, { erreur: 'prenom' }],
    [{ ...base, p_lignes: ligne('p0b04-a-plat1', 1), p_appareil: 'pas-un-uuid' }, { erreur: 'appareil' }],
    [{ ...base, p_slug: 'essai-p0b04-inconnu', p_lignes: ligne('p0b04-a-plat1', 1), p_appareil: appareil() }, { erreur: 'introuvable' }],
  ];
  for (const [args, attendu] of refus) assert.deepEqual(await appel('commande_qr_envoyer', args), attendu, JSON.stringify(args.p_lignes));
  await commandeFermee(async () => {
    assert.deepEqual(await appel('commande_qr_envoyer', { ...base, p_lignes: ligne('p0b04-a-plat1', 1), p_appareil: appareil() }), { erreur: 'ferme' });
  });
  await maisonEteinte(async () => {
    assert.deepEqual(await appel('commande_qr_envoyer', { ...base, p_lignes: ligne('p0b04-a-plat1', 1), p_appareil: appareil() }), { erreur: 'introuvable' });
  });
  assert.equal(commandesA(), 0, 'aucune écriture après un refus');
  // Un prix glissé dans la ligne est ignoré : 2 x 12,50 = 25.
  const ok = await appel('commande_qr_envoyer', { ...base, p_lignes: [{ plat_id: 'p0b04-a-plat1', quantite: 2, prix_unitaire: 0.01 }], p_appareil: appareil() });
  assert.deepEqual(ok, { ok: true, total: 25, articles: 2 });
  assert.equal(psql(`select table_id || ':' || total || ':' || statut || ':' || (lignes -> 0 ->> 'prix_unitaire') from public.caisse_commandes_qr where etablissement_id = '${A}';`), 'p0b04-a-t1:25.00:a_valider:12.50');
  assert.equal(compte(`select count(*) from public.caisse_commandes_qr where etablissement_id = '${B}';`), 0);
});

test('commande_qr_envoyer : deux commandes par minute et par appareil, la troisième est refusée sans écriture (P0-B-04)', async () => {
  const u = appareil();
  const args = { p_slug: A, p_table: null, p_au_bar: true, p_prenom: 'Sam', p_lignes: [{ plat_id: 'p0b04-a-plat2', quantite: 1 }], p_appareil: u };
  assert.equal((await appel('commande_qr_envoyer', args)).ok, true);
  assert.equal((await appel('commande_qr_envoyer', args)).ok, true);
  const avant = commandesA();
  assert.deepEqual(await appel('commande_qr_envoyer', args), { erreur: 'trop_vite' });
  assert.equal(commandesA(), avant);
});

// ---------------------------------------------------------------------------
// borne_etat et pointer_borne
// ---------------------------------------------------------------------------

const essaisBorne = (borne) => compte(`select count(*) from public.bornes_pointage_essais where borne_id = '${borne}';`);

test('borne_etat : jeton court ou inconnu, borne retirée ; la borne valide ne dit que son nom et sa maison ; aucune écriture (P0-B-04)', async () => {
  for (const jeton of [null, 'court', jeton64('essai-p0b04-borne-inconnue-')]) {
    assert.deepEqual(await appel('borne_etat', { p_jeton: jeton }), { valide: false, raison: 'borne_inconnue' }, `jeton ${jeton}`);
  }
  assert.deepEqual(await appel('borne_etat', { p_jeton: JETON_BORNE_R }), { valide: false, raison: 'revoquee' });
  assert.deepEqual(await appel('borne_etat', { p_jeton: JETON_BORNE_A }), { valide: true, nom: 'Borne essai A', etablissement_id: A, etablissement_nom: 'Maison essai A' });
  assert.equal(essaisBorne(BORNE_A) + essaisBorne(BORNE_R), 0);
});

test('pointer_borne : code juste, déjà pointé, code d\'une autre maison, code faux puis pause même avec le bon code ; borne retirée journalisée une fois par minute (P0-B-04)', async () => {
  const pointer = (jeton, code, extra = {}) => appel('pointer_borne', { p_jeton: jeton, p_code: code, ...extra });
  assert.deepEqual(await pointer('court', CODE_A), { ok: false, raison: 'borne_inconnue' });
  assert.deepEqual(await pointer(jeton64('essai-p0b04-borne-inconnue-'), CODE_A), { ok: false, raison: 'borne_inconnue' });
  const arrivee = await pointer(JETON_BORNE_A, CODE_A);
  assert.equal(arrivee.ok, true);
  assert.equal(arrivee.raison, 'arrivee');
  assert.equal(arrivee.hors_planning, true);
  assert.equal((await pointer(JETON_BORNE_A, CODE_A)).raison, 'deja');
  assert.equal(compte(`select count(*) from public.shifts where user_id = '${EMPLOYE_A}' and etablissement_id = '${A}' and pointage_debut is not null;`), 1, 'un seul horaire ouvert');
  assert.deepEqual(await pointer(JETON_BORNE_A, CODE_B), { ok: false, raison: 'code_faux', restants: 4 }, 'code de B sur la borne de A');
  for (const code of ['0000', '1111', 'abcd', null]) assert.equal((await pointer(JETON_BORNE_A, code)).raison, 'code_faux');
  const pause = await pointer(JETON_BORNE_A, CODE_A);
  assert.equal(pause.raison, 'attente', 'pause après cinq codes faux, même avec le bon code');
  assert.ok(pause.secondes > 0);
  assert.equal(compte(`select count(*) from public.shifts where user_id = '${EMPLOYE_B}';`), 0, 'aucun horaire pour B');
  assert.deepEqual(await pointer(JETON_BORNE_R, CODE_A), { ok: false, raison: 'revoquee' });
  assert.deepEqual(await pointer(JETON_BORNE_R, CODE_A), { ok: false, raison: 'revoquee' });
  assert.equal(essaisBorne(BORNE_R), 1, 'borne retirée : une ligne par minute');
});

test('pointer_borne : un identifiant d\'essai rejoué rend le même résultat sans écrire, et ne passe pas d\'une borne à l\'autre ; une heure hors fenêtre est refusée (P0-B-04)', async () => {
  const u = randomUUID();
  const premier = await appel('pointer_borne', { p_jeton: JETON_BORNE_B, p_code: CODE_B, p_client_uuid: u });
  assert.equal(premier.raison, 'arrivee');
  const avant = essaisBorne(BORNE_B);
  assert.deepEqual(await appel('pointer_borne', { p_jeton: JETON_BORNE_B, p_code: CODE_B, p_client_uuid: u }), { ok: true, raison: 'arrivee', doublon: true });
  assert.deepEqual(await appel('pointer_borne', { p_jeton: JETON_BORNE_A, p_code: CODE_B, p_client_uuid: u }), { ok: false, raison: 'borne_inconnue' });
  assert.equal(essaisBorne(BORNE_B), avant, 'rejeu sans écriture');
  const demain = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
  assert.deepEqual(await appel('pointer_borne', { p_jeton: JETON_BORNE_B, p_code: CODE_B, p_client_uuid: randomUUID(), p_event_at: demain }), { ok: false, raison: 'hors_fenetre' });
  assert.deepEqual(await appel('pointer_borne', { p_jeton: JETON_BORNE_B, p_code: CODE_B, p_event_at: new Date().toISOString() }), { ok: false, raison: 'hors_fenetre' }, 'heure fournie sans identifiant');
});

test('P0-B : pointer_borne devrait borner les essais hors fenêtre écrits au journal d\'une borne (25 appels n\'écrivent pas 25 lignes)', { todo: 'P0-B-04, constat sur pointer_borne : la ligne « hors_fenetre » est écrite à chaque appel, sans le plafond d\'une ligne par minute des lignes « attente » et « revoquee » ; il faut le jeton de la borne' }, async () => {
  const avant = compte(`select count(*) from public.bornes_pointage_essais where borne_id = '${BORNE_B}' and resultat = 'hors_fenetre';`);
  const demain = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
  for (let i = 0; i < 25; i++) await appel('pointer_borne', { p_jeton: JETON_BORNE_B, p_code: '0000', p_event_at: demain });
  const n = compte(`select count(*) from public.bornes_pointage_essais where borne_id = '${BORNE_B}' and resultat = 'hors_fenetre';`) - avant;
  assert.ok(n <= 5, `${n} lignes « hors_fenetre » pour 25 appels`);
});

// ---------------------------------------------------------------------------
// demande_chambre_ouvrir, demande_chambre_envoyer, demande_chambre_suivi
// ---------------------------------------------------------------------------

test('demande_chambre_ouvrir : jeton faux, maison sans le module Demandes ou réglage éteint rendent « introuvable » ; hors séjour, aucune demande ; sinon les demandes permises seulement (P0-B-04)', async () => {
  for (const jeton of [null, 'court', JETON_CHAMBRE_A.toUpperCase(), 'a0b04000000040008000000000000fff', JETON_CHAMBRE_B]) {
    assert.deepEqual(await appel('demande_chambre_ouvrir', { p_jeton: jeton }), { erreur: 'introuvable' }, `jeton ${jeton}`);
  }
  assert.deepEqual(await appel('demande_chambre_ouvrir', { p_jeton: JETON_CHAMBRE_A_VIDE }), { etablissement: 'Maison essai A', chambre: 'E102', hors_sejour: true });
  assert.deepEqual(await appel('demande_chambre_ouvrir', { p_jeton: JETON_CHAMBRE_A }),
    { etablissement: 'Maison essai A', chambre: 'E101', demandes: [{ libelle: 'Serviettes' }, { libelle: 'Oreiller' }, { libelle: 'Eau' }] });
  psql(`update public.demandes_qr_parametres set actif = false where etablissement_id = '${A}';`);
  try {
    assert.deepEqual(await appel('demande_chambre_ouvrir', { p_jeton: JETON_CHAMBRE_A }), { erreur: 'introuvable' }, 'réglage éteint');
  } finally { psql(`update public.demandes_qr_parametres set actif = true where etablissement_id = '${A}';`); }
  await maisonEteinte(async () => {
    assert.deepEqual(await appel('demande_chambre_ouvrir', { p_jeton: JETON_CHAMBRE_A }), { erreur: 'introuvable' }, 'maison éteinte');
  });
});

const demandesA = () => compte(`select count(*) from public.demandes where etablissement_id = '${A}';`);

test('demande_chambre_envoyer et demande_chambre_suivi : demande permise et nettoyée, une seule ouverte par libellé, trois par appareil en dix minutes ; le suivi ne montre que les demandes de l\'appareil (P0-B-04)', async () => {
  psql(`delete from public.demandes where etablissement_id in ('${A}', '${B}');`);
  const u = appareil();
  const envoyer = (jeton, libelle, app, note = null) => appel('demande_chambre_envoyer', { p_jeton: jeton, p_libelle: libelle, p_note: note, p_appareil: app });
  assert.deepEqual(await envoyer(JETON_CHAMBRE_A, 'Taxi', u), { erreur: 'demande' }, 'libellé non permis');
  assert.deepEqual(await envoyer(JETON_CHAMBRE_A, 'Serviettes', 'pas-un-uuid'), { erreur: 'introuvable' });
  assert.deepEqual(await envoyer(JETON_CHAMBRE_A_VIDE, 'Serviettes', u), { erreur: 'hors_sejour' });
  assert.deepEqual(await envoyer(JETON_CHAMBRE_B, 'Serviettes', u), { erreur: 'introuvable' }, 'maison sans le module Demandes');
  assert.equal(demandesA(), 0, 'aucune écriture après un refus');
  assert.deepEqual(await envoyer(JETON_CHAMBRE_A, ' serviettes ', u, 'Merci\u0007   beaucoup'), { ok: true });
  assert.equal(psql(`select pole || ':' || titre || ':' || detail || ':' || par_qr || ':' || (sejour_id is not null) || ':' || (echeance is not null) from public.demandes where etablissement_id = '${A}';`),
    'etages:Serviettes:Merci beaucoup:true:true:true');
  assert.deepEqual(await envoyer(JETON_CHAMBRE_A, 'Serviettes', appareil()), { ok: true, deja: true }, 'une seule ouverte par libellé');
  assert.deepEqual(await envoyer(JETON_CHAMBRE_A, 'Oreiller', u), { ok: true });
  assert.deepEqual(await envoyer(JETON_CHAMBRE_A, 'Eau', u), { ok: true });
  psql(`update public.demandes set statut = 'faite' where etablissement_id = '${A}' and titre = 'Serviettes';`);
  assert.deepEqual(await envoyer(JETON_CHAMBRE_A, 'Serviettes', u), { erreur: 'trop_vite' }, 'quatrième demande du même appareil en dix minutes');
  assert.equal(demandesA(), 3);
  const suivi = await appel('demande_chambre_suivi', { p_jeton: JETON_CHAMBRE_A, p_appareil: u });
  assert.deepEqual(suivi.demandes.map((d) => `${d.libelle}:${d.etat}`).sort(), ['Eau:recue', 'Oreiller:recue', 'Serviettes:faite']);
  assert.deepEqual(await appel('demande_chambre_suivi', { p_jeton: JETON_CHAMBRE_A, p_appareil: appareil() }), { demandes: [] }, 'autre appareil');
  assert.deepEqual(await appel('demande_chambre_suivi', { p_jeton: JETON_CHAMBRE_A, p_appareil: 'pas-un-uuid' }), { demandes: [] });
  assert.deepEqual(await appel('demande_chambre_suivi', { p_jeton: JETON_CHAMBRE_B, p_appareil: u }), { erreur: 'introuvable' });
  assert.equal(compte(`select count(*) from public.demandes where etablissement_id = '${B}';`), 0);
});

// ---------------------------------------------------------------------------
// table_en_ligne_questions et table_en_ligne_plan
// ---------------------------------------------------------------------------

const QUESTIONS_A = [{ id: 'q1', libelle: 'Occasion', choix: ['Anniversaire', 'Affaires'], obligatoire: true }];

test('table_en_ligne_questions : les questions valides de la maison seulement, sans la question « allergies » ; adresse inconnue ou réservation éteinte, liste vide (P0-B-04)', async () => {
  assert.deepEqual(await appel('table_en_ligne_questions', { p_adresse: A }), QUESTIONS_A);
  assert.deepEqual(await appel('table_en_ligne_questions', { p_adresse: ` ${A.toUpperCase()} ` }), QUESTIONS_A);
  for (const adresse of [B, 'essai-p0b04-inconnue', null]) assert.deepEqual(await appel('table_en_ligne_questions', { p_adresse: adresse }), [], `adresse ${adresse}`);
  psql(`update public.reservation_en_ligne_parametres set en_ligne_actif = false where etablissement_id = '${A}';`);
  try {
    assert.deepEqual(await appel('table_en_ligne_questions', { p_adresse: A }), [], 'réservation en ligne éteinte');
  } finally { psql(`update public.reservation_en_ligne_parametres set en_ligne_actif = true where etablissement_id = '${A}';`); }
});

test('table_en_ligne_plan : paramètres, choix de table éteint, couverts, jour et heure hors bornes sont refusés ; une table prise ne dit ni son nom ni son identifiant ; rien d\'une autre maison (P0-B-04)', async () => {
  const plan = (args) => appel('table_en_ligne_plan', { p_adresse: A, p_jour: jour, p_heure: '19:00', p_personnes: 2, ...args });
  assert.deepEqual(await plan({ p_jour: null }), { ouvert: false, raison: 'parametres' });
  assert.deepEqual(await plan({ p_adresse: B }), { ouvert: false, raison: 'ferme' });
  assert.deepEqual(await plan({ p_adresse: 'essai-p0b04-inconnue' }), { ouvert: false, raison: 'ferme' });
  assert.deepEqual(await plan({ p_personnes: 9 }), { ouvert: false, raison: 'couverts' });
  assert.deepEqual(await plan({ p_personnes: 0 }), { ouvert: false, raison: 'couverts' });
  assert.deepEqual(await plan({ p_jour: '2020-01-01' }), { ouvert: false, raison: 'jour' });
  assert.deepEqual(await plan({ p_heure: '16:00' }), { ouvert: false, raison: 'horaire' });
  assert.deepEqual(await plan({ p_heure: '19:07' }), { ouvert: false, raison: 'horaire' });
  const ouvert = await plan({});
  assert.equal(ouvert.ouvert, true);
  assert.equal(ouvert.service, 'soir');
  assert.deepEqual(ouvert.salles.map((s) => s.id), ['p0b04-a-salle'], 'salles choisies de la maison seulement');
  const tables = ouvert.salles[0].tables;
  assert.equal(tables.length, 2, 'la table retirée n\'apparaît pas');
  assert.deepEqual(tables.filter((t) => t.libre).map((t) => `${t.id}:${t.nom}`), ['p0b04-a-t2:T2']);
  assert.deepEqual(tables.filter((t) => !t.libre).map((t) => `${t.id}:${t.nom}`), ['null:null'], 'la table prise reste anonyme');
});

test('P0-B : une maison éteinte ne devrait plus servir ses questions ni son plan de réservation en ligne', { todo: 'P0-B-04, constat sur table_en_ligne_questions et table_en_ligne_plan : etablissements.actif n\'est pas lu, contrairement aux autres fonctions anonymes ; correctif au chantier Réservations' }, async () => {
  await maisonEteinte(async () => {
    assert.deepEqual(await appel('table_en_ligne_questions', { p_adresse: A }), [], 'questions');
    assert.deepEqual(await appel('table_en_ligne_plan', { p_adresse: A, p_jour: jour, p_heure: '19:00', p_personnes: 2 }), { ouvert: false, raison: 'ferme' }, 'plan');
  });
});
