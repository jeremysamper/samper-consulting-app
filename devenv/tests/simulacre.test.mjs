// Simulacre des notifications et des SMS (lot P0-A.1, ticket 02).
//
// Le serveur part dans ce processus, sur 127.0.0.1:54399 avec un journal
// temporaire. Une notification part d'un vrai déclencheur de la base locale
// (push_nouvelle_resa, à l'insertion d'une réservation en ligne) ; un SMS part
// par pg_net vers l'adresse de la passerelle telle que la base la donne. Les
// deux arrivent au simulacre par host.docker.internal, sont journalisés en
// JSON, secrets et numéros masqués. Rien n'est retransmis.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { creerSimulacre, lireJournal, masquer, PORT_SIMULACRE } from '../simulacre/simulacre.mjs';
import { persona, psql, sqlTexte } from './outils.mjs';

const ICI = path.dirname(fileURLToPath(import.meta.url));
const ESSAI = `essai-p0a1-${Date.now()}`;
const journal = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'simulacre-')), 'journal.jsonl');
let simulacre;
let secretPush = null;

async function attendre(condition, delai = 15000) {
  const fin = Date.now() + delai;
  while (Date.now() < fin) {
    const r = condition();
    if (r) return r;
    await new Promise((ok) => setTimeout(ok, 200));
  }
  return null;
}

before(async () => {
  simulacre = await creerSimulacre({ port: PORT_SIMULACRE, journal });
});

after(async () => {
  psql(`delete from public.reservations where id = ${sqlTexte(`${ESSAI}-resa`)};
        delete from public.sms_passerelles where identifiant = ${sqlTexte(ESSAI)};
        delete from public.push_config where id = 1 and contact = ${sqlTexte(`essai:${ESSAI}`)};`);
  await simulacre?.fermer();
  fs.rmSync(path.dirname(journal), { recursive: true, force: true });
});

test('le simulacre n\'écoute que sur 127.0.0.1 et refuse toute autre écoute', async () => {
  assert.equal(simulacre.serveur.address().address, '127.0.0.1');
  await assert.rejects(creerSimulacre({ port: 54398, hote: '0.0.0.0', journal }), /127\.0\.0\.1 seulement/);
  const r = await fetch(`${simulacre.adresse}/sante`);
  assert.equal(r.status, 200);
});

test('le code du simulacre ne contient aucun client sortant (aucune retransmission possible)', () => {
  const source = fs.readFileSync(path.join(ICI, '..', 'simulacre', 'simulacre.mjs'), 'utf8');
  for (const interdit of ['http.request', 'http.get(', 'https', 'net.connect', 'net.createConnection', 'tls.connect', 'undici', 'axios']) {
    assert.ok(!source.includes(interdit), `aucun « ${interdit} »`);
  }
  const appels = [...source.matchAll(/fetch\(([^)]*)\)/g)].map((m) => m[1]);
  assert.deepEqual(appels, ['`http://${HOTE_ECOUTE}:${PORT_SIMULACRE}/sante`'], 'seul appel : sa propre santé, sur 127.0.0.1');
});

test('chemin inconnu et corps trop grand : refusés et journalisés', async () => {
  const inconnu = await fetch(`${simulacre.adresse}/v1/inconnu`, { method: 'POST', body: '{}' });
  assert.equal(inconnu.status, 404);
  const gros = await fetch(`${simulacre.adresse}/functions/v1/notifications`, { method: 'POST', body: 'x'.repeat(70 * 1024), headers: { 'Content-Type': 'application/json' } }).catch((e) => ({ status: 'coupé', e }));
  assert.ok(gros.status === 413 || gros.status === 'coupé', `corps trop grand refusé (${gros.status})`);
  const refus = lireJournal(journal).filter((e) => e.type === 'refus').map((e) => e.raison);
  assert.ok(refus.includes('chemin inconnu du simulacre'));
  assert.ok(refus.includes('corps trop grand'));
});

