import { sampleName, sampleText } from './data/sample'
import { isSpecial, nda, tokenPattern, valueOf, type Contract, type ContractTemplate, type FieldMapping } from './model'

const fields: Record<string, FieldMapping['type']> = {
  'DISCLOSING PARTY': 'Text', 'RECEIVING PARTY': 'Text', 'EFFECTIVE DATE': 'Date',
  TERM: 'Duration', 'SURVIVAL PERIOD': 'Duration', 'GOVERNING LAW': 'Text',
  'PURPOSE OF DISCLOSURE': 'Long text', 'PAYMENT TERMS': 'Text', 'CONTRACT VALUE': 'Number',
}
function mapField(token: string): FieldMapping {
  const key = token.toUpperCase().trim()
  const label = token.trim().toLowerCase().replaceAll('_', ' ').replace(/^./, letter => letter.toUpperCase())
  return {
    token, label, required: !isSpecial(token),
    type: fields[key] ?? (isSpecial(token) ? 'Long text' : 'Text'),
    confirmed: Boolean(fields[key] || isSpecial(token)),
  }
}
function template(id: string, name: string, paragraphs: string[], size: number): ContractTemplate {
  const tokens = new Set(paragraphs.flatMap(line => Array.from(line.matchAll(tokenPattern), match => match[1])))
  const type = /non[- ]?disclosure|\bNDA\b/i.test(paragraphs.join(' ')) ? nda : 'Other agreement'
  return { id, name, paragraphs, size, type, fields: Array.from(tokens, mapField) }
}
export const sample = template('sample', sampleName, sampleText, 0)

async function openWord(bytes: ArrayBuffer) {
  const [{ default: PizZip }, { default: Docxtemplater }] = await Promise.all([import('pizzip'), import('docxtemplater')])
  return new Docxtemplater(new PizZip(bytes), {
    delimiters: { start: '[', end: ']' }, linebreaks: true, paragraphLoop: true,
    parser: token => ({ get: (values: Record<string, string>) => values[token] ?? '' }),
  })
}
export async function extract(file: File) {
  if (!/\.docx$/i.test(file.name)) throw new Error('Choose a Word template with a .docx extension.')
  if (!file.size) throw new Error('This file is empty. Choose another template.')
  const bytes = await file.arrayBuffer()
  let text: string
  try {
    const mammoth = await import('mammoth')
    text = (await mammoth.extractRawText({ arrayBuffer: bytes })).value
  } catch {
    throw new Error('This file could not be read. Check that it is a valid Word document.')
  }
  if (!text.trim()) throw new Error('This document has no readable text.')
  const result = template(crypto.randomUUID(), file.name.replace(/\.docx$/i, ''), text.split(/\n+/).filter(l => l.trim()), file.size)
  try {
    const word = await openWord(bytes)
    const supported = new Set(result.fields.map(field => field.token))
    if (Array.from(word.getFullText().matchAll(tokenPattern)).some(match => !supported.has(match[1]))) throw new Error()
  } catch {
    throw new Error('Check the template for unmatched brackets or unsupported Word fields.')
  }
  return result
}
async function sampleBytes() {
  const { Document, Packer, Paragraph, TextRun } = await import('docx')
  const children = sampleText.map((text, index) => new Paragraph({
    alignment: index ? 'left' : 'center',
    spacing: { after: 220, line: 320 },
    children: [new TextRun({ text, font: 'Cambria', size: index ? 23 : 28, bold: index === 0 })],
  }))
  return (await Packer.toBlob(new Document({ sections: [{ children }] }))).arrayBuffer()
}
export async function generate(draft: Contract, file?: File) {
  if (draft.step !== 4 || draft.findings.some(f => f.pending)) throw new Error('Resolve all required decisions first.')
  if (!file && draft.template.id !== 'sample') throw new Error('The original file is missing. Upload the template again.')
  const word = await openWord(file ? await file.arrayBuffer() : await sampleBytes())
  word.render(Object.fromEntries(draft.template.fields.map(({ token }) => [token, valueOf(draft, token)])))
  if (word.getFullText().match(tokenPattern)) throw new Error('Check the document for unresolved placeholders.')
  return word.getZip().generate({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' })
}
