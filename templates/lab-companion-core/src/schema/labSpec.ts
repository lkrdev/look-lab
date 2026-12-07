export type WorkflowMode = 'web_ide' | 'antigravity_cli';
export type LabId = string;
export type PortalView = 'home' | 'guide' | string;
export type LabTier = 'core' | 'challenge';
export type LabTrack = 'consumer' | 'developer';
export type RolePreviewMode = 'auto' | 'consumer';
export type BlockAudience = 'all' | 'developer_only' | 'consumer_only';
export type BuiltinDiagramId = 'content_ecosystem' | 'explore_anatomy' | 'modeler_sdlc_perf';
export type LayoutMode = 'scrolling' | 'stepped';
export type ThemeMode = 'light' | 'dark';

export interface TaskFeedbackRecord {
  rating: 'up' | 'down';
  note?: string;
  updatedAt: string;
}

export interface QuizResultRecord {
  scorePct: number;
  correctCount: number;
  totalCount: number;
  passed: boolean;
  completedAt: string;
}

export interface FillCodeBlankSpec {
  id: string;
  label?: string;
  placeholder?: string;
  hint?: string;
  widthCh?: number;
}

export interface QuizQuestionSpec {
  id: string;
  prompt: string;
  options: string[];
  correctIndex: number;
  hint?: string;
  explanation: string;
  sourceTitle?: string;
  sourceUrl?: string;
}

export interface CheckpointCriterionPreview {
  id: string;
  label: string;
  showMeWhere?: string;
  showMeHref?: string;
}

export interface SubcheckResult {
  id: string;
  label: string;
  passed: boolean;
  detail?: string;
  showMeWhere?: string;
  showMeHref?: string;
}

export interface VerificationResult {
  passed: boolean;
  summary: string;
  subchecks: SubcheckResult[];
  checkedAt: string;
}

export interface LearnerContext {
  userId: string;
  displayName: string;
  userAlias: string;
  personalFolderId: string;
  canManageApi3Creds: boolean;
  canDevelop: boolean;
  canSeeLookml: boolean;
  workspaceId: 'production' | 'dev';
  gitBranch: string | null;
}

export interface PersistedProgress {
  userId: string;
  completedTasks: Record<
    string,
    {
      passedAt: string;
      summary: string;
    }
  >;
  preferredWorkflowMode: WorkflowMode;
  rolePreview?: RolePreviewMode;
  preferredLayoutMode?: LayoutMode;
  preferredTheme?: ThemeMode;
  openedTasks?: Record<string, string>;
  quizResults?: Record<string, QuizResultRecord>;
  taskFeedback?: Record<string, TaskFeedbackRecord>;
  firstOpenedAt?: string;
  lastSeenAt?: string;
  updatedAt: string;
}

export interface ActionLink {
  label: string;
  href: string;
  external?: boolean;
}

export interface InlineQueryPayload {
  model: string;
  view: string;
  fields: string[];
  filters?: Record<string, string>;
  sorts?: string[];
  limit?: string;
}

export interface CustomFlowNode {
  stepBadge: string;
  title: string;
  description: string;
  tone?: 'slate' | 'blue' | 'indigo' | 'green';
  pills?: string[];
}

export interface CustomFlowDiagramSpec {
  nodes: CustomFlowNode[];
  footerBar?: {
    label: string;
    steps: string[];
  };
}

export interface LiveMetricBannerWidgetSpec {
  kind: 'metric_banner';
  title: string;
  subtitle?: string;
  developerOnly?: boolean;
  workspace?: 'production' | 'dev' | 'preserve';
  query: InlineQueryPayload;
  statusField: string;
  amountField: string;
  excludedStatuses: string[];
  totalLabel: string;
  excludedLabel: string;
  shareLabel: string;
  currencyPrefix?: string;
}

export interface LiveBenchmarkTableSection {
  title: string;
  query: InlineQueryPayload;
  columns: Array<{
    field: string;
    label: string;
    format?: 'text' | 'usd' | 'int' | 'percent1' | 'decimal2';
  }>;
}

