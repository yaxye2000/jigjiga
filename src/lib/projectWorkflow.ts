/**
 * Faras Technologies — Jigjiga addressing project workflow.
 * Steps 01–07 are in scope for the Source panel; 08 (deployment) is excluded.
 */

import type { I18nKey } from './i18n';

export type WorkflowStepId = '01' | '02' | '03' | '04' | '05' | '06' | '07';

export type WorkflowStepDef = {
  id: WorkflowStepId;
  titleKey: I18nKey;
  detailKey: I18nKey;
};

/** Presentation stages 01–07 only (08 Deployment omitted by design). */
export const WORKFLOW_STEPS: WorkflowStepDef[] = [
  { id: '01', titleKey: 'wf01Title', detailKey: 'wf01Detail' },
  { id: '02', titleKey: 'wf02Title', detailKey: 'wf02Detail' },
  { id: '03', titleKey: 'wf03Title', detailKey: 'wf03Detail' },
  { id: '04', titleKey: 'wf04Title', detailKey: 'wf04Detail' },
  { id: '05', titleKey: 'wf05Title', detailKey: 'wf05Detail' },
  { id: '06', titleKey: 'wf06Title', detailKey: 'wf06Detail' },
  { id: '07', titleKey: 'wf07Title', detailKey: 'wf07Detail' },
];

/**
 * Matched Dudahiddi registry parcels have completed the pipeline through
 * GIS integration (07). Earlier stages are inherited as complete.
 */
export function workflowProgressForParcel(matched: boolean): {
  completedThrough: WorkflowStepId | null;
  current: WorkflowStepId | null;
} {
  if (!matched) {
    return { completedThrough: null, current: '01' };
  }
  return { completedThrough: '07', current: '07' };
}

export function isStepDone(
  stepId: WorkflowStepId,
  completedThrough: WorkflowStepId | null,
): boolean {
  if (!completedThrough) return false;
  return stepId <= completedThrough;
}
