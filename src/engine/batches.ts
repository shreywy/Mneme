// Batch tests: the deck in a fixed order, cut into batches of the same size, so batch 3 holds the same
// cards every run and runs can be compared batch by batch.

export type BatchScore = { right: number; n: number }
export type BatchRun = {
  id: string
  at: number
  /** Runs with the same scope cover the same cards in the same batches. */
  scope: string
  size: number
  /** Batches in the whole run. */
  of: number
  batches: BatchScore[]
}

export const MAX_RUNS = 30

export function splitBatches<T>(keys: T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < keys.length; i += size) out.push(keys.slice(i, i + size))
  return out
}

export const scopeOf = (filter: string, topic: string | null, size: number, total: number) => `${filter}|${topic ?? ''}|${size}|${total}`

export const pct = (b: BatchScore) => (b.n ? Math.round((b.right / b.n) * 100) : 0)

/** Score over a run's batches, optionally only the first `upTo` of them. */
export function overall(run: BatchRun, upTo = run.batches.length): BatchScore {
  const bs = run.batches.slice(0, upTo)
  return { right: bs.reduce((s, b) => s + b.right, 0), n: bs.reduce((s, b) => s + b.n, 0) }
}

/** The most recent other run in the same scope that reached batch `k` (0-based), for "last time". */
export function lastTime(runs: BatchRun[], run: BatchRun, k: number): BatchScore | null {
  const prev = runs.filter((r) => r.scope === run.scope && r.id !== run.id && r.at < run.at && r.batches[k]).sort((a, b) => b.at - a.at)[0]
  return prev ? prev.batches[k] : null
}

/** Change in points against the run before it, over the batches both reached. Null with nothing to compare. */
export function change(runs: BatchRun[], run: BatchRun): number | null {
  const prev = runs.filter((r) => r.scope === run.scope && r.at < run.at).sort((a, b) => b.at - a.at)[0]
  if (!prev) return null
  const both = Math.min(prev.batches.length, run.batches.length)
  if (!both) return null
  return pct(overall(run, both)) - pct(overall(prev, both))
}

/** Put a run into the list (replacing an older copy of it), newest first, keeping the last MAX_RUNS. */
export function upsertRun(runs: BatchRun[], run: BatchRun): BatchRun[] {
  return [run, ...runs.filter((r) => r.id !== run.id)].sort((a, b) => b.at - a.at).slice(0, MAX_RUNS)
}
