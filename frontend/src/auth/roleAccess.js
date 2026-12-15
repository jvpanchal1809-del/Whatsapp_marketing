export const roleHomePaths = {
  SUPER_ADMIN: '/super-admin',
  COMPANY_OWNER: '/dashboard',
  COMPANY_ADMIN: '/dashboard',
  MARKETING_MANAGER: '/dashboard',
  CAMPAIGN_APPROVER: '/campaigns',
  ANALYST: '/reports',
  READ_ONLY: '/dashboard',
  AGENT: '/inbox',
}

export const roleLabels = {
  SUPER_ADMIN: 'Super Admin',
  COMPANY_OWNER: 'Company owner',
  COMPANY_ADMIN: 'Company admin',
  MARKETING_MANAGER: 'Marketing Manager',
  CAMPAIGN_APPROVER: 'Campaign Approver',
  ANALYST: 'Analyst',
  READ_ONLY: 'Read-Only User',
  AGENT: 'Agent',
}

const rolePaths = {
  SUPER_ADMIN: [
    '/super-admin',
    '/super-admin/companies',
    '/super-admin/conversations',
    '/super-admin/plans',
    '/super-admin/apps',
    '/super-admin/settings',
    '/super-admin/support',
    '/security',
  ],
  COMPANY_OWNER: ['*'],
  COMPANY_ADMIN: ['*'],
  MARKETING_MANAGER: ['*'],
  CAMPAIGN_APPROVER: ['/dashboard', '/campaigns', '/templates', '/reports', '/security'],
  ANALYST: ['/dashboard', '/campaigns', '/reports', '/security'],
  READ_ONLY: ['/dashboard', '/campaigns', '/contacts', '/reports', '/security'],
  AGENT: ['/inbox', '/contacts', '/crm', '/conversations', '/email-inbox', '/security'],
}

export function getRoleHomePath(role) {
  return roleHomePaths[role] || '/login'
}

export function canAccessPath(role, path) {
  const allowedPaths = rolePaths[role] || []
  return allowedPaths.includes('*') || allowedPaths.includes(path)
}
