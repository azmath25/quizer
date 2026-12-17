import { useState } from 'react'
import { Copy, FileUp, Printer } from 'lucide-react'
import { Heading } from './controls'
import { show } from './shared'
const sample = String.raw`\quiztitle{Algebra practice}
\quizdescription{Equations and short proofs}
\quizsubject{Algebra}
\quizdifficulty{Intermediate}
\quiztime{20}

\begin{problem}[points=2]
What is $2^3$?
\begin{choices}
\choice $6$
\correctchoice $8$
\choice $9$
\end{choices}
\begin{solution}
$2^3 = 2\cdot2\cdot2 = 8$.
\end{solution}
\end{problem}

\begin{problem}[points=3,tolerance=0.000001]
Solve $2x=3$.
\answer{3/2}
\accepted{1.5}
\end{problem}

\begin{problem}[points=5]
Prove that the sum of two odd integers is even.
\begin{solution}
Write the integers as $2a+1$ and $2b+1$.
\end{solution}
\end{problem}`
const examples = [
  ['algebra.tex', 'Algebra source'],
  ['starter.tex', 'Mixed source'],
  ['triangle.png', 'Triangle image'],
  ['exam-format.tex', 'Exam-class source'],
]
function Guide() {
  const [notice, report] = useState('')
  async function copy() {
    try {
      await navigator.clipboard.writeText(sample)
      report('Source copied.')
    } catch {
      report('Select the source below and copy it manually.')
    }
  }
  return (
    <div className="qx-screen qx-guide">
      <Heading title="LaTeX guide" detail="Prepare a quiz for import.">
        <a className="qx-btn" href="upload.html">
          <FileUp />
          Import a quiz
        </a>
        <button type="button" className="qx-btn qx-plain" id="print-guide" onClick={() => window.print()}>
          <Printer />
          Print / Save PDF
        </button>
      </Heading>
      <div className="workspace-grid">
        <div className="stack">
          <section className="panel stack">
            <div className="section-head">
              <h2>Supported quiz format</h2>
              <button className="qx-btn qx-plain" onClick={copy}>
                <Copy />
                Copy source
              </button>
            </div>
            <p className="muted">
              Upload your TeX source, preview the problems and import a private draft. You can skip
              compilation.
            </p>
            {notice && <span role="status">{notice}</span>}
            <pre>
              <code>{sample}</code>
            </pre>
          </section>
          <section className="panel stack">
            <h2>Images</h2>
            <p>
              Upload PNG, JPEG, WebP or GIF files alongside your source. Refer to a file by its exact name.
            </p>
            <pre>
              <code>{'\\includegraphics{triangle.png}'}</code>
            </pre>
            <p className="muted small">
              Maximum 4 MB and 16 megapixels per image. GIFs use their first frame. Export TikZ diagrams as
              images before import.
            </p>
          </section>
          <section className="panel stack">
            <h2>Other supported structures</h2>
            <p>
              Use <code>exercise</code> environments, exam-class <code>{'questions / \\question'}</code> or a
              top-level <code>{'enumerate / \\item'}</code> list. Nested lists stay with their parent problem.
            </p>
            <p className="muted small">
              External TeX files, package execution, shell commands and custom macro definitions are
              unsupported. Check the preview for errors.
            </p>
          </section>
        </div>
        <aside className="stack">
          <section className="panel stack">
            <h2>Marking</h2>
            <ul>
              <li>
                Use one <code>{'\\correctchoice'}</code> for a multiple-choice answer.
              </li>
              <li>
                Use <code>{'\\answer'}</code> for an automatic short-answer key and{' '}
                <code>{'\\accepted'}</code> for alternatives.
              </li>
              <li>Teachers mark open problems without a key.</li>
              <li>
                Automatic marking supports fractions and numeric expressions. Use written responses for
                proofs.
              </li>
            </ul>
          </section>
          <section className="panel stack">
            <h2>Math notation</h2>
            <p>
              Use <code>$...$</code> or <code>{'\\(...\\)'}</code> for inline math and{' '}
              <code>{'\\[...\\]'}</code> for display math.
            </p>
          </section>
          <section className="panel stack">
            <h2>Examples</h2>
            {examples.map(([file, label]) => (
              <a key={file} className="button secondary" href={'examples/' + file} download>
                {label}
              </a>
            ))}
          </section>
        </aside>
      </div>
    </div>
  )
}
export function mount(root: HTMLElement) {
  show(root, <Guide />)
}
