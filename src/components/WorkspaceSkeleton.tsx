export function WorkspaceSkeleton() {
  return (
    <div role="status" className="min-h-dvh bg-canvas p-4 md:p-8">
      <span className="sr-only">Loading your workspace…</span>
      <div aria-hidden="true" className="mx-auto max-w-6xl rounded-2xl bg-surface-solid p-6 space-y-6">
        <div className="flex justify-between">
          <div className="w-1/4 h-6 rounded bg-surface-muted" />
          <div className="w-24 h-8 rounded-lg bg-accent-soft" />
        </div>
        <div className="space-y-3 motion-safe:animate-pulse">
          <div className="h-28 bg-surface-muted rounded-xl" />
          {[1,2,3,4].map(key => <div className="h-14 bg-surface-subtle rounded-lg" key={key} />)}
        </div>
      </div>
    </div>
  );
}
