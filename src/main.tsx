import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { AppErrorBoundary } from './components/AppErrorBoundary.tsx';
import './index.css';

declare global {
  interface Window {
    __DUNE_APP_MOUNTED__?: boolean;
    __DUNE_CLEAR_AND_RELOAD__?: () => void;
    __DUNE_BOOT_ERRORS__?: Array<{ title: string; detail: string }>;
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('vite:preloadError', (event) => {
    const retryKey = '__dune_preload_retry__';
    let shouldReloadOnce = false;
    try {
      const lastRetryAt = Number(window.sessionStorage?.getItem(retryKey) ?? '0');
      if (!Number.isFinite(lastRetryAt) || Date.now() - lastRetryAt > 15000) {
        window.sessionStorage?.setItem(retryKey, String(Date.now()));
        shouldReloadOnce = true;
      }
    } catch {
      // If sessionStorage is blocked, do not suppress the error — let lazyWithRetry/ErrorBoundary surface it
      shouldReloadOnce = false;
    }
    if (shouldReloadOnce) {
      event.preventDefault();
      window.location.reload();
    }
  });
}

const rootEl = document.getElementById('root');
if (rootEl) {
  try {
    createRoot(rootEl).render(
      <AppErrorBoundary>
        <App />
      </AppErrorBoundary>
    );
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    rootEl.innerHTML = `<div dir="rtl" style="min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0B0E14;color:#f1f5f9;padding:24px;font-family:system-ui,sans-serif"><div style="max-width:520px;width:100%;background:#121722;border:1px solid rgba(244,63,94,.4);border-radius:8px;padding:20px"><div style="font-size:16px;font-weight:600;margin-bottom:8px">تعذر تشغيل واجهة المرصد</div><div style="font-size:13px;color:#94a3b8;margin-bottom:12px">${msg.replace(/</g, '&lt;')}</div><button onclick="if(window.__DUNE_CLEAR_AND_RELOAD__){window.__DUNE_CLEAR_AND_RELOAD__()}else{location.reload()}" style="background:#f59e0b;color:#020617;border:none;border-radius:6px;padding:8px 14px;font-size:12px;font-weight:600;cursor:pointer">مسح الذاكرة وإعادة التحميل</button></div></div>`;
  }
}