test('masquage : secrets, en-têtes d\'identité et numéros de téléphone', () => {
  const m = masquer({ action: 'x', secret: 'abc', nested: { password: 'p', apikey: 'k' }, phoneNumbers: ['+41 79 000 00 12'], telephone: '0790000034', message: 'Bonjour' });
  assert.equal(m.secret, '[masqué]');
  assert.equal(m.nested.password, '[masqué]');
  assert.equal(m.nested.apikey, '[masqué]');
  assert.deepEqual(m.phoneNumbers, ['+*********12']);
  assert.equal(m.telephone, '********34');
  assert.equal(m.message, 'Bonjour');
});

test('notification simulée : une réservation en ligne déclenche push_nouvelle_resa, reçue et journalisée', async () => {
  psql(`insert into public.push_config (id, contact) values (1, ${sqlTexte(`essai:${ESSAI}`)}) on conflict (id) do nothing;`);
  secretPush = psql('select secret_interne from public.push_config where id = 1;');
  assert.ok(secretPush.length >= 32, 'secret interne local posé');
  const avant = lireJournal(journal).length;
  psql(`insert into public.reservations (id, etablissement_id, date_service, service, heure_arrivee, nb_couverts, nom, telephone, origine, statut)
        values (${sqlTexte(`${ESSAI}-resa`)}, 'etab-alpha', '2026-12-31', 'midi', '12:00', 2, 'Essai Simulacre', '+41790000012', 'en_ligne', 'demande');`);
  const recu = await attendre(() => lireJournal(journal).slice(avant).find((e) => e.type === 'notification' && e.corps?.reservationId === `${ESSAI}-resa`));
  assert.ok(recu, 'la notification est arrivée au simulacre');
  assert.equal(recu.corps.action, 'nouvelle_resa');
  assert.equal(recu.corps.secret, '[masqué]', 'secret masqué au journal');
  assert.equal(recu.statut, 200);
  assert.ok(!fs.readFileSync(journal, 'utf8').includes(secretPush), 'le secret n\'apparaît nulle part dans le journal');
  const reponse = await attendre(() => psql(`select status_code || ' ' || content::text from net._http_response where content::text like '%nouvelle_resa%' order by id desc limit 1;`));
  assert.match(reponse, /^200 .*"simule":true/, 'pg_net a reçu la réponse simulée');
});

// PV-23 (B1-QA, QA-L-c ; P0-B-20 section 18) : second appel de la fonction
// notifications par la base, l'avis « plats prêts » de la caisse
// (caisse_ligne_pret_avis). Ticket d'essai (test = true) ouvert au nom d'un
// compte désactivé : la base adresse l'avis à ce compte et appelle la fonction ;
// le tri des membres actifs se fait dans la fonction notifications, qui ne
// tourne pas en local (lecture de code ; remise sur un appareil en PV-33).
test('PV-23 : avis « plats prêts » de la caisse, appelé par la base, reçu et journalisé ; destinataire désactivé gardé par la base (tri des membres actifs laissé à la fonction)', async () => {
  psql(`insert into public.push_config (id, contact) values (1, ${sqlTexte(`essai:${ESSAI}`)}) on conflict (id) do nothing;`);
  const secret = psql('select secret_interne from public.push_config where id = 1;');
  const ticket = psql('select gen_random_uuid();');
  const ligne = psql('select gen_random_uuid();');
  const desactive = persona('desactive_alpha').id;
  assert.equal(psql(`select actif::text from public.profiles where id = ${sqlTexte(desactive)};`), 'false', 'persona désactivé du jeu de données');
  const avant = lireJournal(journal).length;
  try {
    psql(`insert into public.caisse_tickets (id, etablissement_id, statut, ouvert_par, test) values (${sqlTexte(ticket)}, 'etab-alpha', 'ouvert', ${sqlTexte(desactive)}, true);
insert into public.caisse_lignes (id, ticket_id, libelle, quantite, prix_unitaire) values (${sqlTexte(ligne)}, ${sqlTexte(ticket)}, 'Essai PV-23', 1, 10);
update public.caisse_lignes set statut = 'envoye', envoye_at = now() where id = ${sqlTexte(ligne)};
update public.caisse_lignes set pret_at = now() where id = ${sqlTexte(ligne)};`);
    assert.equal(psql(`select destinataire || '|' || etat from public.caisse_prets_avis where ligne_id = ${sqlTexte(ligne)};`), `${desactive}|a_envoyer`,
      'constat figé : avis adressé à l\'ouvreur du ticket, compte désactivé compris');
    const recu = await attendre(() => lireJournal(journal).slice(avant).find((e) => e.type === 'notification' && e.corps?.ticketId === ticket));
    assert.ok(recu, 'la notification est arrivée au simulacre');
    assert.equal(recu.corps.action, 'plats_prets');
    assert.equal(recu.corps.secret, '[masqué]', 'secret masqué au journal');
    assert.equal(recu.statut, 200);
    assert.ok(!fs.readFileSync(journal, 'utf8').includes(secret), 'le secret n\'apparaît nulle part dans le journal');
  } finally {
    psql(`set session_replication_role = replica;
delete from public.caisse_prets_avis where ticket_id = ${sqlTexte(ticket)};
delete from public.caisse_lignes where ticket_id = ${sqlTexte(ticket)};
delete from public.caisse_tickets where id = ${sqlTexte(ticket)};
set session_replication_role = origin;`);
  }
  assert.equal(psql(`select (select count(*) from public.caisse_tickets where id = ${sqlTexte(ticket)}) + (select count(*) from public.caisse_lignes where ticket_id = ${sqlTexte(ticket)}) + (select count(*) from public.caisse_prets_avis where ticket_id = ${sqlTexte(ticket)});`), '0', 'ticket d\'essai retiré');
});

