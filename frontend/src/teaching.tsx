import { useState } from 'react'
import { BookOpen, FileUp, Plus } from 'lucide-react'
import { date, points } from '@app/components/ui.js'
import { canUseMimoTeacherChat } from '@app/services/mimo-chat.js'
import { Collection, Empty, encode, QuizTile, show, Tabs } from './shared'

function Teaching() {
  const [tab, set] = useState(
    ['#requests', '#results'].includes(location.hash) ? location.hash.slice(1) : 'quizzes',
  )
  const [lifecycle, choose] = useState('active'),
    [pending, change] = useState('all')
  const quizzes = tab === 'quizzes'
  return (
    <div className="qx-screen">
      <div className="qx-controls">
        <Tabs
          label="Teaching workspace"
          tabs={{ quizzes: 'My quizzes', requests: 'Access requests', results: 'Results' }}
          selected={tab}
          select={(next) => {
            history.replaceState(null, '', '#' + next)
            set(next)
          }}
        />
        {tab !== 'requests' && (
          <select
            key={tab}
            name={quizzes ? 'lifecycle' : 'pending'}
            aria-label="Show"
            value={quizzes ? lifecycle : pending}
            onChange={(e) => (quizzes ? choose : change)(e.target.value)}
          >
            {quizzes ? (
              <>
                <option value="active">Active quizzes</option>
                <option value="trashed">Trash</option>
              </>
            ) : (
              <>
                <option value="all">All submissions</option>
                <option value="pending">Needs marking</option>
              </>
            )}
          </select>
        )}
      </div>
      <header className="qx-heading">
        <h1>Teaching</h1>
        <div className="qx-buttons">
          {canUseMimoTeacherChat() && (
            <a className="qx-link" href="ai.html?mode=job">
              <FileUp />
              Extract from PDF
            </a>
          )}
          <a className="qx-btn qx-plain" href="problems.html">
            <BookOpen />
            Problem bank
          </a>
          <a className="qx-btn" href="upload.html">
            <Plus />
            Create quiz
          </a>
        </div>
      </header>
      <div id="teaching-list">
        {quizzes ? (
          <Collection<Quiz>
            key={lifecycle}
            action="listMyQuizzes"
            params={{ limit: 20, lifecycle }}
            empty={
              <Empty
                title={lifecycle === 'trashed' ? 'Trash is empty' : 'No quizzes yet'}
                detail={
                  lifecycle === 'active' ? 'Create a quiz from LaTeX, JSON or your problem bank.' : undefined
                }
              />
            }
          >
            {(rows) => (
              <div className="qx-tiles">
                {rows.map((q) => (
                  <QuizTile key={q.quizId || q.id} q={q} manage />
                ))}
              </div>
            )}
          </Collection>
        ) : tab === 'requests' ? (
          <Collection<Application>
            key="requests"
            action="listTeacherRequests"
            params={{ limit: 20 }}
            empty={<Empty title="No pending requests" />}
          >
            {(rows) => (
              <div className="qx-rows">
                {rows.map((p) => (
                  <div className="qx-row" key={p.quizId + p.uid}>
                    <div>
                      <h3>{p.displayName || p.uid}</h3>
                      <p>
                        {p.quizTitle} · {date(p.requestedAt)}
                      </p>
                      {p.requestMessage && <p>{p.requestMessage}</p>}
                    </div>
                    <span>
                      {p.accessStatus}
                      <a className="qx-link" href={'quiz-manage.html?id=' + encode(p.quizId) + '#access'}>
                        Review request
                      </a>
                    </span>
                  </div>
                ))}
              </div>
            )}
          </Collection>
        ) : (
          <Collection<Attempt>
            key={pending}
            action="listTeacherAttempts"
            params={{ limit: 20, pendingOnly: pending === 'pending' }}
            empty={<Empty title="No submissions yet" />}
          >
            {(rows) => (
              <div className="qx-rows">
                {rows.map((a) => (
                  <div className="qx-row" key={a.attemptId}>
                    <div>
                      <h3>
                        {a.studentDisplayName} · {a.quizTitle}
                      </h3>
                      <p>{a.studentEmail}</p>
                      <p>
                        {date(a.startedAt)} · Attempt {a.ordinal} ·{' '}
                        {a.attemptKind === 'retry_incorrect' ? 'Retry' : 'Standard'}
                      </p>
                    </div>
                    <span>
                      {a.status === 'active'
                        ? 'In progress'
                        : a.gradeState === 'pending_manual'
                          ? 'Needs marking'
                          : a.status}
                      {a.status !== 'active' && (
                        <strong>
                          {a.totals?.score != null
                            ? points(a.totals.score) +
                              ' / ' +
                              points(a.totals.possible) +
                              (a.totals.pending ? ' (provisional)' : '')
                            : 'Grading'}
                        </strong>
                      )}
                      <a className="qx-link" href={'results.html?id=' + encode(a.attemptId)}>
                        Review
                      </a>
                    </span>
                  </div>
                ))}
              </div>
            )}
          </Collection>
        )}
      </div>
    </div>
  )
}
export function mount(root: HTMLElement) {
  show(root, <Teaching />)
}
