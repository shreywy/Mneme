import { useEffect, useState } from 'react'
import type { Block } from '../../notes-format/types'
import type { Token } from '../../content/highlight'
import { Icon } from '../../ui/Icons'

type CodeB = Extract<Block, { type: 'code' }>

/** A code listing: language and copy in the header, line numbers, marked lines, and what it prints underneath. */
export function CodeBlock({ b }: { b: CodeB }) {
  const [tokens, setTokens] = useState<Token[] | null>(null)
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    let live = true
    import('../../content/highlight').then((m) => { if (live) setTokens(m.highlight(b.code, b.lang)) }).catch(() => {})
    return () => { live = false }
  }, [b.code, b.lang])
  const lines = b.code.split('\n').length
  const marked = new Set(b.highlight ?? [])
  const copy = async () => { await navigator.clipboard.writeText(b.code); setCopied(true); setTimeout(() => setCopied(false), 1400) }
  return (
    <figure className="nb-code">
      <div className="nb-code-head">
        <span>{b.title ?? ''}{b.title && b.lang ? ' · ' : ''}{b.lang && <span className="lang">{b.lang}</span>}</span>
        <button type="button" onClick={copy} aria-label="Copy code"><Icon name={copied ? 'check' : 'copy'} size={13} />{copied ? 'Copied' : 'Copy'}</button>
      </div>
      <div className="nb-code-body">
        <pre className="gutter" aria-hidden="true">{Array.from({ length: lines }, (_, i) => <span key={i} className={marked.has(i + 1) ? 'on' : ''}>{i + 1}{'\n'}</span>)}</pre>
        <pre className="src">
          {[...marked].filter((n) => n <= lines).map((n) => <span key={`m${n}`} className="mark" style={{ top: `calc(${n - 1} * var(--lh) + var(--pad))` }} />)}
          <code>{tokens ? tokens.map((t, i) => (t.cls ? <span key={i} className={t.cls}>{t.text}</span> : t.text)) : b.code}</code>
        </pre>
      </div>
      {b.output !== undefined && <div className="nb-code-out"><span>Output</span><pre>{b.output}</pre></div>}
    </figure>
  )
}
