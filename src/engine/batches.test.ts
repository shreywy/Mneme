import { describe, expect, it } from 'vitest'
import { change, lastTime, MAX_RUNS, overall, scopeOf, splitBatches, upsertRun, type BatchRun } from './batches'

const run = (id: string, at: number, scores: [number, number][], scope = scopeOf('all', null, 10, 25)): BatchRun =>
  ({ id, at, scope, size: 10, of: 3, batches: scores.map(([right, n]) => ({ right, n })) })

describe('batch tests', () => {
  it('cuts the deck into batches of the same size, the last one shorter', () => {
    expect(splitBatches([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]])
  })

  it('compares a batch with the same batch in the last run of the same scope', () => {
    const a = run('a', 1, [[5, 10], [6, 10]])
    const b = run('b', 2, [[7, 10]])
    const other = run('c', 3, [[1, 10], [1, 10]], scopeOf('all', null, 20, 25))
    const now = run('d', 4, [[9, 10]])
    const runs = [a, b, other, now]
    expect(lastTime(runs, now, 0)).toEqual({ right: 7, n: 10 })
    expect(lastTime(runs, now, 1)).toEqual({ right: 6, n: 10 }) // b never reached batch 2
    expect(lastTime(runs, a, 0)).toBeNull()
  })

  it('measures change over the batches both runs reached', () => {
    const prev = run('a', 1, [[5, 10], [5, 10], [5, 5]])
    const now = run('b', 2, [[8, 10]])
    expect(change([prev, now], now)).toBe(30)
    expect(change([prev, now], prev)).toBeNull()
    expect(overall(prev)).toEqual({ right: 15, n: 25 })
  })

  it('keeps one copy of each run, newest first, and only the last few', () => {
    let runs: BatchRun[] = []
    for (let i = 0; i < MAX_RUNS + 5; i++) runs = upsertRun(runs, run(`r${i}`, i, [[1, 1]]))
    runs = upsertRun(runs, run(`r${MAX_RUNS + 4}`, MAX_RUNS + 4, [[1, 1], [0, 1]]))
    expect(runs).toHaveLength(MAX_RUNS)
    expect(runs[0].batches).toHaveLength(2)
  })
})
