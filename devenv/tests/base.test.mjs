// Base locale (lot P0-A) : une migration additive s'applique puis se retire
// sans laisser de trace, et aucune fonction ni valeur par défaut du schéma ne
// vise un hôte hors de la machine. Tout se passe dans le conteneur local, après
// contrôle du marqueur de la base (psql de outils.mjs).
import assert from 'node:assert/strict';
import { connecter, psql, inventaire, testComportement as test, testSchema } from './outils.mjs';
import { hotesExternes } from '../scripts/garde-local.mjs';

const TABLE = 'essai_p0a_migration';

const MIGRATION = `
begin;
create table public.${TABLE} (
  id uuid primary key default gen_random_uuid(),
  etablissement_id text not null,
  libelle text not null,
  created_at timestamptz not null default now()
);
create index ${TABLE}_etab_idx on public.${TABLE} (etablissement_id);
alter table public.${TABLE} enable row level security;
create policy ${TABLE}_select on public.${TABLE} for select to authenticated using (public.user_can_access_etab(etablissement_id));
create policy ${TABLE}_insert on public.${TABLE} for insert to authenticated with check (public.user_can_access_etab(etablissement_id));
grant select, insert on public.${TABLE} to authenticated;
commit;
notify pgrst, 'reload schema';`;

const RETOUR = `
begin;
drop table if exists public.${TABLE};
commit;
notify pgrst, 'reload schema';`;

async function attendreTableVisible(client, visible) {
  for (let i = 0; i < 40; i++) {
    const { error } = await client.from(TABLE).select('id').limit(1);
    if (visible ? !error : error) return;
    await new Promise((ok) => setTimeout(ok, 250));
  }
  throw new Error(`la table ${TABLE} ${visible ? 'reste invisible' : 'reste visible'} pour l'API après rechargement du schéma`);
}

testSchema('migration additive puis retour arrière : structure identique avant et après', async () => {
  psql(RETOUR);
  const avant = inventaire();
  const alpha = await connecter('patron_alpha');
  const beta = await connecter('patron_beta');
  try {
    psql(MIGRATION);
    assert.notEqual(inventaire(), avant, 'la migration change la structure');
    await attendreTableVisible(alpha, true);

    const ok = await alpha.from(TABLE).insert({ etablissement_id: 'etab-alpha', libelle: 'ligne Alpha' }).select();
    assert.equal(ok.error, null, 'Alpha écrit chez lui');
    const refus = await alpha.from(TABLE).insert({ etablissement_id: 'etab-beta', libelle: 'intrusion' });
    assert.match(refus.error?.message || '', /row-level security/i, 'Alpha n\'écrit pas chez Bêta');
    const lu = await beta.from(TABLE).select('id');
    assert.equal(lu.error, null);
    assert.equal(lu.data.length, 0, 'Bêta ne lit pas la ligne d\'Alpha');
    assert.equal(psql(`select count(*) from public.${TABLE};`), '1');
  } finally {
    psql(RETOUR);
  }
  await attendreTableVisible(alpha, false);
  assert.equal(inventaire(), avant, 'le retour arrière rend la structure de départ');
});

test('aucune fonction, valeur par défaut ni vue du schéma public ne vise un hôte hors de la machine', () => {
  const corps = psql(`select string_agg(p.proname || ' ' || p.prosrc, E'\\n') from pg_proc p where p.pronamespace = 'public'::regnamespace;`);
  const defauts = psql(`select string_agg(coalesce(column_default, ''), E'\\n') from information_schema.columns where table_schema = 'public';`);
  const vues = psql(`select string_agg(definition, E'\\n') from pg_views where schemaname = 'public';`);
  assert.ok(corps.length > 100000, 'les corps des fonctions sont bien lus');
  assert.deepEqual(hotesExternes(corps), [], 'fonctions');
  assert.deepEqual(hotesExternes(defauts), [], 'valeurs par défaut');
  assert.deepEqual(hotesExternes(vues), [], 'vues');
});
