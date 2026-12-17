import { useEffect, useRef, useState } from 'react'
import { api } from '@app/services/api.js'
import { date, points } from '@app/components/ui.js'
import { Collection, Empty, encode, show, Tabs } from './shared'
function Jobs() {
  const el = useRef<HTMLDivElement>(null)
  const [error, fail] = useState('')
  useEffect(() => {
    let live = true,
      stop: (() => void) | undefined
    import('@app/components/job-list.js')
      .then(async (m) => {
        if (!live) return
        stop = await m.mountJobs(el.current!, { valid: () => live })
        if (!live) stop?.()
      })
      .catch((e) => {
        if (live) fail(e.message)
      })
    return () => {
      live = false
      stop?.()
    }
  }, [])
  return (
    <>
      {error && <p role="alert">{error}</p>}
      <div className="panel" ref={el} />
    </>
  )
}
function Notification({ item: n }: { item: Update }) {
  const [read, mark] = useState(!!n.readAt),
    [busy, set] = useState(false),
    [error, fail] = useState('')
  async function update() {
    set(true)
    fail('')
    try {
      await api('markNotificationRead', { notificationId: n.id })
      mark(true)
    } catch (e) {
      fail((e as Error).message)
    } finally {
      set(false)
    }
  }
  return (
    <div className="qx-row">
      <div>
        <h3>{n.title}</h3>
        <p>{date(n.createdAt)}</p>
        {error && <p role="alert">{error}</p>}
      </div>
      <span>
        {n.quizId && (
          <a className="qx-link" href={'quiz.html?id=' + encode(n.quizId)}>
            Open
          </a>
        )}
        {read ? (
          'Read'
        ) : (
          <button disabled={busy} onClick={update} className="qx-link">
            Mark read
          </button>
        )}
      </span>
    </div>
  )
}
function Activity({ teacher }: { teacher: boolean }) {
  const tabs = {
    attempts: 'Attempts',
    requests: 'Access requests',
    updates: 'Updates',
    ...(teacher ? { jobs: 'Jobs' } : {}),
  }
  const [tab, choose] = useState(
    Object.hasOwn(tabs, location.hash.slice(1)) ? location.hash.slice(1) : 'attempts',
  )
  return (
    <div className="qx-screen">
      <Tabs
        tabs={tabs}
        selected={tab}
        label="Activity"
        select={(t) => {
          choose(t)
          history.replaceState(null, '', '#' + t)
          document.dispatchEvent(new Event('route-changed'))
        }}
      />
      <header className="qx-heading">
        <h1>My activity</h1>
      </header>
      <div id="activity-list">
        {tab === 'jobs' && teacher ? (
          <Jobs />
        ) : tab === 'updates' ? (
          <Collection<Update>
            key={tab}
            action="listMyNotifications"
            params={{ limit: 20 }}
            empty={<Empty title="No updates" />}
          >
            {(rows) => (
              <div className="qx-rows">
                {rows.map((n) => (
                  <Notification key={n.id} item={n} />
                ))}
              </div>
            )}
          </Collection>
        ) : tab === 'requests' ? (
          <Collection<Application>
            key={tab}
            action="listMyApplications"
            params={{ limit: 20 }}
            empty={<Empty title="No access requests" />}
          >
            {(rows) => (
              <div className="qx-rows">
                {rows.map((a) => (
                  <div key={a.quizId} className="qx-row">
                    <div>
                      <h3>{a.quizTitle || 'Quiz'}</h3>
                      <p>
                        {date(a.requestedAt || a.updatedAt)} {a.decisionReason}
                      </p>
                    </div>
                    <span>
                      {a.accessStatus}
                      <a className="qx-link" href={'quiz.html?id=' + encode(a.quizId)}>
                        View quiz
                      </a>
                    </span>
                  </div>
                ))}
              </div>
            )}
          </Collection>
        ) : (
          <Collection<Attempt>
            key={tab}
            action="listMyAttempts"
            params={{ limit: 20 }}
            empty={
              <Empty title="No attempts yet">
                <a className="qx-btn" href="quizzes.html">
                  Browse quizzes
                </a>
              </Empty>
            }
          >
            {(rows) => (
              <div className="qx-rows">
                {rows.map((a) => {
                  const active = a.status === 'active'
                  return (
                    <div key={a.attemptId} className="qx-row">
                      <div>
                        <h3>{a.quizTitle}</h3>
                        <p>
                          Attempt {a.ordinal} · {a.attemptKind === 'retry_incorrect' ? 'Retry · ' : ''}
                          {date(a.startedAt)}
                        </p>
                      </div>
                      <span>
                        {active
                          ? 'In progress'
                          : a.gradeState === 'pending_manual'
                            ? 'Pending marking'
                            : a.status}
                        {!active && a.scoreVisible && a.totals?.score != null && (
                          <strong>
                            {points(a.totals.score)} / {points(a.totals.possible)}
                          </strong>
                        )}
                        <a
                          className="qx-link"
                          href={(active ? 'quiz.html?attempt=' : 'results.html?id=') + encode(a.attemptId)}
                        >
                          {active ? 'Resume' : 'Result'}
                        </a>
                      </span>
                    </div>
                  )
                })}
              </div>
            )}
          </Collection>
        )}
      </div>
    </div>
  )
}
export function mount(root: HTMLElement, s: Session) {
  show(root, <Activity teacher={s.capabilities.teach || s.capabilities.admin} />)
}
