import { extract, generate, sample } from './documents'
import { sampleInputs } from './data/sample'
import { analyze } from './analysis'
import type { Contract, ContractTemplate, ReviewDecision } from './model'

const key = 'clausepilot.v1'
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))
function read<T>(name: string): T[] {
  return JSON.parse(localStorage.getItem(key + name) || '[]')
}
function write<T extends { id: string }>(name: string, record: T) {
  const list = read<T>(name).filter(item => item.id !== record.id)
  localStorage.setItem(key + name, JSON.stringify([record, ...list]))
  return record
}
async function fileStore(id: string, file?: File) {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open(key, 1)
    open.onupgradeneeded = () => open.result.createObjectStore('templates')
    open.onsuccess = () => resolve(open.result)
    open.onerror = () => reject(open.error)
  })
  return new Promise<File | undefined>((resolve, reject) => {
    const transaction = db.transaction('templates', file ? 'readwrite' : 'readonly')
    const store = transaction.objectStore('templates')
    const request = file ? store.put(file, id) : store.get(id)
    transaction.oncomplete = () => { db.close(); resolve(file ?? request.result) }
    transaction.onabort = () => { db.close(); reject(transaction.error) }
  })
}
function newDraft(template: ContractTemplate): Contract {
  const now = new Date().toISOString()
  return { id: crypto.randomUUID(), template, name: template.name, created: now, updated: now,
    inputs: {}, agent: 0, step: 0, findings: [] }
}
function seed() {
  if (localStorage.getItem(key + 'contracts')) return
  const examples = ['Northwind Vendor Solutions', 'Meridian Logistics', 'Atlas Systems', 'Cedar Software']
  const contracts = examples.map((name, index) => {
    const draft = newDraft(sample)
    draft.name = name + ' NDA'
    draft.created = draft.updated = new Date(Date.now() - (index + 1) * 86400000).toISOString()
    draft.inputs = { ...sampleInputs(), 'RECEIVING PARTY': name, 'today:EFFECTIVE DATE': 'yes' }
    if (index === 2) return { ...draft, step: 1 }
    if (index === 1) return analyze(draft)
    return { ...analyze({ ...draft, decision: { token: 'SPECIAL CLAUSE, IF ANY', action: 'Rejected', text: '' } }), step: 4 }
  })
  localStorage.setItem(key + 'contracts', JSON.stringify(contracts))
}
const mock = {
  async getTemplates() { return [sample, ...read<ContractTemplate>('templates')] },
  async uploadTemplate(file: File) {
    const template = await extract(file)
    await fileStore(template.id, file)
    return write('templates', template)
  },
  async analyzeTemplate(id: string) {
    await wait(400)
    const template = (await mock.getTemplates()).find(t => t.id === id)
    if (!template) throw new Error('Template unavailable.')
    return template
  },
  async confirmFieldMappings(template: ContractTemplate) {
    if (template.id !== 'sample') write('templates', template)
    return template
  },
  async getContracts() { seed(); return read<Contract>('contracts') },
  async getDraft(id: string) {
    const draft = (await mock.getContracts()).find(item => item.id === id)
    if (!draft) throw new Error('Draft unavailable.')
    return draft
  },
  async createDraft(template: ContractTemplate) { return mock.saveDraft(newDraft(template)) },
  async saveDraft(draft: Contract) {
    return write('contracts', { ...draft, updated: new Date().toISOString() })
  },
  async runAnalysis(draft: Contract) {
    return mock.saveDraft({ ...draft, step: 2, agent: 0, findings: [] })
  },
  async getWorkflowStatus(id: string) {
    await wait(850)
    const draft = await mock.getDraft(id)
    if (draft.step !== 2) return draft
    return mock.saveDraft(draft.agent < 2 ? { ...draft, agent: draft.agent + 1 } : analyze(draft))
  },
  async submitReviewDecisions(draft: Contract, decision: ReviewDecision) {
    return mock.saveDraft(analyze({ ...draft, decision }))
  },
  async revalidateDraft(draft: Contract) { await wait(120); return mock.saveDraft(analyze(draft)) },
  async downloadContract(draft: Contract) {
    return generate(draft, draft.template.id === 'sample' ? undefined : await fileStore(draft.template.id))
  },
}
export const demo = import.meta.env.VITE_USE_MOCKS === 'true'
async function request<T>(path: string, body?: unknown): Promise<T> {
  const form = body instanceof FormData
  const response = await fetch((import.meta.env.VITE_API_BASE_URL || '/v1') + path, {
    method: body ? 'POST' : 'GET', headers: form ? {} : { 'Content-Type': 'application/json' },
    body: form ? body : JSON.stringify(body),
  })
  if (!response.ok) {
    const problem = await response.json().catch(() => ({}))
    const message = typeof problem.detail === 'string' ? problem.detail : problem.detail?.[0]?.msg
    throw new Error(message || 'Could not reach the contract service. Please retry.')
  }
  return path.endsWith('/download') ? await response.blob() as T : response.json()
}
function changes(draft: Contract) {
  return {
    version: draft.version, step: draft.step, name: draft.name, inputs: draft.inputs,
    templateId: draft.template.id, fields: draft.template.fields,
  }
}
const remote: typeof mock = {
  getTemplates: () => request('/templates'),
  uploadTemplate(file) { const body = new FormData(); body.append('file', file); return request('/templates', body) },
  analyzeTemplate: id => request('/templates/' + id),
  confirmFieldMappings: t => request('/templates/' + t.id + '/mappings', t.fields),
  getContracts: () => request('/drafts'),
  getDraft: id => request('/drafts/' + id),
  createDraft: t => request('/drafts', { templateId: t.id }),
  saveDraft: d => request('/drafts/' + d.id, changes(d)),
  runAnalysis: d => request('/drafts/' + d.id + '/analysis', changes(d)),
  getWorkflowStatus: id => request('/drafts/' + id + '/status'),
  submitReviewDecisions: (d, decision) => request('/drafts/' + d.id + '/decisions', { decision, version: d.version }),
  revalidateDraft: d => request('/drafts/' + d.id + '/revalidate', changes(d)),
  downloadContract: d => request('/drafts/' + d.id + '/download'),
}
export const api = demo ? mock : remote
