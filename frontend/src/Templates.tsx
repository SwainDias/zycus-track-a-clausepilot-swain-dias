import { useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowRight, FileText, UploadCloud, X } from 'lucide-react'
import { api } from './api'
import { nda, steps, type ContractTemplate, type FieldMapping } from './model'
import { Button, ErrorMessage, Loading } from './ui'

export function Stepper({ step, go }: { step: number; go?: (step: number) => void }) {
  return <ol className="stepper">{steps.map((title, i) => <li key={title}>
    <button className={i <= step ? 'active' : ''} aria-current={i === step ? 'step' : undefined}
      disabled={i >= step || !go} onClick={() => go?.(i)}>
      <span>{i + 1}</span>{title}
    </button>
  </li>)}</ol>
}
export function TemplatePicker({ library, onSelect }: { library: boolean; onSelect: (template: ContractTemplate) => Promise<void> }) {
  const query = useQuery({ queryKey: ['templates'], queryFn: api.getTemplates })
  const client = useQueryClient()
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState('')
  const [drag, setDrag] = useState(false)
  const [error, setError] = useState<unknown>()
  const [preview, setPreview] = useState<ContractTemplate>()
  async function choose(file?: File, selected?: ContractTemplate) {
    if (busy || (!file && !selected)) return
    setError(undefined)
    setBusy(file ? 'Reading ' + file.name : 'Opening template')
    try {
      const template = file ? await api.uploadTemplate(file) : selected!
      await client.invalidateQueries({ queryKey: ['templates'] })
      setBusy('Analyzing placeholders…')
      const result = await api.analyzeTemplate(template.id)
      if (library) setPreview(result)
      else await onSelect(result)
    } catch (err) { setError(err) }
    finally { setBusy('') }
  }
  return <>
    <div className="heading"><div><h1>{library ? 'Templates' : 'Create contract'}</h1>
      <p className="muted">Start with a Word template containing fields in square brackets, such as [TERM].</p></div></div>
    {!library && <Stepper step={0} />}
    <section className={'drop panel ' + (drag ? 'drag' : '')} onDragOver={e => { e.preventDefault(); setDrag(true) }}
      onDragLeave={() => setDrag(false)} onDrop={e => { e.preventDefault(); setDrag(false); void choose(e.dataTransfer.files[0]) }}>
      <UploadCloud size={40} />
      <h2>Upload contract template</h2>
      <p className="muted">Drag and drop a .docx file here or browse your computer.</p>
      <input hidden type="file" ref={input} accept=".docx" onChange={e => { void choose(e.target.files?.[0]); e.target.value = '' }} />
      <Button disabled={!!busy} onClick={() => input.current?.click()}>Browse files</Button>
      {busy && <Loading text={busy} />}
    </section>
    {error && <ErrorMessage error={error} />}
    {query.error && <ErrorMessage error={query.error} retry={query.refetch} />}
    {query.isPending && <Loading />}
    <section className="panel">
      <div className="toolbar"><h2>{library ? 'Template library' : 'Or use a saved template'}</h2></div>
      {query.data?.map(template => <div className="template-row" key={template.id}>
        <div className="row"><span className="tile blue"><FileText /></span><div><strong>{template.name}</strong>
          <p className="muted">{template.fields.length} fields · {template.id === 'sample' ? 'Sample template' : 'Uploaded Word file'}</p></div></div>
        <div className="row">
          <Button variant="plain" disabled={!!busy} onClick={() => setPreview(template)}>Preview</Button>
          <Button variant="outline" disabled={!!busy} onClick={() => choose(undefined, template)}>
            {template.id === 'sample' ? 'Use sample NDA' : 'Use template'}<ArrowRight />
          </Button>
        </div>
      </div>)}
    </section>
    {preview && <dialog ref={el => { if (el && !el.open) el.showModal() }} onClose={() => setPreview(undefined)}>
      <div className="toolbar"><h2>{preview.name}</h2><button className="icon" aria-label="Close preview" onClick={() => setPreview(undefined)}><X /></button></div>
      <TemplateText template={preview} />
      <div className="actions"><Button onClick={() => onSelect(preview).catch(setError)}>Use template</Button></div>
    </dialog>}
  </>
}
function TemplateText({ template }: { template: ContractTemplate }) {
  return <article className="paper">{template.paragraphs.map((line, index) =>
    <p key={index}>{line.split(/(\[[^[\]]+\])/g).map((part, i) => i % 2 ? <mark key={i}>{part}</mark> : part)}</p>)}</article>
}
export function Mapping({ template, change, next, remove }: {
  template: ContractTemplate; change: (template: ContractTemplate) => void; next: () => void; remove: () => void
}) {
  const edit = (token: string, patch: Partial<FieldMapping>) => change({
    ...template, fields: template.fields.map(f => f.token === token ? { ...f, ...patch } : f),
  })
  const standard = (token: string) => template.type === nda && [
    'DISCLOSING PARTY', 'RECEIVING PARTY', 'EFFECTIVE DATE', 'TERM',
    'SURVIVAL PERIOD', 'GOVERNING LAW', 'PURPOSE OF DISCLOSURE', 'CONTRACT VALUE', 'COUNTERPARTY', 'INDEMNIFICATION CAP',
  ].includes(token.toUpperCase().replaceAll('_', ' '))
  const valid = template.fields.length > 0 && template.fields.every(f => f.confirmed && f.label.trim())
  return <>
    <div className="panel toolbar">
      <div className="row"><span className="tile blue"><FileText /></span><div><strong>{template.name}</strong>
        <p className="muted">{template.type} · {template.fields.length} fields {template.size ? '· ' + Math.ceil(template.size / 1024) + ' KB' : ''}</p></div></div>
      <Button variant="plain" onClick={remove}>Replace template</Button>
    </div>
    <div className="mapping-grid">
      <div className="panel"><div className="toolbar"><h2>Template preview</h2></div><TemplateText template={template} /></div>
      <section className="panel">
        <div className="toolbar"><h2>Field mapping</h2></div>
        <div className="pad">
          {!template.fields.length && <p>Use a template with bracketed placeholders, such as [TERM].</p>}
          {template.fields.map(f => <div className="mapping" key={f.token}>
            <div className="row justify-between"><strong>[{f.token}]</strong>
              <span className={'badge ' + (f.confirmed ? 'teal' : 'amber')}>{f.confirmed ? 'Confirmed' : 'Check mapping'}</span></div>
            <input aria-label={'Field name for ' + f.token} value={f.label} onChange={e => edit(f.token, { label: e.target.value, confirmed: false })} />
            <div className="row">
              <select disabled={standard(f.token)} aria-label={'Type for ' + f.token} value={f.type} onChange={e => edit(f.token, { type: e.target.value as FieldMapping['type'], confirmed: false })}>
                {['Text', 'Date', 'Duration', 'Long text', 'Number'].map(t => <option key={t}>{t}</option>)}
              </select>
              <label className="row"><input type="checkbox" disabled={standard(f.token)} checked={f.required} onChange={e => edit(f.token, { required: e.target.checked })} />Required</label>
              {!f.confirmed && <Button variant="plain" onClick={() => edit(f.token, { confirmed: true })}>Confirm</Button>}
            </div>
          </div>)}
        </div>
      </section>
    </div>
    <div className="actions">{!valid && <p className="muted">Confirm all field names and types to continue.</p>}
      <Button disabled={!valid} onClick={next}>Business inputs <ArrowRight /></Button>
    </div>
  </>
}
