import { useState } from 'react'
import { ArrowRight, Eye, EyeOff } from 'lucide-react'
import { safeReturnURL } from '@app/core/navigation.js'
import { go } from '@app/core/router.js'
import {
  loginWithGoogle,
  loginWithEmail,
  resetPassword,
  createAccount,
  errorMessage,
} from '@app/firebase-client.js'
import { show } from './shared'
import { Diagram } from './diagram'
function Login({ to }: { to: string }) {
  const [mode, set] = useState('login'),
    [pending, busy] = useState(false),
    [error, fail] = useState(''),
    [sent, done] = useState(false),
    [visible, toggle] = useState(false)
  const login = mode === 'login',
    reset = mode === 'reset'
  function change(next: string) {
    set(next)
    fail('')
    done(false)
    toggle(false)
  }
  async function submit(form?: FormData) {
    if (pending) return
    busy(true)
    fail('')
    done(false)
    const field = (name: string) => String(form?.get(name) || '')
    try {
      if (!form) await loginWithGoogle()
      else if (reset) {
        await resetPassword(field('email'))
        done(true)
        return
      } else if (login) await loginWithEmail(field('email'), field('password'))
      else await createAccount(field('name'), field('email'), field('password'))
      await go(to, { replace: true })
    } catch (e) {
      fail(errorMessage(e))
    } finally {
      busy(false)
    }
  }
  return (
    <section className="qx-auth qx-screen">
      <div className="qx-art">
        <Diagram />
      </div>
      <div className="qx-auth-body">
        <h1>{login ? 'Sign in' : reset ? 'Reset your password' : 'Create an account'}</h1>
        <p>
          {login
            ? 'Continue to your quizzes and results.'
            : reset
              ? 'Enter your email to receive a reset link.'
              : 'New accounts start with student access.'}
        </p>
        {error && (
          <div role="alert" className="notice error">
            {error}
          </div>
        )}
        {sent && (
          <div role="status" className="notice success">
            If that account exists, a password reset link has been sent.
          </div>
        )}
        {!reset && (
          <>
            <button disabled={pending} id="google" className="qx-btn qx-plain" onClick={() => submit()}>
              <strong>G</strong>Continue with Google
            </button>
            <div className="qx-or">or use email</div>
          </>
        )}
        <form
          className="auth-form"
          key={mode}
          onSubmit={(e) => {
            e.preventDefault()
            void submit(new FormData(e.currentTarget))
          }}
        >
          {!login && !reset && (
            <label>
              Name
              <input autoComplete="name" required name="name" maxLength={100} />
            </label>
          )}
          <label>
            Email address
            <input required type="email" autoComplete="email" name="email" maxLength={254} />
          </label>
          {!reset && (
            <div>
              <label htmlFor="qx-password">Password</label>
              <div className="qx-password">
                <input
                  id="qx-password"
                  name="password"
                  required
                  type={visible ? 'text' : 'password'}
                  autoComplete={login ? 'current-password' : 'new-password'}
                  minLength={login ? undefined : 8}
                />
                <button
                  type="button"
                  onClick={() => toggle(!visible)}
                  aria-label={visible ? 'Hide password' : 'Show password'}
                >
                  {visible ? <EyeOff /> : <Eye />}
                </button>
              </div>
            </div>
          )}
          {login && (
            <button
              type="button"
              disabled={pending}
              className="qx-link"
              id="reset"
              onClick={() => change('reset')}
            >
              Forgot password?
            </button>
          )}
          <button disabled={pending} type="submit" className="qx-btn primary">
            {pending ? 'Please wait…' : login ? 'Sign in' : reset ? 'Send reset link' : 'Create account'}
            <ArrowRight />
          </button>
        </form>
        <div>
          {login ? 'New here? ' : ''}
          <button
            id="switch"
            disabled={pending}
            className="qx-link"
            onClick={() => change(login ? 'register' : 'login')}
          >
            {login ? 'Create an account' : 'Back to sign in'}
          </button>
        </div>
      </div>
    </section>
  )
}
export function mount(root: HTMLElement, s: Session) {
  const dest = safeReturnURL(new URLSearchParams(location.search).get('returnTo'))
  if (s.user) return go(dest, { replace: true })
  show(root, <Login to={dest} />)
}
