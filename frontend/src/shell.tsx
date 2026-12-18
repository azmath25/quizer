import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { createPortal } from 'react-dom'
import {
  Activity,
  Check,
  ChevronRight,
  GraduationCap,
  House,
  LibraryBig,
  LogIn,
  Menu,
  Monitor,
  Moon,
  Scissors,
  ShieldCheck,
  Sparkles,
  Sun,
  X,
} from 'lucide-react'
import { getSession, watchSession } from '@app/firebase-client.js'
import './system.css'

const themes = { light: [Sun, 'Light'], dark: [Moon, 'Dark'], system: [Monitor, 'System'] } as const
type Theme = keyof typeof themes
const key = 'mathquiz.theme.choice'
function read(storage: 'localStorage' | 'sessionStorage', k: string) {
  try {
    return window[storage].getItem(k)
  } catch {
    return null
  }
}
function appearance(): Appearance {
  try {
    return JSON.parse(localStorage.getItem('mathquiz.appearance') || '{}') || {}
  } catch {
    return {}
  }
}
let chosen: Theme | undefined
export function getPreferredTheme(p: Appearance = {}): Theme {
  const value = chosen || read('localStorage', key) || p.theme || appearance().theme
  return value === 'dark' || value === 'system' ? value : 'light'
}
export function applyAppearance(p: Appearance = {}) {
  const theme = getPreferredTheme(p),
    n = Number(p.textScale ?? appearance().textScale)
  const textScale = n === 1.125 || n === 1.25 ? n : 1
  try {
    localStorage.setItem('mathquiz.appearance', JSON.stringify({ theme, textScale }))
  } catch {}
  document.documentElement.dataset.theme = theme
  document.documentElement.style.setProperty('--text-scale', String(textScale))
}
function ThemeMenu({ prefs }: { prefs?: Appearance }) {
  const box = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const mode = getPreferredTheme(prefs),
    [Icon, label] = themes[mode]
  useEffect(() => {
    if (!open) return
    function dismiss(e: PointerEvent) {
      if (!box.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', dismiss)
    return () => document.removeEventListener('pointerdown', dismiss)
  }, [open])
  return (
    <div
      className="qx-theme"
      ref={box}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && open) {
          e.stopPropagation()
          setOpen(false)
          box.current?.querySelector('button')?.focus()
        }
      }}
    >
      <button
        id="theme-trigger"
        aria-label={'Appearance: ' + label}
        aria-expanded={open}
        aria-controls="theme-menu"
        onClick={() => setOpen(!open)}
      >
        <Icon />
      </button>
      <div hidden={!open} id="theme-menu" role="group" aria-label="Appearance">
        {(Object.keys(themes) as Theme[]).map((t) => {
          const [Symbol, title] = themes[t]
          return (
            <button
              key={t}
              data-theme-choice={t}
              aria-pressed={mode === t}
              onClick={() => {
                chosen = t
                try {
                  localStorage.setItem(key, t)
                } catch {}
                applyAppearance(prefs)
                setOpen(false)
                box.current?.querySelector('button')?.focus()
              }}
            >
              <Symbol />
              {title}
              {mode === t && <Check />}
            </button>
          )
        })}
      </div>
    </div>
  )
}

const destinations = [
  ['index', 'Home', House, ['home']],
  ['quizzes', 'Quizzes', LibraryBig, ['catalog', 'access', 'quiz']],
  ['activity', 'My activity', Activity, ['activity', 'results']],
  [
    'teaching',
    'Teaching',
    GraduationCap,
    ['teaching', 'quiz-editor', 'quiz-manage', 'problems', 'problem-edit', 'guide'],
  ],
  ['ai', 'AI Studio', Sparkles, ['ai']],
  ['admin', 'Admin', ShieldCheck, ['admin']],
] as const

