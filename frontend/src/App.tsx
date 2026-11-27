const apiBaseUrl = import.meta.env.VITE_API_BASE_URL || '/api'

function App() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-6 text-slate-900">
      <section className="rounded-2xl border border-slate-200 bg-white p-10 text-center shadow-sm">
        <p className="mb-3 text-sm font-semibold uppercase tracking-[0.2em] text-blue-700">
          Sales CRM
        </p>
        <h1 className="text-3xl font-bold tracking-tight">Your sales workspace starts here</h1>
        <p className="mt-3 text-slate-600">Frontend is running.</p>
        <a
          className="mt-6 inline-flex rounded-lg bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800"
          href={`${apiBaseUrl}/health`}
        >
          Check backend health
        </a>
      </section>
    </main>
  )
}

export default App
