import React from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './components/App';
import stylesText from './styles.css';

function mount(): void {
  if (!document.getElementById('looklab-companion-styles')) {
    const styleEl = document.createElement('style');
    styleEl.id = 'looklab-companion-styles';
    styleEl.textContent = stylesText;
    document.head.appendChild(styleEl);
  }

  let container = document.getElementById('root') || document.getElementById('looklab-root');
  if (!container) {
    container = document.createElement('div');
    container.id = 'looklab-root';
    document.body.appendChild(container);
  }

  createRoot(container).render(<App />);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', mount);
} else {
  mount();
}
