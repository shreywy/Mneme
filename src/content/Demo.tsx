import { useEffect, useMemo, useRef, useState } from 'react'
import type { Demo as DemoSpec } from '../deck-format/types'
import { createPortal } from 'react-dom'
import { useSettings } from '../settings/store'
import { Sheet } from '../ui/controls'
import { Icon } from '../ui/Icons'

const VARS = ['bg', 'surface', 'surface2', 'ink', 'muted', 'line', 'accent', 'good', 'bad']

// Demos come from deck files (LLM output, or other people's decks), so they are untrusted.
// They run in <iframe sandbox="allow-scripts"> with no allow-same-origin: an opaque origin that can't
// read Mneme's storage, cookies or DOM, can't navigate the page, open popups or submit forms.
// The frame loads /demo-frame.html (which has its own strict policy, set again below), then receives the
// demo's document by postMessage. It isn't a srcdoc frame, because a srcdoc frame inherits the app's
// Content-Security-Policy, and the app's policy doesn't allow inline scripts at all.
const CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:"

function buildDoc(html: string, vars: string, dark: boolean, mode: string): string {
  const base = `<style>:root{${vars};color-scheme:${dark ? 'dark' : 'light'}}`
    + 'html,body{margin:0;background:transparent;color:var(--ink);font:14px/1.5 var(--font)}body{padding:4px 2px}'
    + (mode !== 'inline' ? 'html,body{height:100%}body{box-sizing:border-box}' : '') + (mode === 'tile' ? 'html{overflow:hidden}' : '')
    + 'input,button,select,textarea{font:inherit;color:inherit}'
    + 'button{border:1px solid var(--line);background:var(--surface);border-radius:8px;padding:6px 12px;cursor:pointer}'
    + 'button:hover{background:var(--surface2)}input[type=range]{accent-color:var(--accent)}svg{max-width:100%}</style>'
  const report = '<script>(function(){function p(){parent.postMessage({type:"mneme-demo-height",h:Math.ceil(document.body.scrollHeight)},"*")}'
    + 'try{new ResizeObserver(p).observe(document.body)}catch(e){}addEventListener("load",p);setTimeout(p,60);p()})()</' + 'script>'
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${CSP}">`
    + `<meta name="viewport" content="width=device-width, initial-scale=1">${base}</head><body>${html}${report}</body></html>`
}

/** A deck's HTML demo, sandboxed. Inline it's sized to its content; `tile` shows a square preview. Either opens large. */
export function Demo({ demo }: { demo: DemoSpec }) {
  const [big, setBig] = useState(false)
  const tile = demo.layout === 'tile'
  const name = demo.title ?? 'Interactive demo'
  return (
    <figure className={`demo${tile ? ' tile' : ''}`}>
      {tile
        ? <button type="button" className="demo-tile" onClick={() => setBig(true)} aria-label={`Open ${name}`}><Frame demo={demo} mode="tile" /></button>
        : <Frame demo={demo} mode="inline" />}
      <figcaption>
        <span>{demo.title}</span>
        <button type="button" className="demo-open" onClick={() => setBig(true)}><Icon name="expand" size={13} />{tile ? 'Open' : 'Larger'}</button>
      </figcaption>
      {big && createPortal(
        <Sheet onClose={() => setBig(false)} label={name} width={1180}>
          <h2 className="demo-big-title">{name}</h2>
          <div className="demo-big"><Frame demo={demo} mode="fill" /></div>
        </Sheet>,
        document.body,
      )}
    </figure>
  )
}

const TILE = 720 // a tile draws the demo at this size, then scales it down to fit

function Frame({ demo, mode }: { demo: DemoSpec; mode: 'inline' | 'tile' | 'fill' }) {
  const ref = useRef<HTMLIFrameElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const [h, setH] = useState(demo.height ?? 300)
  const [scale, setScale] = useState(0.4)
  const theme = useSettings((s) => s.theme)
  const accent = useSettings((s) => s.accent)
  const dark = document.documentElement.dataset.theme === 'dark'

  const doc = useMemo(() => {
    const cs = getComputedStyle(document.documentElement)
    const vars = VARS.map((k) => `--${k}:${cs.getPropertyValue(`--${k}`).trim()}`).join(';')
      + ";--font:'Hanken Grotesk',system-ui,sans-serif;--serif:'Newsreader',Georgia,serif"
    return buildDoc(demo.html, vars, dark, mode)
    // theme and accent change the CSS variables, so rebuild when they change
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [demo.html, theme, accent, dark, mode])

  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      const frame = ref.current?.contentWindow
      if (!frame || e.source !== frame || typeof e.data !== 'object' || !e.data) return
      // The frame is an opaque origin, so '*' is the only target that reaches it; the source check above is what matters.
      if (e.data.type === 'mneme-demo-ready') frame.postMessage({ type: 'mneme-demo-doc', doc }, '*')
      if (e.data.type === 'mneme-demo-height') setH(Math.max(60, Math.min(1400, Number(e.data.h) || 0)))
    }
    window.addEventListener('message', onMsg)
    return () => window.removeEventListener('message', onMsg)
  }, [doc])

  useEffect(() => {
    const el = box.current
    if (mode !== 'tile' || !el) return
    const ro = new ResizeObserver(() => setScale(el.clientWidth / TILE))
    ro.observe(el)
    return () => ro.disconnect()
  }, [mode])

  const frame = (style: React.CSSProperties) => (
    <iframe key={doc} ref={ref} src="/demo-frame.html" sandbox="allow-scripts" referrerPolicy="no-referrer" tabIndex={mode === 'tile' ? -1 : undefined}
      title={demo.title ?? 'Interactive demo'} style={{ ...style, colorScheme: dark ? 'dark' : 'light' }} />
  )
  if (mode === 'tile') return <div ref={box} className="demo-scale">{frame({ width: TILE, height: TILE, transform: `scale(${scale})` })}</div>
  return frame(mode === 'fill' ? { height: '100%' } : { height: h })
}
