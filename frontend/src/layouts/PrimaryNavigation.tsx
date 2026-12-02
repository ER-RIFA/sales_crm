import { type ReactNode } from 'react'
import { APP_NAVIGATION, type AppModule } from './navigation'

function AppModuleIcon({ module }: { module: AppModule }) {
  let contents: ReactNode = null
  switch (module) {
    case 'dashboard':
      contents = (
        <>
          <rect x="3" y="3" width="8" height="8" rx="1.5" />
          <rect x="13" y="3" width="8" height="5" rx="1.5" />
          <rect x="13" y="10" width="8" height="11" rx="1.5" />
          <rect x="3" y="13" width="8" height="8" rx="1.5" />
        </>
      )
      break
    case 'companies':
      contents = (
        <>
          <path d="M3 21h18M5 21V5l7-2v18M19 21V9l-7-2" />
          <path d="M8 7h1m-1 4h1m-1 4h1m6-2h1m-1 4h1" />
        </>
      )
      break
    case 'deals':
      contents = (
        <>
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
          <path d="M14 2v6h6M8 13h8m-8 4h8" />
        </>
      )
      break
    case 'pipeline':
      contents = (
        <>
          <path d="M3 5h18l-7 8v5l-4 3v-8z" />
          <path d="M7 8h10m-7 3h4" />
        </>
      )
      break
    case 'collaborators':
      contents = (
        <>
          <circle cx="9" cy="8" r="3" />
          <path d="M3 20v-1a6 6 0 0 1 12 0v1zM16 5.2a3 3 0 0 1 0 5.6m2 3.2a5 5 0 0 1 3 4.6V20h-3" />
        </>
      )
      break
    case 'activity':
      contents = <path d="M3 12h4l3-8 4 16 3-8h4" />
      break
    case 'reports':
      contents = (
        <>
          <path d="M4 20V10m8 10V4m8 16v-7" />
          <path d="M2 20h20" />
        </>
      )
      break
  }

  return (
    <svg
      aria-hidden="true"
      className="h-5 w-5 shrink-0"
      fill="none"
      focusable="false"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="1.8"
      viewBox="0 0 24 24"
    >
      {contents}
    </svg>
  )
}

export function PrimaryNavigation({
  activeModule,
  onNavigate,
}: {
  activeModule: AppModule
  onNavigate: (module: AppModule) => void
}) {
  return (
    <nav aria-label="Primary navigation" className="space-y-1">
      {APP_NAVIGATION.map((item) => {
        const isActive = activeModule === item.id
        return (
          <button
            aria-current={isActive ? 'page' : undefined}
            className={`relative flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm transition focus:outline-none focus:ring-4 focus:ring-sage/20 ${
              isActive
                ? 'bg-fog font-medium text-ink-black before:absolute before:bottom-2 before:left-0 before:top-2 before:w-0.5 before:rounded-full before:bg-sage'
                : 'text-graphite hover:bg-fog hover:text-ink-black'
            }`}
            key={item.id}
            onClick={() => onNavigate(item.id)}
            type="button"
          >
            <AppModuleIcon module={item.id} />
            <span>{item.label}</span>
          </button>
        )
      })}
    </nav>
  )
}

export function ModulePlaceholder({ module }: { module: Exclude<AppModule, 'dashboard'> }) {
  const moduleInfo = APP_NAVIGATION.find((item) => item.id === module)
  const title = moduleInfo?.label ?? 'Workspace'

  return (
    <section
      aria-labelledby="module-placeholder-heading"
      className="rounded-2xl border border-slate-200 bg-white px-6 py-12 text-center shadow-sm sm:px-10"
    >
      <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-50 text-blue-700">
        <AppModuleIcon module={module} />
      </div>
      <p className="mt-6 text-sm font-semibold text-blue-700">CRM workspace</p>
      <h1
        className="mt-2 text-2xl font-bold tracking-tight text-slate-900"
        id="module-placeholder-heading"
      >
        {title}
      </h1>
      <p className="mx-auto mt-3 max-w-lg text-sm leading-6 text-slate-600">
        The {title.toLowerCase()} module is being implemented and is not functional yet.
      </p>
    </section>
  )
}
