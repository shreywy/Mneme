// The link preview (Discord, iMessage, Slack…) for a share link: a title and a one-line description built
// from the shared copy. Everything here is someone else's data: plain text only, cut short.

type Obj = Record<string, unknown>
const obj = (x: unknown): Obj => (x && typeof x === 'object' && !Array.isArray(x) ? x as Obj : {})
const str = (x: unknown) => (typeof x === 'string' ? x.replace(/\s+/g, ' ').trim() : '')
const len = (x: unknown) => (Array.isArray(x) ? x.length : 0)
const n = (k: number, word: string) => `${k} ${word}${k === 1 ? '' : 's'}`
const cut = (s: string, max: number) => (s.length > max ? s.slice(0, max - 1).trimEnd() + '…' : s)

function deckLine(file: Obj): string {
  const terms = len(file.terms), qs = len(file.questions)
  return [terms ? n(terms, 'term') : '', qs ? n(qs, 'question') : ''].filter(Boolean).join(', ')
}

export function sharePreview(kind: string, title: string, payload: unknown): { title: string; description: string } {
  const p = obj(payload)
  const name = cut(str(title) || 'Shared on Mneme', 90)
  let parts: string[]
  if (kind === 'deck') {
    const d = obj(p.deck)
    parts = [`Deck: ${deckLine(p) || 'no cards yet'}`, str(d.course), str(d.description)]
  } else if (kind === 'note') {
    const nt = obj(p.notes), deck = obj(p.deck)
    const withDeck = p.deck ? `with a deck (${deckLine(deck) || 'no cards yet'})` : ''
    parts = [['Notes', withDeck].filter(Boolean).join(' '), [str(nt.course), str(nt.unit)].filter(Boolean).join(', '), str(nt.summary)]
  } else {
    parts = ['A page shared from Mneme']
  }
  return { title: name, description: cut(parts.filter(Boolean).join(' · '), 200) }
}

/** Plain text from the app's light markdown and maths, for the preview image. */
export const plain = (s: unknown) => str(s)
  .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\*\*|__|`/g, '').replace(/\$\$?([^$]*)\$\$?/g, '$1')
  .replace(/\\(text|mathrm|mathbf)\{([^}]*)\}/g, '$2').replace(/\\[a-zA-Z]+/g, '').replace(/[{}]/g, '').replace(/\s+/g, ' ').trim()

export type ShareCard = { label: string; title: string; summary: string; chips: string[]; samples: { head: string; body: string }[] }

/** What the share's preview image shows: a label, the title, a summary, counts, and a few real snippets. */
export function shareCard(kind: string, title: string, payload: unknown): ShareCard {
  const p = obj(payload)
  const name = cut(str(title) || 'Shared on Mneme', 110)
  const cards = (file: Obj) => [
    ...(Array.isArray(file.terms) ? file.terms : []).map((t) => ({ head: plain(obj(t).term), body: plain(obj(t).definition) })),
    ...(Array.isArray(file.questions) ? file.questions : []).map((q) => ({ head: 'Question', body: plain(obj(q).prompt) })),
  ]
  const counts = (file: Obj) => [len(file.terms) && n(len(file.terms), 'term'), len(file.questions) && n(len(file.questions), 'question')].filter(Boolean) as string[]
  const clip = (xs: { head: string; body: string }[]) => xs.filter((x) => x.head || x.body).slice(0, 3).map((x) => ({ head: cut(x.head, 60), body: cut(x.body, 150) }))
  if (kind === 'deck') {
    const d = obj(p.deck)
    return { label: ['Deck', str(d.course)].filter(Boolean).join(' · '), title: name, summary: cut(plain(d.description), 170), chips: counts(p), samples: clip(cards(p)) }
  }
  if (kind === 'note') {
    const nt = obj(p.notes), deck = obj(p.deck)
    // The first few headed bits of the page, with the text under each.
    const out: { head: string; body: string }[] = []
    const walk = (blocks: unknown, head: string) => {
      let h = head
      for (const raw of Array.isArray(blocks) ? blocks : []) {
        if (out.length >= 3) return
        const b = obj(raw)
        if (b.type === 'section' || b.type === 'quickref') { walk(b.blocks, plain(b.title) || h); continue }
        if (b.type === 'part' || b.type === 'heading') { h = plain(b.title ?? b.text); continue }
        if (b.type === 'keyterms' && Array.isArray(b.items)) { for (const t of b.items.slice(0, 3 - out.length)) out.push({ head: plain(obj(t).term), body: plain(obj(t).definition) }); continue }
        const text = plain(b.text ?? b.prompt ?? (Array.isArray(b.items) ? b.items.map((x) => (typeof x === 'string' ? x : obj(x).text)).join('; ') : ''))
        if (text && h && !out.some((o) => o.head === h)) out.push({ head: h, body: text })
      }
    }
    walk(nt.blocks, '')
    const chips = [...(p.deck ? [`With a deck${counts(deck).length ? `: ${counts(deck).join(', ')}` : ''}`] : []), ...(str(nt.unit) ? [str(nt.unit)] : [])]
    return { label: ['Notes', str(nt.course)].filter(Boolean).join(' · '), title: name, summary: cut(plain(nt.summary), 170), chips, samples: clip(out.length ? out : cards(deck)) }
  }
  return { label: 'Page', title: name, summary: 'A page shared from Mneme', chips: [], samples: [] }
}

export type Share = { kind: string; title: string; payload: unknown; updated_at?: string }
/** Reads a share with the public key, as anyone with the link can (used by the Pages Functions). */
export async function fetchShare(url: string, key: string, id: string): Promise<Share | null> {
  if (!/^[A-Za-z0-9_-]{20,40}$/.test(id)) return null
  try {
    const r = await fetch(`${url}/rest/v1/rpc/get_share`, { method: 'POST', headers: { apikey: key, 'Content-Type': 'application/json' }, body: JSON.stringify({ share_id: id }) })
    if (!r.ok) return null
    const d = await r.json() as Share | Share[]
    return (Array.isArray(d) ? d[0] : d) ?? null
  } catch { return null }
}