export interface LiveBenchmarkTableWidgetSpec {
  kind: 'benchmark_table';
  title: string;
  buttonLabel: string;
  emptyHint: string;
  developerOnly?: boolean;
  workspace?: 'production' | 'dev' | 'preserve';
  sections: LiveBenchmarkTableSection[];
}

export type LiveWidgetSpec = LiveMetricBannerWidgetSpec | LiveBenchmarkTableWidgetSpec;

export type ContentBlock =
  | {
      kind: 'prose';
      title?: string;
      paragraphs: string[];
      mode?: WorkflowMode;
      audience?: BlockAudience;
    }
  | {
      kind: 'diagram';
      diagramId: string;
      title: string;
      caption?: string;
      mode?: WorkflowMode;
      audience?: BlockAudience;
    }
  | {
      kind: 'callout';
      tone: 'info' | 'warning' | 'tip';
      title: string;
      body: string;
      bullets?: string[];
      links?: ActionLink[];
      mode?: WorkflowMode;
      audience?: BlockAudience;
    }
  | {
      kind: 'challenge';
      variant?: 'code' | 'hands_on';
      badgeLabel: string;
      title: string;
      scenario: string;
      targetFile: string;
      targetIdentifiers: string[];
      criteria: Array<{
        tag: string;
        requirement: string;
      }>;
      links?: ActionLink[];
      tip?: string;
      mode?: WorkflowMode;
      audience?: BlockAudience;
    }
  | {
      kind: 'steps';
      title?: string;
      items: Array<{
        lead: string;
        detail: string;
        substeps?: string[];
        fields?: Array<{ label: string; value: string }>;
        expectedOutcome?: string;
        code?: string;
        codeLanguage?: string;
        links?: ActionLink[];
      }>;
      mode?: WorkflowMode;
      audience?: BlockAudience;
    }
  | {
      kind: 'code';
      title: string;
      language: string;
      code: string;
      copyLabel?: string;
      mode?: WorkflowMode;
      audience?: BlockAudience;
    }
  | {
      kind: 'table';
      title?: string;
      headers: string[];
      rows: string[][];
      mode?: WorkflowMode;
      audience?: BlockAudience;
    }
  | {
      kind: 'links';
      items: ActionLink[];
      mode?: WorkflowMode;
      audience?: BlockAudience;
    }
  | {
      kind: 'live_widget';
      widgetId: string;
      audience?: BlockAudience;
    }
  | {
      kind: 'fill_code';
      title: string;
      language: string;
      template: string;
      blanks: FillCodeBlankSpec[];
      copyLabel?: string;
      helperText?: string;
      mode?: WorkflowMode;
      audience?: BlockAudience;
    }
  | {
      kind: 'quiz';
      quizId: string;
      title: string;
      subtitle?: string;
      difficulty?: 'beginner' | 'intermediate' | 'advanced';
      passingScorePct?: number;
      questions: QuizQuestionSpec[];
      mode?: WorkflowMode;
      audience?: BlockAudience;
    }
  | {
      kind: 'video_cards';
      title?: string;
      items: Array<{
        title: string;
        duration?: string;
        description?: string;
        url: string;
        badge?: string;
      }>;
      mode?: WorkflowMode;
      audience?: BlockAudience;
    }
  | {
      kind: 'glossary';
      title?: string;
      items: Array<{
        term: string;
        definition: string;
      }>;
      mode?: WorkflowMode;
      audience?: BlockAudience;
    }
  | {
      kind: 'official_source';
      title?: string;
      links: ActionLink[];
      mode?: WorkflowMode;
      audience?: BlockAudience;
    };

export interface FieldRequirementSpec {
  name: string;
  category: 'dimensions' | 'measures';
  expectedType?: string;
  requireDescription?: boolean;
  minDescriptionLength?: number;
  minSynonyms?: number;
  requiredTags?: string[];
}

export interface ExpectedBucketBoundSpec {
  label: string;
  mode: 'lt' | 'range' | 'gt' | 'null';
  min?: number;
  max?: number;
}

