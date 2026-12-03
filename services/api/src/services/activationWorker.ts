/**
 * Activation background workers.
 *
 * Started only by the real server entry point (never in tests). Each tick:
 *   1. expires stale activation IDs,
 *   2. issues IDs for registrations whose delay has elapsed,
 *   3. retries scheduled SMS failures.
 *
 * The interval is deliberately modest; every operation is idempotent/guarded
 * in the repository layer.
 */

import {
  processDueActivations,
  processSmsRetries,
} from "@/services/activationFlow";

let timer: NodeJS.Timeout | null = null;
const INTERVAL_MS = 60_000;

async function tick(): Promise<void> {
  try {
    await processDueActivations();
    await processSmsRetries();
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error("Activation worker tick failed", error);
  }
}

export function startActivationWorkers(): void {
  if (timer) return;
  timer = setInterval(() => {
    void tick();
  }, INTERVAL_MS);
  // Do not keep the process alive solely for the worker.
  timer.unref?.();
  void tick();
}

export function stopActivationWorkers(): void {
  if (timer) clearInterval(timer);
  timer = null;
}