test('SMS simulé : envoi à l\'adresse de la passerelle donnée par la base, reçu et journalisé', async () => {
  psql(`insert into public.sms_passerelles (etablissement_id, identifiant, secret_chiffre) values ('etab-alpha', ${sqlTexte(ESSAI)}, 'chiffre-factice-local')
        on conflict (etablissement_id) do update set identifiant = excluded.identifiant, secret_chiffre = excluded.secret_chiffre, serveur = default;`);
  const serveur = psql(`select serveur from public.sms_passerelles where etablissement_id = 'etab-alpha';`);
  assert.equal(serveur, 'http://host.docker.internal:54399/sms/3rdparty/v1', 'la passerelle par défaut vise le simulacre');
  const avant = lireJournal(journal).length;
  psql(`select net.http_post(
          url := s.serveur || '/message',
          body := jsonb_build_object('message', 'Votre table est réservée (essai local)', 'phoneNumbers', jsonb_build_array('+41790000012')),
          headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Basic ' || encode(convert_to('essai:motdepasse-factice', 'utf8'), 'base64')))
        from public.sms_passerelles s where s.etablissement_id = 'etab-alpha';`);
  const recu = await attendre(() => lireJournal(journal).slice(avant).find((e) => e.type === 'sms'));
  assert.ok(recu, 'le SMS est arrivé au simulacre');
  assert.equal(recu.statut, 202);
  assert.deepEqual(recu.corps.phoneNumbers, ['+*********12'], 'numéro masqué');
  assert.equal(recu.entetes.authorization, '[présent, masqué]', 'identifiants de la passerelle masqués');
  assert.ok(!fs.readFileSync(journal, 'utf8').includes('motdepasse-factice'), 'aucun mot de passe au journal');
  assert.ok(!fs.readFileSync(journal, 'utf8').includes('ZXNzYWk6bW90ZGVwYXNzZS1mYWN0aWNl'), 'aucun en-tête d\'identité au journal');
});

test('journal : une ligne JSON exploitable par événement', () => {
  const lignes = fs.readFileSync(journal, 'utf8').trim().split('\n');
  assert.ok(lignes.length >= 4);
  for (const l of lignes) {
    const e = JSON.parse(l);
    assert.ok(e.quand && e.type, 'date et type présents');
    assert.ok(!Number.isNaN(Date.parse(e.quand)));
  }
});
