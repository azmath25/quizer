import { mount as start } from '@controller/quiz-editor'
import { ArrowRight, Plus, Upload } from 'lucide-react'
import type { ComponentProps } from 'react'
import { workspace, Formula, type Images, type Problem } from './workspace'
import { points } from '@app/components/ui.js'
import { Empty } from './shared'
type Draft = {
  title: string
  description?: string
  subject?: string
  difficulty?: string
  version: number
  settings: {
    durationSeconds: number
    penalty: number
    shuffleQuestions: boolean
    shuffleOptions: boolean
    allowBack: boolean
    passFailEnabled?: boolean
    passPercentage?: number
    scoreRelease: string
    solutionRelease: string
  }
}
type Slot = { itemId: string; problemId: string; points: number }
type Preview = {
  content: Problem
  grading?: {
    correctOptionId?: string
    acceptedAnswers?: string[]
    explanationLatex?: string
    rubricLatex?: string
  }
  images: Images
  index: number
  score: number
}
function Text({ label, ...props }: ComponentProps<'input'> & { label: string }) {
  return (
    <label className="field">
      <span>{label}</span>
      <input {...props} />
    </label>
  )
}
function Release({ label, name, value }: { label: string; name: string; value: string }) {
  return (
    <label className="field">
      <span>{label}</span>
      <select name={name} defaultValue={value}>
        <option value="immediate">After submission</option>
        <option value="afterClose">After closing time</option>
        <option value="manual">When I release them</option>
        {name === 'solutionRelease' && <option value="never">Never</option>}
      </select>
    </label>
  )
}
function ImportForm({ bankOnly, ai }: { bankOnly: boolean; ai: boolean }) {
  return (
    <>
      <div className="tabs workspace-subnav" role="tablist" aria-label="Creation method">
        <button
          id="create-import-tab"
          type="button"
          role="tab"
          aria-controls="import-panel"
          aria-selected="true"
          data-create="import"
        >
          Import LaTeX / JSON
        </button>
        <button
          id="create-blank-tab"
          type="button"
          role="tab"
          aria-controls="blank-panel"
          aria-selected="false"
          tabIndex={-1}
          data-create="blank"
        >
          Enter questions
        </button>
      </div>
      <div className="page-heading">
        <div>
          <h1>{bankOnly ? 'Import problems to your bank' : 'Create a quiz'}</h1>
          <p>
            {bankOnly
              ? 'Choose who can see your imported problems.'
              : 'Import problems, start an empty draft or choose from the bank.'}
          </p>
        </div>
        <div className="actions">
          {ai && (
            <>
              <a className="button primary" href={'ai.html?mode=job&target=' + (bankOnly ? 'bank' : 'quiz')}>
                Import with AI
              </a>
              <a className="button secondary" href="ai.html?mode=job">
                Saved AI documents
              </a>
            </>
          )}
          <a className="button secondary" href="problems.html">
            Problem bank
          </a>
        </div>
      </div>
      <div data-message=""></div>
      <div
        id="blank-panel"
        className="panel narrow"
        role="tabpanel"
        aria-labelledby="create-blank-tab"
        hidden
      >
        <h2>Start a new quiz</h2>
        <form id="blank-form" className="stack">
          <Text label="Quiz title" name="title" required maxLength={200} />
          <p className="muted small">
            Type, paste or handwrite one question at a time. Each saved question goes into your private draft.
          </p>
          <button className="button primary">Start entering questions</button>
        </form>
      </div>
      <div id="import-panel" role="tabpanel" aria-labelledby="create-import-tab">
        <div className="tabs mobile-editor-tabs" role="tablist" aria-label="Import preview">
          <button
            type="button"
            role="tab"
            id="import-edit-tab"
            aria-controls="import-edit-panel"
            aria-selected="true"
            data-import-tab="edit"
          >
            Import
          </button>
          <button
            type="button"
            role="tab"
            id="import-preview-tab"
            aria-controls="import-preview-panel"
            aria-selected="false"
            tabIndex={-1}
            data-import-tab="preview"
          >
            Preview
          </button>
        </div>
        <div className="editor-grid" data-tab="edit">
          <div
            className="editor-panel"
            id="import-edit-panel"
            role="tabpanel"
            aria-labelledby="import-edit-tab"
          >
            <section className="panel stack">
              <div className="drop-area">
                <Upload className="icon" />
                <h2>Upload your problem file</h2>
                <p>Select a .tex, .quiz.json or backup .zip file and its images.</p>
                <label className="field">
                  <span className="sr-only">LaTeX, JSON and image files</span>
                  <input
                    id="import-files"
                    type="file"
                    multiple
                    accept=".tex,.json,.zip,image/png,image/jpeg,image/webp,image/gif"
                  />
                </label>
              </div>
              <div className="section-head">
                <h2>Or paste LaTeX</h2>
                <a href="guide.html">
                  Syntax guide <ArrowRight className="icon" />
                </a>
              </div>
              <label className="field">
                <span>Source</span>
                <textarea
                  id="latex-source"
                  className="source-input"
                  spellCheck={false}
                  placeholder="\begin{problem}[points=2]&#10;What is $2+2$?&#10;\answer{4}&#10;\end{problem}"
                ></textarea>
              </label>
              <div className="actions">
                <button className="button secondary" id="preview-source">
                  Preview problems
                </button>
                <button className="button ghost" id="load-example">
                  Load example
                </button>
              </div>
              <div className="image-list" id="import-images"></div>
            </section>
            <section className="panel">
              <h2>Import details</h2>
              {bankOnly && (
                <label className="field">
                  <span>Bank visibility</span>
                  <select id="bank-visibility">
                    <option value="private">Private (only me)</option>
                    <option value="teachers">Shared with teachers</option>
                  </select>
                </label>
              )}
              <p className="muted small">
                {bankOnly
                  ? 'Review the problems and images before adding them to the bank.'
                  : 'Review the problems and images before creating a private draft.'}
              </p>
              <p className="muted small">
                Written answers without a key are marked by the teacher. LaTeX is parsed as text; external
                files and TeX commands are never executed.
              </p>
            </section>
          </div>
          <aside
            className="panel editor-preview"
            id="import-preview-panel"
            role="tabpanel"
            aria-labelledby="import-preview-tab"
          >
            <div className="section-head">
              <h2>Problem preview</h2>
              <span className="muted small" id="preview-count"></span>
            </div>
            <div id="import-warnings"></div>
            <div id="import-preview"></div>
            <button type="button" className="button secondary load-more" id="import-more" hidden>
              Show more problems
            </button>
          </aside>
        </div>
        <div className="editor-actions">
          <span className="save-state" id="import-status" role="status" aria-live="polite" aria-atomic="true">
            Nothing imported yet
          </span>
          <button className="button primary" id="import-save" disabled>
            {bankOnly ? 'Import to bank' : 'Import to Firebase'}
          </button>
        </div>
      </div>
    </>
  )
}
type DraftProps = { quiz: Quiz & { publishingJobId?: string }; draft: Draft; quizId: string }
function DraftForm({ quiz, draft, quizId }: DraftProps) {
  const locked = !!quiz.publishingJobId || quiz.lifecycle === 'trashed'
  return (
    <>
      <div className="tabs workspace-subnav mobile-editor-tabs" role="tablist" aria-label="Quiz editor">
        <button
          type="button"
          role="tab"
          id="quiz-edit-tab"
          aria-controls="quiz-edit-panel"
          data-editor-tab="edit"
          aria-selected="true"
        >
          Edit
        </button>
        <button
          type="button"
          role="tab"
          id="quiz-preview-tab"
          aria-controls="quiz-preview-panel"
          data-editor-tab="preview"
          aria-selected="false"
          tabIndex={-1}
        >
          Preview
        </button>
      </div>
      <div className="page-heading">
        <div>
          <h1>Edit quiz</h1>
          <p>{quiz.title}</p>
        </div>
        <div className="actions">
          <a className="button secondary" href={'quiz-manage.html?id=' + encodeURIComponent(quizId)}>
            Manage access &amp; results
          </a>
        </div>
      </div>
      <div data-message=""></div>
      <form id="quiz-form">
        <div className="editor-grid quiz-edit-grid" data-tab="edit">
          <div className="editor-panel" id="quiz-edit-panel" role="tabpanel" aria-labelledby="quiz-edit-tab">
            <section className="panel stack">
              <h2>Quiz details</h2>
              <Text
                label="Title"
                name="title"
                type="text"
                defaultValue={draft.title}
                required
                maxLength={200}
              />
              <label className="field">
                <span>Description</span>
                <textarea name="description" defaultValue={draft.description} maxLength={2000} rows={3} />
              </label>
              <div className="form-grid">
                <Text
                  label="Subject"
                  name="subject"
                  type="text"
                  defaultValue={draft.subject}
                  maxLength={80}
                />
                <Text
                  label="Difficulty"
                  name="difficulty"
                  type="text"
                  defaultValue={draft.difficulty}
                  maxLength={40}
                />
              </div>
            </section>
            <section className="panel stack">
              <h2>Test settings</h2>
              <div className="form-grid">
                <Text
                  label="Time limit · minutes (0 = untimed)"
                  name="minutes"
                  type="number"
                  defaultValue={draft.settings.durationSeconds / 60}
                  min="0"
                  max="1440"
                  step="any"
                  required
                />
                <Text
                  label="Wrong-answer penalty"
                  name="penalty"
                  type="number"
                  defaultValue={draft.settings.penalty}
                  min="0"
                  max="1000"
                  step="any"
                  required
                />
              </div>
              <label className="check">
                <input
                  type="checkbox"
                  name="shuffleQuestions"
                  defaultChecked={draft.settings.shuffleQuestions}
                />
                <span>Shuffle problems</span>
              </label>
              <label className="check">
                <input type="checkbox" name="shuffleOptions" defaultChecked={draft.settings.shuffleOptions} />
                <span>Shuffle answer choices</span>
              </label>
              <label className="check">
                <input type="checkbox" name="allowBack" defaultChecked={draft.settings.allowBack} />
                <span>Allow returning to previous problems</span>
              </label>
              <p className="muted small">
                Time limits are enforced by the server. Students cannot change them.
              </p>
            </section>
            <section className="panel stack">
              <h2>Results release</h2>
              <label className="check">
                <input
                  type="checkbox"
                  name="passFailEnabled"
                  defaultChecked={draft.settings.passFailEnabled ?? false}
                />
                <span>Enable pass / fail</span>
              </label>
              <Text
                label="Passing threshold · percent"
                name="passPercentage"
                type="number"
                defaultValue={draft.settings.passPercentage ?? 50}
                min="0"
                max="100"
                step="0.01"
                required
              />
              <p className="muted small">
                Optional: passing scores use a red accent; without pass/fail the score remains green. Awards
                are unchanged.
              </p>
              <div className="form-grid">
                <Release label="Scores" name="scoreRelease" value={draft.settings.scoreRelease} />
                <Release label="Solutions" name="solutionRelease" value={draft.settings.solutionRelease} />
              </div>
              <p className="muted small">
                Written answers remain provisional until marked. Set quiz closing time in Manage → Access when
                using after-close release.
              </p>
            </section>
          </div>
          <section className="panel quiz-problem-list">
            <div className="section-head">
              <h2>Problems</h2>
              <a href={'problems.html?quiz=' + encodeURIComponent(quizId)}>
                Add from bank <Plus className="icon" />
              </a>
            </div>
            <div className="actions">
              <button id="add-question" disabled={locked} type="button" className="button primary"><Plus className="icon" />Add question</button>
              <span className="small muted">Type, paste or handwrite</span>
            </div>
            <div id="slots"></div>
            <div className="actions">
              <a
                className="button secondary"
                href={'problem-edit.html?returnTo=' + encodeURIComponent('upload.html?id=' + quizId)}
              >
                <Plus className="icon" />
                Create a problem
              </a>
            </div>
          </section>
          <aside
            className="panel editor-preview"
            id="quiz-preview-panel"
            role="tabpanel"
            aria-labelledby="quiz-preview-tab"
          >
            <div className="section-head">
              <h2>Preview</h2>
              <div className="actions">
                <button type="button" className="button secondary small" id="download-pdf">
                  Download PDF
                </button>
                <button type="button" className="button ghost small" id="refresh-preview">
                  Refresh
                </button>
              </div>
            </div>
            <div className="preview-tools">
              <span id="preview-range" role="status"></span>
              <label>
                Question <select aria-label="Jump to question" id="preview-jump"></select>
              </label>
            </div>
            <div id="editor-preview"></div>
            <button type="button" className="button secondary load-more" id="more-preview" hidden>
              More problems
            </button>
          </aside>
        </div>
        <div className="editor-actions">
          <span className="save-state" id="save-state" role="status" aria-live="polite" aria-atomic="true">
            Saved draft · version {draft.version}
          </span>
          <div className="actions">
            <button type="submit" className="button secondary" disabled={locked}>
              Save draft
            </button>
            <button type="button" className="button primary" id="publish" disabled={locked}>
              Save & publish
            </button>
          </div>
        </div>
      </form>
    </>
  )
}
type Rows = { quizId: string; slots: Slot[]; order: string[] }
function ProblemList({ quizId, slots, order }: Rows) {
  if (!order.length)
    return (
      <Empty title="No problems added" detail="Enter a question above or select problems from your bank.">
        <a className="button primary" href={'problems.html?quiz=' + encodeURIComponent(quizId)}>
          Open problem bank
        </a>
      </Empty>
    )
  const indexed = new Map(slots.map((s) => [s.itemId, s]))
  return (
    <>
      <div className="bulk-bar" role="group" aria-label="Bulk points">
        <span className="muted small">All problems</span>
        <input
          type="number"
          min="0.00000001"
          max="1000"
          step="any"
          defaultValue="1"
          id="bulk-points"
          aria-label="Points value"
        />
        <button type="button" className="button secondary small" id="bulk-set">
          Set points
        </button>
        <button type="button" className="button ghost small" id="bulk-scale">
          Multiply
        </button>
      </div>
      {order.map((itemId, index) => {
        const slot = indexed.get(itemId)!
        return (
          <div key={itemId} className="slot-row" draggable="true" data-slot={itemId}>
            <span className="drag-handle" aria-hidden="true" title="Drag to reorder">
              ⋮⋮
            </span>
            <span className="number-tile">{index + 1}</span>
            <div>
              <a
                className="slot-title"
                href={
                  'problem-edit.html?' +
                  new URLSearchParams({ id: slot.problemId, quiz: quizId, slot: itemId })
                }
              >
                Edit problem
              </a>
              <p className="slot-subtitle" data-excerpt="">{slot.problemId.slice(-8)} · saved revision</p>
            </div>
            <label className="field">
              <span className="sr-only">Points for problem {index + 1}</span>
              <input
                type="number"
                min="0.00000001"
                max="1000"
                step="any"
                key={slot.points}
                defaultValue={slot.points}
                data-points={itemId}
              />
            </label>
            <div className="slot-actions">
              <button type="button" className="button secondary small" data-text-edit={itemId}>Edit text · AI review</button>
              <button type="button" className="button secondary small" data-replace={itemId}>Replace</button>
              <button type="button" className="button secondary small" data-move={itemId} disabled={order.length<2}>Move to</button>
              <button
                type="button"
                className="icon-button"
                data-up={itemId}
                aria-label={'Move problem ' + (index + 1) + ' up'}
                disabled={index === 0}
              >
                ↑
              </button>
              <button
                type="button"
                className="icon-button"
                data-down={itemId}
                aria-label={'Move problem ' + (index + 1) + ' down'}
                disabled={index === order.length - 1}
              >
                ↓
              </button>
              <button
                type="button"
                className="icon-button"
                data-latest={itemId}
                aria-label="Use latest problem revision"
              >
                ↻
              </button>
              <button
                type="button"
                className="icon-button"
                data-duplicate-slot={itemId}
                aria-label="Duplicate this slot"
              >
                +
              </button>
              <button
                type="button"
                className="icon-button"
                data-remove={itemId}
                aria-label={'Remove problem ' + (index + 1) + ''}
              >
                ×
              </button>
            </div>
          </div>
        )
      })}
    </>
  )
}
function PreviewQuestion({ content, grading, images, index, score }: Preview) {
  const choice = content.type === 'choice',
    written = content.answerMode === 'manual'
  const correct = content.options?.findIndex((o) => o.id === grading?.correctOptionId) ?? -1
  return (
    <article className="preview-question">
      <div className="preview-meta">
        <span>
          Problem {index + 1} · {choice ? 'Multiple choice' : written ? 'Written response' : 'Short answer'}
        </span>
        <span>{points(score ?? content.defaultPoints ?? content.points)} points</span>
      </div>
      <Formula text={content.statementLatex} images={images} />
      {!!content.options?.length && (
        <ol className="preview-options">
          {content.options.map((o, i) => (
            <li key={o.id}>
              <span className="option-letter">{String.fromCharCode(65 + i)}.</span>
              <Formula text={o.textLatex} images={images} />
            </li>
          ))}
        </ol>
      )}
      {grading && (
        <details className="answer-key">
          <summary>Answer and solution</summary>
          <p>
            {written
              ? 'Teacher marked'
              : choice
                ? correct >= 0
                  ? String.fromCharCode(65 + correct)
                  : 'Answer missing'
                : grading.acceptedAnswers?.join(' or ')}
          </p>
          <Formula text={grading.explanationLatex || ''} images={images} />
          {grading.rubricLatex && (
            <>
              <p className="small">Marking rubric</p>
              <Formula text={grading.rubricLatex} images={images} />
            </>
          )}
        </details>
      )}
    </article>
  )
}
export function editor(root: HTMLElement) {
  const { paint, release } = workspace()
  const el = (selector: string) => root.querySelector<HTMLElement>(selector)!
  function clear(panel: HTMLElement) {
    release(panel)
    panel.replaceChildren()
  }
  function placeholder(panel: HTMLElement, title: string, detail = '') {
    clear(panel)
    paint(panel, <Empty title={title} detail={detail} />)
  }
  return {
    clear,
    placeholder,
    create(bankOnly: boolean, ai: boolean) {
      paint(root, <ImportForm bankOnly={bankOnly} ai={ai} />)
      placeholder(
        el('#import-preview'),
        'Preview your problems',
        'Choose a file or paste LaTeX, then select Preview problems.',
      )
    },
    draft: (props: DraftProps) => paint(root, <DraftForm {...props} />),
    rows: (props: Rows) => paint(el('#slots'), <ProblemList {...props} />),
    warnings: (items: string[]) =>
      paint(
        el('#import-warnings'),
        items.map((w, i) => (
          <p key={i} className="notice warning">
            {w}
          </p>
        )),
      ),
    images: (files: File[], urls: Images) =>
      paint(
        el('#import-images'),
        files.map((f) => (
          <div key={f.name} className="image-row">
            <img src={urls[f.name]} alt={f.name} />
            <code>{f.name}</code>
            <small>{Math.round(f.size / 1024)} KB</small>
          </div>
        )),
      ),
    legacy: (panel: HTMLElement, quizzes: Quiz[]) =>
      paint(
        panel,
        <details>
          <summary>Import from the previous version ({quizzes.length} quizzes)</summary>
          <p className="muted small">
            Select a quiz that belongs to you. It will become a private draft. Existing browser copies are
            kept.
          </p>
          <label className="field">
            <span>Previous quiz</span>
            <select id="legacy-select">
              {quizzes.map((q, i) => (
                <option key={i} value={i}>
                  {q.title}
                </option>
              ))}
            </select>
          </label>
          <button type="button" className="button secondary" id="load-legacy">
            Preview selected quiz
          </button>
        </details>,
      ),
    preview: (panel: HTMLElement, rows: Preview[]) =>
      paint(
        panel,
        rows.map((row) => <PreviewQuestion key={row.index} {...row} />),
      ),
  }
}
export function mount(root: HTMLElement) {
  return start(root, editor(root))
}
