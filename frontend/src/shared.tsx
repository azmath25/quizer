import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ArrowRight,
  BookOpen,
  Clock3,
  Download,
  FileQuestion,
  Inbox,
  LoaderCircle,
  Trophy,
} from 'lucide-react'
import { onLeave } from '@app/core/router.js'
import { api, apiSWR } from '@app/services/api.js'
import { duration, points } from '@app/components/ui.js'

export function show(root: HTMLElement, node: ReactNode) {
  const view = createRoot(root)
  onLeave(() => view.unmount())
  view.render(node)
}
export const encode = encodeURIComponent
export function Empty({ title, detail, children }: { title: string; detail?: string; children?: ReactNode }) {
  return (
    <div className="qx-empty">
      <Inbox />
      <h3>{title}</h3>
      {detail && <p>{detail}</p>}
      {children}
    </div>
  )
}
export const Waiting = () => (
  <div className="qx-wait" role="status">
    <LoaderCircle />
    Loading…
  </div>
)
export function Tabs({
  tabs,
  selected,
  select,
  label,
}: {
  tabs: Record<string, string>
  selected: string
  select?: (key: string) => void
  label: string
}) {
  const keys = Object.keys(tabs)
  return (
    <div
      className={select ? 'qx-tabs workspace-subnav' : 'tabs workspace-subnav'}
      role="tablist"
      aria-label={label}
    >
      {keys.map((key, i) => (
        <button
          type="button"
          role="tab"
          key={key}
          data-tab={key}
          data-view={key}
          tabIndex={key === selected ? 0 : -1}
          aria-selected={selected === key}
          onClick={select ? () => select(key) : undefined}
          onKeyDown={(e) => {
            const index = (
              { ArrowLeft: i - 1, ArrowRight: i + 1, Home: 0, End: keys.length - 1 } as Record<string, number>
            )[e.key]
            if (index === undefined) return
            e.preventDefault()
            const next = (index + keys.length) % keys.length
            const button = e.currentTarget.parentNode!.children[next] as HTMLButtonElement
            button.focus()
            if (select) select(keys[next])
            else button.click()
          }}
        >
          {tabs[key]}
        </button>
      ))}
    </div>
  )
}

// Remount by action + filters, never mix responses from different collections.
export function Collection<T>({
  action,
  params,
  children,
  empty,
}: {
  action: string
  params: object
  children: (rows: T[]) => ReactNode
  empty: ReactNode
}) {
  const [rows, setRows] = useState<T[]>(),
    [cursor, setCursor] = useState<string>()
  const [error, fail] = useState(''),
    [busy, setBusy] = useState(true)
  const active = useRef(0)
  async function load(after?: string) {
    const token = ++active.current
    setBusy(true)
    fail('')
    const paint = ({ items, nextCursor }: Batch<T>) => {
      if (token !== active.current) return
      setRows((prev) => (after ? [...(prev || []), ...items] : items))
      setCursor(nextCursor)
      setBusy(false)
    }
    try {
      if (after) paint(await api<Batch<T>>(action, { ...params, cursor: after }))
      else await apiSWR(action, params, paint)
    } catch (e) {
      if (token === active.current) {
        fail((e as Error).message)
        setBusy(false)
      }
    }
  }
  useEffect(() => {
    void load()
    return () => {
      active.current++
    }
  }, [])
  return (
    <>
      {rows?.length ? children(rows) : rows && !error ? empty : null}
      {busy ? (
        <Waiting />
      ) : error ? (
        <div role="alert" className="notice error">
          {error}{' '}
          <button className="button secondary" onClick={() => load(cursor)}>
            Retry
          </button>
        </div>
      ) : cursor ? (
        <button className="button secondary qx-more" onClick={() => load(cursor)}>
          Load more
        </button>
      ) : null}
    </>
  )
}

function Motif({ subject }: { subject: string }) {
  const type = /geom|həndəs|triangle|triang/i.test(subject)
    ? 1
    : /calc|graph|function|funksi/i.test(subject)
      ? 2
      : /number|combin|probab|integer/i.test(subject)
        ? 3
        : 0
  return (
    <span className={'qx-motif qx-m' + type} aria-hidden="true">
      {type === 0 ? (
        <i>x²</i>
      ) : (
        <svg viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round">
          {type === 1 ? (
            <>
              <path d="M7 37 28 8 41 37zM28 8v29" fill="currentColor" fillOpacity=".08" />
              <path d="M28 31h6v6M11 31q5 1 5 6" />
            </>
          ) : type === 2 ? (
            <>
              <path d="M23 5v38M5 25h38" opacity=".6" />
              <path d="M6 37C18 39 22 8 42 11M7 8Q23 64 41 8" />
            </>
          ) : (
            <>
              <circle cx="17" cy="24" r="13" />
              <circle cx="31" cy="24" r="13" />
              <path d="M24 13q13 11 0 22-13-11 0-22Z" fill="currentColor" opacity=".2" />
            </>
          )}
        </svg>
      )}
    </span>
  )
}
export function QuizTile({ q, manage = false }: { q: Quiz; manage?: boolean }) {
  const id = q.quizId || q.id,
    removed = q.lifecycle === 'trashed'
  const href = (manage ? 'quiz-manage' : 'quiz') + '.html?id=' + encode(id)
  const state = manage
    ? removed
      ? 'Trash'
      : q.publishedRevisionId
        ? 'Published'
        : 'Draft'
    : q.accessMode === 'approval'
      ? 'Approval required'
      : 'Open'
  return (
    <article className="qx-tile">
      <div className="qx-tile-top">
        <Motif subject={(q.subject || '') + ' ' + q.title} />
        <span>{q.subject || 'Mathematics'}</span>
        <span className="qx-state" data-open={['Published', 'Open'].includes(state)}>
          {state}
        </span>
      </div>
      <h3>
        <a href={href}>{q.title}</a>
      </h3>
      {q.description && <p>{q.description}</p>}
      <div className="qx-facts">
        {q.questionCount != null && (
          <span>
            <FileQuestion />
            {q.questionCount} {q.questionCount === 1 ? 'question' : 'questions'}
          </span>
        )}
        <span>
          <Clock3 />
          {duration(q.durationSeconds)}
        </span>
        {q.totalPoints != null && (
          <span>
            <Trophy />
            {points(q.totalPoints)} points
          </span>
        )}
      </div>
      <div className="qx-tile-foot">
        {manage && !removed ? (
          <button type="button" data-quiz-pdf={id} aria-label="Download PDF">
            <Download />
            PDF
          </button>
        ) : (
          <span>
            <BookOpen />
            {q.ownerDisplayName || 'Teacher'}
          </span>
        )}
        <a href={href}>
          {manage ? 'Manage' : 'View quiz'} <ArrowRight />
        </a>
      </div>
    </article>
  )
}
