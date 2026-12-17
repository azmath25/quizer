import { mount as bind } from '@controller/profile'
import { workspace } from './workspace'
import { Field } from './controls'
import {
  Activity, BadgeCheck, BookOpen, Check, ChevronRight, CirclePlay, Copy,
  FileText, GraduationCap, HardDrive, Library, LogOut, Pencil, Shield,
  Sparkles, Star, Type, type LucideIcon,
} from 'lucide-react'

type Profile = NonNullable<Session['profile']> & { email: string; uid: string; emailVerified: boolean }
type Account = Session & { role: string; profile: Profile }
const sizes = [
  { value: 1, label: 'Standard' },
  { value: 1.125, label: 'Large' },
  { value: 1.25, label: 'Larger' },
]

function WorkspaceLink({ icon: Icon, href, children }: { icon: LucideIcon; href: string; children: string }) {
  return (
    <a className="workspace-link" href={href}>
      <Icon aria-hidden="true" />
      {children}
      <ChevronRight aria-hidden="true" />
    </a>
  )
}

function TextSize({ scale }: { scale: number }) {
  return (
    <section className="panel" id="appearance" aria-labelledby="size-heading">
      <h2 id="size-heading"><Type aria-hidden="true" />Text size</h2>
      <form id="appearance-form">
        <div className="size-options" role="radiogroup" aria-labelledby="size-heading">
          {sizes.map(({ value, label }) => (
            <label key={value}>
              <input type="radio" name="textScale" value={value} defaultChecked={scale === value} />
              <span className="size-choice">
                <span aria-hidden="true" style={{ fontSize: 20 * value }}>Aa</span>
                {label}
                <Check aria-hidden="true" />
              </span>
            </label>
          ))}
        </div>
        <div className="appearance-preview">
          <div>
            <span>Preview</span>
            <p style={{ fontSize: 16 * scale }}>
              If <var>f</var>(<var>x</var>) = <var>x</var>², what is <var>f</var>(2)?
            </p>
          </div>
          <svg aria-hidden="true" viewBox="0 0 172 104" fill="none" stroke="currentColor">
            <path opacity=".28" d="M0 82H172M86 0V104" />
            <path opacity=".6" strokeDasharray="3 3" d="M86 34H134V82" />
            <path strokeWidth="2.5" d="M18 -14 Q86 178 154 -14" />
            <circle cx="134" cy="34" r="5.5" fill="var(--accent)" stroke="var(--surface)" strokeWidth="2" />
          </svg>
        </div>
        <div className="size-actions">
          <div role="status" data-message="">Applies across Quizer.</div>
          <button className="qx-btn" type="submit" disabled>Save size</button>
        </div>
      </form>
    </section>
  )
}

function ProfilePage({ session }: { session: Account }) {
  const { profile, role, capabilities: c } = session
  return (
    <div className="qx-screen qx-profile">
      <header className="profile-account">
        <div className="profile-summary">
          <span className="avatar" aria-hidden="true">{profile.displayName.slice(0, 1).toUpperCase()}</span>
          <div>
            <div className="profile-name">
              <h1 id="profile-display-name">{profile.displayName}</h1>
              <span className="profile-role">{role}</span>
            </div>
            <div className="profile-email">
              <span>{profile.email}</span>
              {profile.emailVerified ? (
                <span><BadgeCheck aria-hidden="true" />Verified</span>
              ) : <span>Email not verified</span>}
            </div>
          </div>
          <div className="profile-actions">
            <button type="button" className="qx-btn qx-plain" id="edit-name"
              aria-controls="profile-form" aria-expanded="false">
              <Pencil aria-hidden="true" />Edit profile
            </button>
            <button type="button" className="qx-btn" id="logout">
              <LogOut aria-hidden="true" />Sign out
            </button>
          </div>
        </div>
        <div data-message="" role="status" />
        <form className="panel" id="profile-form" hidden>
          <Field label="Display name" name="displayName" defaultValue={profile.displayName}
            required maxLength={100} autoComplete="nickname" />
          <div className="actions">
            <button type="button" className="qx-btn qx-plain" id="cancel-name">Cancel</button>
            <button type="submit" className="qx-btn">Save name</button>
          </div>
          <div className="profile-id">
            <span>Account ID</span>
            <code>{profile.uid}</code>
            <button type="button" className="qx-link" id="copy-uid">
              <Copy aria-hidden="true" />Copy ID
            </button>
          </div>
          <div data-message="" role="status" />
        </form>
        {!profile.emailVerified && (
          <div className="profile-verification">
            <p>Verify your email to start quizzes or use teaching tools.</p>
            <div className="actions">
              <button className="button secondary" id="verify">Send verification email</button>
              <button className="button ghost" id="reload-account">I’ve verified my email</button>
            </div>
          </div>
        )}
      </header>
      <div className="workspace-grid">
        <div className="stack">
          <TextSize scale={profile.preferences?.textScale ?? 1} />
          <section className="panel" id="starred">
            <h2><Star aria-hidden="true" />Starred problems<span id="star-count" hidden /></h2>
            <div id="profile-stars" tabIndex={-1} />
          </section>
        </div>
        <aside className="stack">
          <nav className="panel profile-workspace" aria-label="Workspace">
            <h2>Workspace</h2>
            <WorkspaceLink icon={Activity} href="activity.html">My quizzes and results</WorkspaceLink>
            {c.teach && (
              <>
                <WorkspaceLink icon={GraduationCap} href="teaching.html">Teaching</WorkspaceLink>
                <WorkspaceLink icon={Library} href="problems.html">Problem bank</WorkspaceLink>
                <WorkspaceLink icon={BookOpen} href="guide.html">LaTeX guide</WorkspaceLink>
                {c.ai !== false && (
                  <>
                    <div className="workspace-group">
                      <WorkspaceLink icon={Sparkles} href="ai.html">AI Studio</WorkspaceLink>
                      <WorkspaceLink icon={FileText} href="ai.html?mode=job">Document extraction</WorkspaceLink>
                    </div>
                  </>
                )}
              </>
            )}
            {c.admin && <WorkspaceLink icon={Shield} href="admin.html">Administration</WorkspaceLink>}
            <div id="profile-tour" className="workspace-group">
              <button type="button" className="workspace-link" id="replay-tour">
                <CirclePlay aria-hidden="true" />Replay the tour
              </button>
            </div>
          </nav>
          {c.teach && (
            <section className="panel profile-storage">
              <h2><HardDrive aria-hidden="true" />Uploaded files</h2>
              <progress id="usage-meter" aria-label="Storage used" hidden />
              <p id="usage" role="status">Loading storage usage…</p>
            </section>
          )}
        </aside>
      </div>
    </div>
  )
}

export function mount(root: HTMLElement, session: Account) {
  workspace().paint(root, <ProfilePage session={session} />)
  return bind(root, session)
}
