import type { LearnerContext, SubcheckResult } from './schema/labSpec';
import type { LookerBridge } from './services/lookerApi';

export type CustomVerifierHandler = (ctx: {
  bridge: Pick<LookerBridge, 'rawRequest'>;
  learner: LearnerContext;
  params: Record<string, unknown>;
}) => Promise<SubcheckResult[]>;

export type CustomVerifierRegistry = Record<string, CustomVerifierHandler>;

// Register optional lab-specific custom verifiers here without modifying verifierEngine.ts.
export const CUSTOM_VERIFIERS: CustomVerifierRegistry = {};
