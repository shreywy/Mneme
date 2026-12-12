import type { Table, Transaction } from 'dexie'
import { db } from '../data/db'
import { revive } from '../data/backup'
import { same } from '../data/same'

// Local-first sync. IndexedDB stays the source the UI reads; this module copies changes to the server
// and pulls changes made on the user's other devices.
//
// - Every write to a synced table is caught by a Dexie hook and its id queued as "pending".
// - push() upserts pending rows (or a tombstone if the row is gone) and clears them.
// - pull() fetches rows the server changed since a per-table cursor and applies them locally.
//   Writes made while applying are tagged on their transaction, so they aren't queued again.
// - A pending local change wins over an incoming remote one until it has been pushed.

export type RemoteRow = { id: string; doc: unknown; deleted: boolean; updated_at: string }
export interface Remote {
  upsert(table: string, rows: { id: string; doc: unknown; deleted: boolean }[]): Promise<void>
  pullSince(table: string, since: string, limit: number): Promise<RemoteRow[]>
}

type Row = Record<string, unknown>
type Spec = {
  remote: string
  table: () => Table
  idOf: (r: Row) => string
  /** Find the local primary key for a remote id (undefined if the row isn't here). */
  localKey: (id: string) => Promise<unknown>
  /** Shape a remote doc before it's written locally. */
  toLocal?: (doc: Row, existingKey: unknown) => Row
}

const split = (id: string) => { const i = id.indexOf('|'); return [id.slice(0, i), id.slice(i + 1)] }
const byKey = (table: () => Table) => async (id: string) => ((await table().get(id)) ? id : undefined)
const byPair = (table: () => Table) => async (id: string) => { const k = split(id); return (await table().get(k)) ? k : undefined }

export const SPECS: Spec[] = [
  { remote: 'folders', table: () => db.folders, idOf: (r) => String(r.id), localKey: byKey(() => db.folders) },
  { remote: 'decks', table: () => db.decks, idOf: (r) => String(r.id), localKey: byKey(() => db.decks) },
  { remote: 'items', table: () => db.items, idOf: (r) => `${r.deckId}|${r.key}`, localKey: byPair(() => db.items) },
  { remote: 'card_states', table: () => db.cards, idOf: (r) => `${r.deckId}|${r.key}`, localKey: byPair(() => db.cards) },
  {
    remote: 'reviews', table: () => db.reviews, idOf: (r) => String(r.syncId),
    localKey: async (id) => (await db.reviews.where('syncId').equals(id).first())?.id,
    // Local ids are per-device auto-increments: keep ours, or let IndexedDB assign one.
    toLocal: (doc, key) => { const { id: _remoteLocalId, ...rest } = doc; return key === undefined ? rest : { ...rest, id: key } },
  },
  { remote: 'deck_records', table: () => db.records, idOf: (r) => String(r.deckId), localKey: byKey(() => db.records) },
  { remote: 'notes', table: () => db.notes, idOf: (r) => String(r.id), localKey: byKey(() => db.notes) },
  { remote: 'deck_note_links', table: () => db.links, idOf: (r) => `${r.noteId}|${r.deckId}`, localKey: byPair(() => db.links) },
  { remote: 'note_marks', table: () => db.marks, idOf: (r) => String(r.id), localKey: byKey(() => db.marks) },
  { remote: 'sheets', table: () => db.sheets, idOf: (r) => String(r.id), localKey: byKey(() => db.sheets) },
  { remote: 'sheet_blocks', table: () => db.sheetBlocks, idOf: (r) => String(r.id), localKey: byKey(() => db.sheetBlocks) },
  { remote: 'sheet_ink', table: () => db.sheetInk, idOf: (r) => String(r.id), localKey: byKey(() => db.sheetInk) },
]

