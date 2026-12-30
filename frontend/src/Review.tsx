import { useState } from 'react'
import { ArrowRight, Check, Download, Pencil, Plus } from 'lucide-react'
import { Link } from 'react-router-dom'
import { api } from './api'
import { download } from './download'
import { Field } from './Inputs'
import { isSpecial, renderText, valueOf, type Contract, type ReviewFinding } from './model'
import { Button } from './ui'

type Run = (task: () => Promise<Contract>, message?: string) => void

function Finding({ draft, finding, run, history }: { draft: Contract; finding: ReviewFinding; run: Run; history: boolean }) {
  const { token, suggestion, pending } = finding
  const decision = draft.decisions?.[token] ?? draft.decision
  const [edit, setEdit] = useState(false)
  const [text, setText] = useState((suggestion && decision?.text) || suggestion || draft.inputs[token] || '')
  const field = draft.template.fields.find(f => f.token === token)
  const decide = (action: 'Accepted' | 'Rejected' | 'Edited', text: string) => {
    setEdit(false)
    run(() => api.submitReviewDecisions(draft, { token, action, text }))
  }
  return <div className="finding-body">
    <div className="row"><span className="badge blue">{finding.confidence}</span><small>{finding.severity} severity</small></div>
    <p>{finding.explanation}</p>
    <p><strong>Playbook rule</strong>{finding.rule}</p>
    <p><strong>Recommended action</strong>{finding.recommendation}</p>
    {suggestion && <>
      <p><strong>Original request</strong>{draft.inputs[token]}</p>
      <p><strong>Standard wording</strong>{draft.template.paragraphs.find(p => p.includes('[' + token + ']'))?.replace('[' + token + ']', '')}</p>
      <p><strong>Suggested wording</strong>{suggestion}</p>
      {!pending && <p><strong>Decision · {decision?.action}</strong>{decision?.text || 'Standard terms retained.'}</p>}
      {edit && <textarea aria-label="Edit proposed wording" rows={6} value={text} onChange={e => setText(e.target.value)} />}
      {!history && <div className="row wrap">
        {edit ? <Button disabled={!text.trim()} onClick={() => decide('Edited', text.trim())}>Approve edit</Button> :
          <Button onClick={() => decide('Accepted', suggestion)}>Accept suggestion</Button>}
        <Button variant="outline" onClick={() => setEdit(!edit)}>{edit ? 'Cancel' : 'Edit wording'}</Button>
        <Button variant="plain" onClick={() => decide('Rejected', '')}>Reject exception</Button>
      </div>}
    </>}
    {pending && !suggestion && field && <>
      <Field field={field} value={text} change={setText} />
      <Button disabled={!text.trim()} onClick={() => run(() => api.revalidateDraft({
        ...draft, inputs: { ...draft.inputs, [token]: text, ['today:' + token]: '' }, decision: undefined,
      }))}>Revalidate</Button>
    </>}
  </div>
}
export function Review({ draft, run, go, history, closeHistory }: { draft: Contract; run: Run; go: (step: number) => void; history: boolean; closeHistory: () => void }) {
  const final = draft.step === 4 && !history
  const [selected, setSelected] = useState(draft.findings.find(f => f.pending)?.token)
  const [severity, setSeverity] = useState('')
  const [filter, setFilter] = useState('')
  const pending = draft.findings.filter(f => f.pending)
  const matches = draft.findings.filter(f => (!severity || severity === f.severity) &&
    (!filter || f.pending === (filter === 'Pending')))
  const select = (token: string) => {
    setSelected(token)
    setSeverity('')
    setFilter('')
    requestAnimationFrame(() => document.getElementById('finding-' + token)?.scrollIntoView({ block: 'nearest' }))
  }
  return <>
    <div className={final ? 'final' : 'review-grid'}>
      <section className="panel">
        <div className="toolbar"><h2>{final ? 'Ready for review' : 'Contract preview'}</h2><span className="muted">{draft.template.name}</span></div>
        <article className="paper">
          {draft.template.paragraphs.map((line, index) => <p key={index}>{final ? renderText(draft, line) :
            line.split(/(\[[^[\]]+\])/g).map((part, i) => {
              if (!(i % 2)) return part
              const token = part.slice(1, -1)
              const issue = draft.findings.find(f => f.token === token)
              const value = valueOf(draft, token)
              if (issue) return <button key={i} id={'clause-' + token} className={'highlight ' + (issue.pending ? 'flag' : '')}
                onClick={() => select(token)}>{value || (issue.pending ? (isSpecial(token) ? 'Exception pending' : part) : 'Omitted')}</button>
              return value && <mark key={i}>{value}</mark>
            })}</p>)}
        </article>
      </section>
      {!final && <section className="panel review">
        <div className="pad">
          <h2>Review findings</h2>
          <details className="mt-3 mb-3"><summary className="cursor-pointer text-sm text-[#0036b0]">Agent summaries</summary>
            <div className="muted mt-2 space-y-2">
              {draft.summaries?.length ? draft.summaries.map(summary => <p key={summary}>{summary}</p>) : <><p>Business Analyst checked {draft.template.fields.length} fields and flagged {draft.findings.filter(f => f.confidence === "Needs clarification").length} for clarification.</p>
              <p>Contract Author populated {draft.template.fields.filter(f => valueOf(draft, f.token)).length} fields.</p>
              <p>Contract Reviewer identified {draft.findings.filter(f => f.suggestion).length} special requests for review.</p></>}
            </div>
          </details>
          <p className="muted">{draft.findings.length} total · {draft.findings.length - pending.length} resolved · {pending.length} pending</p>
          <progress value={draft.findings.length - pending.length} max={draft.findings.length || 1} />
          <div className="row">
            <select aria-label="Filter severity" value={severity} onChange={e => setSeverity(e.target.value)}>
              <option value="">All severities</option><option>High</option><option>Medium</option><option>Info</option>
            </select>
            <select aria-label="Filter findings" value={filter} onChange={e => setFilter(e.target.value)}>
              <option value="">All findings</option><option>Pending</option><option>Resolved</option>
            </select>
          </div>
        </div>
        {!matches.length && <p className="empty">{draft.findings.length ? 'No matching findings.' : 'All checks passed.'}</p>}
        {matches.map(f => <div className="finding" key={f.token} id={'finding-' + f.token}>
          <button className="finding-title" aria-expanded={selected === f.token} onClick={() => {
            setSelected(selected === f.token ? undefined : f.token)
            document.getElementById('clause-' + f.token)?.scrollIntoView({ block: 'nearest' })
          }}>
            <span><strong>{f.title}</strong><small>{f.category}</small></span>
            <span className={'badge ' + (f.pending ? 'amber' : 'teal')}>{f.pending ? 'Pending' : 'Resolved'}</span>
          </button>
          {selected === f.token && <Finding history={history} draft={draft} finding={f} run={run} />}
        </div>)}
      </section>}
    </div>
    <div className="actions">
      <Button variant="plain" onClick={() => go(1)}><Pencil />Edit contract</Button>
      {history ? <Button onClick={closeHistory}>Back to final draft</Button> : final ? <>
        <Button variant="plain" onClick={() => go(3)}>Review decisions</Button>
        <Button variant="outline" asChild><Link to="/new"><Plus />Create another</Link></Button>
        <Button onClick={async () => {
          try {
            await download(draft)
          } catch (error) { run(() => Promise.reject(error)) }
        }}><Download />Download Word (.docx)</Button>
      </> : <>
        {pending.length > 0 && <p className="muted">Resolve {pending.map(f => f.title).join(', ')} to continue.</p>}
        <Button disabled={!!pending.length} onClick={() => run(() => api.saveDraft({ ...draft, step: 4 }))}>
          <Check />Finalize draft <ArrowRight />
        </Button>
      </>}
    </div>
  </>
}
