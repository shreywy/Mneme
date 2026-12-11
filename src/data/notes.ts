import type { NormalizedDeck } from '../deck-format/types'
import type { Block, NormalizedNotes } from '../notes-format/types'
import { db, type DeckRow, type NoteMark, type NoteRow } from './db'
import { folderForCourse, hiddenFolderIds, importDeck } from './repo'

export type ImportOptions = {
  /** Put the page (and its deck) here instead of the course's folder. */
  folderId?: string | null
  /** Unit label for the page and its deck; defaults to the file's. */
  unit?: string
  /** Link the bundled deck to the page (default true). */
  link?: boolean
}

/** Import a notes page (and its companion deck, linked unless asked not to). Same title in the same folder replaces the page. */
export async function importNotes(n: NormalizedNotes, deck?: NormalizedDeck, opts: ImportOptions = {}): Promise<{ noteId: string; deckId?: string; replaced: boolean }> {
  const folderId = opts.folderId !== undefined ? opts.folderId : await folderForCourse(n.course)
  const existing = (await db.notes.toArray()).find((x) => x.title.toLowerCase() === n.title.toLowerCase() && x.folderId === folderId)
  const given = (opts.unit ?? n.unit)?.trim() || undefined
  // Parts of one guide can each name their own unit (Midterm topics, NLU, Planning…). Once they disagree,
  // the page covers several, so it gets none rather than the last part's.
  const unit = n.part && existing && existing.unit !== given ? undefined : given
  const now = Date.now()
  const id = existing?.id ?? crypto.randomUUID()
  // A file that is one part of several merges into the page; anything else replaces it.
  // A part's summary describes its chapter, so it lives on that chapter's divider, not on the page.
  const incoming = n.part && n.summary ? withPartSummary(n.blocks, n.summary) : n.blocks
  const merged = n.part && existing ? mergePart(existing.blocks, existing.read ?? [], incoming, n.part.index) : null
  const blocks = merged?.blocks ?? (n.part ? tagPart(incoming, n.part.index) : incoming)
  const summary = n.part ? existing?.summary : n.summary
  const read = merged ? merged.read : existing?.read?.filter((i) => i < blocks.length)
  const row: NoteRow = {
    id, folderId, title: n.title,
    ...(n.course ? { course: n.course } : {}), ...(unit ? { unit } : {}), ...(summary ? { summary } : {}),
    topics: [...new Set([...(merged ? existing?.topics ?? [] : []), ...n.topics])], blocks,
    position: existing?.position ?? (await db.notes.count()),
    createdAt: existing?.createdAt ?? now, updatedAt: now,
    ...(existing?.lastOpenedAt ? { lastOpenedAt: existing.lastOpenedAt } : {}),
    ...(read?.length ? { read } : {}),
  }
  await db.notes.put(row)
  let deckId: string | undefined
  if (deck) {
    deckId = (await importDeck({ ...deck, course: deck.course ?? n.course })).deckId
    const d = await db.decks.get(deckId)
    if (d) { const { unit: _old, ...rest } = d; await db.decks.put({ ...rest, folderId, ...(unit ? { unit } : {}) }) }
    if (opts.link !== false) await link(id, deckId)
  }
  return { noteId: id, ...(deckId ? { deckId } : {}), replaced: !!existing }
}

export const getNote = (id: string) => db.notes.get(id)

export async function link(noteId: string, deckId: string) {
  await db.links.put({ noteId, deckId, createdAt: Date.now() })
}
export async function unlink(noteId: string, deckId: string) {
  await db.links.delete([noteId, deckId])
}

export async function decksForNote(noteId: string): Promise<DeckRow[]> {
  const ids = (await db.links.where('noteId').equals(noteId).toArray()).map((l) => l.deckId)
  return (await db.decks.bulkGet(ids)).filter((d): d is DeckRow => !!d)
}
export async function notesForDeck(deckId: string): Promise<NoteRow[]> {
  const ids = (await db.links.where('deckId').equals(deckId).toArray()).map((l) => l.noteId)
  return (await db.notes.bulkGet(ids)).filter((n): n is NoteRow => !!n)
}

export async function deleteNote(noteId: string) {
  await db.transaction('rw', db.notes, db.links, db.marks, async () => {
    await db.links.where('noteId').equals(noteId).delete()
    await db.marks.where('noteId').equals(noteId).delete()
    await db.notes.delete(noteId)
  })
}

export async function updateNote(noteId: string, patch: Partial<Pick<NoteRow, 'title' | 'unit' | 'folderId' | 'position' | 'lastOpenedAt' | 'read' | 'archived' | 'archivedAt'>>) {
  // get+put rather than update(): Dexie's update typing recurses on the nested Block type.
  const n = await db.notes.get(noteId)
  if (n) await db.notes.put({ ...n, ...patch })
}

/** Natural order for unit labels ("Chapter 2" before "Chapter 10"), ignoring case; pages with no unit go last. */
export function compareUnits(a: string | undefined, b: string | undefined): number {
  if (!a) return b ? 1 : 0
  if (!b) return -1
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
}

/** Remember that a section (its index in `blocks`) has been read. */
export async function markRead(noteId: string, index: number) {
  const n = await db.notes.get(noteId)
  if (!n || n.read?.includes(index)) return
  await db.notes.put({ ...n, read: [...(n.read ?? []), index].sort((x, y) => x - y) })
}

