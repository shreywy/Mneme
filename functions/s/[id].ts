// Share links (GET /s/<id>) with their own preview. Discord, Slack and iMessage read a page's meta tags
// without running the app, so this fills them in from the shared copy, with a picture drawn by
// /og/<id>.png. People get the same page; the app takes over as usual. Other pages keep the site card.
import { fetchShare, sharePreview } from '../../src/sync/preview'

type Env = { ASSETS: { fetch: (req: string) => Promise<Response> }; VITE_SUPABASE_URL?: string; VITE_SUPABASE_PUBLISHABLE_KEY?: string }
type El = { setAttribute(n: string, v: string): void; setInnerContent(t: string): void }
type Rw = { on(sel: string, h: { element(e: El): void }): Rw; transform(r: Response): Response }
declare const HTMLRewriter: new () => Rw

const ACCENT = '#4F6D3A' // the colour bar on a Discord embed: the site's green

export async function onRequestGet({ request, env, params }: { request: Request; env: Env; params: { id?: string } }): Promise<Response> {
  const page = await env.ASSETS.fetch(new URL('/', request.url).toString())
  const id = String(params.id ?? '')
  const share = env.VITE_SUPABASE_URL && env.VITE_SUPABASE_PUBLISHABLE_KEY ? await fetchShare(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_PUBLISHABLE_KEY, id) : null
  if (!share) return page

  const { title, description } = sharePreview(share.kind, share.title, share.payload)
  const here = new URL(request.url); here.search = ''; here.hash = ''
  // The picture's address changes with the shared copy, so an updated share gets a fresh picture.
  const image = new URL(`/og/${id}.png?v=${Date.parse(share.updated_at ?? '') || 0}`, here).toString()
  // setAttribute and setInnerContent escape what they're given, so shared text stays text.
  const content = (v: string) => ({ element: (e: El) => e.setAttribute('content', v) })
  const out = new HTMLRewriter()
    .on('title', { element: (e) => e.setInnerContent(`${title} · Mneme`) })
    .on('meta[name="description"]', content(description))
    .on('meta[property="og:title"]', content(title))
    .on('meta[property="og:description"]', content(description))
    .on('meta[property="og:url"]', content(here.toString()))
    .on('meta[property="og:image"]', content(image))
    .on('meta[name="theme-color"]', content(ACCENT))
    .transform(page)
  const res = new Response(out.body, out)
  res.headers.set('Cache-Control', 'no-cache') // a share can be updated or turned off at any time
  return res
}
