// Registre de compatibilité des clients (lot P0-B-E3, E3-03, registre B,
// migration 20261204_compatibilite_clients) : le client lit, il n'écrit
// jamais ; la lecture n'est accordée qu'à authenticated.
//
// Base locale seulement. Comptes du jeu de données local, aucune donnée
// réelle. La ligne d'essai du registre est posée puis retirée par le test.
import { after } from 'node:test';
import assert from 'node:assert/strict';
import { clientAnonyme, clientService, connecter, psql, sqlTexte, testComportement as test } from './outils.mjs';

const MARQUE = `essai.e3c${Date.now().toString(36)}`;
const L = sqlTexte;
const clients = [];

after(async () => {
  for (const c of clients) {
    await c.removeAllChannels?.();
    c.realtime?.disconnect?.();
  }
  psql(`delete from public.compatibilite_capacites where capacite like ${L(`${MARQUE}%`)};`);
  assert.equal(psql(`select count(*) from public.compatibilite_capacites where capacite like ${L(`${MARQUE}%`)};`), '0');
});

test('registre : table sans aucun droit client ni policy, fonction de lecture accordée à authenticated seulement', () => {
  assert.equal(psql(`select c.relrowsecurity || '|' || coalesce(array_to_string(c.relacl, ','), 'défaut') || '|' || (select count(*) from pg_policy p where p.polrelid = c.oid)
    from pg_class c where c.oid = 'public.compatibilite_capacites'::regclass;`), 'true|postgres=arwdDxtm/postgres,service_role=arwdDxtm/postgres|0');
  for (const role of ['anon', 'authenticated']) {
    for (const droit of ['select', 'insert', 'update', 'delete', 'truncate']) {
      assert.equal(psql(`select has_table_privilege('${role}', 'public.compatibilite_capacites', '${droit}');`), 'f', `${role} ${droit}`);
    }
  }
  assert.equal(psql(`select prosecdef || '|' || provolatile::text || '|' || array_to_string(proconfig, ';') || '|' || pg_get_userbyid(proowner) || '|' || array_to_string(proacl, ',')
    from pg_proc where oid = 'public.compatibilite_lire()'::regprocedure;`), 'true|s|search_path=""|postgres|postgres=X/postgres,authenticated=X/postgres');
  for (const [role, attendu] of [['anon', 'f'], ['authenticated', 't'], ['service_role', 'f'], ['public', 'f']]) {
    const sql = role === 'public'
      ? `select coalesce(bool_or(a.grantee = 0), false)::text from pg_proc p, aclexplode(p.proacl) a where p.oid = 'public.compatibilite_lire()'::regprocedure;`
      : `select has_function_privilege('${role}', 'public.compatibilite_lire()', 'execute');`;
    assert.equal(psql(sql).replace('false', 'f').replace('true', 't'), attendu, role);
  }
});

test('lecture : anon refusé ; un compte connecté lit le protocole et les capacités, rien d\'autre', async () => {
  const anonyme = clientAnonyme();
  clients.push(anonyme);
  const refus = await anonyme.rpc('compatibilite_lire');
  assert.equal(refus.data, null);
  assert.equal(refus.error?.code, '42501', JSON.stringify(refus.error));

  const capacite = `${MARQUE}.planning`;
  psql(`insert into public.compatibilite_capacites (capacite, niveau, module, operations, message)
    values (${L(capacite)}, 2, 'planning', array['planning.supprimer'], 'Supprimer un horaire demande la dernière version de l''app.');`);
  for (const cle of ['cuisinier_alpha', 'patron_beta']) {
    const client = await connecter(cle);
    clients.push(client);
    const { data, error } = await client.rpc('compatibilite_lire');
    assert.equal(error, null, `${cle} : ${JSON.stringify(error)}`);
    assert.deepEqual(Object.keys(data).sort(), ['capacites', 'protocole']);
    assert.equal(data.protocole, 1);
    const ligne = data.capacites.find((c) => c.capacite === capacite);
    assert.deepEqual(ligne, { capacite, niveau: 2, module: 'planning', operations: ['planning.supprimer'], message: 'Supprimer un horaire demande la dernière version de l\'app.' });
    for (const c of data.capacites) assert.deepEqual(Object.keys(c).sort(), ['capacite', 'message', 'module', 'niveau', 'operations'], 'ni date, ni auteur, ni appareil');
  }
});

test('le client n\'écrit jamais : aucune lecture ni écriture directe de la table par l\'API, pour aucun rôle', async () => {
  const anonyme = clientAnonyme();
  const patron = await connecter('patron_alpha');
  const consultant = await connecter('consultant');
  clients.push(anonyme, patron, consultant);
  const ligne = { capacite: `${MARQUE}.ecrit`, niveau: 1, module: 'essai' };
  for (const [nom, client] of [['anon', anonyme], ['patron', patron], ['consultant', consultant]]) {
    const lu = await client.from('compatibilite_capacites').select('*');
    assert.equal(lu.error?.code, '42501', `${nom} lit : ${JSON.stringify(lu.error)}`);
    const ins = await client.from('compatibilite_capacites').insert(ligne);
    assert.equal(ins.error?.code, '42501', `${nom} écrit : ${JSON.stringify(ins.error)}`);
    const maj = await client.from('compatibilite_capacites').update({ niveau: 3 }).eq('capacite', ligne.capacite);
    assert.equal(maj.error?.code, '42501', `${nom} change : ${JSON.stringify(maj.error)}`);
    const sup = await client.from('compatibilite_capacites').delete().eq('capacite', ligne.capacite);
    assert.equal(sup.error?.code, '42501', `${nom} efface : ${JSON.stringify(sup.error)}`);
  }
  // La clé de service de la pile locale n'a pas la fonction de lecture.
  const service = clientService();
  clients.push(service);
  const r = await service.rpc('compatibilite_lire');
  assert.equal(r.error?.code, '42501', JSON.stringify(r.error));
  assert.equal(psql(`select count(*) from public.compatibilite_capacites where capacite = ${L(ligne.capacite)};`), '0');
});

test('contraintes du registre : nom pointé, niveau 1 à 3, opérations sans valeur nulle, message borné', () => {
  const essai = (valeurs) => {
    try {
      psql(`insert into public.compatibilite_capacites (capacite, niveau, module, operations, message) values (${valeurs});`);
      return 'passe';
    } catch (err) {
      return /violates check constraint/.test(String(err.message)) ? 'refus' : String(err.message);
    }
  };
  assert.equal(essai(`'sanspoint', 1, 'm', '{}', ''`), 'refus');
  assert.equal(essai(`'Majuscule.x', 1, 'm', '{}', ''`), 'refus');
  assert.equal(essai(`${L(`${MARQUE}.n4`)}, 4, 'm', '{}', ''`), 'refus');
  assert.equal(essai(`${L(`${MARQUE}.nul`)}, 2, 'm', array['a.b', null]::text[], ''`), 'refus');
  assert.equal(essai(`${L(`${MARQUE}.long`)}, 2, 'm', '{}', ${L('x'.repeat(281))}`), 'refus');
  assert.equal(essai(`${L(`${MARQUE}.ok`)}, 3, 'module_ok', array['a.b'], 'Phrase courte.'`), 'passe');
});
