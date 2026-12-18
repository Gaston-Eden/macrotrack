import { PGlite } from '@electric-sql/pglite'
import { readFileSync, readdirSync } from 'node:fs'
import { expect, test } from 'vitest'
import { sample } from '../src/demo'
import { id, type State } from '../src/domain'
import { dailyTotals, exportBackup, parseBackup, verifyRestore } from '../src/backup'

async function harness() {
  const pg = new PGlite()
  const a = id(),
    b = id()
  await pg.exec(`create schema auth; create role authenticated; create role anon;
 create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz default now());
 insert into auth.users(id,email) values ('${a}','Test@example.org'),('${b}','other@example.org');
 create function auth.uid() returns uuid language sql as $$select current_setting('app.uid',true)::uuid$$;
 grant usage on schema auth to authenticated;`)
  for (const f of readdirSync('supabase/migrations')
    .filter((x) => x.endsWith('.sql'))
    .sort()) {
    await pg.exec(readFileSync('supabase/migrations/' + f, 'utf8'))
  }
  const read = async () => (await pg.query<{ s: State }>('select public.mt_read() s')).rows[0].s
  const restore = async (s: State, user: string = a) =>
    (await pg.query<{ s: State }>('select public.mt_restore($1,$2) s', [user, JSON.stringify(s)]))
      .rows[0].s
  const login = async (user: string) => {
    await pg.exec(`set role authenticated;set app.uid='${user}'`)
    return read()
  }
  return { a, b, pg, read, restore, login }
}

test('reprise atomique, historique, isolement, refus des doublons et des écrasements', async () => {
  const { a, b, pg, read, restore, login } = await harness()
  try {
    const s = sample()
    s.revision = 20
    s.consents = [
      { date: '2026-03-01T10:00:00.001Z', version: 1, enabled: false },
      { date: '2026-02-01T10:00:00.000Z', version: 1, enabled: true },
    ]
    s.measures = [{ day: '2026-02-28', id: id(), kg: 72.4, details: { Bras: 30 }, note: 'Essai' }]
    const first = s.meals[0].entries[0]
    first.unit = 'portion'
    first.ratio = first.food.portions[0].size
    first.portionId = first.food.portions[0].id
    first.amount = 1.5
    s.foods = s.foods
      .filter((f) => f.id !== first.food.id)
      .map((f) => ({ ...f, kcal: 23.001, p: null, c: 0 }))
    s.meals[0].version = 4
    s.meals.push({ ...s.meals[0], id: id(), time: '', entries: [] })
    const copy = parseBackup(exportBackup(s))
    await pg.exec('set role anon')
    await expect(restore(s)).rejects.toThrow(/permission denied/)
    const blank = await login(a)
    await expect(restore(s, b)).rejects.toThrow(/AUTH_REQUIRED/)
    await expect(restore({ ...s, meals: [...s.meals, s.meals[0]] })).rejects.toThrow()
    const broken = structuredClone(s)
    broken.meals[0].entries[0].ratio = 0.1
    await expect(restore(broken)).rejects.toThrow(/INVALID_RATIO/)
    await expect(restore({ ...s, measures: [{ ...s.measures[0], kg: 1001 }] })).rejects.toThrow()
    await expect(restore({ ...s, extra: true } as State)).rejects.toThrow(/RESTORE_MISMATCH/)
    expect(await read()).toEqual(blank)
    const restored = await restore(copy)
    verifyRestore(s, restored)
    expect(await restore(copy)).toEqual(restored)
    expect(await read()).toEqual(restored)
    await expect(restore({ ...s, goals: [] })).rejects.toThrow(/NONEMPTY_JOURNAL/)
    expect((await login(b)).revision).toBe(0)
    expect((await pg.query('select * from public.entries')).rows).toEqual([])
    await login(a)
    const meal = { ...s.meals[0], time: '12:00' }
    await pg.query('select public.mt_apply($1,$2,$3)', [
      s.revision,
      id(),
      JSON.stringify({ type: 'meal', data: meal, actor: a, confirmed: true }),
    ])
    expect((await read()).meals[0].version).toBe(5)
    await expect(restore(copy)).rejects.toThrow(/NONEMPTY_JOURNAL/)
  } finally {
    await pg.close()
  }
}, 45000)

test('les exports D1 de comptes différents ne sont jamais fusionnés', () => {
  const rows = ['a', 'b'].map((owner, i) => ({
    owner,
    kind: 'goals',
    entity_key: '2026-01-01',
    seq: i + 1,
    body: '{"day":"2026-01-01"}',
  }))
  const data = {
    format: 'macrotrack-d1-v1',
    profiles: [
      { owner: 'a', zone: 'UTC', revision: 2 },
      { owner: 'b', zone: 'UTC', revision: 0 },
    ],
    journal_records: rows,
  }
  expect(() => parseBackup(JSON.stringify(data))).toThrow()
  const single = { ...data, journal_records: [rows[0]] }
  expect(parseBackup(JSON.stringify(single)).goals).toHaveLength(1)
  expect(() =>
    parseBackup(JSON.stringify({ ...data, journal_records: [rows[0], rows[0]] })),
  ).toThrow()
})

test('activation réservée au destinataire vérifié, retrait atomique et unique', async () => {
  const { a, b, pg, login, read } = await harness()
  try {
    const s = sample()
    s.revision = 10
    await pg.query(
      "insert into mt_internal.pending_imports(email_digest,payload) values(sha256(convert_to('test@example.org','UTF8')),$1)",
      [JSON.stringify(s)],
    )
    await pg.query('update auth.users set email_confirmed_at=null where id=$1', [a])
    expect((await login(b)).meals).toHaveLength(0)
    await expect(pg.query('select * from mt_internal.pending_imports')).rejects.toThrow(
      /permission denied/,
    )
    await expect(login(a)).rejects.toThrow(/EMAIL_VERIFICATION_REQUIRED/)
    await pg.exec('reset role')
    await pg.query('update auth.users set email_confirmed_at=now() where id=$1', [a])
    verifyRestore(s, await login(a))
    verifyRestore(s, await read())
    expect((await login(b)).meals).toHaveLength(0)
    await pg.exec('reset role')
    expect((await pg.query('select 1 from mt_internal.pending_imports')).rows).toHaveLength(0)
  } finally {
    await pg.close()
  }
}, 45000)

// Exécution locale volontaire. Le contenu du fichier ne doit jamais être journalisé.
test.skipIf(!process.env.MT_VERIFY_FILE)(
  'vérification confidentielle d’une sauvegarde hors dépôt',
  async () => {
    const { a, pg, restore, read, login } = await harness()
    try {
      const s = parseBackup(readFileSync(process.env.MT_VERIFY_FILE!, 'utf8'))
      await pg.query(
        "insert into mt_internal.pending_imports(email_digest,payload) values(sha256(convert_to('test@example.org','UTF8')),$1)",
        [JSON.stringify(s)],
      )
      verifyRestore(s, await login(a))
      verifyRestore(s, await read())
      verifyRestore(s, await restore(s))
      console.info('Relecture et totaux identiques', {
        repas: s.meals.length,
        lignes: s.meals.flatMap((m) => m.entries).length,
        jours: dailyTotals(s).length,
      })
    } catch (e) {
      const code = (e as { code?: string }).code
      throw Error('Échec du contrôle privé ' + (code ?? ''))
    } finally {
      await pg.close()
    }
  },
  45000,
)
