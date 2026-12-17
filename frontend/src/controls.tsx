import type { ReactNode, ComponentProps } from 'react'
import { LoaderCircle } from 'lucide-react'

export function Heading({
  title,
  detail,
  children,
}: {
  title: string
  detail?: string
  children?: ReactNode
}) {
  return (
    <header className="page-heading qx-heading">
      <div>
        <h1>{title}</h1>
        {detail && <p>{detail}</p>}
      </div>
      {children && <div className="actions qx-buttons">{children}</div>}
    </header>
  )
}
export function Field({ label, ...props }: ComponentProps<'input'> & { label: string }) {
  return (
    <label className="field">
      <span>{label}</span>
      <input {...props} />
    </label>
  )
}
export function TextArea({ label, ...props }: ComponentProps<'textarea'> & { label: string }) {
  return (
    <label className="field">
      <span>{label}</span>
      <textarea {...props} />
    </label>
  )
}
export function Select({
  label,
  options,
  ...props
}: ComponentProps<'select'> & { label: string; options: Record<string, string> }) {
  return (
    <label className="field">
      <span>{label}</span>
      <select {...props}>
        {Object.entries(options).map(([value, text]) => (
          <option value={value} key={value}>
            {text}
          </option>
        ))}
      </select>
    </label>
  )
}
export function Status({ children, tone = '' }: { children: ReactNode; tone?: string }) {
  return <span className={'badge ' + tone}>{children}</span>
}
export function Loading({ text = 'Loading…' }: { text?: string }) {
  return (
    <div className="qx-wait" role="status">
      <LoaderCircle />
      {text}
    </div>
  )
}
export function Stat({ value, label }: { value: ReactNode; label: string }) {
  return (
    <div className="stat">
      <strong>{value}</strong>
      <span>{label}</span>
    </div>
  )
}
