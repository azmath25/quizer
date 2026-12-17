import { Tabs } from './shared'
import { ShieldCheck } from 'lucide-react'
import { mount as bind } from '@controller/admin'
import { workspace } from './workspace'
import { Heading, Field, Select } from './controls'

const tabs = { users: 'Users', activity: 'Activity', content: 'Content', jobs: 'Processing jobs' }
type Tab = keyof typeof tabs

function Filters({ tab, actorId }: { tab: Tab; actorId?: string }) {
  switch (tab) {
    case 'users':
      return (
        <Field
          label="Email starts with"
          type="search"
          name="search"
          placeholder="Search accounts…"
          maxLength={200}
        />
      )
    case 'activity':
      return (
        <>
          <Select
            label="Filter by"
            name="kind"
            options={{
              actorId: 'Account ID',
              actorRoleAtTime: 'Role at the time',
              quizId: 'Quiz ID',
              actionName: 'Action name',
            }}
          />
          <Field
            label="Filter value"
            name="value"
            defaultValue={actorId}
            placeholder="Blank = all activity"
            maxLength={128}
          />
        </>
      )
    case 'content':
      return (
        <>
          <Select label="Content" name="kind" options={{ quizzes: 'Quizzes', problems: 'Problems' }} />
          <Field label="Owner account ID (optional)" name="ownerId" maxLength={128} />
          <Select label="State" name="lifecycle" options={{ active: 'Active', trashed: 'Trash' }} />
        </>
      )
    case 'jobs':
      return (
        <Select
          label="Job status"
          name="status"
          options={{
            failed: 'Failed',
            running: 'Running',
            queued: 'Queued',
            succeeded: 'Completed',
            cancelled: 'Cancelled',
          }}
        />
      )
  }
}

export function adminView(root: HTMLElement) {
  const view = workspace()
  return {
    page() {
      view.paint(
        root,
        <>
          <Tabs label="Administration" tabs={tabs} selected="users" />
          <Heading title="Administration" detail="Manage access and inspect recorded activity." />
          <div className="admin-intro">
            <ShieldCheck size={18} aria-hidden="true" />
            Activity records show saved actions and server timestamps. Response details remain on each
            attempt.
          </div>
          <div data-message="" />
          <section className="panel" id="admin-panel" />
        </>,
      )
    },
    panel(node: HTMLElement, tab: Tab, actorId?: string) {
      view.release(node)
      view.paint(
        node,
        <>
          <form className="toolbar">
            <Filters tab={tab} actorId={actorId} />
            <button className="button primary">
              {tab === 'users' ? 'Search' : tab === 'jobs' ? 'Refresh' : 'Apply'}
            </button>
          </form>
          {tab === 'activity' ? <div className="history-feed" /> : <div id={tab + '-list'} />}
        </>,
      )
    },
  }
}
export function mount(root: HTMLElement, session: Session) {
  return bind(root, session, adminView(root))
}