/** Sections read out of sections in the page. A page with no sections counts as one. */
export function readingProgress(n: Pick<NoteRow, 'blocks' | 'read'>): { read: number; total: number } {
  const sections = n.blocks.flatMap((b, i) => (b.type === 'section' ? [i] : []))
  if (!sections.length) return { read: n.read?.includes(0) ? 1 : 0, total: 1 }
  return { read: sections.filter((i) => n.read?.includes(i)).length, total: sections.length }
}

export async function setNoteArchived(noteId: string, archived: boolean) {
  await updateNote(noteId, archived ? { archived: true, archivedAt: Date.now() } : { archived: false })
}

/** Every page not archived (an archived folder hides the pages inside it), most recently opened first. */
export async function listNotes(): Promise<NoteRow[]> {
  const [folders, all] = await Promise.all([db.folders.toArray(), db.notes.toArray()])
  const hidden = hiddenFolderIds(folders)
  return all
    .filter((n) => !n.archived && !(n.folderId && hidden.has(n.folderId)))
    .sort((a, b) => (b.lastOpenedAt ?? b.updatedAt) - (a.lastOpenedAt ?? a.updatedAt))
}

/** The linked deck that holds this question, so answering it on the page counts there. */
export async function deckForQuestion(noteId: string, key: string): Promise<string | null> {
  for (const l of await db.links.where('noteId').equals(noteId).toArray()) {
    const item = await db.items.get([l.deckId, key])
    if (item?.kind === 'question') return l.deckId
  }
  return null
}

// ---------- highlights, annotations, bookmarks ----------

export async function addMark(m: Omit<NoteMark, 'id' | 'createdAt' | 'updatedAt'>): Promise<string> {
  const now = Date.now()
  const id = crypto.randomUUID()
  await db.marks.put({ ...m, id, createdAt: now, updatedAt: now })
  return id
}
export async function updateMark(id: string, patch: Partial<Pick<NoteMark, 'color' | 'text' | 'anchor' | 'block'>>) {
  const m = await db.marks.get(id)
  if (m) await db.marks.put({ ...m, ...patch, updatedAt: Date.now() })
}
export const deleteMark = (id: string) => db.marks.delete(id)
export const marksFor = (noteId: string) => db.marks.where('noteId').equals(noteId).toArray()

const NOT_TEXT = new Set(['type', 'tone', 'kind', 'qtype', 'key', 'id', 'topic', 'html', 'height', 'open', 'ordered', 'correct', 'lang', 'mode', 'layout', 'highlight', 'placement'])
/** All the words on a page, for search. */
export function plainText(blocks: unknown): string {
  const out: string[] = []
  const walk = (v: unknown, key?: string) => {
    if (typeof v === 'string') { if (!key || !NOT_TEXT.has(key)) out.push(v); return }
    if (Array.isArray(v)) { v.forEach((x) => walk(x, key)); return }
    if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) if (!NOT_TEXT.has(k)) walk(x, k)
  }
  walk(blocks)
  return out.join(' ')
}

// ---------- notes in parts ----------

function withPartSummary(blocks: Block[], summary: string): Block[] {
  const [first, ...rest] = blocks
  return first?.type === 'part' ? [{ ...first, summary }, ...rest] : [{ type: 'part', title: 'Part', summary }, ...blocks]
}

/** Make sure a part's blocks open with its divider, numbered so parts can be put in order. */
function tagPart(blocks: Block[], index: number): Block[] {
  const [first, ...rest] = blocks
  if (first?.type === 'part') return [{ ...first, index }, ...rest]
  return [{ type: 'part', title: `Part ${index}`, index }, ...blocks]
}

/**
 * Put one part into a page made of parts: replace that part if it's there, otherwise add it, keeping parts
 * in order. Blocks before any divider count as part 1. Reading ticks move with the sections they belong to.
 */
export function mergePart(existing: Block[], read: number[], incoming: Block[], index: number): { blocks: Block[]; read: number[] } {
  type Group = { index: number; blocks: { b: Block; old: number }[] }
  const groups: Group[] = []
  existing.forEach((b, old) => {
    if (b.type === 'part' || !groups.length) groups.push({ index: b.type === 'part' ? b.index ?? groups.length + 1 : 1, blocks: [] })
    groups[groups.length - 1].blocks.push({ b, old })
  })
  const fresh: Group = { index, blocks: tagPart(incoming, index).map((b) => ({ b, old: -1 })) }
  const kept = groups.filter((g) => g.index !== index)
  const all = [...kept, fresh].sort((a, b) => a.index - b.index)
  const blocks: Block[] = []
  const nextRead: number[] = []
  for (const g of all) for (const { b, old } of g.blocks) {
    if (old >= 0 && read.includes(old)) nextRead.push(blocks.length)
    blocks.push(b)
  }
  return { blocks, read: nextRead }
}

/** Tick or untick a section by hand. */
export async function setRead(noteId: string, index: number, read: boolean) {
  const n = await db.notes.get(noteId)
  if (!n) return
  const cur = new Set(n.read ?? [])
  if (read) cur.add(index); else cur.delete(index)
  await db.notes.put({ ...n, read: [...cur].sort((x, y) => x - y) })
}

/** Remove every highlight and annotation on a page (bookmarks too when asked). Goes through sync as deletions. */
export async function clearMarks(noteId: string, kinds: NoteMark['kind'][] = ['highlight', 'note']) {
  const ids = (await db.marks.where('noteId').equals(noteId).toArray()).filter((m) => kinds.includes(m.kind)).map((m) => m.id)
  await db.marks.bulkDelete(ids)
  return ids.length
}
