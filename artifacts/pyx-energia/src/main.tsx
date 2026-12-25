import { createRoot } from 'react-dom/client';
import { inject } from '@vercel/analytics';
import { captureAgentCode, isStatementPath } from '@/lib/agent';
import { initTracking } from '@/lib/tracking';

import App from './App';
import { ErrorBoundary } from '@/components/error-boundary';

import './index.css';

captureAgentCode();
// O link do extrato do agente é secreto: nenhum rastreador roda nessa página.
if (!isStatementPath(window.location.pathname)) {
  inject();
  initTracking();
}

createRoot(document.getElementById('root')!, {
  // Keeps caught errors off reportError(), which would raise the dev overlay.
  onCaughtError: (error, errorInfo) => {
    console.error(error, errorInfo.componentStack);
  },
}).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>,
);
