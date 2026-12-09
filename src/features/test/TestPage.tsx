import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router'
import type { DeckRow } from '../../data/db'
import * as repo from '../../data/repo'
import { filterItems, relTime, type Filter } from '../../data/stats'
import type { Item } from '../../deck-format/types'
import { buildExercise, type Exercise } from '../../engine/exercises'
import { gradeResponse, type Response } from '../../engine/respond'
import { shuffle } from '../../engine/rng'
import { studyOrder } from '../../engine/scheduler'
import { change, lastTime, overall, pct, scopeOf, splitBatches, upsertRun, type BatchRun, type BatchScore } from '../../engine/batches'
import { Markdown } from '../../content/Markdown'
import { Demo } from '../../content/Demo'
import { Icon } from '../../ui/Icons'
import { Seg, Toggle } from '../../ui/controls'
import { QuestionView } from '../study/QuestionView'
import { isTyping, studyBack } from '../../app/ui'

type Phase = 'setup' | 'run' | 'done'

export function TestPage() {
  const { deckId = '' } = useParams()
  const [sp] = useSearchParams()
  const nav = useNavigate()
  const filter = (sp.get('f') as Filter) || 'all'
  const topic = sp.get('topic')
  const qs = sp.toString() ? '?' + sp.toString() : ''
  const back = studyBack(sp, deckId)
  const [deck, setDeck] = useState<DeckRow | null>(null)
  const [all, setAll] = useState<Item[]>([])
  const [pool, setPool] = useState<Item[]>([])
  const [phase, setPhase] = useState<Phase>('setup')
  const [count, setCount] = useState('20')
  const [timed, setTimed] = useState(false)
  const [custom, setCustom] = useState('15')
  const [secs, setSecs] = useState('60')
  const [exs, setExs] = useState<Exercise[]>([])
  const [answers, setAnswers] = useState<(Response | undefined)[]>([])
  const [i, setI] = useState(0)
  const [deadline, setDeadline] = useState(0)
  const [now, setNow] = useState(Date.now())
  const [confirmSubmit, setConfirmSubmit] = useState(false)
  // Only offer sizes smaller than the deck; if the default doesn't fit, take every card.
  const sizes = ['10', '20'].filter((n) => +n < pool.length)
  useEffect(() => { if (pool.length && (count === '10' || count === '20') && !sizes.includes(count)) setCount('all') }, [pool.length]) // eslint-disable-line react-hooks/exhaustive-deps
  const [reviewAll, setReviewAll] = useState(false)
  // Batch tests: the whole pool in a fixed order, a batch at a time, with a recap after each.
  const [batchMode, setBatchMode] = useState(false)
  const [run, setRun] = useState<BatchRun | null>(null)
  const [runs, setRuns] = useState<BatchRun[]>([])

  useEffect(() => {
    ;(async () => {
      const d = await repo.getDeck(deckId)
      if (!d) return
      const [items, rec] = await Promise.all([repo.getItems(deckId), repo.getDeckRecord(deckId)])
      setDeck(d); setAll(items); setPool(filterItems(items, filter, topic)); setRuns(rec.batchRuns ?? [])
    })()
  }, [deckId, filter, topic])

  const want = Math.max(1, Math.min(pool.length, count === 'all' ? pool.length : count === 'custom' ? parseInt(custom, 10) || 1 : parseInt(count, 10)))
  const scope = scopeOf(filter, topic, want, pool.length)
  const groups = useMemo(() => {
    if (!batchMode || !deck) return []
    const byKey = new Map(pool.map((it) => [it.key, it]))
    return splitBatches(studyOrder(pool, deck.topics.map((t) => t.id)).map((k) => byKey.get(k)!), want)
  }, [batchMode, deck, pool, want])
  const unfinished = runs.find((r) => r.scope === scope && r.batches.length < r.of)
  const pastRuns = runs.filter((r) => r.scope === scope)

  const begin = (chosen: Item[]) => {
    setExs(chosen.map((it) => buildExercise(it, all, 'recall')))
    setAnswers(Array(chosen.length).fill(undefined))
    setI(0)
    setConfirmSubmit(false)
    setDeadline(timed ? Date.now() + chosen.length * Math.max(5, parseInt(secs, 10) || 60) * 1000 : 0)
    setPhase('run')
    window.scrollTo({ top: 0 })
  }
  const startBatch = (r: BatchRun) => { setRun(r); begin(shuffle(groups[r.batches.length])) }
  const start = () => {
    if (batchMode) startBatch({ id: crypto.randomUUID(), at: Date.now(), scope, size: want, of: groups.length, batches: [] })
    else { setRun(null); begin(shuffle(pool).slice(0, want)) }
  }
  const toSetup = () => { setRun(null); setPhase('setup') }
  const startRef = useRef(start)
  startRef.current = start

  const submit = useCallback(() => {
    setConfirmSubmit(false)
    setPhase('done')
    const marks = exs.map((ex, k) => gradeResponse(ex, answers[k]).correct)
    exs.forEach((ex, k) => repo.logOnly({ deckId, key: ex.key, correct: marks[k], ms: 0, mode: 'test' }))
    if (run) {
      const next = { ...run, batches: [...run.batches, { right: marks.filter(Boolean).length, n: exs.length }] }
      setRun(next)
      setRuns((rs) => upsertRun(rs, next))
      repo.saveBatchRun(deckId, next)
    }
    window.scrollTo({ top: 0 })
  }, [exs, answers, deckId, run])

  useEffect(() => {
    if (phase !== 'run' || !deadline) return
    const t = setInterval(() => { setNow(Date.now()); if (Date.now() >= deadline) submit() }, 1000)
    return () => clearInterval(t)
  }, [phase, deadline, submit])

  const goNext = useCallback(() => setI((x) => Math.min(exs.length - 1, x + 1)), [exs.length])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { nav(back); return }
      if (phase === 'setup' && e.key === 'Enter' && pool.length) { e.preventDefault(); startRef.current(); return }
      if (phase !== 'run' || isTyping(e)) return
      if (e.key === 'ArrowRight' || e.key === 'Enter') { e.preventDefault(); if (i < exs.length - 1) goNext(); else setConfirmSubmit(true) }
      if (e.key === 'ArrowLeft') setI((x) => Math.max(0, x - 1))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, exs.length, i, nav, back, goNext, pool.length])

  const results = useMemo(() => (phase === 'done' ? exs.map((ex, k) => ({ ex, r: answers[k], g: gradeResponse(ex, answers[k]) })) : []), [phase, exs, answers])
  if (!deck) return <div className="study" />
  const answered = answers.filter(Boolean).length
  const left = deadline ? Math.max(0, Math.round((deadline - now) / 1000)) : 0
  const right = results.filter((x) => x.g.correct).length
  const shown = reviewAll ? results : results.filter((x) => !x.g.correct)

  return (
    <div className="study">
      <div className="lbar">
        <div className="lb-left">
          <button className="btn ghost sm" onClick={() => nav(back)}><Icon name="x" /><span className="kbd">Esc</span></button>
          <span className="deckname">{deck.title} · Test</span>
        </div>
        <div className="prog">
          {phase === 'run' && <><div className="track"><div className="fill" style={{ width: `${(answered / exs.length) * 100}%` }} /></div><span>{answered} / {exs.length} answered</span></>}
        </div>
        <div className="lb-right">
          {phase === 'run' && deadline > 0 && <span className="tag" style={{ fontSize: 13 }}>{Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}</span>}
        </div>
      </div>

      <div className="stage">
        {phase === 'setup' && (
          <div className="panel" style={{ marginTop: 20 }}>
            <h3>Set up a test <span>{pool.length} cards available</span></h3>
            <p className="empty-note">One question per screen. Nothing is graded until you submit, and the test doesn't change your Learn progress.</p>
            <div className="srow"><div className="l"><b>In batches</b><span>{batchMode ? `Every card, ${want} at a time, with a recap after each batch` : 'Off'}</span></div>
              <div className="srow-ctl"><Toggle on={batchMode} onChange={setBatchMode} label="In batches" /></div>
            </div>
            <div className="srow"><div className="l"><b>{batchMode ? 'Batch size' : 'Questions'}</b><span>{batchMode ? `${groups.length} batch${groups.length === 1 ? '' : 'es'}` : count === 'custom' ? `Up to ${pool.length}` : ''}</span></div>
              <div className="srow-ctl">
                <Seg value={count} onChange={setCount} options={[...sizes.map((n) => ({ value: n, label: n })), { value: 'all', label: `All ${pool.length}` }, { value: 'custom', label: 'Custom' }]} />
                {count === 'custom' && <input className="input num" inputMode="numeric" aria-label={batchMode ? "Batch size" : "Number of questions"} value={custom} onChange={(e) => setCustom(e.target.value.replace(/\D/g, ''))} />}
              </div>
            </div>
            <div className="srow"><div className="l"><b>Timer</b><span>{timed ? `${Math.max(5, parseInt(secs, 10) || 60)} seconds per question` : 'Off'}</span></div>
              <div className="srow-ctl">
                {timed && <label className="secs"><input className="input num" inputMode="numeric" aria-label="Seconds per question" value={secs} onChange={(e) => setSecs(e.target.value.replace(/\D/g, ''))} /><span>sec each</span></label>}
                <Toggle on={timed} onChange={setTimed} label="Timer" />
              </div>
            </div>
            <div className="actions">
              {batchMode && unfinished && (
                <button className="btn" onClick={() => startBatch(unfinished)}>Continue from batch {unfinished.batches.length + 1} of {unfinished.of}</button>
              )}
              <button className="btn primary" disabled={!pool.length} onClick={start}>{batchMode ? 'Start a new run' : 'Start the test'}<span className="kbd">Enter</span></button>
            </div>
          </div>
        )}
        {phase === 'setup' && batchMode && pastRuns.length > 0 && <PastRuns runs={pastRuns} />}

        {phase === 'run' && exs[i] && (
          <>
            <div className="qcard enter" key={i}>
              <div className="qmeta"><span className="tag">Question {i + 1} of {exs.length}</span></div>
              <QuestionView ex={exs[i]} mode="test" response={answers[i]} revealed={false}
                onRespond={(r, final) => {
                  setAnswers((a) => { const n = [...a]; n[i] = r; return n })
                  if (final) { if (i < exs.length - 1) goNext(); else setConfirmSubmit(true) }
                }} />
            </div>
            <div className="navgrid" style={{ marginTop: 30 }}>
              {exs.map((_, k) => <button key={k} className={`${answers[k] ? 'done' : ''} ${k === i ? 'cur' : ''}`} onClick={() => setI(k)}>{k + 1}</button>)}
            </div>
          </>
        )}

        {phase === 'done' && (
          <>
            <div style={{ textAlign: 'center', margin: '4vh 0 26px' }}>
              {run && <p className="muted" style={{ marginBottom: 6 }}>Batch {run.batches.length} of {run.of}</p>}
              <div className="score">{Math.round((right / results.length) * 100)}%</div>
              <p className="muted" style={{ marginTop: 10 }}>{right} of {results.length} correct</p>
              <div style={{ display: 'flex', gap: 10, justifyContent: 'center', marginTop: 18, flexWrap: 'wrap' }}>
                <button className="btn" onClick={() => nav(back)}><Icon name="chev" />Back to deck</button>
                {run && run.batches.length < run.of
                  ? <><button className="btn" onClick={toSetup}>Stop here</button><button className="btn primary" onClick={() => startBatch(run)}>Next batch</button></>
                  : <button className="btn primary" onClick={toSetup}>{run ? 'Finish' : 'New test'}</button>}
                {!run && <button className="btn" onClick={() => nav(`/deck/${deckId}/learn${qs}`)}>Go to Learn</button>}
              </div>
            </div>
            {run && <RunRecap run={run} runs={runs} />}
            <div className="review-head">
              <h2>{reviewAll ? 'Every question' : right === results.length ? 'No misses. Nice.' : `Your ${results.length - right} miss${results.length - right === 1 ? '' : 'es'}`}</h2>
              <Seg value={reviewAll ? 'all' : 'misses'} onChange={(v) => setReviewAll(v === 'all')} options={[{ value: 'misses', label: 'Misses' }, { value: 'all', label: 'All questions' }]} />
            </div>
            {shown.map(({ ex, r, g }) => (
              <div className={`review-card ${g.correct ? 'ok' : 'miss'}`} key={ex.key}>
                <div className="qmeta"><span className="tag">Question {exs.indexOf(ex) + 1}</span><span className={g.correct ? 'ok' : 'no'}>{g.correct ? 'Correct' : r ? 'Missed' : 'Not answered'}</span></div>
                <QuestionView ex={ex} mode="learn" response={r} revealed grade={g} onRespond={() => {}} keyboard={false} />
                <ReviewWhy item={ex.item} />
              </div>
            ))}
          </>
        )}
      </div>

      {phase === 'run' && (
        <div className="dock"><div className="in">
          <div className="left"><button className="btn ghost" disabled={i === 0} onClick={() => setI(i - 1)}>Back</button></div>
          <div className="center" />
          <div className="right">
            {i < exs.length - 1 && <button className="btn" onClick={goNext}>Next<span className="kbd">Enter</span></button>}
            {confirmSubmit
              ? <><span className="muted" style={{ alignSelf: 'center', fontSize: 13 }}>{exs.length - answered ? `${exs.length - answered} unanswered.` : 'Ready?'}</span><button className="btn primary" onClick={submit}>Submit</button></>
              : <button className="btn primary" onClick={() => (answered < exs.length ? setConfirmSubmit(true) : submit())}>Submit</button>}
          </div>
        </div></div>
      )}
    </div>
  )
}

