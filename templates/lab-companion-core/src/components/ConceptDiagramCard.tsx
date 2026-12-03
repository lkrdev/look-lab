import React from 'react';
import {
  ArrowRight,
  BarChart3,
  Bell,
  Code2,
  Compass,
  Database,
  Filter,
  FolderKanban,
  GitBranch,
  Layers,
  LayoutDashboard,
  MessageSquare,
  Sparkles,
  Table2,
  Zap,
} from 'lucide-react';
import type { CustomFlowDiagramSpec } from '../schema/labSpec';

interface ConceptDiagramCardProps {
  diagramId: string;
  title: string;
  caption?: string;
  customDiagram?: CustomFlowDiagramSpec;
}

export const ConceptDiagramCard: React.FC<ConceptDiagramCardProps> = ({
  diagramId,
  title,
  caption,
  customDiagram,
}) => {
  return (
    <figure className="ql-diagram-card">
      <div className="ql-diagram-header">
        <span className="ql-diagram-eyebrow">Concept Visual</span>
        <h4 className="ql-diagram-title">{title}</h4>
      </div>

      <div className="ql-diagram-canvas">
        {customDiagram && (
          <div className="ql-modeler-diagram">
            <div className={`ql-flow-grid cols-${Math.min(4, Math.max(2, customDiagram.nodes.length))}`}>
              {customDiagram.nodes.map((node, idx) => (
                <React.Fragment key={idx}>
                  {idx > 0 && (
                    <div className="ql-flow-arrow" aria-hidden="true">
                      <ArrowRight size={18} />
                    </div>
                  )}
                  <div className={`ql-flow-node ${node.tone ?? 'slate'}`}>
                    <div className="ql-flow-node-top">
                      <Layers size={15} />
                      <span>{node.stepBadge}</span>
                    </div>
                    <strong>{node.title}</strong>
                    <p>{node.description}</p>
                    {node.pills && node.pills.length > 0 && (
                      <div className="ql-flow-pills">
                        {node.pills.map((pill, pIdx) => (
                          <span key={pIdx}>{pill}</span>
                        ))}
                      </div>
                    )}
                  </div>
                </React.Fragment>
              ))}
            </div>
            {customDiagram.footerBar && (
              <div className="ql-perf-bar">
                <div className="ql-perf-bar-label">
                  <Zap size={13} color="#b06000" />
                  <span>{customDiagram.footerBar.label}</span>
                </div>
                <div className="ql-perf-steps">
                  {customDiagram.footerBar.steps.map((s, idx) => (
                    <React.Fragment key={idx}>
                      {idx > 0 && <ArrowRight size={13} />}
                      <span>{s}</span>
                    </React.Fragment>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {!customDiagram && diagramId === 'content_ecosystem' && (
          <div className="ql-flow-grid cols-4">
            <div className="ql-flow-node slate">
              <div className="ql-flow-node-top">
                <Database size={16} color="#334155" />
                <span>1. Cloud Database</span>
              </div>
              <strong>Live Warehouse Tables</strong>
              <p>Underlying data stays live in your cloud warehouse—no stale desktop file extracts.</p>
            </div>

            <div className="ql-flow-arrow" aria-hidden="true">
              <ArrowRight size={18} />
            </div>

            <div className="ql-flow-node blue">
              <div className="ql-flow-node-top">
                <Compass size={16} color="#1a73e8" />
                <span>2. Governed Explore</span>
              </div>
              <strong>Semantic Query Engine</strong>
              <p>Predefined join patterns and trusted metrics—dynamically joining only the tables each query needs.</p>
            </div>

            <div className="ql-flow-arrow" aria-hidden="true">
              <ArrowRight size={18} />
            </div>

            <div className="ql-flow-node indigo">
              <div className="ql-flow-node-top">
                <LayoutDashboard size={16} color="#4338ca" />
                <span>3. Saved Content</span>
              </div>
              <strong>Looks &amp; Dashboards</strong>
              <div className="ql-flow-pills">
                <span>
                  <BarChart3 size={11} /> Looks (1 chart)
                </span>
                <span>
                  <LayoutDashboard size={11} /> Dashboards (multi-tile)
                </span>
                <span>
                  <FolderKanban size={11} /> Stored in Folders
                </span>
              </div>
            </div>

            <div className="ql-flow-arrow" aria-hidden="true">
              <ArrowRight size={18} />
            </div>

            <div className="ql-flow-node green">
              <div className="ql-flow-node-top">
                <Sparkles size={16} color="#137333" />
                <span>4. Share &amp; Act</span>
              </div>
              <strong>Boards, Alerts &amp; AI</strong>
              <div className="ql-flow-pills">
                <span>Boards (curated hubs &amp; filtered pins)</span>
                <span>
                  <Bell size={11} /> Alerts &amp; Schedules
                </span>
                <span>
                  <MessageSquare size={11} /> Data Agents
                </span>
              </div>
            </div>
          </div>
        )}

        {!customDiagram && diagramId === 'explore_anatomy' && (
          <div className="ql-explore-schematic modern-right">
            <div className="ql-explore-panel right">
              <div className="ql-explore-panel-label">Main Canvas (Left &amp; Top Toolbar)</div>

              <div className="ql-explore-strip vis">
                <span className="ql-explore-strip-badge">
                  <Sparkles size={12} /> Ask Insight Assistant
                </span>
                <span>
                  Type a plain-English question -&gt; review proposed fields -&gt; click <strong>Insert</strong> to build
                  your starting query
                </span>
              </div>

              <div className="ql-explore-strip save">
                <span className="ql-explore-strip-badge">
                  <FolderKanban size={12} /> Top Toolbar
                </span>
                <span>
                  <strong>Select chart</strong> · <strong>Run / Run to update</strong> ·{' '}
                  <strong>Save or share ▾</strong> (Look or Dashboard)
                </span>
                <span className="ql-explore-run-pill">Run to update</span>
              </div>

              <div className="ql-explore-strip">
                <span className="ql-explore-strip-badge">
                  <Filter size={12} /> Filter Bar
                </span>
                <span>Review or adjust date ranges, dimensions, or statuses before querying your warehouse</span>
              </div>

              <div className="ql-explore-strip data">
                <span className="ql-explore-strip-badge">
                  <Table2 size={12} /> Bottom Bar: Results &amp; SQL query
                </span>
                <span>Inspect pivoted Results, Totals/Row limit, and the live compiled warehouse SQL query</span>
              </div>
            </div>

            <div className="ql-explore-panel left">
              <div className="ql-explore-panel-label">Right Rail: Insight Assistant &amp; Configure</div>
              <div className="ql-field-group">
                <span className="ql-field-chip dim">Dimensions (Blue)</span>
                <span className="ql-field-desc">
                  Inspect <strong>Fields in use</strong>, then switch to <strong>All fields</strong> and hover any
                  attribute for <strong>Filter</strong> or <strong>Pivot data</strong>
                </span>
              </div>
              <div className="ql-field-group">
                <span className="ql-field-chip meas">Measures (Orange)</span>
                <span className="ql-field-desc">Governed aggregations across joined views</span>
              </div>
              <div className="ql-field-group">
                <span className="ql-field-chip calc">Custom Fields &amp; Style Tab</span>
                <span className="ql-field-desc">
                  Add Table Calculations via <strong>+ Add</strong>, hide noisy columns via <strong>⋮</strong>, and refine
                  visuals under <strong>Style</strong> or <strong>Visualization Assistant</strong>
                </span>
              </div>
            </div>
          </div>
        )}

        {!customDiagram && diagramId === 'modeler_sdlc_perf' && (
          <div className="ql-modeler-diagram">
            <div className="ql-modeler-band">
              <div className="ql-flow-node slate">
                <div className="ql-flow-node-top">
                  <Layers size={15} color="#334155" />
                  <span>Development Mode OFF</span>
                </div>
                <strong>Production Semantic Model</strong>
                <p>Shared certified Explores, Dashboards &amp; Agents used by business teams.</p>
              </div>
              <div className="ql-flow-arrow" aria-hidden="true">
                <ArrowRight size={18} />
              </div>
              <div className="ql-flow-node blue">
                <div className="ql-flow-node-top">
                  <GitBranch size={15} color="#1a73e8" />
                  <span>Development Mode ON</span>
                </div>
                <strong>Isolated Personal Branch</strong>
                <p>Edit Views &amp; Models privately; test live in Explores &amp; Agents without impacting others.</p>
              </div>
              <div className="ql-flow-arrow" aria-hidden="true">
                <ArrowRight size={18} />
              </div>
              <div className="ql-flow-node green">
                <div className="ql-flow-node-top">
                  <Code2 size={15} color="#137333" />
                  <span>Single Source of Truth</span>
                </div>
                <strong>Every Surface Inherits</strong>
                <p>Dashboards, Looks, Data Apps &amp; Conversational AI share the exact same governed SQL.</p>
              </div>
            </div>

            <div className="ql-perf-bar">
              <div className="ql-perf-bar-label">
                <Zap size={13} color="#b06000" />
                <span>4-Layer Warehouse + LookML Optimization Stack</span>
              </div>
              <div className="ql-perf-steps">
                <span>1. Datagroup Cache</span>
                <ArrowRight size={13} />
                <span>2. conditionally_filter (Date Pruning)</span>
                <ArrowRight size={13} />
                <span>3. Join Pruning</span>
                <ArrowRight size={13} />
                <span>4. Compact Aggregate Table</span>
              </div>
            </div>
          </div>
        )}
      </div>

      {caption && <figcaption className="ql-diagram-caption">{caption}</figcaption>}
    </figure>
  );
};
