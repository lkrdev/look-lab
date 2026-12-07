(async function bootLookLabPreview() {
  const rootEl = document.getElementById('root');
  const stageEl = document.getElementById('preview-stage');
  const dockMount = document.getElementById('preview-dock-mount');
  if (!rootEl || !stageEl || !dockMount) return;

  const params = new URLSearchParams(window.location.search);
  const labPath = params.get('lab');
  const adminSpecPath = params.get('admin');
  const hideDock = params.get('dock') === '0';

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  const statusResp = await fetch('/api/status').then((r) => r.json()).catch(() => ({ status: { authenticated: false } }));
  const status = statusResp.status || { authenticated: false };

  if (adminSpecPath) {
    const specResp = await fetch(`/api/spec?path=${encodeURIComponent(adminSpecPath)}`).then((r) => r.json());
    if (!specResp.ok || !specResp.spec) {
      rootEl.replaceChildren(el('p', 'll-card-desc', `Failed to load spec for Admin Preview: ${specResp.error || 'Unknown'}`));
      return;
    }
    const spec = specResp.spec;
    const adminConfig = {
      schemaVersion: '1.0',
      title: `${spec.branding?.portalTitle || 'LookLab'} — Admin Console (Preview)`,
      subtitle: `Optional Admin-Only Extension Preview (${spec.looker?.projectId || 'lab'}_admin::lab_admin)`,
      orgName: spec.branding?.orgName || 'Workshop',
      adminProjectId: `${spec.looker?.projectId || 'lab'}_admin`,
      adminApplicationName: 'lab_admin',
      targetProjectId: spec.looker?.projectId || 'lab',
      artifactNamespace: spec.branding?.artifactNamespace || 'lab_progress',
      branchPrefix: spec.branding?.branchPrefix || 'lab/',
      defaultHideDisabled: true,
      cohorts: [
        { groupId: '101', label: 'Developers (Group 101)', track: 'developer' },
        { groupId: '102', label: 'Explorers (Group 102)', track: 'consumer' },
      ],
      labs: (spec.labs || []).map((lab) => ({
        id: lab.id,
        shortTitle: lab.shortTitle,
        badgeText: lab.badgeText,
        track: lab.track,
        tier: lab.tier,
        tasks: (lab.tasks || []).map((t, idx) => ({
          id: t.id,
          numberLabel: t.numberLabel,
          title: t.title,
          points: t.tier === 'stretch' ? 0 : Number(t.points || 0),
          tier: t.tier === 'stretch' ? 'stretch' : 'core',
        })),
      })),
    };

    const allTasks = adminConfig.labs.flatMap((l) => l.tasks);
    const makeCompleted = (ids) => {
      const m = {};
      ids.forEach((id, i) => {
        m[id] = { passedAt: new Date(Date.now() - (20 - i * 3) * 60000).toISOString(), summary: 'Verified' };
      });
      return m;
    };
    const scoreMap = (completed) => {
      const out = {};
      for (const lab of adminConfig.labs) {
        const core = lab.tasks.filter((t) => t.tier !== 'stretch');
        const stretch = lab.tasks.filter((t) => t.tier === 'stretch');
        const coreEarned = core.reduce((s, t) => s + (completed[t.id] ? t.points : 0), 0);
        const corePossible = core.reduce((s, t) => s + t.points, 0);
        out[lab.id] = {
          labId: lab.id,
          coreEarned,
          corePossible,
          corePct: corePossible > 0 ? Math.round((coreEarned / corePossible) * 100) : 0,
          stretchCompleted: stretch.filter((t) => completed[t.id]).length,
          stretchTotal: stretch.length,
          completedTaskIds: lab.tasks.filter((t) => completed[t.id]).map((t) => t.id),
        };
      }
      return out;
    };

    const sampleRows = [
      {
        name: 'Alex Rivera',
        email: 'alex.rivera@example-corp.com',
        grp: '101',
        status: 'active',
        done: allTasks.map((t) => t.id),
        dev: ['dev-alex-rivera-a1b2'],
        shared: ['lab/alex_rivera'],
        feedback: allTasks[0]
          ? {
              [allTasks[0].id]: {
                rating: 'up',
                note: 'Concept visual and comprehension check made the setup super clear.',
                updatedAt: new Date(Date.now() - 900000).toISOString(),
              },
            }
          : {},
      },
      {
        name: 'Jordan Lee',
        email: 'jordan.lee@example-corp.com',
        grp: '101',
        status: 'active',
        done: allTasks.filter((t) => t.tier !== 'stretch').map((t) => t.id),
        dev: ['dev-jordan-lee-c3d4'],
        shared: [],
        feedback: allTasks[1]
          ? {
              [allTasks[1].id]: {
                rating: 'down',
                note: 'Took a moment to find the chart type selector on the Explore toolbar.',
                updatedAt: new Date(Date.now() - 600000).toISOString(),
              },
            }
          : {},
      },
      {
        name: 'Sam Patel',
        email: 'sam.patel@example-corp.com',
        grp: '102',
        status: 'active',
        done: (adminConfig.labs[0]?.tasks || []).slice(0, 3).map((t) => t.id),
        dev: [],
        shared: [],
        feedback: allTasks[0]
          ? {
              [allTasks[0].id]: {
                rating: 'up',
                updatedAt: new Date(Date.now() - 400000).toISOString(),
              },
            }
          : {},
      },
      { name: 'Taylor Chen', email: 'taylor.chen@example-corp.com', grp: '102', status: 'pending_invite', done: [], dev: [], shared: [], feedback: {} },
    ].map((r, i) => {
      const completed = makeCompleted(r.done);
      return {
        userId: String(1001 + i),
        displayName: r.name,
        email: r.email,
        emailDomain: 'example-corp.com',
        cohortLabels: [r.grp === '101' ? 'Developers (Group 101)' : 'Explorers (Group 102)'],
        cohortGroupIds: [r.grp],
        isDeveloperCohort: r.grp === '101',
        accountStatus: r.status,
        createdAt: new Date(Date.now() - 86400000).toISOString(),
        loggedInAt: r.status === 'active' ? new Date(Date.now() - 7200000).toISOString() : null,
        api3KeyCount: i === 0 ? 1 : 0,
        personalFolderId: String(2000 + i),
        portalOpened: r.done.length > 0,
        firstOpenedAt: r.done.length > 0 ? new Date(Date.now() - 3600000).toISOString() : null,
        lastSeenAt: r.done.length > 0 ? new Date(Date.now() - 300000).toISOString() : null,
        lastCheckpointAt: r.done.length > 0 ? new Date(Date.now() - 300000).toISOString() : null,
        workflowMode: r.done.length > 0 ? 'web_ide' : null,
        completedTasks: completed,
        taskFeedback: r.feedback,
        labScores: scoreMap(completed),
        devBranches: r.dev,
        sharedBranches: r.shared,
      };
    });

    window.__LOOKLAB_PREVIEW__ = { enabled: true, lookerBaseUrl: status.lookerBaseUrl || '', spec };
    window.__LOOKLAB_ADMIN_PREVIEW__ = {
      enabled: true,
      config: adminConfig,
      mockSnapshot: {
        fetchedAt: new Date().toISOString(),
        adminDisplayName: status.displayName || 'Preview Admin',
        adminEmail: '',
        config: adminConfig,
        resolvedCohorts: [
          { groupId: '101', label: 'Developers (Group 101)', track: 'developer', userCount: 2 },
          { groupId: '102', label: 'Explorers (Group 102)', track: 'consumer', userCount: 2 },
        ],
        participants: sampleRows,
        totalArtifactCount: 3,
        warnings: ['Preview mode showing sample cohort data. Deploy as an isolated LookML project to read live Looker cohorts.'],
      },
    };

    if (!hideDock) {
      const dock = el('div', 'll-dock');
      const navGrp = el('div', 'll-dock-group');
      const back = el('a', 'll-dock-btn', '← Gallery');
      back.href = '/';
      navGrp.appendChild(back);
      const learnerLink = el('a', 'll-dock-btn', 'Switch to Learner Portal');
      learnerLink.href = `/?lab=${encodeURIComponent(adminSpecPath)}`;
      navGrp.appendChild(learnerLink);
      dock.appendChild(navGrp);
      dockMount.replaceChildren(dock);
    }

    const adminScript = document.createElement('script');
    adminScript.src = '/looklab-admin-preview-runtime.bundle.js';
    document.body.appendChild(adminScript);
    return;
  }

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
        const btnRow = el('div', 'll-card-actions');
        btnRow.style.display = 'flex';
        btnRow.style.flexWrap = 'wrap';
        btnRow.style.gap = '8px';
        const btn = el('a', 'll-card-btn', 'Launch Local Preview');
        btn.href = `/?lab=${encodeURIComponent(item.specPath)}`;
        btnRow.appendChild(btn);
        const adminBtn = el('a', 'll-card-btn', 'Preview Admin Console');
        adminBtn.style.background = '#f8fafc';
        adminBtn.style.color = '#334155';
        adminBtn.style.border = '1px solid #cbd5e1';
        adminBtn.href = `/?admin=${encodeURIComponent(item.specPath)}`;
        btnRow.appendChild(adminBtn);
        card.appendChild(btnRow);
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

  if (!hideDock) {
    buildDock();
  }

  const runtimeScript = document.createElement('script');
  runtimeScript.src = '/looklab-preview-runtime.bundle.js';
  document.body.appendChild(runtimeScript);
})();
