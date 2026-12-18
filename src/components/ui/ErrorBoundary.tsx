import React from 'react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message || 'An unexpected error occurred.' };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-[#FAF7F2] p-6">
          <div className="w-full max-w-lg rounded-2xl border border-[#E2D8C8] bg-[#FFFDF9] p-8">
            <h2 className="font-serif-display text-2xl font-semibold text-[#231B15]">
              Something went wrong
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-[#5E5044]">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-6 rounded-lg bg-[#231B15] px-4 py-2 text-sm font-medium text-white hover:bg-[#3A2E25]"
            >
              Reload SkillSwap
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
