import { Fragment, memo, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { flushSync } from 'react-dom'
import { activate } from '@controller/ai-studio'
import { onLeave } from '@app/core/router.js'
import {
  ChartColumn, Archive, ArrowDown, ArrowUp, BookOpenText, Braces, Check, ChevronDown, ChevronRight,
  ClipboardCheck, Copy, Download, Ellipsis, FileText, History as HistoryIcon,
  Image as ImageIcon, Lightbulb, Link2, ListChecks, MessageSquare, PanelLeft, Paperclip, Pencil,
  PenTool, Plus, RefreshCw, Scissors, Search, Send, Settings2, Shapes, ShieldCheck,
  Sigma, Sparkles, Pin, PinOff, X,
} from 'lucide-react'
import { bindStudioPanels } from './studio-panels'
import markup from '../../ai.html?raw'

// A single Lucide sprite serves the HTML template, controller and React views.
const glyphs = {
  archive: Archive, chat: MessageSquare, check: Check, chevron: ChevronRight, clock: HistoryIcon,
  copy: Copy, designer: PenTool, diagram: Shapes, doc: FileText, down: ArrowDown, download: Download,
  edit: Pencil, expand: ChevronDown, hint: Lightbulb, image: ImageIcon, latex: Braces, link: Link2,
  math: Sigma, more: Ellipsis, panel: PanelLeft, paperclip: Paperclip, pin: Pin, plus: Plus,
  quiz: ListChecks, retry: RefreshCw, review: ClipboardCheck, search: Search, send: Send,
  settings: Settings2, shield: ShieldCheck, snip: Scissors, source: BookOpenText, spark: Sparkles,
  usage: ChartColumn, unpin: PinOff, up: ArrowUp, x: X,
}
function StudioIcons() {
  return Object.entries(glyphs).map(([name, Glyph]) => (
    <symbol key={name} id={'ic-' + name} viewBox="0 0 24 24">
      <Glyph size={24} strokeWidth="inherit" />
    </symbol>
  ))
}

// Keep the static workspace mounted across route changes and list refreshes.
const roots = new WeakMap<HTMLElement, Root>()
function update(target: HTMLElement, content: ReactNode) {
  let root = roots.get(target)
  if (!root) {
    root = createRoot(target)
    roots.set(target, root)
  }
  flushSync(() => root.render(content))
}
function Icon({ name, small = false }: { name: string; small?: boolean }) {
  return (
    <svg className={small ? 'ico sm' : 'ico'} aria-hidden="true">
      <use href={'#ic-' + name} />
    </svg>
  )
}
type Row = {
  id: string
  title: string
  when: string
  active: boolean
  open: () => void
  menu?: () => HTMLElement
}
type Thread = Row & { group: string; pinned: boolean; pin: () => void }
type DocumentRow = Row & { batch: boolean; phase: string; state: string; label: string }
// The shared row menu owns its portal and focus trap.
function menuRef(menu?: () => HTMLElement) {
  return (row: HTMLDivElement | null) => {
    if (!row || !menu) return
    const trigger = menu()
    row.append(trigger)
    return () => trigger.remove()
  }
}
function History({ rows }: { rows: Thread[] }) {
  if (!rows.length) return <div className="empty-box">No saved conversations match this view.</div>
  return rows.map((r) => (
    <Fragment key={r.id}>
      {r.group && <h3 className="ai-group">{r.group}</h3>}
      <div ref={menuRef(r.menu)} className={'history-row' + (r.active ? ' active' : '')}>
        <button type="button" className="history-open" aria-current={r.active} onClick={r.open}>
          <span className="history-icon">
            <Icon name="chat" />
          </span>
          <span className="history-text">
            <strong>{r.title}</strong>
            {r.when && <small>{r.when}</small>}
          </span>
        </button>
        {!r.menu && (
          <button
            type="button"
            className={'pin-btn' + (r.pinned ? ' pinned' : '')}
            title={r.pinned ? 'Unpin on this device' : 'Pin on this device'}
            aria-label={(r.pinned ? 'Unpin ' : 'Pin ') + r.title}
            onClick={r.pin}
          >
            <Icon name={r.pinned ? 'unpin' : 'pin'} small />
          </button>
        )}
      </div>
    </Fragment>
  ))
}
type Library = {
  rows: DocumentRow[]
  empty: string
  retry?: () => void
  create?: () => void
  more?: () => Promise<void>
}
function Documents({ rows, empty, retry, create, more }: Library) {
  const [busy, setBusy] = useState(false)
  return (
    <>
      {rows.map((r) => (
        <div key={r.id} className="document-list-row" ref={menuRef(r.menu)}>
          <button
            type="button"
            className="job-select document-card"
            data-state={r.state}
            data-phase={r.phase}
            aria-current={r.active}
            onClick={r.open}
          >
            <Icon name={r.batch ? 'doc' : 'image'} />
            <span className="document-name">
              <strong>{r.title}</strong>
              <small>{r.when}</small>
            </span>
            <span className="document-state">{r.label}</span>
            <Icon name="chevron" small />
          </button>
        </div>
      ))}
      {!rows.length && (
        <div className="ai-library-empty">
          <p className="ai-muted">{empty}</p>
          {retry ? (
            <button type="button" className="ai-secondary" onClick={retry}>
              Refresh
            </button>
          ) : create ? (
            <button type="button" className="ai-primary" onClick={create}>
              Create quiz
            </button>
          ) : null}
        </div>
      )}
      {more && (
        <button
          className="mini-btn"
          type="button"
          disabled={busy}
          onClick={async () => {
            setBusy(true)
            try {
              await more()
            } finally {
              setBusy(false)
            }
          }}
        >
          Load older documents
        </button>
      )}
    </>
  )
}
type ChatRow = {
  role: string
  content?: string
  createdAt?: string
  at?: string
  revisionOf?: string
  previewGone?: boolean
  expiresAt?: string
  progress?: unknown
}
type MessageProps = {
  row: ChatRow
  time: string
  decorate: (body: HTMLDivElement, actions: HTMLDivElement) => void
  copyError: () => void
}
// A stable message key keeps rendered math and private figure URLs in place
// when a pending user turn is appended.
const Message = memo(function Message({ row, time, decorate, copyError }: MessageProps) {
  const body = useRef<HTMLDivElement>(null),
    actions = useRef<HTMLDivElement>(null)
  const [copied, setCopied] = useState(false)
  const assistant = row.role === 'assistant'
  useLayoutEffect(() => {
    decorate(body.current!, actions.current!)
  }, [decorate])
  return (
    <article className={'message ' + (assistant ? 'assistant' : 'user')}>
      <span className="msg-icon">
        <Icon name={assistant ? 'spark' : 'chat'} />
      </span>
      <div className="msg-content">
        <div className="msg-meta">
          <strong>{assistant ? 'Mimo assistant' : 'You'}</strong>
          {time && <time>{time}</time>}
          {row.previewGone && <small>Preview expired or deleted</small>}
          {assistant && !!row.progress && row.expiresAt && (
            <small>Preview expires {new Date(row.expiresAt).toLocaleDateString()}</small>
          )}
          {row.revisionOf && <small>Alternative</small>}
        </div>
        <div ref={body} className="msg-body" />
        <div ref={actions} className="msg-actions">
          <button
            className="ai-copy-msg"
            type="button"
            title={copied ? 'Copied' : 'Copy message'}
            aria-label={
              copied ? 'Copied message' : assistant ? 'Copy assistant message' : 'Copy your message'
            }
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(row.content || '')
                setCopied(true)
              } catch {
                copyError()
              }
            }}
          >
            <Icon name="copy" small />
          </button>
        </div>
      </div>
    </article>
  )
})
type Progress = { label: string; stop?: () => Promise<void> }
function Pending({ label, stop }: Progress) {
  const [waiting, set] = useState(false)
  return (
    <article
      className="message assistant ai-reply-pending"
      id="ai-pending-reply"
      role="status"
      aria-label="Assistant is generating a reply"
    >
      <span className="msg-icon">
        <Icon name="spark" />
      </span>
      <div className="msg-content">
        <div className="ai-reply-progress">
          <span className="ai-reply-dots" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          <span className="ai-reply-progress-label">{label || 'Thinking…'}</span>
          {stop && (
            <button
              type="button"
              className="mini-btn"
              disabled={waiting}
              onClick={async () => {
                set(true)
                try {
                  await stop()
                } catch {
                  set(false)
                }
              }}
            >
              Stop
            </button>
          )}
        </div>
      </div>
    </article>
  )
}
type LinkItem = {
  title: string
  meta: string
  symbol: string
  href?: string
  open?: (button: HTMLButtonElement) => void
}
type Group = { label: string; items: LinkItem[] }
let previous: ReactNode[] = []
let generation = 0
type HeaderProps = {
  title: string
  symbol: string
  search: boolean
  pinned: boolean
  canExport: boolean
  find: (button: HTMLButtonElement) => void
  pin: () => void
  rename: () => void
  download: () => void
  menu?: () => HTMLElement
}
function ChatHeader(props: HeaderProps) {
  const details = useRef<HTMLDetailsElement>(null)
  function run(action: () => void) {
    if (details.current) details.current.open = false
    action()
  }
  return (
    <>
      <div className="current-title">
        <span className="title-symbol">
          <Icon name={props.symbol} />
        </span>
        <span className="title-copy">
          <h1>{props.title}</h1>
        </span>
      </div>
      <div className="head-tools" ref={menuRef(props.menu)}>
        <button
          type="button"
          id="ai-find-toggle"
          className="icon-btn"
          aria-controls="ai-find-bar"
          aria-expanded={props.search}
          aria-label="Find in conversation"
          title="Find in conversation"
          onClick={(e) => props.find(e.currentTarget)}
        >
          <Icon name="search" small />
        </button>
        {!props.menu && (
          <details className="chat-options" ref={details}>
            <summary aria-label="Conversation actions" title="Conversation actions"><Icon name="more" /></summary>
            <div className="chat-actions">
              <button
                type="button"
                title="Pin this conversation on this device"
                onClick={() => run(props.pin)}
              >
                <Icon name={props.pinned ? 'unpin' : 'pin'} small /> {props.pinned ? 'Unpin' : 'Pin'}
              </button>
              <button type="button" title="Rename on this device" onClick={() => run(props.rename)}>
                <Icon name="edit" small /> Rename
              </button>
              <button type="button" disabled={!props.canExport} onClick={() => run(props.download)}>
                <Icon name="download" small /> Export JSON
              </button>
            </div>
          </details>
        )}
      </div>
    </>
  )
}
function Composer() {
  return (
    <>
      <textarea
        id="ai-prompt"
        rows={2}
        maxLength={3000}
        aria-label="Your message"
        placeholder="Message the assistant..."
      />
      <div className="composer-tools">
        <button
          className="compose-btn"
          type="button"
          data-act="attach"
          aria-label="Attach a PDF or image"
          title="Attach a PDF page or image for private extraction"
        >
          <Icon name="paperclip" small />
          <span>Attach</span>
        </button>
        <button
          className="compose-btn"
          id="ai-snip-math"
          aria-label="Snip visible math"
          type="button"
          title="Snip visible page text and recover MathJax LaTeX"
        >
          <Icon name="snip" small />
          <span>Snip</span>
        </button>
        <button
          className="compose-btn ai-mode-choice"
          id="ai-choose-mode"
          type="button"
          hidden
          aria-label="Choose assistant mode"
        >
          <span id="compose-mode">General chat</span>
          <Icon name="expand" small />
        </button>
        <button className="send" id="ai-send" type="submit" aria-label="Send message" title="Send · Enter">
          <Icon name="send" />
        </button>
      </div>
    </>
  )
}

