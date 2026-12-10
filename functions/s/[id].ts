// Share links (GET /s/<id>) with their own preview. Discord, Slack and iMessage read a page's meta tags
// without running the app, so this fills them in for the share: its title, the one-line description and
// picture the app made when it was shared (get_share_preview reads only those, never the whole share).
// People get the same page; the app takes over as usual. Every other page keeps the site card.
type Env = { ASSETS: { fetch: (req: string) => Promise<Response> }; VITE_SUPABASE_URL?: string; VITE_SUPABASE_PUBLISHABLE_KEY?: string }
type Preview = { kind: string; title: string; blurb: string | null; has_card: boolean; updated_at: string }
type El = { setAttribute(n: string, v: string): void; setInnerContent(t: string): void }
type Rw = { on(sel: string, h: { element(e: El): void }): Rw; transform(r: Response): Response }
declare const HTMLRewriter: new () => Rw

const ACCENT = '#4F6D3A' // the colour bar on a Discord embed: the site's green
const NOUN: Record<string, string> = { deck: 'A deck', note: 'Notes', sheet: 'A page' }

export async function onRequestGet({ request, env, params }: { request: Request; env: Env; params: { id?: string } }): Promise<Response> {
  const page = await env.ASSETS.fetch(new URL('/', request.url).toString())
  const id = String(params.id ?? '')
  const url = env.VITE_SUPABASE_URL, key = env.VITE_SUPABASE_PUBLISHABLE_KEY
  if (!url || !key || !/^[A-Za-z0-9_-]{20,40}$/.test(id)) return page

  let share: Preview | null = null
  try {
    const r = await fetch(`${url}/rest/v1/rpc/get_share_preview`, { method: 'POST', headers: { apikey: key, 'Content-Type': 'application/json' }, body: JSON.stringify({ share_id: id }) })
    if (r.ok) share = ((await r.json()) as Preview[])[0] ?? null
  } catch { /* the plain page still works */ }
  if (!share) return page

  const title = share.title.slice(0, 90)
  const description = share.blurb || `${NOUN[share.kind] ?? 'Something'} shared from Mneme`
  const here = new URL(request.url); here.search = ''; here.hash = ''
  // setAttribute and setInnerContent escape what they're given, so shared text stays text.
  const content = (v: string) => ({ element: (e: El) => e.setAttribute('content', v) })
  let rw = new HTMLRewriter()
    .on('title', { element: (e) => e.setInnerContent(`${title} · Mneme`) })
    .on('meta[name="description"]', content(description))
    .on('meta[property="og:title"]', content(title))
    .on('meta[property="og:description"]', content(description))
    .on('meta[property="og:url"]', content(here.toString()))
    .on('meta[name="theme-color"]', content(ACCENT))
  // The picture's address changes with the share, so an updated share gets a fresh picture.
  if (share.has_card) rw = rw.on('meta[property="og:image"]', content(new URL(`/og/${id}.png?v=${Date.parse(share.updated_at) || 0}`, here).toString()))
  const out = rw.transform(page)
  const res = new Response(out.body, out)
  res.headers.set('Cache-Control', 'no-cache') // a share can be updated or turned off at any time
  return res
}
