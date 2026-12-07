import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpDown,
  Award,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  EyeOff,
  Filter,
  GitBranch,
  KeyRound,
  Loader2,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  ThumbsDown,
  ThumbsUp,
  Users,
  X,
} from 'lucide-react';
import { BAKED_ADMIN_CONFIG } from 'virtual:admin-config';
import type {
  AccountActivationStatus,
  AdminConsoleConfig,
  AdminDashboardSnapshot,
  AdminParticipantRow,
} from '../schema/adminConfig';
import { buildShortTaskBadge, maskEmailAddress, sanitizeCsvCell } from '../schema/adminConfig';
import { initLookerBridge, type LookerBridge } from '../services/lookerApi';
import { AdminAccessDeniedError, fetchAdminDashboardSnapshot } from './adminApi';

declare global {
  interface Window {
    __LOOKLAB_ADMIN_PREVIEW__?: {
      enabled: boolean;
      config: AdminConsoleConfig;
      mockSnapshot?: AdminDashboardSnapshot;
    };
  }
}

function resolveAdminConfig(): AdminConsoleConfig | null {
  if (typeof window !== 'undefined' && window.__LOOKLAB_ADMIN_PREVIEW__?.config) {
    return window.__LOOKLAB_ADMIN_PREVIEW__.config;
  }
  return BAKED_ADMIN_CONFIG;
}

