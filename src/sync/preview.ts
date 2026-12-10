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
