import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import {AppErrorBoundary} from './components/AppErrorBoundary.tsx';
import './index.css';

declare global {
  interface Window {
    __DUNE_APP_MOUNTED__?: boolean;
  }
}

const rootEl = document.getElementById('root');
if (rootEl) {
  try {
    createRoot(rootEl).render(
      <AppErrorBoundary>
        <App />
      </AppErrorBoundary>
    );
    window.__DUNE_APP_MOUNTED__ = true;
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    rootEl.innerHTML = `<div dir="rtl" style="min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0B0E14;color:#f1f5f9;padding:24px;font-family:system-ui,sans-serif"><div style="max-width:520px;width:100%;background:#121722;border:1px solid rgba(244,63,94,.4);border-radius:8px;padding:20px"><div style="font-size:16px;font-weight:600;margin-bottom:8px">تعذر تشغيل واجهة المرصد</div><div style="font-size:13px;color:#94a3b8;margin-bottom:12px">${msg.replace(/</g, '&lt;')}</div><button onclick="try{localStorage.removeItem('egypt-dune-monitored-sites-v1')}catch(e){}location.reload()" style="background:#f59e0b;color:#020617;border:none;border-radius:6px;padding:8px 14px;font-size:12px;font-weight:600;cursor:pointer">مسح الذاكرة وإعادة التحميل</button></div></div>`;
  }
}

