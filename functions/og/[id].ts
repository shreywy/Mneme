// The preview picture for a share link: GET /og/<id>.png. The app draws it when the share is made or
// updated (src/sync/shareImage.ts) and stores it on the share; this only hands it out. No picture (an older
// share, a bad id, a share that was turned off): the site card instead.
type Env = { ASSETS: { fetch: (req: string) => Promise<Response> }; VITE_SUPABASE_URL?: string; VITE_SUPABASE_PUBLISHABLE_KEY?: string }

export async function onRequestGet({ request, env, params }: { request: Request; env: Env; params: { id?: string } }): Promise<Response> {
  const id = String(params.id ?? '').replace(/\.png$/, '')
  const url = env.VITE_SUPABASE_URL, key = env.VITE_SUPABASE_PUBLISHABLE_KEY
  let b64: string | null = null
  if (url && key && /^[A-Za-z0-9_-]{20,40}$/.test(id)) {
    try {
      const r = await fetch(`${url}/rest/v1/rpc/get_share_card`, { method: 'POST', headers: { apikey: key, 'Content-Type': 'application/json' }, body: JSON.stringify({ share_id: id }) })
      if (r.ok) b64 = await r.json() as string | null
    } catch { /* fall back to the site card */ }
  }
  if (typeof b64 !== 'string' || !b64) return env.ASSETS.fetch(new URL('/site/hero.jpg', request.url).toString())

  const bin = atob(b64)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return new Response(bytes, {
    headers: {
      'Content-Type': b64.startsWith('/9j/') ? 'image/jpeg' : 'image/png',
      // The ?v= in the address changes when the share is updated, so this can be kept a while.
      'Cache-Control': 'public, max-age=86400',
      'X-Content-Type-Options': 'nosniff',
    },
  })
}
