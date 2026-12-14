import { afterEach, describe, expect, it, vi } from "vitest";

import { createSampleStore } from "./sample-store";

const KEY = "test:samples";

function memoryStorage(initial?: string) {
  const data = new Map<string, string>();
  if (initial !== undefined) data.set(KEY, initial);
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
    removeItem: (key: string) => {
      data.delete(key);
    },
  };
}

function parseNumber(value: unknown): number | null {
  return typeof value === "number" ? value : null;
}

function store(storage: ReturnType<typeof memoryStorage> | null, limit = 3) {
  return createSampleStore({ key: KEY, limit, parse: parseNumber, storage });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

/** Captures the `storage` listener a store adds to the window. */
function stubWindowEvents() {
  const handlers = new Set<(event: StorageEvent) => void>();
  vi.stubGlobal(
    "addEventListener",
    (type: string, handler: (event: StorageEvent) => void) => {
      if (type === "storage") handlers.add(handler);
    },
  );
  vi.stubGlobal(
    "removeEventListener",
    (type: string, handler: (event: StorageEvent) => void) => {
      if (type === "storage") handlers.delete(handler);
    },
  );
  return {
    handlers,
    fire: (key: string | null) => {
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the store reads only `key`
      const event = { key } as StorageEvent;
      for (const handler of handlers) handler(event);
    },
  };
}

describe("createSampleStore", () => {
  it("starts empty", () => {
    expect(store(memoryStorage()).getSnapshot()).toEqual([]);
  });

  it("adds samples, oldest first, and persists them", () => {
    const storage = memoryStorage();
    const samples = store(storage);

    samples.add(1);
    samples.add(2);

    expect(samples.getSnapshot()).toEqual([1, 2]);
    expect(storage.data.get(KEY)).toBe("[1,2]");
  });

  it("keeps only the newest samples", () => {
    const samples = store(memoryStorage());

    for (const value of [1, 2, 3, 4, 5]) samples.add(value);

    expect(samples.getSnapshot()).toEqual([3, 4, 5]);
  });

  it("replaces the samples with the same identity, as the newest", () => {
    const samples = createSampleStore({
      key: KEY,
      limit: 3,
      parse: parseNumber,
      storage: memoryStorage(),
      identity: (value) => value % 10,
    });

    for (const value of [1, 2, 11]) samples.add(value);

    expect(samples.getSnapshot()).toEqual([2, 11]);
  });

  it("updates the stored sample, not the caller's copy", () => {
    type Sample = { id: number; a?: string; b?: string };
    const storage = memoryStorage();
    const options = {
      key: KEY,
      limit: 3,
      parse: (value: unknown): Sample | null =>
        typeof value === "object" && value !== null && "id" in value
          ? { ...value, id: Number(value.id) }
          : null,
      storage,
      identity: (sample: Sample) => sample.id,
    };
    const tab = createSampleStore(options);
    const otherTab = createSampleStore(options);
    tab.add({ id: 1 });
    const stale = tab.getSnapshot()[0];
    if (stale === undefined) throw new Error("not added");

    otherTab.update(stale, (latest) => ({ ...latest, a: "other tab" }));
    tab.update(stale, (latest) => ({ ...latest, b: "this tab" }));

    expect(tab.getSnapshot()).toEqual([
      { id: 1, a: "other tab", b: "this tab" },
    ]);
  });

  it("updates `sample` itself when none is stored", () => {
    const samples = createSampleStore({
      key: KEY,
      limit: 3,
      parse: parseNumber,
      storage: memoryStorage(),
      identity: (value) => value,
    });

    samples.update(1, (latest) => latest);

    expect(samples.getSnapshot()).toEqual([1]);
  });

  it("loads what a previous session stored", () => {
    expect(store(memoryStorage("[1,2]")).getSnapshot()).toEqual([1, 2]);
  });

  it("drops stored samples that don't parse and keeps the limit", () => {
    const samples = store(memoryStorage('[1,"x",null,2,{"a":1},3,4]'));

    expect(samples.getSnapshot()).toEqual([2, 3, 4]);
  });

  it.each(["not json", '{"a":1}', '"text"', "null"])(
    "starts empty when storage holds %j",
    (stored) => {
      expect(store(memoryStorage(stored)).getSnapshot()).toEqual([]);
    },
  );

  it("returns the same array until the samples change", () => {
    const samples = store(memoryStorage("[1]"));
    const first = samples.getSnapshot();

    expect(samples.getSnapshot()).toBe(first);
    samples.add(2);
    expect(samples.getSnapshot()).not.toBe(first);
  });

  it("notifies subscribers until they unsubscribe", () => {
    const samples = store(memoryStorage());
    const listener = vi.fn<() => void>();
    const unsubscribe = samples.subscribe(listener);

    samples.add(1);
    samples.clear();
    unsubscribe();
    samples.add(2);

    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("clears the samples and the stored copy", () => {
    const storage = memoryStorage("[1,2]");
    const samples = store(storage);

    samples.clear();

    expect(samples.getSnapshot()).toEqual([]);
    expect(storage.data.has(KEY)).toBe(false);
  });

  it("works in memory without storage", () => {
    const samples = store(null);

    samples.add(1);

    expect(samples.getSnapshot()).toEqual([1]);
  });

  it("keeps working when storage throws", () => {
    const samples = createSampleStore({
      key: KEY,
      limit: 3,
      parse: parseNumber,
      storage: {
        getItem: () => {
          throw new Error("blocked");
        },
        setItem: () => {
          throw new Error("quota");
        },
        removeItem: () => {
          throw new Error("blocked");
        },
      },
    });

    samples.add(1);
    expect(samples.getSnapshot()).toEqual([1]);
    samples.clear();
    expect(samples.getSnapshot()).toEqual([]);
  });

  it("keeps what another tab added since this one read", () => {
    const storage = memoryStorage();
    const tabA = store(storage);
    const tabB = store(storage);
    expect(tabA.getSnapshot()).toEqual([]);

    tabB.add(1);
    tabA.add(2);

    expect(tabA.getSnapshot()).toEqual([1, 2]);
    expect(storage.data.get(KEY)).toBe("[1,2]");
  });

  it("reads again and notifies when another tab writes its key", () => {
    const window = stubWindowEvents();
    const storage = memoryStorage("[1]");
    const samples = store(storage);
    const listener = vi.fn<() => void>();
    const unsubscribe = samples.subscribe(listener);
    expect(samples.getSnapshot()).toEqual([1]);

    storage.data.set(KEY, "[1,2]");
    window.fire("other:key");
    expect(listener).not.toHaveBeenCalled();
    window.fire(KEY);

    expect(listener).toHaveBeenCalledOnce();
    expect(samples.getSnapshot()).toEqual([1, 2]);
    unsubscribe();
    expect(window.handlers.size).toBe(0);
  });

  it("reads again what another tab wrote while nobody listened", () => {
    stubWindowEvents();
    const storage = memoryStorage("[1]");
    const samples = store(storage);
    samples.subscribe(() => {})();
    const before = samples.getSnapshot();

    storage.data.set(KEY, "[1,2]");
    samples.subscribe(() => {});

    expect(samples.getSnapshot()).toEqual([1, 2]);
    expect(before).toEqual([1]);
  });

  it("keeps the snapshot when nothing changed while nobody listened", () => {
    stubWindowEvents();
    const samples = store(memoryStorage("[1]"));
    samples.subscribe(() => {})();
    const before = samples.getSnapshot();

    samples.subscribe(() => {});

    expect(samples.getSnapshot()).toBe(before);
  });
});
