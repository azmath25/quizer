import { Tabs } from './shared'
import type { ReactNode } from 'react'
import { mount as bind } from '@controller/quiz-manage'
import { points } from '@app/components/ui.js'
import { workspace } from './workspace'
import { Heading, Field, Select, Stat, Status } from './controls'

type ManagedQuiz = Quiz & { visibility: string; publishingJobId?: string; maxAttempts?: number }
type ContentData = {
  quiz: ManagedQuiz
  draft: {
    description?: string
    itemOrder: string[]
    settings: { durationSeconds?: number }
    version: number
  }
  items: { points: number }[]
}
type Policy = { quiz: ManagedQuiz; opens: string; closes: string; zone: string }
function Content({ id, url, data }: { id: string; url: string; data: ContentData }) {
  const { quiz, draft, items } = data
  const trashed = quiz.lifecycle === 'trashed',
    published = !!quiz.publishedRevisionId
  return (
    <div className="workspace-grid">
      <div className="stack">
        <section className="panel">
          <div className="section-head">
            <h2>Content</h2>
            <Status tone={published && !trashed ? 'green' : ''}>
              {trashed ? 'Trash' : published ? 'Published' : 'Draft'}
            </Status>
          </div>
          <p className="muted">{draft.description || 'No description added.'}</p>
          <div className="stat-grid">
            <Stat label="Problems in draft" value={draft.itemOrder.length} />
            <Stat label="Total points" value={points(items.reduce((total, i) => total + i.points, 0))} />
            <Stat
              label="Minutes"
              value={draft.settings.durationSeconds ? Math.round(draft.settings.durationSeconds / 60) : '∞'}
            />
            <Stat label="Draft version" value={draft.version} />
          </div>
          <hr />
          <p className="muted small">
            Students take the published version. Save and publish your draft when it is ready.
          </p>
          <div className="actions">
            <a className="button secondary" href={'upload.html?id=' + id}>
              Edit problems and settings
            </a>
            <button className="button primary" id="publish" disabled={trashed || !!quiz.publishingJobId}>
              Publish draft
            </button>
          </div>
          {quiz.publishingJobId && (
            <div className="notice">
              <p id="publication-status" role="status">
                Checking publication status…
              </p>
              <div className="actions">
                <button className="button secondary" id="check-job">
                  View job
                </button>
                <button className="button secondary" id="retry-job" hidden>
                  Retry failed job
                </button>
                <button className="button ghost" id="cancel-job" hidden>
                  Cancel failed job
                </button>
              </div>
            </div>
          )}
        </section>
        <section className="panel">
          <div className="section-head">
            <h2>Published revisions</h2>
            <button className="button secondary small" id="revisions-load">
              Load revisions
            </button>
          </div>
          <div id="revisions">
            <p className="muted small">Press Load revisions to view published versions.</p>
          </div>
        </section>
      </div>
      <aside className="stack">
        <section className="panel">
          <h2>Quiz link</h2>
          <p className="muted small">The link stays the same after you edit or publish a revision.</p>
          <p className="link-output">{url}</p>
          <button className="button secondary" id="copy-link">
            Copy quiz link
          </button>
        </section>
        <section className="panel">
          <h2>Manage content</h2>
          <div className="stack">
            <button className="button secondary" id="download-pdf">
              Download PDF
            </button>
            <button className="button secondary" id="duplicate">
              Duplicate as a private quiz
            </button>
            <button className="button secondary" id="backup" disabled={!published}>
              Export published backup
            </button>
            {published && (
              <button className="button secondary" id="unpublish">
                Unpublish
              </button>
            )}
            <button className={trashed ? 'button primary' : 'button secondary'} id="trash">
              {trashed ? 'Restore as private' : 'Move to Trash'}
            </button>
          </div>
          <div id="export-download" />
          <p className="muted small">
            Trash keeps versions and student results. Restored quizzes require approval.
          </p>
        </section>
      </aside>
    </div>
  )
}
function Access({ quiz, opens, closes, zone }: Policy) {
  return (
    <div className="workspace-grid">
      <div className="stack">
        <section className="panel">
          <div className="panel-title">
            <h2>Visibility and availability</h2>
          </div>
          <form id="policy-form" className="stack">
            <div className="form-grid">
              <Select
                label="Visibility"
                name="visibility"
                options={{ private: 'Private', public: 'Public' }}
                defaultValue={quiz.visibility}
              />
              <Select
                label="Participation"
                name="accessMode"
                options={{ approval: 'Teacher approval', open: 'Open to signed-in users' }}
                defaultValue={quiz.accessMode}
              />
              <Field label="Opens at" name="opensAt" type="datetime-local" defaultValue={opens} />
              <Field label="Closes at" name="closesAt" type="datetime-local" defaultValue={closes} />
              <Field
                label="Attempts per student"
                name="maxAttempts"
                type="number"
                min={1}
                max={10000}
                placeholder="Blank = unlimited"
                defaultValue={quiz.maxAttempts ?? ''}
              />
            </div>
            <p className="muted small">
              Times use {zone}. Private quizzes require approval. Changes apply to new attempts.
            </p>
            <div data-message="" />
            <div>
              <button className="button primary">Save access settings</button>
            </div>
          </form>
        </section>
        <section className="panel">
          <div className="section-head">
            <h2>Participants and requests</h2>
          </div>
          <div className="toolbar qx-toolbar">
            <Select
              label="Status"
              name="status"
              options={{
                pending: 'Pending requests',
                approved: 'Approved',
                declined: 'Declined',
                revoked: 'Revoked',
                '': 'All participants',
              }}
            />
            <button className="button secondary" id="bulk-approve">
              Approve selected
            </button>
            <button className="button secondary" id="bulk-decline">
              Decline selected
            </button>
            <button className="button primary" id="participants-load">
              Load participants
            </button>
          </div>
          <div id="participants" />
        </section>
      </div>
      <aside className="stack">
        <section className="panel">
          <h2>Request link</h2>
          <p className="muted small">
            Share a private request link so students can apply. The link does not grant access.
          </p>
          <button className="button primary" id="join-link">
            Create request link
          </button>
          <div id="join-output" />
          <button className="button secondary" id="links-load">
            Load request links
          </button>
          <div id="join-links" />
        </section>
        <section className="panel">
          <h2>Grant access directly</h2>
          <p className="muted small">The student must already have an account.</p>
          <form id="grant-form" className="stack">
            <Field label="Exact email address" name="email" type="email" required />
            <button className="button secondary">Find registered student</button>
            <div data-message="" />
          </form>
          <div id="lookup-result" />
        </section>
      </aside>
    </div>
  )
}
function Results() {
  return (
    <section className="panel">
      <div className="section-head">
        <h2>Results</h2>
        <div className="actions">
          <button className="button primary" id="results-load">
            Load results
          </button>
          <button className="button secondary" id="export-csv">
            Export CSV
          </button>
        </div>
      </div>
      <form className="toolbar qx-toolbar" id="result-filter">
        <Select label="Revision" name="revisionId" options={{ '': 'All revisions' }} />
        <button className="button primary">Apply</button>
      </form>
      <div id="statistics" className="report-stats" />
      <div className="section-head">
        <h3>Per-problem results</h3>
        <div className="actions">
          <button className="button secondary small" id="problem-stats-load">
            Show breakdown
          </button>
          <button className="button secondary small" id="problem-stats-csv" hidden>
            Download CSV
          </button>
        </div>
      </div>
      <div id="problem-stats" />
      <div id="export-download" />
      <div id="attempts" />
    </section>
  )
}
function History() {
  return (
    <section className="panel">
      <div className="section-head">
        <h2>Quiz activity</h2>
        <div className="actions">
          <button className="button primary" id="history-load">
            Load history
          </button>
          <button className="button secondary" id="history-download">
            Download CSV
          </button>
        </div>
      </div>
      <div className="history-feed" />
    </section>
  )
}
export function manageView(root: HTMLElement) {
  const view = workspace()
  function replace(node: HTMLElement, component: ReactNode) {
    view.release(node)
    view.paint(node, <div className="qx-manage-pane">{component}</div>)
    return node.firstElementChild
  }
  return {
    page(quizId: string, quiz: ManagedQuiz) {
      const id = encodeURIComponent(quizId)
      view.paint(
        root,
        <>
          <Tabs
            label="Quiz management"
            tabs={{ content: 'Content', access: 'Access', results: 'Results', history: 'History' }}
            selected="content"
          />
          <Heading
            title={quiz.title}
            detail={[
              'Manage quiz',
              quiz.visibility === 'public' ? 'Public' : 'Private',
              quiz.accessMode === 'open' ? 'Open access' : 'Teacher approval',
            ].join(' · ')}
          >
            <a className="button secondary" href={'quiz.html?id=' + id}>
              View quiz
            </a>
            <a className="button primary" href={'upload.html?id=' + id}>
              Edit draft
            </a>
          </Heading>
          <div data-message="" />
          <div id="manage-panel" />
        </>,
      )
    },
    content: (node: HTMLElement, id: string, url: string, data: ContentData) =>
      replace(node, <Content id={encodeURIComponent(id)} url={url} data={data} />),
    access: (node: HTMLElement, policy: Policy) => replace(node, <Access {...policy} />),
    results: (node: HTMLElement) => replace(node, <Results />),
    history: (node: HTMLElement) => replace(node, <History />),
  }
}
export function mount(root: HTMLElement, session: Session) {
  return bind(root, session, manageView(root))
}
