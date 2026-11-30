import React from 'react';

interface AppErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  AppErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: unknown): AppErrorBoundaryState {
    const message =
      error instanceof Error
        ? error.message
        : typeof error === 'string'
          ? error
          : 'حدث خطأ غير متوقع أثناء تهيئة الواجهة.';
    return { hasError: true, errorMessage: message };
  }

  componentDidCatch(error: unknown, info: React.ErrorInfo): void {
    console.error('Observatory ErrorBoundary caught error:', error, info.componentStack);
  }

  private handleResetCacheAndReload = () => {
    try {
      window.localStorage.removeItem('egypt-dune-monitored-sites-v1');
    } catch {
      // Ignore storage access restrictions
    }
    window.location.reload();
  };

  private handleRetry = () => {
    this.setState({ hasError: false, errorMessage: '' });
  };

  render() {
    if (this.state.hasError) {
      return (
        <div
          dir="rtl"
          className="min-h-screen bg-[#0B0E14] text-slate-100 flex items-center justify-center p-6"
        >
          <div className="max-w-lg w-full bg-[#121722] border border-rose-500/40 rounded-lg p-6 space-y-4">
            <div className="space-y-1">
              <div className="text-xs font-mono text-rose-400">
                RUNTIME RECOVERY · استعادة تلقائية للواجهة
              </div>
              <h1 className="text-lg font-semibold text-slate-100">
                تعذر عرض واجهة مرصد الكثبان الرملية في هذه الجلسة
              </h1>
              <p className="text-xs text-slate-400 leading-relaxed">
                حدث خطأ غير متوقع أثناء تحميل البيانات أو الرسم في المتصفح. يمكنك إعادة المحاولة أو مسح السجل المخزن محلياً لإعادة التهيئة النظيفة.
              </p>
            </div>

            {this.state.errorMessage && (
              <div
                dir="ltr"
                className="p-3 bg-[#090D14] border border-[#252F42] rounded text-xs font-mono text-rose-300 break-words text-left"
              >
                {this.state.errorMessage}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={this.handleRetry}
                className="px-4 py-2 text-xs font-semibold bg-amber-500 text-slate-950 rounded hover:bg-amber-400 transition-colors"
              >
                إعادة المحاولة
              </button>
              <button
                type="button"
                onClick={this.handleResetCacheAndReload}
                className="px-4 py-2 text-xs font-medium bg-[#181F2D] text-slate-200 border border-[#2A364C] rounded hover:border-rose-400/60 transition-colors"
              >
                مسح الذاكرة المحلية وإعادة التحميل
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
