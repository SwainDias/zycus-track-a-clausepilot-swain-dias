import { useImperativeHandle, type Ref } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { ArrowRight, RotateCcw, Save, Sparkles } from 'lucide-react'
import { applicable, isSpecial, nda, today, type Contract, type FieldMapping } from './model'
import { sampleInputs } from './data/sample'
import { Button } from './ui'

const schema = z.object({ name: z.string().trim().min(1, 'Enter a contract name.'), values: z.record(z.string(), z.string()) })
function group(field: FieldMapping) {
  if (isSpecial(field.token)) return 'Special requirements'
  if (/payment|value|price/i.test(field.token)) return 'Commercial terms'
  if (/party|vendor|client|counterparty/i.test(field.token)) return 'Party information'
  return 'Contract details'
}
export function Field({ field, value, change, auto, setAuto }: {
  field: FieldMapping; value: string; change: (value: string) => void; auto?: boolean; setAuto?: (checked: boolean) => void
}) {
  const { token, label, type } = field
  const [amount, unit] = value.split(' ')
  const props = { id: token, value, onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => change(e.target.value) }
  return <div className={'field ' + (type === 'Long text' ? 'wide' : '')}>
    <label htmlFor={token}>{label}{field.required && <span className="required"> *</span>}</label>
    {type === 'Long text' ? <textarea {...props} rows={3} placeholder={isSpecial(token) ? 'Describe any exception or additional clause' : 'Enter details'} /> :
      type === 'Duration' ? <div className="row">
        <input id={token} type="number" min="1" step="1" placeholder="Duration" value={amount}
          onChange={e => change(e.target.value ? e.target.value + ' ' + (unit || 'years') : '')} />
        <select aria-label={label + ' unit'} value={unit || 'years'} onChange={e => change((amount || '1') + ' ' + e.target.value)}>
          {['days', 'months', 'years'].map(u => <option key={u}>{u}</option>)}
        </select>
      </div> : <input {...props} type={type === 'Date' ? 'date' : type === 'Number' ? 'number' : 'text'} placeholder={'Enter ' + label.toLowerCase()} />}
    {type === 'Date' && setAuto && <label className="row"><input type="checkbox" checked={auto} onChange={e => setAuto(e.target.checked)} />Use today’s date</label>}
    {token === 'SURVIVAL PERIOD' && <small>After termination</small>}
    {field.required && !value && <small>Required for finalization</small>}
  </div>
}
export function Inputs({ draft, submit, back, ref }: {
  ref: Ref<() => Contract>
  draft: Contract; submit: (draft: Contract, analyze: boolean) => void; back: () => void
}) {
  const { register, handleSubmit, control, reset, setValue, formState } = useForm({
    resolver: zodResolver(schema), defaultValues: { name: draft.name, values: draft.inputs },
  })
  const values = useWatch({ control, name: 'values' })
  const name = useWatch({ control, name: 'name' })
  useImperativeHandle(ref, () => () => ({ ...draft, inputs: values, name: name.trim() || draft.name }))
  const sample = sampleInputs()
  const canLoadSample = draft.template.type === nda && draft.template.fields.every(f => Object.hasOwn(sample, f.token)) && Object.keys(sample).length === draft.template.fields.length
  const fields = draft.template.fields.filter(f => applicable(draft.template, f.token))
  const save = (analyze: boolean) => handleSubmit(data => {
    const changed = Object.keys({ ...draft.inputs, ...data.values }).some(k => draft.inputs[k] !== data.values[k])
    submit({ ...draft, name: data.name, inputs: data.values, decision: changed ? undefined : draft.decision }, analyze)
  })
  return <form onSubmit={save(true)} noValidate>
    <div className="panel">
      <div className="toolbar"><h2>Business inputs</h2>
        {canLoadSample && <Button type="button" variant="outline" onClick={() => reset({
          name: 'Northwind Vendor Solutions NDA', values: { ...sampleInputs(), 'today:EFFECTIVE DATE': 'yes' },
        })}><Sparkles />Load sample data</Button>}
      </div>
      <div className="pad grid-fields">
        <div className="field"><label htmlFor="contract-name">Contract name *</label>
          <input id="contract-name" {...register('name')} />
          {formState.errors.name && <small role="alert">{formState.errors.name.message}</small>}
        </div>
        <div className="field"><label htmlFor="contract-type">Contract type</label><input id="contract-type" readOnly value={draft.template.type} /></div>
      </div>
      {['Party information', 'Contract details', 'Commercial terms', 'Special requirements'].map(section => {
        const items = fields.filter(f => group(f) === section)
        const payment = section === 'Commercial terms' && draft.template.type === nda
        if (!items.length && !payment) return null
        return <section className="pad form-section" key={section}><h3>{section}</h3>
          <div className="grid-fields">
            {items.map(f => <Field key={f.token} field={f} value={values[f.token] || ''} auto={!!values['today:' + f.token]}
              change={value => setValue('values', { ...values, [f.token]: value, ['today:' + f.token]: '' })}
              setAuto={checked => setValue('values', { ...values, [f.token]: checked ? today() : '', ['today:' + f.token]: checked ? 'yes' : '' })} />)}
            {payment && <p className="muted">Payment terms · Not applicable to an NDA</p>}
          </div>
        </section>
      })}
    </div>
    <div className="actions">
      <Button type="button" variant="plain" onClick={back}>Back</Button>
      <Button type="button" variant="plain" onClick={() => reset({ name: draft.template.name, values: {} })}><RotateCcw />Clear form</Button>
      <Button type="button" variant="outline" onClick={save(false)}><Save />Save draft</Button>
      <Button type="submit">Run AI analysis <ArrowRight /></Button>
    </div>
  </form>
}