// ---------- items kept on this device only ----------
// Each synced row belongs to a deck, a notes page or a page (folders and deck-note links belong to none).
// Marking one "this device only" removes its rows from the server once; after that its changes aren't
// sent, and nothing pulled from the server replaces or deletes it here. The choice is per device.
const OWNER: Record<string, (r: Row) => unknown> = {
  decks: (r) => `deck:${r.id}`, items: (r) => `deck:${r.deckId}`, card_states: (r) => `deck:${r.deckId}`,
  reviews: (r) => `deck:${r.deckId}`, deck_records: (r) => `deck:${r.deckId}`,
  notes: (r) => `note:${r.id}`, note_marks: (r) => `note:${r.noteId}`,
  sheets: (r) => `sheet:${r.id}`, sheet_blocks: (r) => `sheet:${r.sheetId}`, sheet_ink: (r) => `sheet:${r.sheetId}`,
}
/** "deck:<id>", "note:<id>" or "sheet:<id>": the item a row belongs to, or null. */
export const ownerOf = (remote: string, r: Row | null | undefined): string | null => {
  const o = r && OWNER[remote]?.(r)
  return typeof o === 'string' && !o.endsWith(':undefined') ? o : null
}

/**
 * The server doesn't have this table yet (the app shipped before its migration ran). That table's rows
 * wait in the queue and everything else carries on syncing.
 */
const missingTable = (e: unknown) => ['PGRST205', '42P01'].includes(String((e as { code?: string } | null)?.code))

// ---------- pending queue ----------
const PENDING_KEY = 'mneme.sync.pending'
const CURSOR_KEY = 'mneme.sync.cursors'
const store = typeof localStorage === 'undefined' ? null : localStorage
let pending = new Map<string, Set<string>>(loadPending())
let cursors: Record<string, string> = load(CURSOR_KEY, {})
const LOCAL_ONLY_KEY = 'mneme.sync.localOnly'
let localOnly = new Set<string>(load<string[]>(LOCAL_ONLY_KEY, []))
const kept = (remote: string, r: Row | null | undefined) => { const o = ownerOf(remote, r); return !!o && localOnly.has(o) }
let saveTimer: ReturnType<typeof setTimeout> | null = null
let onDirty: (() => void) | null = null

function load<T>(k: string, fallback: T): T { try { return store ? JSON.parse(store.getItem(k) ?? '') ?? fallback : fallback } catch { return fallback } }
function loadPending(): [string, Set<string>][] { return Object.entries(load<Record<string, string[]>>(PENDING_KEY, {})).map(([t, ids]) => [t, new Set(ids)]) }
function savePending() {
  if (!store || saveTimer) return
  saveTimer = setTimeout(() => {
    saveTimer = null
    try { store.setItem(PENDING_KEY, JSON.stringify(Object.fromEntries([...pending].map(([t, s]) => [t, [...s]])))) } catch { /* quota or private mode */ }
  }, 50)
}
function mark(remote: string, id: string, row?: Row) {
  if (row && kept(remote, row)) return // already gone from the server; nothing to send
  let s = pending.get(remote)
  if (!s) pending.set(remote, (s = new Set()))
  s.add(id)
  savePending()
  onDirty?.()
}

export const isLocalOnly = (owner: string) => localOnly.has(owner)
/** How many items that still exist are kept on this device only (signing out deletes them). */
export async function localOnlyOwners(): Promise<number> {
  const table = { deck: db.decks, note: db.notes, sheet: db.sheets } as Record<string, Table>
  let n = 0
  for (const o of localOnly) { const [kind, id] = [o.slice(0, o.indexOf(':')), o.slice(o.indexOf(':') + 1)]; if (await table[kind]?.get(id)) n++ }
  return n
}

/** Keep an item on this device only (its server copy is removed at the next sync), or sync it again. */
export async function setLocalOnly(owner: string, on: boolean) {
  if (on) localOnly.add(owner); else localOnly.delete(owner)
  try { store?.setItem(LOCAL_ONLY_KEY, JSON.stringify([...localOnly])) } catch { /* ignore */ }
  // ponytail: scans every synced table; fine for a toggle, add per-table indexes if it gets slow.
  for (const spec of SPECS) {
    if (!OWNER[spec.remote]) continue
    for (const r of await spec.table().toArray()) if (ownerOf(spec.remote, r as Row) === owner) mark(spec.remote, spec.idOf(r as Row))
  }
}

