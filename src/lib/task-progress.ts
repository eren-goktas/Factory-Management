/**
 * Progress of a maintenance or breakdown task from its steps.
 * The percentage is weighted by each step's planned minutes, so a 2-hour repair step
 * counts more than a 5-minute check. Steps without a duration count as one minute.
 */
export interface StepLike { isDone: boolean; durationMinutes?: number | null }
export interface TaskProgress { done: number; total: number; percent: number }

export function taskProgress(steps: StepLike[]): TaskProgress {
  const weight = (s: StepLike) => Math.max(1, s.durationMinutes ?? 1);
  const all = steps.reduce((sum, s) => sum + weight(s), 0);
  const finished = steps.filter((s) => s.isDone).reduce((sum, s) => sum + weight(s), 0);
  return {
    done: steps.filter((s) => s.isDone).length,
    total: steps.length,
    percent: all ? Math.round((finished / all) * 100) : 0,
  };
}