function formatShortTime(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function statusLabel(status: AccountActivationStatus): string {
  switch (status) {
    case 'active':
      return 'Activated';
    case 'pending_invite':
      return 'Invite Pending';
    case 'setup_expired':
      return 'Setup Expired';
    case 'disabled':
      return 'Disabled';
  }
}

type SortKey = 'name' | 'status' | 'total_score' | 'last_activity' | `lab:${string}`;

export const AdminApp: React.FC = () => {
  const config = useMemo(() => resolveAdminConfig(), []);
  const [bridge, setBridge] = useState<LookerBridge | null>(null);
  const [snapshot, setSnapshot] = useState<AdminDashboardSnapshot | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [accessDenied, setAccessDenied] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Filters & view controls
  const [selectedCohortId, setSelectedCohortId] = useState<string>('all');
  const [selectedDomain, setSelectedDomain] = useState<string>(() => config?.defaultEmailDomain || 'all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [hideDisabled, setHideDisabled] = useState<boolean>(() => config?.defaultHideDisabled ?? true);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [maskEmails, setMaskEmails] = useState<boolean>(true);
  const [funnelFilter, setFunnelFilter] = useState<{ taskId: string; mode: 'passed' | 'missing' } | null>(null);
  const [sortKey, setSortKey] = useState<SortKey>('total_score');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  const loadData = useCallback(
    async (activeBridge: LookerBridge, activeConfig: AdminConsoleConfig) => {
      setLoading(true);
      setAccessDenied(null);
      setLoadError(null);
      try {
        if (typeof window !== 'undefined' && window.__LOOKLAB_ADMIN_PREVIEW__?.mockSnapshot) {
          setSnapshot(window.__LOOKLAB_ADMIN_PREVIEW__.mockSnapshot);
          return;
        }
        const data = await fetchAdminDashboardSnapshot(activeBridge, activeConfig);
        setSnapshot(data);
      } catch (err) {
        if (err instanceof AdminAccessDeniedError) {
          setAccessDenied(err.message);
        } else {
          setLoadError(err instanceof Error ? err.message : 'Unable to load instructor telemetry.');
        }
      } finally {
        setLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    let mounted = true;
    (async () => {
      if (!config) {
        setLoadError('Admin console configuration is missing from this extension bundle.');
        setLoading(false);
        return;
      }
      try {
        const b = await initLookerBridge();
        if (!mounted) return;
        setBridge(b);
        await loadData(b, config);
      } catch (err) {
        if (mounted) {
          setLoadError(err instanceof Error ? err.message : 'Unable to initialize Looker Extension SDK.');
          setLoading(false);
        }
      }
    })();
    return () => {
      mounted = false;
    };
  }, [config, loadData]);

  // Base participants before domain/status/search/funnel filters (only respects hideDisabled + cohort)
  const cohortScopedParticipants = useMemo(() => {
    const all = snapshot?.participants ?? [];
    return all.filter((p) => {
      if (hideDisabled && p.accountStatus === 'disabled') return false;
      if (selectedCohortId !== 'all' && !p.cohortGroupIds.includes(selectedCohortId)) return false;
      return true;
    });
  }, [snapshot?.participants, hideDisabled, selectedCohortId]);

  // Auto-detect top email domains in the visible cohort for 1-click customer filtering
  const domainCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of cohortScopedParticipants) {
      if (!p.emailDomain) continue;
      counts.set(p.emailDomain, (counts.get(p.emailDomain) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 8);
  }, [cohortScopedParticipants]);

  // Participants scoped by cohort + domain + hideDisabled (used for KPIs & Funnel)
  const kpiParticipants = useMemo(() => {
    return cohortScopedParticipants.filter((p) => {
      if (selectedDomain !== 'all' && p.emailDomain !== selectedDomain) return false;
      return true;
    });
  }, [cohortScopedParticipants, selectedDomain]);

  // Roster table participants (also applies statusFilter, searchQuery, funnelFilter & sorting)
  const visibleParticipants = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = kpiParticipants.filter((p) => {
      if (statusFilter !== 'all' && p.accountStatus !== statusFilter) return false;
      if (funnelFilter) {
        const hasTask = Boolean(p.completedTasks[funnelFilter.taskId]);
        if (funnelFilter.mode === 'passed' && !hasTask) return false;
        if (funnelFilter.mode === 'missing' && (hasTask || p.accountStatus !== 'active')) return false;
      }
      if (q) {
        const haystack = [
          p.displayName,
          p.email,
          p.emailDomain,
          ...p.devBranches,
          ...p.sharedBranches,
          ...p.cohortLabels,
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });

    const totalCoreScore = (row: AdminParticipantRow) =>
      Object.values(row.labScores).reduce((sum, s) => sum + s.coreEarned, 0);

    return [...filtered].sort((a, b) => {
      let cmp = 0;
      if (sortKey === 'name') {
        cmp = a.displayName.localeCompare(b.displayName);
      } else if (sortKey === 'status') {
        cmp = a.accountStatus.localeCompare(b.accountStatus);
      } else if (sortKey === 'total_score') {
        cmp = totalCoreScore(a) - totalCoreScore(b) || a.displayName.localeCompare(b.displayName);
      } else if (sortKey === 'last_activity') {
        const ta = a.lastCheckpointAt || a.lastSeenAt || a.loggedInAt || '';
        const tb = b.lastCheckpointAt || b.lastSeenAt || b.loggedInAt || '';
        cmp = ta.localeCompare(tb);
      } else if (sortKey.startsWith('lab:')) {
        const lid = sortKey.slice(4);
        cmp = (a.labScores[lid]?.coreEarned ?? 0) - (b.labScores[lid]?.coreEarned ?? 0);
      }
      return sortDir === 'asc' ? cmp : -cmp;
    });
  }, [kpiParticipants, statusFilter, funnelFilter, searchQuery, sortKey, sortDir]);

  const kpiStats = useMemo(() => {
    const invited = kpiParticipants.length;
    const activated = kpiParticipants.filter((p) => p.accountStatus === 'active').length;
    const pendingOrExpired = kpiParticipants.filter(
      (p) => p.accountStatus === 'pending_invite' || p.accountStatus === 'setup_expired'
    ).length;
    const devModeEntered = kpiParticipants.filter(
      (p) => p.devBranches.length > 0 || p.sharedBranches.length > 0
    ).length;
    const totalStretchEarned = kpiParticipants.reduce(
      (sum, p) => sum + Object.values(p.labScores).reduce((s2, ls) => s2 + ls.stretchCompleted, 0),
      0
    );

    const perLab = (config?.labs ?? []).map((lab) => {
      const started = kpiParticipants.filter((p) => (p.labScores[lab.id]?.completedTaskIds.length ?? 0) > 0).length;
      const completed100 = kpiParticipants.filter(
        (p) => (p.labScores[lab.id]?.corePossible ?? 0) > 0 && p.labScores[lab.id]?.corePct === 100
      ).length;
      return { lab, started, completed100 };
    });

    return { invited, activated, pendingOrExpired, devModeEntered, totalStretchEarned, perLab };
  }, [kpiParticipants, config?.labs]);

  const feedbackSummary = useMemo(() => {
    const taskMap = new Map<string, { labTitle: string; taskBadge: string; taskTitle: string }>();
    for (const lab of config?.labs ?? []) {
      lab.tasks.forEach((t, idx) => {
        taskMap.set(t.id, {
          labTitle: lab.shortTitle,
          taskBadge: t.shortLabel || buildShortTaskBadge(t.numberLabel, idx),
          taskTitle: t.title,
        });
      });
    }

    const perTask: Record<string, { up: number; down: number }> = {};
    let totalUp = 0;
    let totalDown = 0;
    const entries: Array<{
      userId: string;
      displayName: string;
      email: string;
      taskId: string;
      taskBadge: string;
      taskTitle: string;
      labTitle: string;
      rating: 'up' | 'down';
      note?: string;
      updatedAt: string;
    }> = [];

    for (const p of kpiParticipants) {
      for (const [taskId, fb] of Object.entries(p.taskFeedback ?? {})) {
        if (!perTask[taskId]) perTask[taskId] = { up: 0, down: 0 };
        if (fb.rating === 'up') {
          perTask[taskId].up += 1;
          totalUp += 1;
        } else {
          perTask[taskId].down += 1;
          totalDown += 1;
        }
        const meta = taskMap.get(taskId);
        entries.push({
          userId: p.userId,
          displayName: p.displayName,
          email: p.email,
          taskId,
          taskBadge: meta?.taskBadge ?? taskId,
          taskTitle: meta?.taskTitle ?? taskId,
          labTitle: meta?.labTitle ?? '',
          rating: fb.rating,
          note: fb.note,
          updatedAt: fb.updatedAt,
        });
      }
    }
    entries.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return { perTask, totalUp, totalDown, entries };
  }, [kpiParticipants, config?.labs]);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir(key === 'name' || key === 'status' ? 'asc' : 'desc');
    }
  };

  const handleFunnelClick = (taskId: string) => {
    setFunnelFilter((cur) => {
      if (!cur || cur.taskId !== taskId) return { taskId, mode: 'passed' };
      if (cur.mode === 'passed') return { taskId, mode: 'missing' };
      return null;
    });
  };

  const handleExportCsv = () => {
    if (!config) return;
    const headers = [
      'Display Name',
      'Email',
      'Cohorts',
      'Account Status',
      'Last Login',
      'Portal Opened',
      'Workflow Mode',
      ...config.labs.flatMap((l) => [
        `${l.shortTitle} Core Score`,
        `${l.shortTitle} Core Possible`,
        `${l.shortTitle} Stretch Completed`,
      ]),
      'Dev Branches',
      'Shared Branches',
      'API3 Keys',
      'Last Checkpoint At',
      'Feedback Summary',
    ];

    const lines = [headers.map(sanitizeCsvCell).join(',')];
    for (const p of visibleParticipants) {
      const emailOut = maskEmails ? maskEmailAddress(p.email) : p.email;
      const fbSummary = Object.entries(p.taskFeedback ?? {})
        .map(([tid, fb]) => `${tid}:${fb.rating}${fb.note ? `(${fb.note})` : ''}`)
        .join('; ');
      const row = [
        p.displayName,
        emailOut,
        p.cohortLabels.join('; '),
        statusLabel(p.accountStatus),
        p.loggedInAt || '',
        p.portalOpened ? 'Yes' : 'No',
        p.workflowMode || '',
        ...config.labs.flatMap((l) => [
          p.labScores[l.id]?.coreEarned ?? 0,
          p.labScores[l.id]?.corePossible ?? 0,
          p.labScores[l.id]?.stretchCompleted ?? 0,
        ]),
        p.devBranches.join('; '),
        p.sharedBranches.join('; '),
        p.api3KeyCount,
        p.lastCheckpointAt || '',
        fbSummary,
      ];
      lines.push(row.map(sanitizeCsvCell).join(','));
    }

    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${config.targetProjectId}_participants_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  if (accessDenied) {
    return (
      <div className="adm-center-box">
        <ShieldAlert size={40} color="#c5221f" />
        <h2>Looker Administrator Access Required</h2>
        <p>{accessDenied}</p>
      </div>
    );
  }

  if (loadError && !snapshot) {
    return (
      <div className="adm-center-box">
        <AlertTriangle size={38} color="#b06000" />
        <h2>Unable to Load Admin Console</h2>
        <p>{loadError}</p>
      </div>
    );
  }

  if (loading && !snapshot) {
    return (
      <div className="adm-center-box">
        <Loader2 size={32} className="adm-spin" color="#1a73e8" />
        <h2>Loading Instructor Telemetry...</h2>
        <p>Verifying administrator permissions and reading live cohort scores from Looker.</p>
      </div>
    );
  }

  const labs = config?.labs ?? [];
  const activeDenominator = Math.max(kpiStats.activated, 1);

  return (
    <div className="adm-shell">
      <header className="adm-header">
        <div>
          <div className="adm-header-title-row">
            <span className="adm-shield-badge">
              <ShieldCheck size={13} />
              <span>Admin Only · Isolated Project</span>
            </span>
            <h1>{config?.title || 'LookLab Admin Console'}</h1>
          </div>
          <p className="adm-header-sub">
            {config?.subtitle}
            {snapshot ? ` · Signed in as ${snapshot.adminDisplayName} · Updated ${formatShortTime(snapshot.fetchedAt)}` : ''}
          </p>
        </div>

        <div className="adm-header-actions">
          <button
            type="button"
            className={`adm-btn ${maskEmails ? 'active' : ''}`}
            onClick={() => setMaskEmails((m) => !m)}
            title="Mask email addresses for classroom screen-sharing"
          >
            {maskEmails ? <Eye size={14} /> : <EyeOff size={14} />}
            <span>{maskEmails ? 'Reveal Emails' : 'Mask Emails'}</span>
          </button>
          <button type="button" className="adm-btn" onClick={handleExportCsv}>
            <Download size={14} />
            <span>Export CSV ({visibleParticipants.length})</span>
          </button>
          <button
            type="button"
            className="adm-btn primary"
            disabled={loading || !bridge || !config}
            onClick={() => bridge && config && loadData(bridge, config)}
          >
            <RefreshCw size={14} className={loading ? 'adm-spin' : ''} />
            <span>{loading ? 'Refreshing...' : 'Refresh Live Data'}</span>
          </button>
        </div>
      </header>

      {snapshot && snapshot.warnings.length > 0 && (
        <div className="adm-warning-banner">
          <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 1 }} />
          <div>{snapshot.warnings.join(' · ')}</div>
        </div>
      )}

      <section className="adm-filter-bar" aria-label="Participant filters">
        <div className="adm-filter-row">
          <span className="adm-filter-label">Cohort:</span>
          <button
            type="button"
            className={`adm-chip ${selectedCohortId === 'all' ? 'active' : ''}`}
            onClick={() => setSelectedCohortId('all')}
          >
            All Cohorts ({snapshot?.participants.filter((p) => !hideDisabled || p.accountStatus !== 'disabled').length ?? 0})
          </button>
          {(snapshot?.resolvedCohorts ?? []).map((c) => (
            <button
              key={c.groupId}
              type="button"
              className={`adm-chip ${selectedCohortId === c.groupId ? 'active' : ''}`}
              onClick={() => setSelectedCohortId(c.groupId)}
            >
              Group #{c.groupId} · {c.label}
            </button>
          ))}

          <label className="adm-toggle-label" style={{ marginLeft: 'auto' }}>
            <input
              type="checkbox"
              checked={hideDisabled}
              onChange={(e) => setHideDisabled(e.target.checked)}
            />
            <span>Hide Disabled Accounts</span>
          </label>
        </div>

        <div className="adm-filter-row">
          <span className="adm-filter-label">Domain:</span>
          <button
            type="button"
            className={`adm-chip ${selectedDomain === 'all' ? 'active' : ''}`}
            onClick={() => setSelectedDomain('all')}
          >
            All Domains ({cohortScopedParticipants.length})
          </button>
          {domainCounts.map(([domain, count]) => (
            <button
              key={domain}
              type="button"
              className={`adm-chip ${selectedDomain === domain ? 'active' : ''}`}
              onClick={() => setSelectedDomain(domain)}
            >
              @{domain} ({count})
            </button>
          ))}
        </div>

        <div className="adm-filter-row">
          <div className="adm-search-wrap">
            <Search size={14} className="adm-search-icon" />
            <input
              type="search"
              className="adm-search-input"
              placeholder="Search participant name, email, or branch..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>

          <select
            className="adm-select"
            aria-label="Filter by account status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="all">Account Status: All</option>
            <option value="active">Activated (Logged In)</option>
            <option value="pending_invite">Invite Pending</option>
            <option value="setup_expired">Setup Link Expired</option>
            <option value="disabled">Disabled</option>
          </select>

          {funnelFilter && (
            <button
              type="button"
              className="adm-chip active"
              onClick={() => setFunnelFilter(null)}
              title="Clear checkpoint filter"
            >
              <Filter size={12} />
              <span>
                Checkpoint {funnelFilter.taskId}: {funnelFilter.mode === 'passed' ? 'Passed' : 'Not Yet Passed (Active)'}
              </span>
              <X size={12} />
            </button>
          )}
        </div>
      </section>

      <section className="adm-kpi-grid" aria-label="Workshop KPI summary">
        <div className="adm-kpi-card">
          <div className="adm-kpi-top">
            <span>Accounts Activated</span>
            <Users size={15} color="#1a73e8" />
          </div>
          <div className="adm-kpi-value good">
            {kpiStats.activated} / {kpiStats.invited}
          </div>
          <div className="adm-kpi-sub">
            {kpiStats.invited > 0 ? `${Math.round((kpiStats.activated / kpiStats.invited) * 100)}% logged in` : 'No users matched'}
          </div>
        </div>

        <div className="adm-kpi-card">
          <div className="adm-kpi-top">
            <span>Pending / Expired Invites</span>
            <Clock size={15} color="#b06000" />
          </div>
          <div className={`adm-kpi-value ${kpiStats.pendingOrExpired > 0 ? 'warn' : 'good'}`}>
            {kpiStats.pendingOrExpired}
          </div>
          <div className="adm-kpi-sub">Users who have not completed account setup</div>
        </div>

        {kpiStats.perLab.map(({ lab, started, completed100 }) => (
          <div key={lab.id} className="adm-kpi-card">
            <div className="adm-kpi-top">
              <span>{lab.shortTitle}</span>
              <Award size={15} color="#137333" />
            </div>
            <div className="adm-kpi-value">
              {completed100} <span style={{ fontSize: 14, color: '#64748b', fontWeight: 600 }}>at 100%</span>
            </div>
            <div className="adm-kpi-sub">
              {started} of {kpiStats.activated} active users started (
              {kpiStats.activated > 0 ? Math.round((completed100 / kpiStats.activated) * 100) : 0}% full completion)
            </div>
          </div>
        ))}

        <div className="adm-kpi-card">
          <div className="adm-kpi-top">
            <span>Dev Mode Branches Created</span>
            <GitBranch size={15} color="#1a73e8" />
          </div>
          <div className="adm-kpi-value">{kpiStats.devModeEntered}</div>
          <div className="adm-kpi-sub">
            Clicked Create Developer Copy ({kpiStats.totalStretchEarned} stretch badges earned)
          </div>
        </div>
      </section>

      <section className="adm-funnel-section" aria-label="Checkpoint drop-off funnel">
        <div className="adm-section-head">
          <h2>Live Checkpoint Completion Funnel</h2>
          <span className="adm-section-hint">
            Click any checkpoint bar to filter the roster below (1st click: Passed · 2nd click: Active Users Not Yet Passed · 3rd click: Clear)
          </span>
        </div>

        <div className="adm-funnel-grid">
          {labs.map((lab) => (
            <div key={lab.id} className="adm-funnel-lab-card">
              <div className="adm-funnel-lab-title">
                <span>{lab.shortTitle}</span>
                <span style={{ fontSize: 11.5, color: '#64748b', fontWeight: 600 }}>
                  % of {kpiStats.activated} active
                </span>
              </div>
              {lab.tasks.map((t, idx) => {
                const passedCount = kpiParticipants.filter((p) => Boolean(p.completedTasks[t.id])).length;
                const pct = Math.min(100, Math.round((passedCount / activeDenominator) * 100));
                const isSelected = funnelFilter?.taskId === t.id;
                const fb = feedbackSummary.perTask[t.id];
                return (
                  <button
                    key={t.id}
                    type="button"
                    className={`adm-funnel-row ${isSelected ? 'selected' : ''}`}
                    onClick={() => handleFunnelClick(t.id)}
                  >
                    <div className="adm-funnel-row-top">
                      <span className="adm-funnel-row-name">
                        <strong>{t.shortLabel || buildShortTaskBadge(t.numberLabel, idx)}</strong> · {t.title}
                        {t.tier === 'stretch' ? ' (Stretch)' : ''}
                      </span>
                      <span className="adm-funnel-row-right">
                        {fb && (fb.up > 0 || fb.down > 0) && (
                          <span className="adm-funnel-fb-pills">
                            {fb.up > 0 && (
                              <span className="adm-fb-mini up" title={`${fb.up} Helpful vote(s)`}>
                                <ThumbsUp size={10} /> {fb.up}
                              </span>
                            )}
                            {fb.down > 0 && (
                              <span className="adm-fb-mini down" title={`${fb.down} Needs work vote(s)`}>
                                <ThumbsDown size={10} /> {fb.down}
                              </span>
                            )}
                          </span>
                        )}
                        <span className="adm-funnel-row-count">
                          {passedCount} / {kpiStats.activated} ({pct}%)
                        </span>
                      </span>
                    </div>
                    <div className="adm-bar-track">
                      <div
                        className={`adm-bar-fill ${t.tier === 'stretch' ? 'stretch' : pct >= 70 ? 'high' : ''}`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      </section>

      <section className="adm-feedback-section" aria-label="Learner step feedback">
        <div className="adm-section-head">
          <h2>Learner Step Feedback &amp; Friction Notes</h2>
          <div className="adm-feedback-totals">
            <span className="adm-fb-pill up">
              <ThumbsUp size={12} />
              <span>{feedbackSummary.totalUp} Helpful</span>
            </span>
            <span className="adm-fb-pill down">
              <ThumbsDown size={12} />
              <span>{feedbackSummary.totalDown} Needs Work</span>
            </span>
          </div>
        </div>

        {feedbackSummary.entries.length === 0 ? (
          <p className="adm-section-hint" style={{ margin: 0 }}>
            No learner step feedback recorded yet for the filtered cohort.
          </p>
        ) : (
          <div className="adm-table-scroll">
            <table className="adm-table">
              <thead>
                <tr>
                  <th>Step</th>
                  <th>Rating</th>
                  <th>Learner</th>
                  <th>Note</th>
                  <th>Submitted</th>
                </tr>
              </thead>
              <tbody>
                {feedbackSummary.entries.slice(0, 25).map((entry) => (
                  <tr key={`${entry.userId}-${entry.taskId}`}>
                    <td>
                      <div style={{ fontWeight: 700 }}>
                        {entry.taskBadge} · {entry.taskTitle}
                      </div>
                      <div style={{ fontSize: 11, color: '#64748b' }}>{entry.labTitle}</div>
                    </td>
                    <td>
                      <span className={`adm-fb-pill ${entry.rating}`}>
                        {entry.rating === 'up' ? <ThumbsUp size={11} /> : <ThumbsDown size={11} />}
                        <span>{entry.rating === 'up' ? 'Helpful' : 'Needs work'}</span>
                      </span>
                    </td>
                    <td>
                      <div className="adm-user-name">{entry.displayName}</div>
                      <div className="adm-user-email">
                        {maskEmails ? maskEmailAddress(entry.email) : entry.email || '(no email)'}
                      </div>
                    </td>
                    <td style={{ maxWidth: 420, color: entry.note ? 'var(--adm-text)' : 'var(--adm-muted)' }}>
                      {entry.note || '—'}
                    </td>
                    <td style={{ whiteSpace: 'nowrap', color: '#64748b' }}>{formatShortTime(entry.updatedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="adm-table-card" aria-label="Participant roster and scores">
        <div className="adm-table-header">
          <div>
            <h2 style={{ margin: 0, fontSize: 15 }}>
              Participant Roster ({visibleParticipants.length} shown of {kpiParticipants.length})
            </h2>
          </div>
          <span className="adm-section-hint">Hover any checkpoint pill to inspect exact pass timestamp</span>
        </div>

        <div className="adm-table-scroll">
          <table className="adm-table">
            <thead>
              <tr>
                <th>
                  <button type="button" className="adm-sort-btn" onClick={() => toggleSort('name')}>
                    <span>Participant</span>
                    <ArrowUpDown size={12} />
                  </button>
                </th>
                <th>
                  <button type="button" className="adm-sort-btn" onClick={() => toggleSort('status')}>
                    <span>Account Status</span>
                    <ArrowUpDown size={12} />
                  </button>
                </th>
                {labs.map((lab) => (
                  <th key={lab.id}>
                    <button type="button" className="adm-sort-btn" onClick={() => toggleSort(`lab:${lab.id}`)}>
                      <span>{lab.shortTitle}</span>
                      <ArrowUpDown size={12} />
                    </button>
                  </th>
                ))}
                <th>Git Branches &amp; Keys</th>
                <th>
                  <button type="button" className="adm-sort-btn" onClick={() => toggleSort('last_activity')}>
                    <span>Last Activity</span>
                    <ArrowUpDown size={12} />
                  </button>
                </th>
              </tr>
            </thead>
            <tbody>
              {visibleParticipants.length === 0 ? (
                <tr>
                  <td colSpan={labs.length + 4} style={{ textAlign: 'center', padding: 28, color: '#64748b' }}>
                    No participants match the current filter criteria.
                  </td>
                </tr>
              ) : (
                visibleParticipants.map((p) => (
                  <tr key={p.userId}>
                    <td>
                      <div className="adm-user-name">{p.displayName}</div>
                      <div className="adm-user-email">
                        {maskEmails ? maskEmailAddress(p.email) : p.email || '(no email)'}
                      </div>
                      <div style={{ fontSize: 11, color: '#64748b', marginTop: 2 }}>
                        {p.cohortLabels.join(' · ')}
                        {p.workflowMode ? ` · ${p.workflowMode === 'antigravity_cli' ? 'CLI/AI' : 'Web IDE'}` : ''}
                      </div>
                    </td>

                    <td>
                      <span className={`adm-status-pill ${p.accountStatus}`}>
                        {p.accountStatus === 'active' && <CheckCircle2 size={11} />}
                        <span>{statusLabel(p.accountStatus)}</span>
                      </span>
                      <div style={{ fontSize: 11, color: '#64748b', marginTop: 4 }}>
                        {p.loggedInAt ? `Login: ${formatShortTime(p.loggedInAt)}` : 'Never logged in'}
                      </div>
                      {p.accountStatus === 'active' && (
                        <div style={{ fontSize: 11, color: p.portalOpened ? '#137333' : '#94a3b8' }}>
                          {p.portalOpened ? 'Portal activity recorded' : 'No portal activity yet'}
                        </div>
                      )}
                    </td>

                    {labs.map((lab) => {
                      const score = p.labScores[lab.id];
                      const isPerfect = Boolean(score && score.corePossible > 0 && score.corePct === 100);
                      return (
                        <td key={lab.id}>
                          <div className="adm-score-cell">
                            <div className="adm-score-top">
                              <span className={`adm-score-num ${isPerfect ? 'perfect' : ''}`}>
                                {score ? `${score.coreEarned}/${score.corePossible}` : '0/100'}
                              </span>
                              {score && score.stretchTotal > 0 && (
                                <span style={{ fontSize: 11, color: '#6b21a8', fontWeight: 700 }}>
                                  +{score.stretchCompleted}/{score.stretchTotal} Stretch
                                </span>
                              )}
                            </div>
                            <div className="adm-task-pills">
                              {lab.tasks.map((t, idx) => {
                                const rec = p.completedTasks[t.id];
                                const shortBadge = t.shortLabel || buildShortTaskBadge(t.numberLabel, idx);
                                return (
                                  <span
                                    key={t.id}
                                    className={`adm-task-pill ${t.tier === 'stretch' ? 'stretch' : ''} ${rec ? 'done' : ''}`}
                                    title={
                                      rec
                                        ? `${t.numberLabel}: ${t.title} — Passed ${formatShortTime(rec.passedAt)}`
                                        : `${t.numberLabel}: ${t.title} — Not passed`
                                    }
                                  >
                                    {shortBadge}
                                  </span>
                                );
                              })}
                            </div>
                          </div>
                        </td>
                      );
                    })}

                    <td>
                      <div className="adm-branch-list">
                        {p.devBranches.map((b) => (
                          <span key={b} className="adm-branch-chip" title={`Personal branch: ${b}`}>
                            <GitBranch size={10} />
                            <span>{b}</span>
                          </span>
                        ))}
                        {p.sharedBranches.map((b) => (
                          <span key={b} className="adm-branch-chip shared" title={`Shared branch: ${b}`}>
                            <GitBranch size={10} />
                            <span>{b}</span>
                          </span>
                        ))}
                        {p.api3KeyCount > 0 && (
                          <span className="adm-branch-chip shared" title="Active personal API3 key(s)">
                            <KeyRound size={10} />
                            <span>{p.api3KeyCount} API3 key</span>
                          </span>
                        )}
                        {p.devBranches.length === 0 && p.sharedBranches.length === 0 && p.api3KeyCount === 0 && (
                          <span style={{ color: '#94a3b8', fontSize: 11.5 }}>—</span>
                        )}
                      </div>
                    </td>

                    <td>
                      <div style={{ fontWeight: 600, fontSize: 12 }}>
                        {formatShortTime(p.lastCheckpointAt || p.lastSeenAt)}
                      </div>
                      <div style={{ fontSize: 11, color: '#64748b' }}>
                        {p.lastCheckpointAt
                          ? 'Last checkpoint'
                          : p.lastSeenAt
                            ? 'Portal opened'
                            : 'No checkpoints'}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
