import { Info } from 'lucide-react'

const sections = {
  '/super-admin/plans': {
    eyebrow: 'PLATFORM · BILLING',
    title: 'Plans & Credits',
    description: 'Manage platform plans, credit packages, and subscriptions.',
  },
  '/super-admin/apps': {
    eyebrow: 'PLATFORM · INTEGRATIONS',
    title: 'Apps Catalog',
    description: 'Manage integrations offered to company workspaces.',
  },
  '/super-admin/settings': {
    eyebrow: 'PLATFORM · CONFIGURATION',
    title: 'Platform Settings',
    description: 'Manage platform-wide defaults and safety controls.',
  },
  '/super-admin/support': {
    eyebrow: 'PLATFORM · SUPPORT',
    title: 'Support',
    description: 'Review and respond to company support requests.',
  },
}

export function SuperAdminWorkspacePage({ path }) {
  const section = sections[path] || sections['/super-admin/plans']

  return <>
    <div className="page-heading">
      <div>
        <p className="eyebrow">{section.eyebrow}</p>
        <h1>{section.title}</h1>
        <p className="page-description">{section.description}</p>
      </div>
    </div>
    <div className="wizard-info" role="status">
      <Info size={15} />
      The workflow reference marks this panel as inferred. Live records and actions are not connected, so no sample data is shown.
    </div>
    <section className="panel module-content">
      <div className="module-content-icon"><Info size={21} /></div>
      <h2>{section.title} is not connected</h2>
      <p>This panel will show workspace data when its platform workflow is implemented.</p>
    </section>
  </>
}
