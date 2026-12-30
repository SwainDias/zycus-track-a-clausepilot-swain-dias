import { api } from './api'
import type { Contract } from './model'
export async function download(draft: Contract) {
  const blob = await api.downloadContract(draft)
  const href = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = href
  link.download = draft.name + '.docx'
  link.click()
  setTimeout(() => URL.revokeObjectURL(href), 30000)
}