/** Roughly what each item takes on the server, counted the way the server counts (see _sync_row_bytes). */
export async function serverSizes(): Promise<Map<string, number>> {
  const enc = new TextEncoder()
  const sizes = new Map<string, number>()
  for (const spec of SPECS) {
    if (!OWNER[spec.remote]) continue
    for (const r of await spec.table().toArray()) {
      const o = ownerOf(spec.remote, r as Row)
      if (o) sizes.set(o, (sizes.get(o) ?? 0) + enc.encode(JSON.stringify(r)).length + spec.idOf(r as Row).length + 40)
    }
  }
  return sizes
}

export const pendingCount = () => [...pending.values()].reduce((n, s) => n + s.size, 0)
export function setOnDirty(fn: (() => void) | null) { onDirty = fn }
export function resetSyncState() {
  pending = new Map(); cursors = {}; localOnly = new Set()
  try { store?.removeItem(PENDING_KEY); store?.removeItem(CURSOR_KEY); store?.removeItem(LOCAL_ONLY_KEY) } catch { /* ignore */ }
}

// ---------- hooks ----------
const isRemote = (tx: Transaction | undefined) => !!(tx as unknown as { __mnemeRemote?: boolean } | undefined)?.__mnemeRemote
let hooked = false
export function installHooks() {
  if (hooked) return
  hooked = true
  for (const spec of SPECS) {
    const t = spec.table() as Table<Row, unknown>
    t.hook('creating', (_pk, obj: Row, tx) => {
      if (spec.remote === 'reviews' && !obj.syncId) obj.syncId = crypto.randomUUID()
      if (!isRemote(tx)) mark(spec.remote, spec.idOf(obj), obj)
    })
    t.hook('updating', function (mods, _pk, obj, tx) {
      const next = { ...(obj as Row), ...(mods as Row) }
      if (!isRemote(tx)) mark(spec.remote, spec.idOf(next), next)
    })
    t.hook('deleting', (pk, obj: Row | undefined, tx) => {
      if (isRemote(tx)) return
      // Dexie may not hand us the row (e.g. deleting a key that doesn't exist); derive the id from the key.
      const id = obj ? spec.idOf(obj) : Array.isArray(pk) ? pk.join('|') : spec.remote === 'reviews' ? null : String(pk)
      if (id) mark(spec.remote, id, obj)
    })
  }
}

/** Queue every local row (first sign-in on this device uploads what the guest made). */
export async function markAll() {
  await db.transaction('rw', db.reviews, async () => {
    await db.reviews.filter((r) => !r.syncId).modify((r) => { r.syncId = crypto.randomUUID() })
  })
  for (const spec of SPECS) for (const r of await spec.table().toArray()) mark(spec.remote, spec.idOf(r as Row))
}

// ---------- push / pull ----------
const CHUNK = 300

/** Readable text for any error, including Supabase's, which are plain objects rather than Errors. */
export function errorText(e: unknown): string {
  if (e instanceof Error) return e.message
  const o = (e ?? {}) as { message?: unknown; details?: unknown; code?: unknown }
  const text = [o.message, o.details].filter((x) => typeof x === 'string' && x).join(' ')
  return text ? (o.code ? `${text} (${o.code})` : text) : String(e)
}

/**
 * The server turned a row down for what's in it (a constraint, a type, a raised exception), not for
 * who is asking or the connection. Running out of space is handled separately.
 */
const rowProblem = (e: unknown) => {
  const code = String((e as { code?: unknown } | null)?.code ?? '')
  return /^(22|23|P0)/.test(code) && !errorText(e).includes('storage_full')
}

