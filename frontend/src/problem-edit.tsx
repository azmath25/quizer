import { mount as bind } from '@controller/problem-edit'
import { workspace } from './workspace'
import { Field, Heading, Select, TextArea } from './controls'
import { ArrowLeft, Copy, Plus, X } from 'lucide-react'

type EditProps = {
  m: { title: string; subject: string; difficulty: string; tags: string[]; bankVisibility: string }
  c: { statementLatex: string; defaultPoints: number }
  g: { acceptedAnswers: string[]; tolerance: number; explanationLatex: string; rubricLatex: string }
  mode: string
  readOnly: boolean
  initial: { problemId?: string; revisionNumber?: number }
}
type Binding = { name: string; type: string }
function Form({ m, c, g, mode, initial, readOnly }: EditProps) {
  return (
    <>
      <div className="tabs mobile-editor-tabs" role="tablist" aria-label="Problem editor">
        <button type="button" role="tab" aria-selected="true" data-editor-tab="edit">
          Edit
        </button>
        <button type="button" role="tab" aria-selected="false" data-editor-tab="preview">
          Preview
        </button>
      </div>
      <form id="problem-form">
        <div className="editor-grid" data-tab="edit">
          <div className="editor-panel">
            <section className="panel stack">
              <h2>Problem</h2>
              <div className="form-grid">
                <Field label="Title" name="title" required maxLength={200} defaultValue={m.title} />
                <Select
                  label="Response type"
                  name="mode"
                  defaultValue={mode}
                  options={{ choice: 'Multiple choice', auto: 'Short answer', manual: 'Written response' }}
                />
                <Field label="Subject" name="subject" defaultValue={m.subject} maxLength={80} />
                <Field label="Difficulty" name="difficulty" defaultValue={m.difficulty} maxLength={40} />
              </div>
              <TextArea
                label="Statement · LaTeX supported"
                name="statementLatex"
                defaultValue={c.statementLatex}
                required
                maxLength={30000}
                rows={7}
              />
              <Field
                label="Default points"
                name="defaultPoints"
                type="number"
                min="0.00000001"
                step="any"
                max={1000}
                required
                defaultValue={c.defaultPoints}
              />
              <div id="choice-area">
                <h3>Choices</h3>
                <p className="muted small">Select the correct answer or mark responses yourself.</p>
                <label className="check"><input id="manual-choice" name="correct" type="radio" value="" disabled={readOnly} />Teacher marked</label>
                <div className="choice-edit-list" />
                <button type="button" className="button ghost" id="add-choice">
                  <Plus size={16} />
                  Add choice
                </button>
              </div>
              <div id="auto-area" className="stack">
                <TextArea
                  label="Accepted answers · one per line"
                  name="acceptedAnswers"
                  defaultValue={g.acceptedAnswers.join('\n')}
                  maxLength={15000}
                  rows={3}
                />
                <Field
                  label="Numeric tolerance"
                  name="tolerance"
                  type="number"
                  defaultValue={g.tolerance}
                  min={0}
                  max={1}
                  step="any"
                />
                <p className="muted small">
                  Equivalent arithmetic such as 0.5 and 1/2 is accepted. Choose written response for proofs or
                  symbolic answers.
                </p>
              </div>
              <div id="manual-area">
                <p className="notice">Teachers mark written responses after submission.</p>
              </div>
              <TextArea
                label="Solution · shown according to quiz release settings"
                name="explanationLatex"
                defaultValue={g.explanationLatex}
                maxLength={30000}
                rows={4}
              />
              <TextArea
                label="Marking rubric · teachers only"
                name="rubricLatex"
                defaultValue={g.rubricLatex}
                maxLength={30000}
                rows={3}
              />
            </section>
            <section className="panel stack">
              <h2>Images</h2>
              <Select
                label="Add image to"
                name="imageTarget"
                options={{ question: 'Statement / choices', solution: 'Solution / rubric' }}
              />
              <Field
                label="Image file · up to 4 MB"
                id="problem-image"
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
              />
              <div className="image-list" id="image-list" />
              <div data-image-status="" role="status" aria-live="polite" />
            </section>
            <section className="panel stack">
              <h2>Problem bank</h2>
              <Field
                label="Tags · comma separated"
                name="tags"
                defaultValue={m.tags.join(', ')}
                maxLength={732}
              />
              <Select
                label="Sharing"
                name="bankVisibility"
                defaultValue={m.bankVisibility}
                options={{ private: 'Private · only you', teachers: 'Shared with teachers' }}
              />
              <p className="muted small">
                Other teachers can reuse a shared problem. Only you can edit the original.
              </p>
            </section>
          </div>
          <aside className="panel editor-preview">
            <div className="panel-title">
              <h2>Preview</h2>
            </div>
            <div id="problem-preview" />
          </aside>
        </div>
        <div className="editor-actions">
          <span className="save-state" id="save-state" role="status" aria-live="polite" aria-atomic="true">
            {initial.problemId ? 'Saved revision ' + initial.revisionNumber : 'New problem'}
          </span>
          <div className="actions">
            <button type="submit" className="button primary" disabled={readOnly}>
              Save problem
            </button>
          </div>
        </div>
        <div data-message="" />
      </form>
    </>
  )
}
export function problemView(root: HTMLElement) {
  const view = workspace()
  let sequence = 0
  return {
    page(title: string, quizId: string | null, own: boolean) {
      view.paint(
        root,
        <>
          <Heading title={title} detail="Save a reusable problem with its answer, points and images.">
            <a
              className="qx-btn qx-plain"
              href={quizId ? 'upload.html?id=' + encodeURIComponent(quizId) : 'problems.html'}
            >
              <ArrowLeft />
              {quizId ? 'Return to quiz editor' : 'Problem bank'}
            </a>
          </Heading>
          {!own && (
            <div className="notice">
              <p>This shared problem belongs to another teacher.</p>
              <button type="button" className="qx-btn" id="fork">
                <Copy />
                Make an editable copy
              </button>
            </div>
          )}
          <div id="editor" />
        </>,
      )
    },
    form(node: HTMLElement, props: EditProps) {
      view.paint(node, <Form {...props} />)
    },
    choices(
      node: HTMLElement,
      rows: { id: string; textLatex: string }[],
      correct: string,
      readOnly: boolean,
    ) {
      // Force a fresh uncontrolled group after restore, even with the same IDs.
      const key = ++sequence
      view.paint(
        node,
        rows.map((o, i) => (
          <div className="choice-editor" key={key + ':' + o.id}>
            <input
              type="radio"
              name="correct"
              defaultChecked={correct === o.id}
              value={o.id}
              aria-label={'Choice ' + (i + 1) + ' is correct'}
              disabled={readOnly}
            />
            <textarea
              data-choice={o.id}
              aria-label={'Choice ' + (i + 1)}
              maxLength={10000}
              defaultValue={o.textLatex}
              disabled={readOnly}
            />
            <button
              type="button"
              className="icon-button"
              data-remove={o.id}
              aria-label={'Remove choice ' + (i + 1)}
              disabled={readOnly || rows.length <= 2}
            >
              <X size={16} />
            </button>
          </div>
        )),
      )
    },
    images(node: HTMLElement, rows: Binding[], images: Record<string, string>, readOnly: boolean) {
      view.paint(
        node,
        rows.map((a) => (
          <div className="image-row" key={a.type + ':' + a.name}>
            {images[a.name] && <img src={images[a.name]} alt={a.name} referrerPolicy="no-referrer" />}
            <code>{'\\includegraphics{' + a.name + '}'}</code>
            {!readOnly && (
              <>
                <button
                  type="button"
                  className="button ghost small"
                  data-insert={a.name}
                  data-target={a.type}
                >
                  Insert
                </button>
                <button
                  type="button"
                  className="button ghost small"
                  data-remove-image={a.name}
                  data-image-kind={a.type}
                >
                  Remove link
                </button>
              </>
            )}
          </div>
        )),
      )
    },
  }
}
export function mount(root: HTMLElement, session: Session) {
  return bind(root, session, problemView(root))
}
