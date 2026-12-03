import os from 'node:os';

// Playwright handles only SIGINT, and the Temporal runtime swallows SIGTERM without exiting: without these,
// SIGHUP leaves what a global setup started running and SIGTERM does not stop the run at all.
export function stopOnSignal(stop: () => Promise<void>) {
  for (const signal of ['SIGTERM', 'SIGHUP'] as const) {
    process.once(signal, () => {
      void stop()
        .catch((error: unknown) => console.error(error))
        .finally(() => process.exit(128 + os.constants.signals[signal]));
    });
  }
}
