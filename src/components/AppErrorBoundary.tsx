import React from 'react';
import { isChunkLoadError } from '../utils/lazyWithRetry.ts';
import { clearAllObservatoryStorage } from '../utils/sessionPersistence.ts';

interface AppErrorBoundaryProps {
  children: React.ReactNode;
  compact?: boolean;
  titleAr?: string;
}

interface AppErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
  isChunkError: boolean;
}

export class AppErrorBoundary extends React.Component<
  AppErrorBoundaryProps,
  AppErrorBoundaryState
> {
  constructor(props: AppErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, errorMessage: '', isChunkError: false };
  }

  static getDerivedStateFromError(error: unknown): AppErrorBoundaryState {
    const message =
      error instanceof Error
        ? error.message
        : typeof error === 'string'
          ? error
          : 'حدث خطأ غير متوقع أثناء تهيئة الواجهة.';
    return {
      hasError: true,
      errorMessage: message,
      isChunkError: isChunkLoadError(error),
    };
  }

  componentDidCatch(error: unknown, info: React.ErrorInfo): void {
    console.error('Observatory ErrorBoundary caught error:', error, info.componentStack);
    if (typeof window !== 'undefined') {
      (window as Window & { __DUNE_APP_MOUNTED__?: boolean }).__DUNE_APP_MOUNTED__ = true;
    }
  }

  private handleResetCacheAndReload = () => {
    clearAllObservatoryStorage();
    window.location.reload();
  };

  private handleRetry = () => {
    if (this.state.isChunkError) {
      window.location.reload();
      return;
    }
    this.setState({ hasError: false, errorMessage: '', isChunkError: false });
  };

  render() {
    if (this.state.hasError) {
      const containerClass = this.props.compact
        ? 'bg-[#121722] border border-rose-500/40 rounded-lg p-6 flex items-center justify-center'
        : 'min-h-screen bg-[#0B0E14] text-slate-100 flex items-center justify-center p-6';

      return (
        <div dir="rtl" className={containerClass} data-testid="app-error-recovery">
          <div className="max-w-lg w-full bg-[#121722] border border-rose-500/40 rounded-lg p-6 space-y-4">
            <div className="space-y-1">
              <div className="text-xs text-rose-400">
                {this.state.isChunkError
                  ? 'تعذر تحميل إحدى حزم الواجهة (ChunkLoadError)'
                  : 'استعادة تلقائية للواجهة'}
              </div>
              <h2 className="text-lg font-semibold text-slate-100">
                {this.props.titleAr ??
                  (this.state.isChunkError
                    ? 'تم تحديث إصدار المرصد أو انقطع تحميل هذه الوحدة'
                    : 'تعذر عرض واجهة مرصد الكثبان الرملية في هذه الجلسة')}
              </h2>
              <p className="text-xs text-slate-400 leading-relaxed">
                {this.state.isChunkError
                  ? 'قد يحدث هذا عند تبديل الحساب أو تحديث النسخة على الخادم. اضغط «إعادة المحاولة» أو «مسح الجلسة وإعادة التحميل» لجلب الحزم المحدثة فوراً.'
                  : 'حدث خطأ غير متوقع أثناء تحميل البيانات أو الرسم في المتصفح. يمكنك إعادة المحاولة أو مسح السجل المخزن محلياً لإعادة التهيئة النظيفة.'}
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
                {this.state.isChunkError ? 'تحديث وإعادة المحاولة' : 'إعادة المحاولة'}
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
