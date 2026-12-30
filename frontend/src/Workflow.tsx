import { useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'

import { Check, CircleCheck, Clock3 } from 'lucide-react'
import { api, demo } from './api'
import { agents } from './analysis'
import { type Contract } from './model'
import { Mapping, Stepper, TemplatePicker } from './Templates'
import { Inputs } from './Inputs'
import { Review } from './Review'
import { Button, ErrorMessage, Loading } from './ui'

function Analysis({ draft, update }: { draft: Contract; update: (d: Contract) => void }) {
  const query = useQuery({
    queryKey: ['status', draft.id, draft.agent, draft.updated],
    queryFn: async () => {
      const result = await api.getWorkflowStatus(draft.id)
      update(result)
      return result
    },
    enabled: !draft.failure,
    refetchInterval: query => demo || draft.failure || query.state.error ? false : 900,
    gcTime: 0,
  })
  return <section className="panel pad">
    <h2>{demo ? 'Simulated AI analysis' : 'AI analysis'}</h2>
    <progress value={draft.agent} max={3} />
    {agents.map(({ name, task }, i) => <div className="agent row" key={name}>
      <span className="tile blue">{i < draft.agent ? <CircleCheck /> : <Clock3 />}</span>
      <div><strong>{name}</strong><p className="muted">{task}</p></div>
      {i === draft.agent && !draft.failure && !query.error ? <Loading text="Working…" /> : <span className="badge gray">{i < draft.agent ? 'Complete' : 'Waiting'}</span>}
    </div>)}
    {query.error && <ErrorMessage error={query.error} retry={query.refetch} />}
  </section>
}
export function Workflow({ initial }: { initial: Contract }) {
  const inputDraft = useRef<() => Contract>(null)
  const [draft, setDraft] = useState(initial)
  const [error, setError] = useState<unknown>()
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [replace, setReplace] = useState(false)
  const [history, setHistory] = useState(false)
  const client = useQueryClient()

  function update(result: Contract) {
    setHistory(false)
    setDraft(result)
    client.setQueryData(['draft', result.id], result)
    void client.invalidateQueries({ queryKey: ['contracts'] })
  }
  async function run(task: () => Promise<Contract>, notice = '') {
    setError(undefined)
    setMessage('')
    setBusy(true)
    try {
      update(await task())
      setMessage(notice)
    } catch (err) { setError(err) }
    finally { setBusy(false) }
  }
  const go = (step: number) => {
    if (step === 3 && draft.step === 4) return setHistory(true)
    const current = inputDraft.current?.() ?? draft
    return run(() => api.saveDraft({ ...current, step, agent: 0 }))
  }
  if (replace) return <TemplatePicker library={false} onSelect={async template => {
    update(await api.saveDraft({ ...draft, template, inputs: {}, findings: [], decision: undefined, name: template.name }))
    setReplace(false)
  }} />
  return <>
    <div className="heading"><div><h1>{draft.name}</h1>
      <p className="muted">{draft.step === 0 ? 'Confirm the fields detected in your Word template.' : draft.template.type}</p></div>
      {message && <span className="badge teal" role="status"><Check />{message}</span>}
    </div>
    {error && <ErrorMessage error={error} />}
    <div inert={busy}>
      <Stepper step={history ? 3 : draft.step} go={draft.step === 2 ? undefined : step => step === 2 ? run(() => api.runAnalysis(draft)) : go(step)} />
      {draft.step === 0 && <Mapping template={draft.template}
        change={template => setDraft({ ...draft, template, decision: undefined })}
        remove={() => setReplace(true)}
        next={() => run(async () => api.saveDraft({ ...draft, template: await api.confirmFieldMappings(draft.template), step: 1 }))} />}
      {draft.step === 1 && <Inputs ref={inputDraft} draft={draft} back={() => go(0)} submit={(next, analyze) => {
        if (analyze) void run(() => api.runAnalysis(next))
        else void run(() => api.saveDraft(next), 'Draft saved')
      }} />}
      {draft.step === 2 && <Analysis draft={draft} update={update} />}
      {draft.failure && <div className="error" role="alert">{draft.failure}
        <Button onClick={() => run(() => api.runAnalysis(draft))}>Retry analysis</Button>
        <Button variant="plain" onClick={() => go(1)}>Edit inputs</Button>
      </div>}
      {draft.step >= 3 && <Review key={draft.step} draft={draft} run={run} go={go} history={history} closeHistory={() => setHistory(false)} />}
    </div>
    {busy && <Loading text="Saving…" />}
  </>
}
