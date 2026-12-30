import { applicable, displayDate, isSpecial, nda, type Contract, type ReviewFinding } from './model'

export const agents = [
  { name: 'Business Analyst', task: 'Checking required fields, dates and applicability' },
  { name: 'Contract Author', task: 'Filling template fields and preparing clause proposals' },
  { name: 'Contract Reviewer', task: 'Comparing the draft with the contract playbook' },
]
export function analyze(draft: Contract) {
  const findings: ReviewFinding[] = []
  const { inputs, template, decision } = draft
  for (const { token, label, required, type } of template.fields) {
    if (!applicable(template, token)) continue
    const value = inputs[token]?.trim() ?? ''
    const missing = !value && required
    const ambiguous = /^(tbd|unknown|unsure|n\/a|\?+|to be confirmed)$/i.test(value)
      || (type === 'Duration' && !!value && !/^[1-9]\d* (days?|months?|years?)$/i.test(value))
      || (type === 'Date' && !!value && !Number.isFinite(Date.parse(value)))
      || (type === 'Number' && !!value && (!Number.isFinite(Number(value)) || Number(value) < 0))
    if (missing || ambiguous) {
      findings.push({
        token, title: label, category: missing ? 'Missing information' : 'Ambiguous information',
        explanation: missing ? 'This required field is blank.' : 'The value needs clarification.',
        rule: 'Required terms must be explicit and valid for their field type.',
        recommendation: 'Provide a specific value and revalidate.', confidence: 'Needs clarification', severity: 'Medium', pending: true,
      })
    } else if (type === 'Date' && value && inputs['today:' + token]) {
      findings.push({
        token, title: label, category: 'Automatically resolved', explanation: 'Today’s date is ' + displayDate(value) + '.',
        rule: 'Resolve relative dates when analysis starts.', recommendation: 'Use this date in the draft.',
        confidence: 'High confidence', severity: 'Info', pending: false,
      })
    }
  }
  if (template.type === nda) findings.push({
    token: 'PAYMENT TERMS', title: 'Payment terms', category: 'Not applicable',
    explanation: 'This NDA covers confidentiality obligations.', rule: 'The NDA playbook excludes commercial payment terms.',
    recommendation: 'Omit payment terms from the draft.', confidence: 'High confidence', severity: 'Info', pending: false,
  })
  const party = inputs['DISCLOSING PARTY']?.trim().toLowerCase()
  if (party && party === inputs['RECEIVING PARTY']?.trim().toLowerCase()) {
    findings.push({
      token: 'RECEIVING PARTY', title: 'Identical parties', category: 'Conflicting terms',
      explanation: 'Both parties have the same name.', rule: 'The agreement must identify two distinct parties.',
      recommendation: 'Check the receiving party name.', confidence: 'Needs clarification', severity: 'High', pending: true,
    })
  }
  for (const { token } of template.fields) {
    const request = inputs[token]?.trim()
    if (!isSpecial(token) || !request || findings.some(f => f.token === token)) continue
    const affiliate = template.type === nda && /affiliate/i.test(request)
    const suggestion = affiliate
      ? 'The Receiving Party may disclose Confidential Information to its affiliates without prior written consent only if they need it for the Purpose and are bound by confidentiality obligations no less protective than this Agreement.'
      : request
    findings.push({
      token, title: affiliate ? 'Affiliate disclosure' : 'Special clause', category: 'Non-standard clause',
      explanation: affiliate ? 'The request expands the permitted recipients in Section 5 and changes the consent requirement in Section 4.' : 'This request requires a reviewer to confirm the exact wording.',
      rule: affiliate ? 'Sections 4 and 5 require prior consent for third parties outside the listed recipients.' : 'A reviewer must approve custom terms before inclusion.',
      recommendation: 'Approve the wording, edit it or retain the standard terms.',
      confidence: 'Human review required', severity: 'High', pending: !decision, suggestion,
    })
  }
  return { ...draft, findings, step: 3, agent: 3 }
}
