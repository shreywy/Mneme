// The preview picture for a share link: GET /og/<id>.png. Drawn like the site card (cream ruled paper, the
// M mark, a serif title) with what's actually shared: the title, a summary, counts and a few real snippets.
// No share (bad id, turned off): the site card instead.
import { CustomFont, ImageResponse, cache } from '@cf-wasm/og/workerd'
import { fetchShare, shareCard } from '../../src/sync/preview'

type Env = { ASSETS: { fetch: (req: string) => Promise<Response> }; VITE_SUPABASE_URL?: string; VITE_SUPABASE_PUBLISHABLE_KEY?: string }
type Ctx = { request: Request; env: Env; params: { id?: string }; waitUntil: (p: Promise<unknown>) => void }

// Satori takes React-shaped objects; this keeps them short without JSX.
type Node = { type: string; props: Record<string, unknown> }
const h = (type: string, style: Record<string, unknown>, ...children: (Node | string | null | false)[]): Node =>
  ({ type, props: { style, children: children.filter((c) => c !== null && c !== false) } })

const C = { bg: '#F2EEE4', line: 'rgba(80,70,40,0.07)', ink: '#1E1D19', muted: '#64615A', green: '#4F6D3A', paper: '#FBFAF6', edge: '#E2DDD0' }

export async function onRequestGet(ctx: Ctx): Promise<Response> {
  const { request, env, params } = ctx
  const asset = (path: string) => env.ASSETS.fetch(new URL(path, request.url).toString())
  const id = String(params.id ?? '').replace(/\.png$/, '')
  const share = env.VITE_SUPABASE_URL && env.VITE_SUPABASE_PUBLISHABLE_KEY ? await fetchShare(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_PUBLISHABLE_KEY, id) : null
  if (!share) return asset('/site/hero.jpg')

  cache.setExecutionContext(ctx)
  const font = (file: string) => () => asset(`/og/${file}`).then((r) => r.arrayBuffer())
  const card = shareCard(share.kind, share.title, share.payload)
  const size = card.title.length > 60 ? 54 : card.title.length > 32 ? 64 : 76

  const chip = (text: string, first: boolean) => h('div', {
    display: 'flex', padding: '8px 18px', borderRadius: 999, fontSize: 22, marginRight: 10, marginBottom: 10,
    ...(first ? { background: C.green, color: '#fff' } : { background: C.paper, color: C.ink, border: `1.5px solid ${C.edge}` }),
  }, text)

  const left = h('div', { display: 'flex', flexDirection: 'column', width: card.samples.length ? 640 : 1072 },
    h('div', { display: 'flex', alignItems: 'center' },
      h('div', { display: 'flex', width: 62, height: 62, borderRadius: 14, background: C.green, color: '#fff', fontFamily: 'Newsreader', fontSize: 44, alignItems: 'center', justifyContent: 'center' }, 'M'),
      h('div', { display: 'flex', marginLeft: 16, fontFamily: 'Newsreader', fontSize: 40, color: C.ink }, 'Mneme')),
    h('div', { display: 'flex', marginTop: 44, fontSize: 21, fontWeight: 600, letterSpacing: 2.5, textTransform: 'uppercase', color: C.green }, card.label),
    h('div', { display: 'flex', marginTop: 10, fontFamily: 'Newsreader', fontSize: size, lineHeight: 1.08, color: C.ink, lineClamp: 3 }, card.title),
    card.summary ? h('div', { display: 'flex', marginTop: 20, fontSize: 25, lineHeight: 1.4, color: C.muted, lineClamp: 3 }, card.summary) : null,
    card.chips.length ? h('div', { display: 'flex', flexWrap: 'wrap', marginTop: 26 }, ...card.chips.map((c, i) => chip(c, i === 0))) : null)

  const right = card.samples.length ? h('div', {
    display: 'flex', flexDirection: 'column', position: 'absolute', right: -24, top: 92, width: 500, height: 470,
    background: C.paper, border: `1.5px solid ${C.edge}`, borderRadius: 18, padding: '30px 32px', transform: 'rotate(-2.5deg)',
    boxShadow: '0 18px 40px rgba(60,50,20,0.13)', overflow: 'hidden',
  },
    ...card.samples.map((s, i) => h('div', { display: 'flex', flexDirection: 'column', paddingTop: i ? 18 : 0, marginTop: i ? 18 : 0, borderTop: i ? `1px solid ${C.edge}` : 'none' },
      h('div', { display: 'flex', fontFamily: s.head === 'Question' ? 'Hanken Grotesk' : 'Newsreader', fontSize: s.head === 'Question' ? 16 : 27, fontWeight: s.head === 'Question' ? 600 : 400, color: s.head === 'Question' ? C.green : C.ink, letterSpacing: s.head === 'Question' ? 1.5 : 0, textTransform: s.head === 'Question' ? 'uppercase' : 'none', lineClamp: 1 }, s.head),
      s.body ? h('div', { display: 'flex', marginTop: 6, fontSize: 19, lineHeight: 1.4, color: C.muted, lineClamp: 3 }, s.body) : null))) : null

  const root = h('div', {
    display: 'flex', width: '100%', height: '100%', position: 'relative', padding: '64px 64px', fontFamily: 'Hanken Grotesk', background: C.bg,
    backgroundImage: `repeating-linear-gradient(180deg, transparent 0px, transparent 41px, ${C.line} 41px, ${C.line} 42px)`,
  }, left, right)

  const png = await ImageResponse.async(root as never, {
    width: 1200, height: 630,
    fonts: [
      new CustomFont('Hanken Grotesk', font('hanken-grotesk-latin-400-normal.woff'), { weight: 400 }),
      new CustomFont('Hanken Grotesk', font('hanken-grotesk-latin-600-normal.woff'), { weight: 600 }),
      new CustomFont('Newsreader', font('newsreader-latin-400-normal.woff'), { weight: 400 }),
    ],
  })
  const res = new Response(png.body, png)
  // The ?v= in the address changes when the share is updated, so this can be kept a while.
  res.headers.set('Cache-Control', 'public, max-age=86400')
  return res
}