export const studio = {
  composer: (el: HTMLElement) => update(el, <Composer />),
  header: (el: HTMLElement, props: HeaderProps) => update(el, <ChatHeader {...props} />),
  mode: (el: HTMLElement, icon: string, name: string) =>
    update(
      el,
      <>
        <Icon name={icon} small /> {name}
      </>,
    ),
  history: (el: HTMLElement, rows: Thread[]) => update(el, <History rows={rows} />),
  failed: (el: HTMLElement, error: string, retry: () => void) =>
    update(
      el,
      <>
        <p className="ai-error" role="alert">
          {error}
        </p>
        <button type="button" className="ai-secondary" onClick={retry}>
          Retry saved chats
        </button>
      </>,
    ),
  documents: (el: HTMLElement, props: Library) => update(el, <Documents {...props} />),
  selection: (el: HTMLElement, count: number, clear: () => void) =>
    update(
      el,
      count ? (
        <>
          <strong>{count} selected · Send to create a quiz or describe edits</strong>
          <button type="button" className="mini-btn" onClick={clear}>
            Clear
          </button>
        </>
      ) : null,
    ),
  messages(el: HTMLElement, rows: MessageProps[], append: boolean, pending: Progress | null) {
    if (!append) {
      generation++
      previous = []
    }
    const offset = previous.length
    previous = previous.concat(rows.map((r, i) => <Message key={generation + '-' + (i + offset)} {...r} />))
    update(
      el,
      <>
        {previous}
        {pending && <Pending key={generation} {...pending} />}
      </>,
    )
  },
  related(el: HTMLElement, groups: Group[], limited: boolean, error: boolean) {
    update(
      el,
      <>
        {groups.map((g) => (
          <section className="ai-related-group" key={g.label}>
            <h3>{g.label}</h3>
            {g.items.map((r, i) => {
              const body = (
                <>
                  <Icon name={r.symbol} small />
                  <span>
                    <strong>{r.title}</strong>
                    <small className="ai-related-meta">{r.meta}</small>
                  </span>
                </>
              )
              return r.href ? (
                <a className="ai-related-item" key={i} href={r.href}>
                  {body}
                </a>
              ) : (
                <button
                  key={i}
                  className="ai-related-item"
                  type="button"
                  onClick={(e) => r.open?.(e.currentTarget)}
                >
                  {body}
                </button>
              )
            })}
          </section>
        ))}
        {limited && (
          <p className="ai-related-empty">More tasks are available in AI usage summary.</p>
        )}
        {error && (
          <p className="ai-related-empty">Linked work could not refresh. Existing links are retained.</p>
        )}
      </>,
    )
  },
}
let host: HTMLElement | undefined
export function mount(root: HTMLElement, session: Session) {
  if (!host) {
    const template = document.getElementById('studio-markup') as HTMLTemplateElement | null
      || new DOMParser().parseFromString(markup, 'text/html').querySelector<HTMLTemplateElement>('#studio-markup')
    if (!template) throw new Error('AI Studio layout is unavailable.')
    host = document.createElement('div')
    host.id = 'studio-host'
    host.append(template.content.cloneNode(true))
    document.body.append(host)
    const sprite = createRoot(host.querySelector('#studio-icons')!)
    flushSync(() => sprite.render(<StudioIcons />))
    bindStudioPanels(host)
  }
  const main = root.closest('main')!
  main.hidden = true
  host.hidden = false
  onLeave(() => {
    host!.hidden = true
    main.hidden = false
    document.dispatchEvent(new Event('studio-hidden'))
  })
  try {
    activate(studio, session, host)
  } catch (error) {
    host.hidden = true
    main.hidden = false
    throw error
  }
}
