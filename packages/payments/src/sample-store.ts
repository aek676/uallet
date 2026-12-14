type SampleStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export interface SampleStoreConfig<T> {
  /** Storage key. Change it when the shape of the samples changes. */
  key: string;
  /** How many samples to keep: the newest ones. */
  limit: number;
  /**
   * Validates one stored sample, or `null` to drop it. What comes back from
   * storage is untrusted: an older version of the app or anyone with the
   * devtools open wrote it.
   */
  parse: (value: unknown) => T | null;
  /** Defaults to `localStorage`. `null` keeps the samples in memory only. */
  storage?: SampleStorage | null;
  /**
   * What makes two samples the same one: adding a sample replaces those
   * with its identity, so updates don't take the place of other samples.
   * Without it, every sample is kept.
   */
  identity?: (sample: T) => unknown;
}

/**
 * Its functions don't use `this`: pass them around freely, for example to
 * `useSyncExternalStore` or as an event handler.
 */
export interface SampleStore<T> {
  /**
   * The samples, oldest first. The same array until they change, as
   * `useSyncExternalStore` requires.
   */
  getSnapshot: () => readonly T[];
  subscribe: (listener: () => void) => () => void;
  /** Appends `sample`, as the newest, replacing any with its `identity`. */
  add: (sample: T) => void;
  /**
   * Replaces the stored sample with `sample`'s `identity` with what `change`
   * makes of it, as the newest; `sample` itself if none is stored. It reads
   * storage first, so a field another tab wrote meanwhile isn't lost.
   * Without `identity`, `change` gets `sample`.
   */
  update: (sample: T, change: (latest: T) => T) => void;
  clear: () => void;
}

/** Same JSON: a re-read that changed nothing keeps the snapshot. */
function sameSamples<T>(a: readonly T[], b: readonly T[]): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function browserStorage(): SampleStorage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    // Reading the property throws when the browser blocks storage.
    return null;
  }
}

/**
 * The last `limit` samples of something we measure, kept across reloads on
 * this device and shared by its tabs: adding re-reads storage, and
 * subscribers hear about other tabs' writes (`storage` events). Storage
 * failures (blocked, full, unreadable data) never throw: metrics must not
 * break a payment.
 */
export function createSampleStore<T>({
  key,
  limit,
  parse,
  storage,
  identity,
}: SampleStoreConfig<T>): SampleStore<T> {
  const listeners = new Set<() => void>();
  let samples: readonly T[] | undefined;

  // Resolved on first use: importing the module must not touch storage.
  function resolveStorage(): SampleStorage | null {
    return storage === undefined ? browserStorage() : storage;
  }

  /** What storage holds now, or `null` without storage or if it throws. */
  function readStored(): readonly T[] | null {
    const target = resolveStorage();
    if (target === null) return null;
    try {
      const stored: unknown = JSON.parse(target.getItem(key) ?? "[]");
      if (!Array.isArray(stored)) return [];
      return stored
        .map((value: unknown) => parse(value))
        .filter((sample) => sample !== null)
        .slice(-limit);
    } catch {
      return null;
    }
  }

  function write(next: readonly T[]) {
    samples = next;
    try {
      if (next.length === 0) {
        resolveStorage()?.removeItem(key);
      } else {
        resolveStorage()?.setItem(key, JSON.stringify(next));
      }
    } catch {
      // Kept in memory for this session.
    }
    for (const listener of listeners) listener();
  }

  function getSnapshot(): readonly T[] {
    samples ??= readStored() ?? [];
    return samples;
  }

  // Another tab wrote (or cleared) the samples: read them again.
  function onStorage(event: StorageEvent) {
    if (event.key !== key && event.key !== null) return;
    samples = undefined;
    for (const listener of listeners) listener();
  }

  function replace(sample: T, change: (latest: T) => T) {
    // From storage, not this tab's copy: another tab may have added since.
    const current = readStored() ?? getSnapshot();
    if (!identity) {
      write([...current, change(sample)].slice(-limit));
      return;
    }
    const id = identity(sample);
    const latest =
      current.findLast((stored) => identity(stored) === id) ?? sample;
    const others = current.filter((stored) => identity(stored) !== id);
    write([...others, change(latest)].slice(-limit));
  }

  return {
    getSnapshot,
    subscribe(listener) {
      if (listeners.size === 0) {
        // Nobody listened for other tabs' writes since the last one left.
        const stored = readStored();
        if (stored !== null && !sameSamples(stored, getSnapshot())) {
          samples = stored;
        }
        globalThis.addEventListener?.("storage", onStorage);
      }
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0) {
          globalThis.removeEventListener?.("storage", onStorage);
        }
      };
    },
    add(sample) {
      replace(sample, () => sample);
    },
    update(sample, change) {
      replace(sample, change);
    },
    clear() {
      write([]);
    },
  };
}
