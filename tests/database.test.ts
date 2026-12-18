import { PGlite } from '@electric-sql/pglite'
import { readFileSync } from 'node:fs'
import { test, expect } from 'vitest'
import { sample } from '../src/demo'
import { id, type State, type Change } from '../src/domain'

test('migration, isolation et atomicité des écritures', async () => {
  const pg = new PGlite()
  try {
    const a = id(),
      b = id()
    await pg.exec(`create schema auth; create role authenticated; create role anon;
 create table auth.users(id uuid primary key);
 insert into auth.users values ('${a}'),('${b}');
 create function auth.uid() returns uuid language sql as $$select current_setting('app.uid',true)::uuid$$;
 grant usage on schema auth to authenticated;`)
    await pg.exec(readFileSync('supabase/migrations/20261218144510_journal.sql', 'utf8'))
    await pg.exec('set role anon')
    await expect(pg.query('select public.mt_read()')).rejects.toThrow(/permission denied/)
    let actor: string = a
    const login = async (uid: string) => {
      actor = uid
      await pg.exec(`set role authenticated;set app.uid='${uid}'`)
      return read()
    }
    const read = async () => (await pg.query<{ s: State }>('select public.mt_read() s')).rows[0].s
    const write = async (r: number, change: Change, key = id()) =>
      (
        await pg.query<{ s: State }>('select public.mt_apply($1,$2,$3) s', [
          r,
          key,
          JSON.stringify({ ...change, actor }),
        ])
      ).rows[0].s
    const first = await login(a)
    expect(first.revision).toBe(0)
    const food = sample().foods[0],
      entry = {
        ...sample().meals[0].entries[0],
        food,
        id: id(),
        unit: 'portion' as const,
        portionId: food.portions[0].id,
        ratio: 200,
        amount: 1,
      }
    const meal = { ...sample().meals[0], version: 0, day: '2022-01-01', entries: [entry] }
    const add: Change = { type: 'meal', data: meal, confirmed: false }
    await write(0, { type: 'food', data: food })
    const key = id()
    const state = await write(1, add, key)
    expect((await write(1, add, key)).meals).toHaveLength(1)
    expect(state.meals[0].entries[0]).toEqual(entry)
    await expect(write(1, add)).rejects.toThrow(/CONFLICT/)
    await expect(write(2, add)).rejects.toThrow(/CONFLICT/)
    const edit = { ...state.meals[0], day: '2022-01-02' }
    for (const amount of [1.25, 1000.1, 0, -1]) {
      await expect(
        write(2, {
          ...add,
          confirmed: true,
          data: { ...edit, entries: [entry, { ...entry, id: id(), amount }] },
        }),
      ).rejects.toThrow()
    }
    await expect(
      write(2, { ...add, data: { ...edit, entries: [{ ...entry, amount: 11 }] } }),
    ).rejects.toThrow(/CONFIRM/)
    await expect(write(2, { ...add, data: { ...edit, day: '2099-12-31' } })).rejects.toThrow(
      /INVALID_MEAL/,
    )
    expect((await read()).meals).toEqual(state.meals)
    await write(2, { type: 'food', data: { ...food, p: null, c: 0, portions: [] } })
    await write(3, { type: 'deleteFood', data: food.id })
    const moved = await write(4, { ...add, data: { ...edit, entries: [{ ...entry, amount: 2 }] } })
    expect(moved.meals[0].entries[0].food).toEqual(food)
    expect(moved.foods).toEqual([])
    await expect(write(5, { ...add, data: { ...meal, id: id() } })).rejects.toThrow(/UNKNOWN_FOOD/)
    expect((await login(b)).meals).toEqual([])
    expect((await pg.query('select * from public.entries')).rows).toEqual([])
    await expect(pg.exec('delete from public.meals')).rejects.toThrow(/permission denied/)
    await expect(write(0, add)).rejects.toThrow(/UNKNOWN_FOOD/)
    const day = (await pg.query<{ d: string }>('select current_date::text d')).rows[0].d
    const goal = { day, kcal: 2000, p: 100, c: 200, f: 0 }
    await write(0, { type: 'goal', data: goal })
    expect((await write(1, { type: 'goal', data: { ...goal, kcal: 1900 } })).goals).toEqual([
      { ...goal, kcal: 1900 },
    ])
    const measure: Change = {
      type: 'measure',
      data: { id: id(), day, kg: 70, note: '', details: { Bras: 30 } },
    }
    await expect(write(2, measure)).rejects.toThrow(/CONSENT_REQUIRED/)
    await write(2, { type: 'consent', data: true })
    expect((await write(3, measure)).measures[0]).toEqual(measure.data)
    await write(4, { type: 'zone', data: 'Europe/Paris' })
    expect((await login(a)).revision).toBe(5)
    expect((await write(5, { type: 'deleteMeal', data: moved.meals[0] })).meals).toHaveLength(0)
  } finally {
    await pg.close()
  }
}, 40000)
