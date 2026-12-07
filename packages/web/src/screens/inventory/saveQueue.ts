/**
 * Autosave's ordering: one save at a time, and only the latest version waiting.
 * Two saves in flight at once could land out of order and leave an older count
 * on the server.
 */
export const buildSaveQueue = <T>(save: (value: T) => Promise<void>) => {
  let waiting: { value: T } | null = null;
  let running: Promise<void> | null = null;

  const drain = async (): Promise<void> => {
    try {
      while (waiting) {
        const { value } = waiting;
        waiting = null;
        await save(value);
      }
    } finally {
      running = null;
    }
  };

  return {
    /** Resolves once this version, or a newer one, is saved. */
    push(value: T): Promise<void> {
      waiting = { value };
      running ??= drain();
      return running;
    },
  };
};
