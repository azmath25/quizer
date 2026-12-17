import type { CSSProperties } from 'react'
import { mount as bind } from '@controller/results'
import { date, points } from '@app/components/ui.js'
import { Heading, Stat, Status } from './controls'
import { workspace } from './workspace'

type Result = Attempt & {
  canGrade: boolean
  quizId: string
  order?: string[]
  submittedAt?: string
  lastSavedAt: string
  provenance?: string
  terminationReason?: string
  settings?: { passFailEnabled?: boolean; passPercentage?: number }
  totals?: { percentage: number; correct: number; incorrect: number; skipped: number; partial: number }
}
type SummaryProps = {
  a: Result
  elapsed: number | null
  grading: boolean
  allowAI: boolean
  totalItems: number
}
function Score({ a, grading }: Pick<SummaryProps, 'a' | 'grading'>) {
  if (a.status === 'active')
    return (
      <div className="notice">
        In progress · These are the student’s last server-saved responses. They may change before submission.
      </div>
    )
  if (grading || !a.scoreVisible || !a.totals) {
    const failed = a.gradeState === 'failed'
    return (
      <div className="score-line score-line--pending">
        <div
          className={'score-ring score-ring--pending' + (failed ? ' score-ring--failed' : '')}
          role="status"
          aria-label={
            failed ? 'Grading failed' : grading ? 'Grading in progress' : 'Waiting for score release'
          }
        >
          <div className="score-number">···</div>
        </div>
        <div className="score-description">
          <h2>
            {failed
              ? 'Grading needs attention'
              : grading
                ? 'Calculating your result'
                : 'Score awaiting release'}
          </h2>
          <p>
            {failed
              ? 'Your submission is saved. The teacher can retry the failed grading job.'
              : grading
                ? 'Your submission was received. Results are being prepared.'
                : 'Your teacher has not released the score yet.'}
          </p>
        </div>
      </div>
    )
  }
  const t = a.totals,
    provisional = a.gradeState === 'pending_manual'
  const verdict = a.settings?.passFailEnabled && a.gradeState === 'final'
  const threshold = Number(a.settings?.passPercentage ?? 50)
  const passed = Number(t.percentage) >= threshold
  const style = { '--pct': Math.max(0, Math.min(100, Number(t.percentage) || 0)) } as CSSProperties
  return (
    <>
      <div className="score-line">
        <div
          className={'score-ring' + (verdict && passed ? ' score-ring--pass' : '')}
          style={style}
          role="img"
          aria-label={points(t.percentage) + ' percent'}
        >
          <div className="score-number">
            {points(t.score ?? undefined)} <small>/ {points(t.possible)}</small>
          </div>
        </div>
        <div className="score-description">
          <h2>{provisional ? 'Provisional result' : 'Result'}</h2>
          <p>
            {points(t.percentage)}% ·{' '}
            {provisional ? t.pending + ' written responses waiting for marking' : 'Marking complete'}
          </p>
          <Status tone={a.status === 'submitted' ? 'green' : ''}>{a.status}</Status>
          {verdict && (
            <p className={'result-verdict result-verdict--' + (passed ? 'pass' : 'fail')}>
              {passed ? 'Passed' : 'Not passed'} · Pass mark {threshold}%
            </p>
          )}
        </div>
      </div>
      <div className="stat-grid">
        <Stat value={t.correct} label="Correct" />
        <Stat value={t.incorrect} label="Incorrect" />
        <Stat value={t.skipped} label="Unanswered" />
        <Stat value={t.partial} label="Partial credit" />
        {!!t.pending && <Stat value={t.pending} label="Pending" />}
      </div>
    </>
  )
}
function ResultPage({ a, elapsed, grading, allowAI, totalItems }: SummaryProps) {
  const active = a.status === 'active',
    legacy = a.provenance === 'legacy_client_v1'
  const download =
    !a.canGrade && ['submitted', 'timed_out'].includes(a.status) && !!a.order?.length && a.order.length <= 100
  const retry = !a.canGrade && !legacy && !active && a.gradeState === 'final' && a.scoreVisible
  return (
    <>
      <Heading
        title={a.quizTitle}
        detail={
          (a.canGrade ? a.studentDisplayName + ' · ' : '') +
          'Attempt ' +
          a.ordinal +
          ' · ' +
          (a.attemptKind === 'retry_incorrect' ? 'Retry incorrect problems' : 'Standard attempt')
        }
      >
        <a
          className="button secondary"
          href={
            a.canGrade ? 'quiz-manage.html?id=' + encodeURIComponent(a.quizId) + '#results' : 'activity.html'
          }
        >
          {a.canGrade ? 'Manage quiz' : 'My activity'}
        </a>
      </Heading>
      <div data-message="" />
      <section className="result-summary">
        <Score a={a} grading={grading} />
        <p className="muted small">
          Started {date(a.startedAt)} ·{' '}
          {a.submittedAt ? 'Submitted ' + date(a.submittedAt) : 'Last saved ' + date(a.lastSavedAt)}
          {a.submittedAt && elapsed !== null ? ' · ' + elapsed + ' minutes' : ''}
        </p>
        {legacy && (
          <p className="notice warning">
            Imported legacy result. The previous app reported this score without a record of changes.
          </p>
        )}
        {a.terminationReason && <p className="notice warning">Teacher’s reason: {a.terminationReason}</p>}
      </section>
      <div className="actions" id="result-actions">
        {a.canGrade && !active && (
          <>
            <button className="button secondary" id="release-score">
              Release score
            </button>
            <button className="button secondary" id="release-solutions">
              Release solutions
            </button>
            <button className="button ghost" id="grade-history">
              Marking history
            </button>
          </>
        )}
        {a.canGrade && active && (
          <button className="button danger" id="terminate">
            End active attempt
          </button>
        )}
        {retry && (
          <button className="button secondary" id="retry">
            Retry incorrect / skipped
          </button>
        )}
        {!active && allowAI && (
          <button type="button" className="button secondary" id="ask-ai-summary">
            Ask AI about results
          </button>
        )}
        {download && (
          <button type="button" id="attempt-pdf" className="button secondary">
            Download PDF
          </button>
        )}
        <button className="button ghost" id="refresh-result">
          Refresh
        </button>
      </div>
      <div className="section-head">
        <h2>Responses</h2>
        <span className="muted small">{totalItems} problems</span>
      </div>
      <div id="review-list" />
      <nav className="pager" id="result-pager" aria-label="Responses pages" hidden>
        <button className="button secondary" id="prev-results" type="button">
          Previous
        </button>
        <span className="muted small" id="page-label" />
        <button className="button secondary" id="next-results" type="button">
          Next
        </button>
      </nav>
    </>
  )
}
export function resultView(root: HTMLElement) {
  const view = workspace()
  return {
    summary(props: SummaryProps) {
      view.release(root)
      view.paint(root, <ResultPage {...props} />)
    },
  }
}
export function mount(root: HTMLElement, session: Session) {
  return bind(root, session, resultView(root))
}
