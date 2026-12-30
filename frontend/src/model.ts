export type FieldType = 'Text' | 'Date' | 'Duration' | 'Number' | 'Long text'
export interface FieldMapping {
  token: string
  label: string
  type: FieldType
  required: boolean
  confirmed: boolean
}
export interface ContractTemplate {
  id: string
  name: string
  type: string
  paragraphs: string[]
  fields: FieldMapping[]
  size: number
}
export type BusinessInputs = Record<string, string>
export interface ReviewDecision {
  token: string
  action: 'Accepted' | 'Edited' | 'Rejected'
  text: string
}
export interface ReviewFinding {
  token: string
  category: string
  title: string
  rule: string
  explanation: string
  recommendation: string
  confidence: 'High confidence' | 'Needs clarification' | 'Human review required'
  severity: 'Info' | 'Medium' | 'High'
  pending: boolean
  suggestion?: string
}
export interface AgentStatus {
  name: string
  task: string
  summary: string
}
export interface WorkflowState {
  step: number
  agent: number
  findings: ReviewFinding[]
  decision?: ReviewDecision
  decisions?: Record<string, ReviewDecision>
  version?: number
  summaries?: string[]
  failure?: string
}
export interface Contract extends WorkflowState {
  id: string
  name: string
  created: string
  updated: string
  template: ContractTemplate
  inputs: BusinessInputs
}
export type GeneratedDocument = Blob
export const steps = ['Upload template', 'Business inputs', 'AI analysis', 'Review & resolve', 'Final draft']
export const status = (draft: Contract) => ['Draft', 'Draft', 'Analyzing', 'Pending review', 'Completed'][draft.step]
export const special = 'SPECIAL CLAUSE, IF ANY'
export const nda = 'Mutual Non-Disclosure Agreement'
export const today = () => new Date().toLocaleDateString('sv-SE')
export const displayDate = (date: string) => new Date(date + 'T12:00:00').toLocaleDateString('en-US', {
  year: 'numeric', month: 'long', day: 'numeric',
})
export const tokenPattern = /\[([^[\]\r\n]+)\]/g
export const isSpecial = (token: string) => /special clause|special request|additional clause/i.test(token.replaceAll('_', ' '))
export const isPayment = (token: string) => /payment terms/i.test(token.replaceAll('_', ' '))
export const applicable = (template: ContractTemplate, token: string) =>
  !(template.type.includes('Disclosure') && isPayment(token))
export function valueOf(draft: Contract, token: string) {
  const value = draft.inputs[token]?.trim() ?? ''
  if (!applicable(draft.template, token)) return ''
  if (isSpecial(token)) return draft.decisions?.[token]?.text ?? draft.decision?.text ?? ''
  if (draft.template.fields.find(field => field.token === token)?.type === 'Date' && /^\d{4}-\d\d-\d\d$/.test(value)) {
    return displayDate(value)
  }
  return value
}
export function renderText(draft: Contract, text: string) {
  return text.replace(tokenPattern, (_, token) => valueOf(draft, token)).trimEnd()
}
