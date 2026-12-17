import { useState, type FormEvent } from 'react'
import { loginURL } from '@app/core/navigation.js'
import { api } from '@app/services/api.js'
import { show, encode } from './shared'
import { Heading, TextArea } from './controls'
import { Send, CheckCircle2 } from 'lucide-react'
function Access({ quiz, token, signedIn }: { quiz: Quiz; token: string; signedIn: boolean }) {
  const [busy, setBusy] = useState(false),
    [outcome, setOutcome] = useState(''),
    [error, setError] = useState('')
  const id = quiz.quizId || quiz.id
  async function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const message = new FormData(event.currentTarget).get('message')
    setBusy(true)
    setError('')
    try {
      const result = await api<{ accessStatus: string }>('requestQuizAccess', { quizId: id, token, message })
      setOutcome(
        result.accessStatus === 'approved'
          ? 'You already have access.'
          : 'Your request is awaiting teacher approval.',
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Request failed. Try again.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="narrow qx-screen">
      <Heading title="Request quiz access" />
      <section className="panel stack">
        <div>
          <h2>{quiz.title}</h2>
          <p className="muted">By {quiz.ownerDisplayName}</p>
        </div>
        {outcome ? (
          <>
            <p role="status" className="notice success">
              <CheckCircle2 size={16} /> {outcome}
            </p>
            <a className="qx-btn" href={'quiz.html?id=' + encode(id)}>
              View quiz
            </a>
          </>
        ) : (
          <>
            <p>The teacher must approve your request before you can start.</p>
            {signedIn ? (
              <form className="stack" onSubmit={apply}>
                <TextArea label="Message to the teacher (optional)" name="message" maxLength={500} rows={4} />
                {error && (
                  <p className="notice error" role="alert">
                    {error}
                  </p>
                )}
                <button className="qx-btn" disabled={busy}>
                  <Send />
                  {busy ? 'Requesting…' : 'Request access'}
                </button>
              </form>
            ) : (
              <a className="qx-btn" href={loginURL()}>
                Sign in to request access
              </a>
            )}
          </>
        )}
      </section>
    </div>
  )
}
export async function mount(root: HTMLElement, session: Session) {
  const token = new URLSearchParams(location.search).get('token')
  if (!token) throw Error('This access link is incomplete.')
  const quiz = await api<Quiz>('resolveJoinLink', { token })
  if (root.isConnected) show(root, <Access quiz={quiz} token={token} signedIn={!!session.user} />)
}