const cellBg = (b: BatchScore) => `color-mix(in oklab, var(--good) ${pct(b)}%, var(--bad))`
const signed = (d: number) => (d > 0 ? `+${d}` : `${d}`)

/** The batches done so far in this run, each against the same batch last time. */
function RunRecap({ run, runs }: { run: BatchRun; runs: BatchRun[] }) {
  const total = overall(run)
  return (
    <div className="panel batch-recap">
      <h3>This run <span>{pct(total)}% over {run.batches.length} of {run.of} batches</span></h3>
      <table>
        <thead><tr><th>Batch</th><th>Score</th><th>Last time</th></tr></thead>
        <tbody>
          {run.batches.map((b, k) => {
            const prev = lastTime(runs, run, k)
            const d = prev ? pct(b) - pct(prev) : null
            return (
              <tr key={k} className={k === run.batches.length - 1 ? 'cur' : ''}>
                <td>{k + 1}</td>
                <td><span className="cell" style={{ background: cellBg(b) }}>{pct(b)}%</span> {b.right}/{b.n}</td>
                <td>{prev ? <>{pct(prev)}% <b className={d! > 0 ? 'up' : d! < 0 ? 'down' : ''}>{signed(d!)}</b></> : <span className="muted">First time</span>}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

/** Earlier runs over the same batches: one row per run, one cell per batch. */
function PastRuns({ runs }: { runs: BatchRun[] }) {
  const of = Math.max(...runs.map((r) => r.of))
  return (
    <div className="panel batch-past">
      <h3>Past runs <span>Same cards in each batch, so you can compare</span></h3>
      <div className="batch-grid">
        <table>
          <thead><tr><th>Run</th><th>Done</th><th>Score</th><th>Change</th>{Array.from({ length: of }, (_, k) => <th key={k}>{k + 1}</th>)}</tr></thead>
          <tbody>
            {runs.map((r) => {
              const d = change(runs, r)
              return (
                <tr key={r.id}>
                  <td>{relTime(r.at)}</td>
                  <td>{r.batches.length}/{r.of}</td>
                  <td>{pct(overall(r))}%</td>
                  <td>{d === null ? '' : <b className={d > 0 ? 'up' : d < 0 ? 'down' : ''}>{signed(d)}</b>}</td>
                  {Array.from({ length: of }, (_, k) => <td key={k}>{r.batches[k] && <span className="cell" style={{ background: cellBg(r.batches[k]) }} title={`${r.batches[k].right}/${r.batches[k].n}`}>{pct(r.batches[k])}</span>}</td>)}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function ReviewWhy({ item }: { item: Item }) {
  const text = item.kind === 'term' ? `**${item.term}**: ${item.definition}${item.explanation ? `\n\n${item.explanation}` : ''}` : item.explanation
  if (!text && !item.demo) return null
  return <div className="why"><div className="h">Why</div>{text && <Markdown>{text}</Markdown>}{item.demo?.placement === 'explanation' && <Demo demo={item.demo} />}</div>
}
