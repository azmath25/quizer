import { mount as bind } from '@controller/profile'
import { workspace } from './workspace'
import { Field, Heading, Select, Status } from './controls'
import { Copy, LogOut, Play, Star } from 'lucide-react'
type Profile = NonNullable<Session['profile']> & { email: string; uid: string; emailVerified: boolean }
type Account = Session & { role: string; profile: Profile }
function ProfilePage({ session }: { session: Account }) {
  const { profile, role, capabilities: c } = session
  return (
    <div className="qx-screen">
      <Heading title="Profile" detail="Account details and appearance" />
      <div className="workspace-grid">
        <div className="stack">
          <section className="panel stack">
            <div className="profile-summary">
              <span className="avatar">{profile.displayName.slice(0, 1).toUpperCase()}</span>
              <div>
                <h2 id="profile-display-name">{profile.displayName}</h2>
                <p>{profile.email}</p>
                <div className="profile-tags">
                  <Status tone="blue">{role}</Status>
                  <Status tone={profile.emailVerified ? 'green' : 'amber'}>
                    {profile.emailVerified ? 'Email verified' : 'Email not verified'}
                  </Status>
                </div>
                <div className="profile-session">
                  <button type="button" className="qx-btn qx-plain" id="logout">
                    <LogOut />
                    Sign out
                  </button>
                  <span className="muted small">Remember to sign out on shared devices.</span>
                </div>
              </div>
            </div>
            <div data-message="" role="status" />
            <form id="profile-form" className="stack">
              <Field
                label="Display name"
                name="displayName"
                defaultValue={profile.displayName}
                required
                maxLength={100}
              />
              <div>
                <button className="qx-btn">Save name</button>
              </div>
            </form>
            {!profile.emailVerified && (
              <>
                <p className="muted small">Verify your email to start quizzes or use teaching tools.</p>
                <div className="actions">
                  <button className="button secondary" id="verify">
                    Send verification email
                  </button>
                  <button className="button ghost" id="reload-account">
                    I’ve verified my email
                  </button>
                </div>
              </>
            )}
            <details>
              <summary>Account ID</summary>
              <p className="muted small">An administrator can use this ID to grant teacher access.</p>
              <p className="uid-block">{profile.uid}</p>
              <button className="qx-btn qx-plain" id="copy-uid">
                <Copy />
                Copy ID
              </button>
            </details>
          </section>
          <section className="panel stack" id="starred">
            <div className="panel-title">
              <Star size={18} />
              <h2>Starred problems</h2>
            </div>
            <div id="profile-stars" />
          </section>
          <section className="panel stack" id="appearance">
            <h2>Text size</h2>
            <p className="muted small">Choose a theme from the appearance menu in the navigation bar.</p>
            <form id="appearance-form" className="stack">
              <Select
                label="Text size"
                name="textScale"
                defaultValue={String(profile.preferences?.textScale ?? 1)}
                options={{ 1: 'Standard', '1.125': 'Large', '1.25': 'Larger' }}
              />
              <div className="appearance-preview">
                <h3>A clear space for mathematics</h3>
                <p>Your text size preference applies throughout the app.</p>
              </div>
              <div data-message="" role="status" />
              <div>
                <button className="qx-btn">Save appearance</button>
              </div>
            </form>
          </section>
        </div>
        <aside className="stack">
          <section className="panel stack">
            <h2>Your workspace</h2>
            <a className="button secondary" href="activity.html">
              My quizzes and results
            </a>
            {c.teach && (
              <>
                <a className="button secondary" href="teaching.html">
                  Teaching
                </a>
                <a className="button secondary" href="problems.html">
                  Problem bank
                </a>
                <a className="button secondary" href="guide.html">
                  LaTeX guide
                </a>
                {c.ai !== false && (
                  <>
                    <a className="button secondary" href="ai.html?mode=job">
                      Document extraction
                    </a>
                    <a className="button secondary" href="ai.html">
                      AI Studio
                    </a>
                  </>
                )}
              </>
            )}
            {c.admin && (
              <a className="button secondary" href="admin.html">
                Administration
              </a>
            )}
          </section>
          {c.teach && (
            <section className="panel">
              <h2>Uploaded files</h2>
              <p className="muted small" id="usage">
                Loading storage usage…
              </p>
            </section>
          )}
          <section className="panel stack" id="profile-tour">
            <h2>Quick tour</h2>
            <button type="button" className="qx-btn qx-plain" id="replay-tour">
              <Play />
              Replay the tour
            </button>
          </section>
        </aside>
      </div>
    </div>
  )
}
export function mount(root: HTMLElement, session: Account) {
  workspace().paint(root, <ProfilePage session={session} />)
  return bind(root, session)
}
