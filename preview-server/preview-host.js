(async function bootLookLabPreview() {
  const rootEl = document.getElementById('root');
  const stageEl = document.getElementById('preview-stage');
  const dockMount = document.getElementById('preview-dock-mount');
  if (!rootEl || !stageEl || !dockMount) return;

  const params = new URLSearchParams(window.location.search);
  const labPath = params.get('lab');

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  const statusResp = await fetch('/api/status').then((r) => r.json()).catch(() => ({ status: { authenticated: false } }));
  const status = statusResp.status || { authenticated: false };

  if (!labPath) {
    const labsResp = await fetch('/api/labs').then((r) => r.json()).catch(() => ({ labs: [] }));
    const labs = Array.isArray(labsResp.labs) ? labsResp.labs : [];

    const wrap = el('div', 'll-gallery');
    const header = el('div', 'll-gallery-header');
    const left = el('div');
    left.appendChild(el('h1', 'll-gallery-title', 'LookLab — Local Preview Gallery'));
    left.appendChild(
      el(
        'p',
        'll-gallery-sub',
        'Preview Looker Lab Companion extensions locally with viewport presets, role simulation, and live Looker API 4.0 proxying before deploying to Looker.'
      )
    );
    header.appendChild(left);

    const statusText = status.authenticated
      ? `Connected: ${status.displayName} (${status.authMode} · ${status.lookerBaseUrl})`
      : `Offline Preview Mode (${status.error || 'Run looker-cli session login --oauth for Live API checks'})`;
    header.appendChild(el('div', `ll-status-pill ${status.authenticated ? '' : 'offline'}`, statusText));
    wrap.appendChild(header);

    const grid = el('div', 'll-gallery-grid');
    if (labs.length === 0) {
      grid.appendChild(el('p', 'll-card-desc', 'No labs found under labs/ or examples/.'));
    } else {
      for (const item of labs) {
        const card = el('article', 'll-card');
        const meta = el('div', 'll-card-meta');
        meta.appendChild(el('span', 'll-chip', item.group));
        meta.appendChild(el('span', 'll-chip neutral', `${item.labCount} lab(s) · ${item.checkpointCount} checkpoints`));
        card.appendChild(meta);
        card.appendChild(el('h2', 'll-card-title', item.portalTitle));
        card.appendChild(
          el(
            'p',
            'll-card-desc',
            `${item.portalSubtitle || item.orgName} — Model: ${item.modelName}/${item.exploreName}`
          )
        );
        const btn = el('a', 'll-card-btn', 'Launch Local Preview');
        btn.href = `/?lab=${encodeURIComponent(item.specPath)}`;
        card.appendChild(btn);
        grid.appendChild(card);
      }
    }
    wrap.appendChild(grid);
    rootEl.replaceChildren(wrap);
    return;
  }

  const specResp = await fetch(`/api/spec?path=${encodeURIComponent(labPath)}`).then((r) => r.json());
  if (!specResp.ok || !specResp.spec) {
    rootEl.replaceChildren(el('p', 'll-card-desc', `Failed to load lab spec: ${specResp.error || 'Unknown error'}`));
    return;
  }

  const apiLogs = [];
  let inspectorOpen = false;
  let inspectorEl = null;

  function renderInspector() {
    if (!inspectorOpen) {
      if (inspectorEl) {
        inspectorEl.remove();
        inspectorEl = null;
      }
      return;
    }
    if (!inspectorEl) {
      inspectorEl = el('div', 'll-inspector');
      dockMount.appendChild(inspectorEl);
    }
    inspectorEl.replaceChildren();
    const hdr = el('div', 'll-inspector-row');
    hdr.appendChild(el('strong', '', `Looker API 4.0 Proxy Log (${apiLogs.length})`));
    hdr.appendChild(el('span', '', status.authenticated ? status.lookerBaseUrl : 'offline fallback'));
    inspectorEl.appendChild(hdr);
    for (const log of apiLogs.slice(-25).reverse()) {
      const row = el('div', 'll-inspector-row');
      row.appendChild(el('span', '', `${log.method} ${log.path}`));
      row.appendChild(
        el(
          'span',
          log.ok ? 'll-inspector-ok' : 'll-inspector-err',
          `${log.status} · ${log.durationMs}ms`
        )
      );
      inspectorEl.appendChild(row);
    }
  }

  window.__LOOKLAB_PREVIEW__ = {
    enabled: true,
    lookerBaseUrl: status.lookerBaseUrl || '',
    spec: specResp.spec,
    roleOverride: params.get('role') || 'auto',
    checkpointMode: status.authenticated ? 'live' : 'mock_pass',
    onApiLog: (entry) => {
      apiLogs.push(entry);
      if (inspectorOpen) renderInspector();
    },
  };

  function buildDock() {
    const dock = el('div', 'll-dock');

    const navGrp = el('div', 'll-dock-group');
    const back = el('a', 'll-dock-btn', '← Gallery');
    back.href = '/';
    navGrp.appendChild(back);
    dock.appendChild(navGrp);

    const vpGrp = el('div', 'll-dock-group');
    vpGrp.appendChild(el('span', 'll-dock-label', 'Viewport'));
    const vps = [
      { id: 'full', label: 'Ultrawide', width: '' },
      { id: 'desktop', label: '1600px', width: '1600px' },
      { id: 'laptop', label: '1280px', width: '1280px' },
      { id: 'mobile', label: '420px', width: '420px' },
    ];
    const vpBtns = [];
    for (const vp of vps) {
      const b = el('button', `ll-dock-btn ${vp.id === 'full' ? 'active' : ''}`, vp.label);
      b.type = 'button';
      b.addEventListener('click', () => {
        stageEl.style.maxWidth = vp.width;
        stageEl.classList.toggle('vp-constrained', Boolean(vp.width));
        vpBtns.forEach((x) => x.classList.remove('active'));
        b.classList.add('active');
      });
      vpBtns.push(b);
      vpGrp.appendChild(b);
    }
    dock.appendChild(vpGrp);

    const roleGrp = el('div', 'll-dock-group');
    roleGrp.appendChild(el('span', 'll-dock-label', 'Role'));
    const roles = [
      { id: 'auto', label: 'Auto' },
      { id: 'developer', label: 'Developer' },
      { id: 'consumer', label: 'Consumer' },
    ];
    const roleBtns = [];
    for (const r of roles) {
      const b = el(
        'button',
        `ll-dock-btn ${window.__LOOKLAB_PREVIEW__.roleOverride === r.id ? 'active' : ''}`,
        r.label
      );
      b.type = 'button';
      b.addEventListener('click', () => {
        window.__LOOKLAB_PREVIEW__.roleOverride = r.id;
        window.dispatchEvent(new Event('looklab-preview-update'));
        roleBtns.forEach((x) => x.classList.remove('active'));
        b.classList.add('active');
      });
      roleBtns.push(b);
      roleGrp.appendChild(b);
    }
    dock.appendChild(roleGrp);

    const chkGrp = el('div', 'll-dock-group');
    chkGrp.appendChild(el('span', 'll-dock-label', 'Checks'));
    const modes = [
      { id: 'live', label: 'Live API' },
      { id: 'mock_pass', label: 'Mock Pass' },
      { id: 'mock_fail', label: 'Mock Fail' },
    ];
    const modeBtns = [];
    for (const m of modes) {
      const b = el(
        'button',
        `ll-dock-btn ${window.__LOOKLAB_PREVIEW__.checkpointMode === m.id ? 'active' : ''}`,
        m.label
      );
      b.type = 'button';
      b.addEventListener('click', () => {
        window.__LOOKLAB_PREVIEW__.checkpointMode = m.id;
        modeBtns.forEach((x) => x.classList.remove('active'));
        b.classList.add('active');
      });
      modeBtns.push(b);
      chkGrp.appendChild(b);
    }
    dock.appendChild(chkGrp);

    const logGrp = el('div', 'll-dock-group');
    const logBtn = el('button', 'll-dock-btn', 'API Log');
    logBtn.type = 'button';
    logBtn.addEventListener('click', () => {
      inspectorOpen = !inspectorOpen;
      logBtn.classList.toggle('active', inspectorOpen);
      renderInspector();
    });
    logGrp.appendChild(logBtn);
    dock.appendChild(logGrp);

    dockMount.replaceChildren(dock);
  }

  buildDock();

  const runtimeScript = document.createElement('script');
  runtimeScript.src = '/looklab-preview-runtime.bundle.js';
  document.body.appendChild(runtimeScript);
})();