export async function push(remote: Remote): Promise<number> {
  let sent = 0
  const stuck: string[] = []
  // Deletions go up first: they only free space, so they still go through when the account is full.
  for (const deletions of [true, false]) {
    for (const spec of SPECS) {
      const ids = [...(pending.get(spec.remote) ?? [])]
      for (let i = 0; i < ids.length; i += CHUNK) {
        const rows = (await Promise.all(ids.slice(i, i + CHUNK).map(async (id) => {
          const key = await spec.localKey(id)
          const row = key === undefined ? undefined : await spec.table().get(key as never)
          // Kept on this device only: the server copy goes, as if it had been deleted.
          return row && !kept(spec.remote, row as Row) ? { id, doc: JSON.parse(JSON.stringify(row)), deleted: false } : { id, doc: {}, deleted: true }
        }))).filter((r) => r.deleted === deletions)
        if (!rows.length) continue
        let ok = rows
        try { await remote.upsert(spec.remote, rows) } catch (e) {
          if (missingTable(e)) break
          if (!rowProblem(e)) throw e
          // One bad row shouldn't hold up the rest: send them one at a time and leave the bad ones waiting.
          ok = []
          for (const r of rows) {
            try { await remote.upsert(spec.remote, [r]); ok.push(r) } catch (e1) {
              if (!rowProblem(e1)) throw e1
              const text = errorText(e1)
              const name = (r.doc as { title?: unknown } | null)?.title
              stuck.push(/_doc_check/.test(text)
                ? `${typeof name === 'string' && name ? `“${name}”` : `${spec.remote} ${r.id}`} is too big to sync. It stays on this device.`
                : `${spec.remote} ${r.id}: ${text}`)
            }
          }
        }
        const s = pending.get(spec.remote)
        for (const r of ok) s?.delete(r.id)
        savePending()
        sent += ok.length
      }
    }
  }
  if (stuck.length) throw new Error(`${stuck.length} change${stuck.length === 1 ? '' : 's'} couldn't sync. ${stuck[0]}`)
  return sent
}

const OVERLAP_MS = 5000 // re-read the last few seconds so rows committed slightly out of order aren't missed

export async function pull(remote: Remote): Promise<number> {
  let applied = 0
  for (const spec of SPECS) {
    for (;;) {
      const cursor = cursors[spec.remote] ?? '1970-01-01T00:00:00.000Z'
      const since = new Date(Math.max(0, Date.parse(cursor) - OVERLAP_MS)).toISOString()
      let rows: RemoteRow[]
      try { rows = await remote.pullSince(spec.remote, since, 1000) } catch (e) { if (missingTable(e)) break; throw e }
      if (!rows.length) break
      const waiting = pending.get(spec.remote)
      await db.transaction('rw', spec.table(), async (tx) => {
        ;(tx as unknown as { __mnemeRemote: boolean }).__mnemeRemote = true
        for (const r of rows) {
          if (waiting?.has(r.id)) continue // our unpushed change wins
          const key = await spec.localKey(r.id)
          if (r.deleted) {
            if (key === undefined) continue
            if (OWNER[spec.remote] && kept(spec.remote, await spec.table().get(key as never) as Row)) continue
            await spec.table().delete(key as never); continue
          }
          const doc = (spec.remote === 'card_states' ? revive(r.doc) : r.doc) as Row
          if (kept(spec.remote, doc)) continue
          const next = spec.toLocal ? spec.toLocal(doc, key) : doc
          // Every pull re-reads the last few seconds, and our own pushes come back through realtime. Rewriting
          // an unchanged row still wakes every live query on it (a long notes page re-renders in full), so skip it.
          if (key !== undefined && same(await spec.table().get(key as never), next)) continue
          await spec.table().put(next as never)
          applied++
        }
      })
      const last = rows[rows.length - 1].updated_at
      const advanced = last > cursor
      cursors[spec.remote] = advanced ? last : cursor
      try { store?.setItem(CURSOR_KEY, JSON.stringify(cursors)) } catch { /* ignore */ }
      if (rows.length < 1000 || !advanced) break
    }
  }
  return applied
}
