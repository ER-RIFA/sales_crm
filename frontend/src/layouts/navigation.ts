export type AppModule =
  | 'dashboard'
  | 'companies'
  | 'deals'
  | 'pipeline'
  | 'collaborators'
  | 'activity'
  | 'reports'

export const APP_NAVIGATION: Array<{ id: AppModule; label: string }> = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'companies', label: 'Companies' },
  { id: 'deals', label: 'Deals' },
  { id: 'pipeline', label: 'Pipeline' },
  { id: 'collaborators', label: 'Collaborators' },
  { id: 'activity', label: 'Activity' },
  { id: 'reports', label: 'Reports' },
]
