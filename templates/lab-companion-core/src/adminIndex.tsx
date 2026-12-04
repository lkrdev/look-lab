import React from 'react';
import { createRoot } from 'react-dom/client';
import { AdminApp } from './admin/AdminApp';
import adminStylesText from './admin/admin.css';

function mount(): void {
  if (!document.getElementById('looklab-admin-styles')) {
    const styleEl = document.createElement('style');
    styleEl.id = 'looklab-admin-styles';
    styleEl.textContent = adminStylesText;
    document.head.appendChild(styleEl);
  }

  let container = document.getElementById('root') || document.getElementById('looklab-admin-root');
  if (!container) {
    container = document.createElement('div');
    container.id = 'looklab-admin-root';
    document.body.appendChild(container);
  }

  createRoot(container).render(<AdminApp />);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', mount);
} else {
  mount();
}
