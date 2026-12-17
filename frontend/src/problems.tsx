import { Tabs } from './shared'
import { Plus, Sparkles, Upload } from 'lucide-react'
import { mount as bind } from '@controller/problems'
import { workspace } from './workspace'
import { Heading, Field, Select } from './controls'

export function bankView(root: HTMLElement) {
  const view = workspace()
  return {
    page(allowAI: boolean) {
      view.paint(
        root,
        <>
          <Tabs
            label="Problem bank"
            tabs={{ mine: 'My problems', shared: 'Shared with teachers', trash: 'Trash' }}
            selected="mine"
          />
          <Heading
            title="Problem bank"
            detail="Build quizzes from saved problems. Each selection keeps its chosen revision."
          >
            {allowAI && (
              <a className="button secondary" href="ai.html?mode=job&target=bank">
                <Sparkles size={16} aria-hidden="true" />
                Extract with AI
              </a>
            )}
            <a className="button secondary" href="upload.html?bank=1">
              <Upload size={16} aria-hidden="true" />
              Import problems
            </a>
            <a className="button primary" href="problem-edit.html">
              <Plus size={16} aria-hidden="true" />
              New problem
            </a>
          </Heading>
          <form className="toolbar qx-toolbar">
            <Field
              label="Search"
              name="q"
              type="search"
              placeholder="Title, tag, subject or text…"
              maxLength={200}
            />
            <Field label="Subject" name="subject" placeholder="Any subject" maxLength={80} />
            <Select
              label="Sort"
              name="sort"
              options={{ new: 'Newest', old: 'Oldest', title: 'Title A–Z', difficulty: 'Difficulty' }}
            />
            <label className="check">
              <input type="checkbox" name="starred" /> Starred only
            </label>
            <button className="button primary">Apply</button>
          </form>
          <div className="filter-bar" id="filter-bar" hidden />
          <div data-message="" />
          <div className="bank-layout">
            <div className="bank-main">
              <div className="grid" id="bank-list" />
            </div>
            <aside className="selection-panel" id="selection-panel" aria-label="Selected problems" hidden />
          </div>
        </>,
      )
    },
  }
}
export function mount(root: HTMLElement, session: Session) {
  return bind(root, session, bankView(root))
}
