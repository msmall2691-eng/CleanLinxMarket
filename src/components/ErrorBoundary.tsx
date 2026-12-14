import React from 'react';
import firebaseConfig from '../../firebase-applet-config.json';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
  isQuotaError: boolean;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '', isQuotaError: false };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    const raw = error?.message || 'An unexpected error occurred.';
    const isQuotaError = raw.toLowerCase().includes('quota exceeded');
    return {
      hasError: true,
      message: raw,
      isQuotaError,
    };
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const upgradeUrl = `https://console.firebase.google.com/project/${firebaseConfig.projectId}/firestore/databases/${firebaseConfig.firestoreDatabaseId}/data?openUpgradeDialog=true`;

    return (
      <div className="min-h-screen bg-canvas text-ink flex items-center justify-center p-6">
        <div className="max-w-lg w-full bg-surface border border-line rounded-3xl p-8 space-y-5 shadow-lg">
          <div className="space-y-2">
            <p className="text-xs font-mono font-semibold text-[#DC2626] dark:text-red-400">Connection Notice</p>
            <h1 className="font-display text-2xl font-bold tracking-tight text-ink">
              {this.state.isQuotaError
                ? 'Daily database quota reached'
                : 'Something interrupted your session'}
            </h1>
            <p className="text-sm text-ink-secondary leading-relaxed">
              {this.state.isQuotaError
                ? 'This project hit the free daily Firestore quota. Quotas reset at midnight Pacific time, or you can upgrade the database plan directly in Firebase.'
                : 'Your last request could not be completed. You can reload the workspace safely without losing saved records.'}
            </p>
          </div>

          {this.state.isQuotaError && (
            <a
              href={upgradeUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center justify-center px-4 py-2.5 text-sm font-semibold text-cta-ink bg-cta rounded-xl hover:bg-cta-hover transition-colors"
            >
              Open Firestore Quota Settings
            </a>
          )}

          <div className="pt-3 border-t border-line-soft flex items-center justify-between gap-4">
            <button
              type="button"
              onClick={() => this.setState({ hasError: false, message: '', isQuotaError: false })}
              className="px-5 py-2.5 text-sm font-semibold text-cta-ink bg-cta rounded-xl hover:bg-[#1E293B] active:scale-[0.98] transition-all cursor-pointer"
            >
              Return to Linx
            </button>
          </div>
        </div>
      </div>
    );
  }
}