export type QueryAssertionSpec =
  | { op: 'gt' | 'gte' | 'lt' | 'lte' | 'eq' | 'neq'; field: string; value: number; rowIndex?: number }
  | { op: 'approx_eq'; field: string; value: number; tolerance?: number; rowIndex?: number }
  | { op: 'between'; field: string; min: number; max: number; inclusive?: boolean; rowIndex?: number }
  | { op: 'is_null' | 'not_null'; field: string; rowIndex?: number }
  | { op: 'row_count_gte'; value: number }
  | { op: 'field_lt_field'; leftField: string; rightField: string; rowIndex?: number }
  | { op: 'field_lt_diff'; field: string; minuendField: string; subtrahendField: string; rowIndex?: number }
  | { op: 'sum_equals_field'; leftFields: string[]; targetField: string; tolerance?: number; rowIndex?: number }
  | {
      op: 'ratio_equals';
      numeratorField: string;
      denominatorField: string;
      targetField: string;
      tolerance?: number;
      min?: number;
      max?: number;
      rowIndex?: number;
    }
  | {
      op: 'bucket_bounds';
      labelField: string;
      countField: string;
      valueField: string;
      buckets: ExpectedBucketBoundSpec[];
    };

export interface CheckHintFields {
  previewLabel?: string;
  showMeWhere?: string;
  showMeHref?: string;
}

export type CheckSpec =
  | ({
      type: 'dev_mode';
      id?: string;
      label?: string;
      failDetail?: string;
      stopOnFail?: boolean;
    } & CheckHintFields)
  | ({
      type: 'knowledge_check';
      id?: string;
      label?: string;
      quizId: string;
      minScorePct?: number;
      failDetail?: string;
    } & CheckHintFields)
  | ({
      type: 'dev_branch';
      id?: string;
      label?: string;
      projectId?: string;
      disallowBranches?: string[];
      expectedPrefix?: string;
      failDetail?: string;
      stopOnFail?: boolean;
    } & CheckHintFields)
  | ({
      type: 'lookml_validate';
      id?: string;
      label?: string;
      projectId?: string;
      failOnWarnings?: boolean;
    } & CheckHintFields)
  | ({
      type: 'lookml_data_tests';
      id?: string;
      label?: string;
      projectId?: string;
      testNames?: string[];
    } & CheckHintFields)
  | ({
      type: 'explore_fields';
      model?: string;
      explore?: string;
      fields: FieldRequirementSpec[];
    } & CheckHintFields)
  | ({
      type: 'explore_guardrails';
      id?: string;
      label?: string;
      model?: string;
      explore?: string;
      guardrailType: 'conditionally_filter' | 'always_filter';
      fieldContains: string;
      failDetail?: string;
    } & CheckHintFields)
  | ({
      type: 'sql_pattern_check';
      id: string;
      label: string;
      requiresCleanValidation?: boolean;
      query: InlineQueryPayload;
      fromTableRegex?: string;
      mustMatch?: string[];
      mustNotMatch?: string[];
      diagnosticCommentPrefix?: string;
      passDetail?: string;
      failDetail?: string;
    } & CheckHintFields)
  | ({
      type: 'query_invariant';
      id: string;
      label: string;
      requiresPreviousPassed?: boolean;
      query: InlineQueryPayload;
      assertions: QueryAssertionSpec[];
      passDetail?: string;
      failDetail?: string;
    } & CheckHintFields)
  | ({
      type: 'dashboard_activity';
      id?: string;
      label?: string;
      requireMode?: 'any' | 'all';
      sources?: Array<'alerts' | 'schedules' | 'personal_dashboards'>;
      enforceOwnerMatch?: boolean;
      requireAfterStepOpened?: boolean;
      failDetail?: string;
    } & CheckHintFields)
  | ({
      type: 'personal_board_pin';
      excludeBoardIds?: string[];
      targetDashboardIds?: string[];
      targetLookmlDashboardIds?: string[];
      requireCustomFilterUrl?: boolean;
      boardMissingDetail?: string;
      unfilteredDetail?: string;
      missingPinDetail?: string;
    } & CheckHintFields)
  | ({
      type: 'scratch_dashboard';
      excludeLookmlLinkIds?: string[];
      excludeInlineExtensions?: boolean;
      minVisTiles?: number;
      requireFilterOrTextOrNote?: boolean;
      requiredVisTypes?: string[];
      requireAfterStepOpened?: boolean;
    } & CheckHintFields)
  | ({
      type: 'personal_look';
      model?: string;
      explore?: string;
      exploreLabel?: string;
      minPivots?: number;
      requireDynamicFields?: boolean;
      requiredFields?: string[];
      minFilters?: number;
      requireAfterStepOpened?: boolean;
    } & CheckHintFields)
  | ({
      type: 'ca_agent';
      model?: string;
      explore?: string;
      excludeAgentIds?: string[];
      minInstructionsLength?: number;
      minGoldenQueries?: number;
      minGoldenQueryFields?: number;
      minConversationMessages?: number;
      requireAfterStepOpened?: boolean;
    } & CheckHintFields)
  | ({
      type: 'api3_creds';
      id?: string;
      label?: string;
      minActiveKeys?: number;
    } & CheckHintFields)
  | ({
      type: 'published_data_app';
      id?: string;
      label?: string;
      extensionPrefix?: string;
      failDetail?: string;
    } & CheckHintFields)
  | ({
      type: 'custom';
      handler: string;
      params?: Record<string, unknown>;
    } & CheckHintFields);

