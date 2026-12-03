import React from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Columns2,
  GitBranch,
  Layers,
  PlayCircle,
  ShieldCheck,
  Terminal,
  Zap,
} from 'lucide-react';
import type { LabProgramSpec, LearnerContext } from '../schema/labSpec';

interface HowItWorksViewProps {
  spec: LabProgramSpec;
  learner: LearnerContext;
  effectiveIsDeveloper: boolean;
  firstLabLabel: string;
  onBackHome: () => void;
  onStartFirstLab: () => void;
}

export const HowItWorksView: React.FC<HowItWorksViewProps> = ({
  spec,
  learner,
  effectiveIsDeveloper,
  firstLabLabel,
  onBackHome,
  onStartFirstLab,
}) => {
  const showDevSection = effectiveIsDeveloper && spec.orientation.includeDeveloperModeGuide;
  const rows = showDevSection
    ? [...spec.orientation.consumerSummaryRows, ...spec.orientation.developerSummaryRows]
    : spec.orientation.consumerSummaryRows;

  return (
    <div className="ql-guide">
      <div style={{ marginBottom: 14 }}>
        <button type="button" className="ql-link-btn" onClick={onBackHome}>
          <ArrowLeft size={13} style={{ verticalAlign: 'middle', marginRight: 4 }} />
          Back to Lab Overview
        </button>
      </div>

      <header className="ql-hero">
        <div className="ql-hero-meta">
          <span className="ql-badge">Participant Orientation</span>
          <span className="ql-badge" style={{ background: '#f1f5f9', color: '#334155' }}>
            2 Min Read
          </span>
        </div>
        <h1>How to Go Through These Labs</h1>
        <p>
          This companion runs directly inside your Looker session—combining guided walkthroughs, hands-on exercises, and
          live progress checks for each lab.
        </p>
      </header>

      <h2 className="ql-section-heading" style={{ marginBottom: 12 }}>
        Getting Started
      </h2>

      <div className="ql-guide-grid">
        <section className="ql-guide-step-card">
          <div className="ql-guide-step-num">
            <Columns2 size={18} color="#1a73e8" />
            <span>Step 1 · Browser Setup</span>
          </div>
          <h3>Work Side-by-Side Across Two Browser Tabs</h3>
          <p>
            Keep this <strong>Lab Companion</strong> open in <strong>Browser Tab 1</strong>. Whenever a step shows blue
            shortcut buttons, click them to launch your working Looker screen in <strong>Browser Tab 2</strong>.
          </p>
        </section>

        <section className="ql-guide-step-card">
          <div className="ql-guide-step-num">
            <Zap size={18} color="#b06000" />
            <span>Step 2 · Guided vs. Hands-On</span>
          </div>
          <h3>Guided Walkthroughs &amp; Challenge Exercises</h3>
          <p>
            <strong>Guided Walkthroughs</strong> step through each Looker workflow with 1-click copyable prompts or
            formulas. Dark-header <strong>Challenge</strong> cards give you a real business requirement and checklist so
            you can apply what you just learned on your own.
          </p>
        </section>
      </div>

      {showDevSection && (
        <>
          <h2 className="ql-section-heading" style={{ marginTop: 24, marginBottom: 12 }}>
            For Developer Labs Only (Semantic Modeling &amp; LookML)
          </h2>

          <div className="ql-callout info" style={{ marginTop: 0, marginBottom: 16 }}>
            <div className="ql-callout-title">
              <Layers size={16} color="#1a73e8" />
              <span>Key Concept: Production Mode vs. Development Mode &amp; Personal Branches</span>
            </div>
            <p>
              Looker separates day-to-day business reporting from semantic model authoring using the{' '}
              <strong>Development mode</strong> switch inside Looker’s Main menu (☰):
            </p>
            <ul>
              <li>
                <strong>Development Mode OFF (Production Mode):</strong> Everyone views the shared, published Looker
                model. Filtering dashboards, saving Looks, and creating personal Conversational Analytics agents never
                alters shared definitions.
              </li>
              <li>
                <strong>Development Mode ON (Developer Labs):</strong> Switches Looker to your own{' '}
                <strong>private draft copy</strong> on a <strong>personal branch</strong> (for example,{' '}
                <code>
                  {spec.branding.branchPrefix}
                  {learner.userAlias}
                </code>
                ). Clicking <strong>Save Changes</strong> in the LookML IDE immediately applies your new metrics and
                optimizations to <em>your</em> Explores and agents without affecting other participants.
              </li>
            </ul>
          </div>

          <div className="ql-guide-grid">
            {spec.branding.authoringTracks?.enabled && (
              <section className="ql-guide-step-card">
                <div className="ql-guide-step-num">
                  <Terminal size={18} color="#1a73e8" />
                  <span>Step 3 · Developer Authoring Track</span>
                </div>
                <h3>Choose Web IDE or AI-Assisted Development</h3>
                <p>
                  At the top of Developer modules, use the track toggle to switch between{' '}
                  <strong>{spec.branding.authoringTracks.primaryLabel}</strong> and{' '}
                  <strong>{spec.branding.authoringTracks.secondaryLabel}</strong>. Both paths pass the exact same live
                  checkpoints.
                </p>
              </section>
            )}

            <section className="ql-guide-step-card">
              <div className="ql-guide-step-num">
                <GitBranch size={18} color="#137333" />
                <span>Step 4 · Developer Saving Habits</span>
              </div>
              <h3>Save Locally on Your Personal Branch</h3>
              <p>
                During Developer Labs, save your changes on your personal branch while <strong>Development mode</strong>{' '}
                is ON. Do not merge into Production—keeping your changes on a personal branch keeps the shared training
                environment clean for everyone.
              </p>
            </section>
          </div>
        </>
      )}

      <section className="ql-task-card" style={{ marginTop: 22 }}>
        <div className="ql-checkpoint-title" style={{ marginBottom: 8 }}>
          <ShieldCheck size={18} color="#137333" />
          <span>Checking Your Progress</span>
        </div>
        <p style={{ margin: '0 0 14px', color: '#475569' }}>
          At the bottom of each module, click <strong>Check My Progress</strong>. Each lab tracks its own completion
          score independently and saves your verified checkpoints automatically:
        </p>
        <div className="ql-table-wrap" style={{ margin: 0 }}>
          <table className="ql-table">
            <thead>
              <tr>
                <th>Lab Area</th>
                <th>What &quot;Check My Progress&quot; Confirms</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, idx) => (
                <tr key={idx}>
                  <td>{r.area}</td>
                  <td>{r.checksSummary}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div style={{ marginTop: 20, display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
          <button type="button" className="ql-secondary-btn" onClick={onBackHome}>
            <span>Back to Overview</span>
          </button>
          <button type="button" className="ql-check-btn" onClick={onStartFirstLab}>
            <PlayCircle size={15} />
            <span>Start {firstLabLabel}</span>
            <ArrowRight size={15} />
          </button>
        </div>
      </section>
    </div>
  );
};
