import { common, createLowlight } from 'lowlight'
import ada from 'highlight.js/lib/languages/ada'
import armasm from 'highlight.js/lib/languages/armasm'
import clojure from 'highlight.js/lib/languages/clojure'
import coq from 'highlight.js/lib/languages/coq'
import dart from 'highlight.js/lib/languages/dart'
import dockerfile from 'highlight.js/lib/languages/dockerfile'
import elixir from 'highlight.js/lib/languages/elixir'
import erlang from 'highlight.js/lib/languages/erlang'
import fortran from 'highlight.js/lib/languages/fortran'
import fsharp from 'highlight.js/lib/languages/fsharp'
import haskell from 'highlight.js/lib/languages/haskell'
import julia from 'highlight.js/lib/languages/julia'
import latex from 'highlight.js/lib/languages/latex'
import lisp from 'highlight.js/lib/languages/lisp'
import llvm from 'highlight.js/lib/languages/llvm'
import matlab from 'highlight.js/lib/languages/matlab'
import mipsasm from 'highlight.js/lib/languages/mipsasm'
import ocaml from 'highlight.js/lib/languages/ocaml'
import pgsql from 'highlight.js/lib/languages/pgsql'
import powershell from 'highlight.js/lib/languages/powershell'
import prolog from 'highlight.js/lib/languages/prolog'
import scala from 'highlight.js/lib/languages/scala'
import scheme from 'highlight.js/lib/languages/scheme'
import sml from 'highlight.js/lib/languages/sml'
import verilog from 'highlight.js/lib/languages/verilog'
import vhdl from 'highlight.js/lib/languages/vhdl'
import x86asm from 'highlight.js/lib/languages/x86asm'
import type { ElementContent, Root } from 'hast'

// Loaded only when a page has a code block, so the main bundle doesn't carry the grammars.
const ll = createLowlight({
  ...common, ada, armasm, clojure, coq, dart, dockerfile, elixir, erlang, fortran, fsharp, haskell, julia, latex, lisp, llvm,
  matlab, mipsasm, ocaml, pgsql, powershell, prolog, scala, scheme, sml, verilog, vhdl, x86asm,
})
ll.registerAlias({ xml: ['html', 'svg'], bash: ['sh', 'zsh', 'console', 'terminal'], cpp: ['c++'], csharp: ['c#'], latex: ['tex'], scheme: ['racket'], plaintext: ['text', 'txt', 'output'], x86asm: ['asm', 'assembly'], mipsasm: ['mips'] })

export type Token = { text: string; cls?: string }

/** Code split into coloured runs. Unknown or missing language: guessed if `lang` is empty, plain if it names one we don't have. */
export function highlight(code: string, lang?: string): Token[] {
  const tree: Root = lang ? (ll.registered(lang) ? ll.highlight(lang, code) : ll.highlight('plaintext', code)) : ll.highlightAuto(code)
  const out: Token[] = []
  const walk = (nodes: ElementContent[], cls?: string) => {
    for (const n of nodes) {
      if (n.type === 'text') out.push(cls ? { text: n.value, cls } : { text: n.value })
      else if (n.type === 'element') {
        const c = (n.properties?.className as string[] | undefined)?.join(' ')
        walk(n.children, c ? (cls ? `${cls} ${c}` : c) : cls)
      }
    }
  }
  walk(tree.children as ElementContent[])
  return out
}