export interface TaskCheckpointSpec {
  title: string;
  hint: string;
  passSummary: string;
  failSummary: string;
  workspace?: 'production' | 'dev' | 'preserve';
  checks: CheckSpec[];
}

export interface LabTaskSpec {
  id: string;
  labId: LabId;
  numberLabel: string;
  title: string;
  durationLabel: string;
  points: number;
  tier?: 'core' | 'stretch';
  stepKind?: 'reading' | 'lab';
  refresherTaskId?: string;
  supportsWorkflowToggle?: boolean;
  objective: string;
  blocks: ContentBlock[];
  checkpoint: TaskCheckpointSpec;
}

export interface LabDefinitionSpec {
  id: LabId;
  track: LabTrack;
  tier: LabTier;
  requiresDeveloper?: boolean;
  layoutMode?: LayoutMode;
  badgeText: string;
  consumerBadgeText?: string;
  shortTitle: string;
  title: string;
  consumerTitle?: string;
  subtitle: string;
  consumerSubtitle?: string;
  durationLabel: string;
  personaLabel: string;
  consumerPersonaLabel?: string;
  tasks: LabTaskSpec[];
}

export interface ConsumerHomeEnvCard {
  icon: 'board' | 'dashboard' | 'explore' | 'agent' | 'folder';
  title: string;
  codeLabel: string;
  linkLabel: string;
  href: string;
  external?: boolean;
}

export interface LabProgramSpec {
  schemaVersion: '1.0';
  toolkitVersion?: string;
  branding: {
    portalTitle: string;
    portalSubtitle: string;
    orgName: string;
    consumerHeroEyebrow: string;
    developerHeroEyebrow: string;
    consumerHeroIntro: string;
    developerHeroIntro: string;
    accentColor?: string;
    defaultLayoutMode?: LayoutMode;
    branchPrefix: string;
    artifactNamespace: string;
    authoringTracks?: {
      enabled: boolean;
      primaryLabel: string;
      secondaryLabel: string;
    };
  };
  looker: {
    projectId: string;
    modelName: string;
    exploreName: string;
    applicationName?: string;
    applicationLabel?: string;
    bundleFile?: string;
    existingProject?: boolean;
    starterLookmlDashboardId?: string;
    sharedBoardId?: string;
    sharedDashboardId?: string;
    referenceAgentId?: string;
    scratchSchema?: string;
    consumerHomeCards?: ConsumerHomeEnvCard[];
    extraEntitlements?: string[];
  };
  orientation: {
    includeDeveloperModeGuide: boolean;
    consumerSummaryRows: Array<{ area: string; checksSummary: string }>;
    developerSummaryRows: Array<{ area: string; checksSummary: string }>;
  };
  diagrams?: Record<string, CustomFlowDiagramSpec>;
  liveWidgets?: Record<string, LiveWidgetSpec>;
  labs: LabDefinitionSpec[];
}
