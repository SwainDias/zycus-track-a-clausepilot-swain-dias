import { Slot } from '@radix-ui/react-slot'
import { cva } from 'class-variance-authority'
import { twMerge } from 'tailwind-merge'
import type { ComponentProps } from 'react'
import { LoaderCircle } from 'lucide-react'

const button = cva('button', { variants: { variant: { primary: 'primary', outline: 'outline-button', plain: 'plain' } } })
export function Button({ asChild, variant = 'primary', className, ...props }: ComponentProps<'button'> & {
  asChild?: boolean
  variant?: 'primary' | 'outline' | 'plain'
}) {
  const Component = asChild ? Slot : 'button'
  return <Component className={twMerge(button({ variant }), className)} {...props} />
}
export function Loading({ text = 'Loading…' }: { text?: string }) {
  return <div className="row muted" role="status"><LoaderCircle className="animate-spin" />{text}</div>
}
export function ErrorMessage({ error, retry }: { error: unknown; retry?: () => void }) {
  return <div className="error" role="alert">{error instanceof Error ? error.message : 'Something went wrong.'}
    {retry && <Button variant="plain" onClick={retry}>Retry</Button>}
  </div>
}
