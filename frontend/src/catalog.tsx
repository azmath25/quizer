import { useState } from 'react'
import { Search } from 'lucide-react'
import { Collection, Empty, QuizTile, show, Tabs } from './shared'
function Catalog({ signed }: { signed: boolean }) {
  const [view, switchView] = useState('public'),
    [filter, search] = useState<Record<string, string>>({})
  const isPublic = view === 'public'
  const params = { limit: 12, ...(isPublic ? filter : {}) }
  return (
    <div className="qx-screen">
      {signed && (
        <Tabs
          label="Quiz collections"
          tabs={{ public: 'Public quizzes', available: 'Available to me' }}
          selected={view}
          select={switchView}
        />
      )}
      <header className="qx-heading">
        <h1>Quizzes</h1>
      </header>
      <form
        hidden={!isPublic}
        className="qx-filter"
        onSubmit={(e) => {
          e.preventDefault()
          search(
            Object.fromEntries(
              [...new FormData(e.currentTarget)].map(([k, v]) => [k, String(v).trim()]).filter(([, v]) => v),
            ),
          )
        }}
        onReset={() => search({})}
      >
        <label>
          <span>Title starts with</span>
          <input type="search" name="search" placeholder="Search quiz titles…" maxLength={200} />
        </label>
        <label>
          <span>Subject</span>
          <input name="subject" placeholder="Any subject" maxLength={80} />
        </label>
        <button className="qx-btn" type="submit">
          <Search />
          Search
        </button>
        {!!Object.keys(filter).length && (
          <button type="reset" className="qx-link">
            Clear
          </button>
        )}
      </form>
      <Collection<Quiz>
        key={view + JSON.stringify(params)}
        action={isPublic ? 'listPublicQuizzes' : 'listAvailableQuizzes'}
        params={params}
        empty={
          <Empty
            title={isPublic ? 'No matching quizzes' : 'No approved quizzes yet'}
            detail={isPublic ? 'Try another title or subject.' : 'Approved quizzes will appear here.'}
          />
        }
      >
        {(rows) => (
          <>
            <p role="status" id="catalog-status">
              {rows.length} {rows.length === 1 ? 'quiz' : 'quizzes'} shown
            </p>
            <div id="quiz-list" className="qx-tiles">
              {rows.map((q) => (
                <QuizTile key={q.quizId || q.id} q={q} />
              ))}
            </div>
          </>
        )}
      </Collection>
    </div>
  )
}
export function mount(root: HTMLElement, s: Session) {
  show(root, <Catalog signed={!!s.user} />)
}
