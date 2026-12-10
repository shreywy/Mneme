// Share links (GET /s/<id>) with their own preview. Discord, Slack and iMessage read a page's meta tags
// without running the app, so this fills them in from the shared copy (via get_share, with the public key
// the app ships). People get the same page; the app takes over as usual.
import { sharePreview } from '../../src/sync/preview'

type Env = {
  ASSETS: { fetch: (req: string) => Promise<Response> }
  VITE_SUPABASE_URL?: string
  VITE_SUPABASE_PUBLISHABLE_KEY?: string
}
type Share = { kind: string; title: string; payload: unknown }
type El = { setAttribute(n: string, v: string): void; setInnerContent(t: string): void }
declare const HTMLRewriter: new () => { on(sel: string, h: { element(e: El): void }): ReturnType<typeof rewriter>; transform(r: Response): Response }
const rewriter = () => new HTMLRewriter()

const ACCENT = '#A7BE8A' // the default accent, dark theme: the colour bar on a Discord embed

export async function onRequestGet({ request, env, params }: { request: Request; env: Env; params: { id?: string } }): Promise<Response> {
  const page = await env.ASSETS.fetch(new URL('/', request.url).toString())
  const id = String(params.id ?? '')
  const url = env.VITE_SUPABASE_URL, key = env.VITE_SUPABASE_PUBLISHABLE_KEY
  if (!/^[A-Za-z0-9_-]{20,40}$/.test(id) || !url || !key) return page

  let share: Share | null = null
  try {
    const r = await fetch(`${url}/rest/v1/rpc/get_share`, {
      method: 'POST',
      headers: { apikey: key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ share_id: id }),
    })
    if (r.ok) { const d = await r.json() as Share | Share[]; share = (Array.isArray(d) ? d[0] : d) ?? null }
  } catch { /* the plain page still works */ }
  if (!share) return page

  const { title, description } = sharePreview(share.kind, share.title, share.payload)
  const here = new URL(request.url); here.search = ''; here.hash = ''
  // setAttribute and setInnerContent escape what they're given, so shared text stays text.
  const content = (v: string) => ({ element: (e: El) => e.setAttribute('content', v) })
  const out = rewriter()
    .on('title', { element: (e) => e.setInnerContent(`${title} · Mneme`) })
    .on('meta[name="description"]', content(description))
    .on('meta[property="og:title"]', content(title))
    .on('meta[property="og:description"]', content(description))
    .on('meta[property="og:url"]', content(here.toString()))
    .on('meta[property="og:image"]', content(new URL('/apple-touch-icon.png', here).toString()))
    .on('meta[name="twitter:card"]', content('summary'))
    .on('meta[name="theme-color"]', content(ACCENT))
    .transform(page)
  const res = new Response(out.body, out)
  // A share can be updated or turned off at any time.
  res.headers.set('Cache-Control', 'no-cache')
  return res
}
