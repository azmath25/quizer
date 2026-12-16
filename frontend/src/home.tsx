import { useEffect, useState } from 'react'
import { ArrowRight, ChevronRight, CirclePlay, Plus, RotateCw } from 'lucide-react'
import { apiSWR } from '@app/services/api.js'
import { date } from '@app/components/ui.js'
import { show, encode, QuizTile, Empty, Waiting } from './shared'
import { Diagram } from './diagram'

function Home({ s }: { s: Session }) {
  const [data, set] = useState<Summary>(),
    [error, fail] = useState(''),
    [retry, reload] = useState(0)
  useEffect(() => {
    let live = true
    const paint = (response: Summary) => {
      if (live) set(response)
    }
    apiSWR('getHomeSummary', {}, paint)
      .catch((err) => {
        if (live && /invalid-argument|not-found|unimplemented/.test(err.code || ''))
          return apiSWR('getDashboard', {}, paint)
        throw err
      })
      .catch((err) => {
        if (live) fail(err.message)
      })
    return () => {
      live = false
    }
  }, [retry])
  const teacher = s.capabilities.teach,
    name = s.profile?.displayName?.trim().split(/\s+/)[0]
  const current = data?.attempts?.filter((a) => a.status === 'active') || []
  const recent = data?.attempts?.filter((a) => a.status !== 'active') || []
  const quizzes = (teacher ? data?.myQuizzes : data?.publicQuizzes) || []
  const heading = s.user ? (name ? 'Welcome back, ' + name : 'Welcome back') : 'Mathematics quizzes'
  const listing = teacher ? 'teaching.html' : 'quizzes.html'
  return (
    <div className="qx-screen">
      <section className="qx-hero">
        <div className="qx-intro">
          <span className="qx-kicker">
            {teacher ? 'Teaching workspace' : s.user ? 'Student workspace' : 'Math practice'}
          </span>
          <h1>{heading}</h1>
          <p>
            {teacher
              ? 'Create quizzes, manage your questions and review submissions.'
              : s.user
                ? 'Pick up a quiz or review your latest results.'
                : 'Choose a topic, work through the questions and review your results.'}
          </p>
          <div className="qx-buttons">
            {teacher ? (
              <>
                <a className="qx-btn" href="upload.html">
                  <Plus />
                  Create quiz
                </a>
                <a href="problems.html" className="qx-link">
                  Problem bank <ArrowRight />
                </a>
              </>
            ) : current.length ? (
              <a className="qx-btn" href={'quiz.html?attempt=' + encode(current[0].id)}>
                <CirclePlay />
                Resume quiz
              </a>
            ) : (
              <a className="qx-btn" href="quizzes.html">
                Browse quizzes <ArrowRight />
              </a>
            )}
          </div>
        </div>
        <Diagram />
      </section>
      {s.user && !s.user.emailVerified && (
        <p className="notice warning">
          Verify your email address before starting a quiz. <a href="profile.html">Open profile</a>
        </p>
      )}
      {error && (
        <div className="notice error" role="alert">
          {error}{' '}
          <button
            className="qx-btn"
            onClick={() => {
              fail('')
              reload(retry + 1)
            }}
          >
            <RotateCw />
            Retry
          </button>
        </div>
      )}
      {!data && !error && <Waiting />}
      {!!current.length && <History rows={current} kind="Continue" />}
      {data && (
        <section className="qx-section">
          <div className="qx-section-head">
            <h2>{teacher ? 'Your quizzes' : 'Available quizzes'}</h2>
            <a className="qx-link" href={listing}>
              View all <ArrowRight />
            </a>
          </div>
          {quizzes.length ? (
            <div className="qx-tiles qx-pair">
              {quizzes.slice(0, 2).map((q) => (
                <QuizTile key={q.quizId || q.id} q={q} manage={teacher} />
              ))}
            </div>
          ) : (
            <Empty
              title={teacher ? 'No quizzes created yet' : 'No published quizzes yet'}
              detail={
                teacher
                  ? 'Create a quiz from your problem bank or upload a file.'
                  : 'New quizzes will appear here.'
              }
            />
          )}
        </section>
      )}
      {teacher && !!data?.marking?.length && <History rows={data.marking} kind="Needs marking" />}
      {s.user && !!recent.length && <History rows={recent} kind="Recent results" />}
    </div>
  )
}
function History({ rows, kind }: { rows: Attempt[]; kind: string }) {
  const marking = kind === 'Needs marking',
    resume = kind === 'Continue'
  return (
    <section className="qx-section">
      <div className="qx-section-head">
        <h2>{kind}</h2>
        <a href={marking ? 'teaching.html#results' : 'activity.html'} className="qx-link">
          View all <ArrowRight />
        </a>
      </div>
      <div className="qx-rows">
        {rows.slice(0, 3).map((a) => (
          <a
            key={a.id}
            className="qx-row"
            href={(resume ? 'quiz.html?attempt=' : 'results.html?id=') + encode(a.id)}
          >
            <div>
              <h3>{a.quizTitle || 'Quiz'}</h3>
              <p>{marking ? a.studentDisplayName : date(a.startedAt)}</p>
            </div>
            <span>
              {marking
                ? a.pending + ' awaiting review'
                : resume
                  ? 'Resume'
                  : a.gradeState === 'pending_manual'
                    ? 'Marking'
                    : a.status}
              <ChevronRight />
            </span>
          </a>
        ))}
      </div>
    </section>
  )
}
export function mount(root: HTMLElement, s: Session) {
  show(root, <Home s={s} />)
}