function Navigation({ session: s, page }: { session: Session; page: string }) {
  const [wide, setWide] = useState(() => read('sessionStorage', 'mathquiz.nav.expanded') !== 'false')
  const [mobile, setMobile] = useState(() => read('sessionStorage', 'quizer.menu.mobile') === 'true')
  function toggle(small: boolean, value: boolean) {
    if (small) setMobile(value)
    else setWide(value)
    try {
      sessionStorage.setItem(small ? 'quizer.menu.mobile' : 'mathquiz.nav.expanded', String(value))
    } catch {}
  }
  const settled = s.authResolved && (!s.user || s.roleResolved)
  const links = destinations.filter(([id]) => {
    if (id === 'index' || id === 'quizzes') return true
    if (!settled || !s.user || s.accountStatus !== 'active') return false
    if (id === 'activity') return true
    if (id === 'admin') return s.capabilities.admin
    return (s.capabilities.teach || s.capabilities.admin) && (id !== 'ai' || s.capabilities.ai !== false)
  })
  const initials = (s.profile?.displayName || s.user?.displayName || 'Q')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase()
  const footer = document.getElementById('site-footer')
  return (
    <div
      className="qx-bar"
      data-wide={wide}
      data-mobile={mobile}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return
        const small = matchMedia('(max-width: 800px)').matches
        toggle(small, false)
        document.getElementById(small ? 'qx-menu' : 'qx-more')?.focus()
      }}
    >
      <button
        id="qx-menu"
        aria-label={mobile ? 'Close navigation' : 'Open navigation'}
        aria-controls="desktop-nav"
        aria-expanded={mobile}
        onClick={() => toggle(true, !mobile)}
      >
        {mobile ? <X /> : <Menu />}
      </button>
      <a className="qx-logo" href="index.html" aria-label="Quizer">
        <img src="assets/favicon.svg" width="36" height="36" alt="" />
        Quizer
      </a>
      <nav id="desktop-nav" aria-label="Main navigation">
        {links.map(([id, label, Symbol, pages], i) => (
          <a
            href={id + '.html'}
            key={id}
            data-extra={i >= 2 || undefined}
            aria-current={(pages as readonly string[]).includes(page) ? 'page' : undefined}
          >
            <Symbol />
            {label}
          </a>
        ))}
        {links.length > 2 && (
          <button
            id="qx-more"
            aria-label={wide ? 'Collapse navigation' : 'More navigation'}
            aria-expanded={wide}
            onClick={() => toggle(false, !wide)}
          >
            <ChevronRight />
          </button>
        )}
      </nav>
      <div className="qx-tools">
        <div className="qx-assist">
          <button
            aria-label="Assistant"
            onClick={() => document.querySelector<HTMLButtonElement>('#ai-assistant .ai-fab')?.click()}
          >
            <Sparkles />
          </button>
          <button
            aria-label="Snip page"
            onClick={() => document.querySelector<HTMLButtonElement>('#ai-assistant .ai-snip-fab')?.click()}
          >
            <Scissors />
          </button>
        </div>
        <ThemeMenu prefs={s.profile?.preferences} />
        {!settled ? (
          <span className="qx-avatar" aria-label="Checking account" />
        ) : s.user ? (
          <a
            id="account-link"
            className="qx-avatar"
            href="profile.html"
            aria-label="Profile"
            title={s.profile?.displayName || 'Profile'}
          >
            {initials}
          </a>
        ) : (
          <a id="account-link" href="login.html" className="qx-sign">
            <LogIn />
            Sign in
          </a>
        )}
      </div>
      {footer &&
        createPortal(
          <>
            <span>Quizer</span>
            <div>
              {s.capabilities.teach && <a href="guide.html">LaTeX guide</a>}
              {s.user && <a href="profile.html#appearance">Text size</a>}
            </div>
          </>,
          footer,
        )}
    </div>
  )
}

// Only direct Home, Login and Quiz entries omit the static MathJax script.
// Keep the renderer's shared promise available before any question mounts.
function prepareMath() {
  if (
    window.mathQuizMathJaxReady ||
    window.MathJax?.startup?.promise ||
    document.querySelector('script[src="assets/mathjax.js"]')
  )
    return
  if (document.body.dataset.page === 'login') return
  if (
    document.body.dataset.page === 'home' &&
    !getSession().capabilities.teach &&
    !getSession().capabilities.admin
  )
    return
  window.mathQuizMathJaxReady = new Promise<void>((resolve, reject) => {
    const script = document.createElement('script')
    script.src = 'assets/mathjax.js'
    script.onload = () => window.MathJax?.startup?.promise?.then(() => resolve(), reject) ?? reject()
    script.onerror = reject
    document.head.append(script)
  }).catch(() => null)
}
export function mountShell({ showAssistant = true, showBackdrop = true } = {}) {
  const header = document.getElementById('site-header')
  if (!header || header.dataset.shellMounted) return
  header.dataset.shellMounted = 'true'
  const root = createRoot(header)
  let assistant: typeof import('@app/components/assistant.js?v=19') | undefined
  let stamp = 0
  function render(s: Session) {
    const page = document.body.dataset.page || ''
    const current = ++stamp
    if (showBackdrop) prepareMath()
    applyAppearance(s.profile?.preferences)
    const disabled = s.capabilities.ai === false && !s.capabilities.resultAi
    if (disabled && !document.body.hasAttribute('data-ai-disabled'))
      document.dispatchEvent(new Event('ai-access-revoked'))
    document.body.toggleAttribute('data-ai-disabled', disabled)
    root.render(<Navigation session={s} page={page} />)
    if (
      showAssistant &&
      page !== 'quiz' &&
      page !== 'ai' &&
      s.user?.emailVerified &&
      s.roleResolved &&
      s.accountStatus === 'active' &&
      s.capabilities.ai !== false &&
      (s.capabilities.teach || s.capabilities.admin)
    ) {
      import('@app/components/assistant.js?v=19')
        .then((m) => {
          if (current === stamp) {
            assistant = m
            m.mountAssistant(getSession())
          }
        })
        .catch(() => {})
    } else assistant?.mountAssistant({ ...s, capabilities: { teach: false, admin: false, ai: false } })
  }
  watchSession(render)
  document.addEventListener('route-changed', () => render(getSession()))
}
