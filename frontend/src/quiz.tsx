import { mount as run } from '@controller/quiz'
import { date, duration, points } from '@app/components/ui.js'
import { loginURL } from '@app/core/navigation.js'
import { ArrowRight, Clock, Flag, Star } from 'lucide-react'
import { workspace, Formula, type Images, type Problem } from './workspace'
import { Empty, Waiting } from './shared'

type Overview = Quiz & {
  opensAt?: string
  closesAt?: string
  maxAttempts: number | null
  extraAttempts: number
  attemptCount: number
  reason?: string
  activeAttemptId?: string
  canStart: boolean
  canRequest: boolean
  canManage: boolean
}
type Run = Attempt & {
  order: string[]
  settings: { allowBack: boolean }
  currentFrontier: number
  answeredItemIds: string[]
}
type Question = {
  item: Problem
  current: string
  index: number
  count: number
  star: boolean
  flag: boolean
  images: Images
  options: NonNullable<Problem['options']>
}
function OverviewCard({
  q,
  quizId,
  signedIn,
  retry,
  reason,
}: {
  q: Overview
  quizId: string
  signedIn: boolean
  retry: boolean
  reason: string
}) {
  return (
    <div className="quiz-overview">
      <div className="page-heading">
        <a className="button ghost" href="quizzes.html">
          All quizzes
        </a>
      </div>
      <section className="panel flush">
        <div className="overview-header">
          <span className="badge blue">{q.subject || 'Mathematics'}</span>{' '}
          <span className="badge">{q.accessMode === 'approval' ? 'Teacher approval' : 'Open access'}</span>
          <h1>{q.title}</h1>
          <p>{q.description}</p>
          <p>By {q.ownerDisplayName || 'Teacher'}</p>
        </div>
        <div className="overview-body">
          <div className="quiz-facts">
            <div>
              <strong>{q.questionCount ?? '—'}</strong>
              <span>Problems</span>
            </div>
            <div>
              <strong>{q.totalPoints == null ? '—' : points(q.totalPoints)}</strong>
              <span>Points</span>
            </div>
            <div>
              <strong>{duration(q.durationSeconds)}</strong>
              <span>Time limit</span>
            </div>
          </div>
          {(q.opensAt || q.closesAt) && (
            <p className="muted small">
              {[q.opensAt && 'Opens ' + date(q.opensAt), q.closesAt && 'Closes ' + date(q.closesAt)]
                .filter(Boolean)
                .join(' · ')}
            </p>
          )}
          <p className="muted small">
            {q.maxAttempts == null
              ? 'Unlimited attempts'
              : q.maxAttempts +
                (q.extraAttempts || 0) +
                ' attempts allowed · ' +
                (q.attemptCount || 0) +
                ' used'}
          </p>
          {q.reason && (
            <p className={'notice ' + (q.reason === 'ACCESS_PENDING' ? 'info' : 'warning')}>
              {reason || 'You cannot start this quiz right now.'}
            </p>
          )}
          <div data-message="" />
          <div className="actions">
            {q.activeAttemptId ? (
              <a
                className="button primary"
                href={'quiz.html?attempt=' + encodeURIComponent(q.activeAttemptId)}
              >
                Resume attempt
              </a>
            ) : !signedIn ? (
              <a href={loginURL()} className="button primary">
                Sign in
              </a>
            ) : q.canStart || retry ? (
              <button className="button primary" id="start">
                {retry ? 'Review retry rules' : 'Start quiz'}
              </button>
            ) : q.canRequest ? (
              <button className="button primary" id="request-access">
                Request access
              </button>
            ) : q.reason === 'EMAIL_UNVERIFIED' ? (
              <a href="profile.html" className="button primary">
                Open profile
              </a>
            ) : null}
            {signedIn && (
              <a className="button secondary" href="activity.html">
                My attempts
              </a>
            )}
            {q.canManage && (
              <a className="button secondary" href={'quiz-manage.html?id=' + encodeURIComponent(quizId)}>
                Manage quiz
              </a>
            )}
          </div>
          <hr />
          <p className="muted small">
            Your answers are saved during the quiz. The quiz’s teacher can see saved responses, results and
            the times responses were changed. Written responses require teacher marking.
          </p>
        </div>
      </section>
    </div>
  )
}
function Timer({ id }: { id: string }) {
  return (
    <div className="timer" id={id} role="timer" aria-label="Time remaining">
      <Clock className="icon" aria-hidden="true" />
      <span>—</span>
    </div>
  )
}
function Runner({ a }: { a: Run }) {
  return (
    <>
      <div className="runner-top">
        <div className="runner-title">
          <h1>{a.quizTitle}</h1>
          <p>
            Attempt {a.ordinal}
            {a.attemptKind === 'retry_incorrect' && ' · Retry incorrect problems'}
          </p>
        </div>
      </div>
      <div className="runner-mobile-bar" aria-label="Quiz time and position">
        <button
          type="button"
          id="mobile-question-position"
          className="runner-mobile-position"
          aria-label="Open problem navigator"
          aria-controls="question-grid"
        >
          Problem 1 of {a.order.length}
        </button>
        <Timer id="timer-mobile" />
      </div>
      <div className="progress-track">
        <span id="quiz-progress" />
      </div>
      <div className="sr-only" aria-live="polite" id="timer-announcement" />
      <div data-message="" />
      <div className="runner-layout">
        <div>
          <section className="panel runner-question" id="question-panel" />
          <div className="runner-footer">
            <button className="button secondary" id="previous">
              Previous
            </button>
            <div className="runner-save-feedback">
              <span className="save-indicator" id="save-status" role="status" aria-live="polite">
                Restoring answers…
              </span>
              <div className="actions" id="save-actions" hidden>
                <button className="button secondary small" id="retry-save">
                  Retry saving
                </button>
                <button className="button secondary small" id="resolve-conflict" hidden>
                  Review conflicting answer
                </button>
              </div>
            </div>
            <button className="button primary" id="next">
              Next problem <ArrowRight className="icon" />
            </button>
          </div>
        </div>
        <aside className="panel runner-sidebar">
          <div className="runner-sidebar-timer">
            <span className="muted small">Time remaining</span>
            <Timer id="timer" />
          </div>
          <div className="runner-sidebar-content">
            <h2>Problems</h2>
            <p id="answered-count" />
            <div className="question-grid" id="question-grid" />
            <p>Blue: answered · flag icon: flagged</p>
            <p className="kbd-hint">
              <kbd>←</kbd> <kbd>→</kbd> move · <kbd>1</kbd>–<kbd>4</kbd> choose · <kbd>F</kbd> flag ·{' '}
              <kbd>S</kbd> star
            </p>
            <div className="flag-list" id="flag-list" />
            <button className="button primary" id="submit">
              Submit quiz
            </button>
            <button className="button ghost" id="abandon">
              Leave and end attempt
            </button>
          </div>
        </aside>
      </div>
    </>
  )
}
function Answer({ item, current, index, count, star, flag, images, options }: Question) {
  const written = item.answerMode === 'manual'
  return (
    <>
      <div className="question-meta">
        <strong>
          PROBLEM {index + 1} OF {count}
        </strong>
        <div className="actions">
          <span>{points(item.points)} points</span>
          <button
            className="button ghost small"
            id="star"
            type="button"
            aria-pressed={star}
            aria-label={star ? 'Remove star from problem' : 'Star problem'}
          >
            <Star className="icon" aria-hidden="true" />
            Star
          </button>
          <button
            className="button ghost small"
            id="flag"
            type="button"
            aria-pressed={flag}
            aria-label={flag ? 'Remove flag from problem' : 'Flag problem'}
          >
            <Flag className="icon" aria-hidden="true" />
            Flag
          </button>
        </div>
      </div>
      <Formula text={item.statementLatex} images={images} />
      {item.type === 'choice' ? (
        <fieldset className="choices">
          <legend className="sr-only">Choose one answer</legend>
          {options.map((o, i) => (
            <label className="choice" key={o.id}>
              <input name="answer" type="radio" value={o.id} defaultChecked={current === o.id} />
              <span className="choice-letter">{String.fromCharCode(65 + i)}</span>
              <Formula text={o.textLatex} images={images} />
            </label>
          ))}
          <button className="button ghost small" type="button" id="clear-answer">
            Clear selection
          </button>
        </fieldset>
      ) : (
        <div className="answer-area">
          <label className="field">
            <span>{written ? 'Your written response' : 'Your answer'}</span>
            {written ? (
              <textarea
                id="answer-text"
                maxLength={10000}
                rows={6}
                placeholder="Write your answer"
                defaultValue={current}
              />
            ) : (
              <input
                id="answer-text"
                defaultValue={current}
                maxLength={500}
                autoComplete="off"
                placeholder="Enter a number, expression or short answer"
              />
            )}
          </label>
          <p className="muted small">
            {written
              ? 'This response is marked by your teacher.'
              : 'Typed answers are automatically graded. Handwritten answers are teacher graded.'}
          </p>
        </div>
      )}
    </>
  )
}
export function player(root: HTMLElement) {
  const { paint } = workspace()
  return {
    empty: () =>
      paint(
        root,
        <Empty title="No quiz selected" detail="Browse the available quizzes to get started.">
          <a href="quizzes.html" className="button primary">
            Browse quizzes
          </a>
        </Empty>,
      ),
    overview: (props: Parameters<typeof OverviewCard>[0]) => paint(root, <OverviewCard {...props} />),
    runner: (a: Run) => paint(root, <Runner a={a} />),
    waiting: (panel: HTMLElement) => paint(panel, <Waiting />),
    failure: (panel: HTMLElement, message: string, initial: boolean) =>
      paint(
        panel,
        <div className="notice warning" role="alert">
          {initial && 'Could not load the problem. Your attempt is still running.'}
          <p>{message}</p>
          <button
            type="button"
            className="button secondary"
            id={initial ? 'retry-question' : 'retry-local-question'}
          >
            {initial ? 'Retry loading' : 'Retry'}
          </button>
        </div>,
      ),
    question: (panel: HTMLElement, version: number, props: Question) =>
      paint(panel, <Answer key={version} {...props} />),
    grid: (
      grid: HTMLElement,
      list: HTMLElement,
      a: Run,
      index: number,
      flagged: Set<string>,
      answered: (id: string) => boolean,
    ) => {
      const locked = (i: number) => !a.settings.allowBack && i !== a.currentFrontier
      paint(
        grid,
        a.order.map((id, i) => (
          <button
            key={id}
            type="button"
            data-index={i}
            className={[
              i === index ? 'current' : '',
              answered(id) ? 'answered' : '',
              flagged.has(id) ? 'flagged' : '',
            ]
              .join(' ')
              .trim()}
            aria-current={i === index ? 'step' : undefined}
            aria-label={'Problem ' + (i + 1) + (flagged.has(id) ? ', flagged' : '')}
            disabled={locked(i)}
          >
            {i + 1}
          </button>
        )),
      )
      list.hidden = !flagged.size
      paint(
        list,
        flagged.size ? (
          <>
            <strong>Flagged</strong>
            {a.order.map(
              (id, i) =>
                flagged.has(id) && (
                  <button
                    key={id}
                    type="button"
                    className="button ghost small"
                    data-index={i}
                    disabled={locked(i)}
                  >
                    <Flag className="icon" />
                    Problem {i + 1}
                  </button>
                ),
            )}
          </>
        ) : null,
      )
    },
  }
}
export function mount(root: HTMLElement, session: Session) {
  return run(root, session, player(root))
}
