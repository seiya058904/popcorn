const DB_NAME = 'pop-popcorn';
const STORE = 'saves';
const FALLBACK_PREFIX = 'pop-popcorn:';
const RESCUE_KEY = `${FALLBACK_PREFIX}rescue`;
const SOURCE_KEY = `${FALLBACK_PREFIX}source`;

/**
 * Only one live game may own the slots, including the synchronous exit copy.
 * Don't queue another tab: it would take the save during an import or a restart's reload.
 * Return a release function, or null when another page already owns the save.
 */
export async function claimSave(): Promise<(() => void) | null> {
  const unlocked = () => undefined;
  try {
    if (!navigator.locks) return unlocked;
    return await new Promise<(() => void) | null>((resolve, reject) => {
      void navigator.locks.request(`${FALLBACK_PREFIX}game`, { ifAvailable: true }, (lock) => {
        if (!lock) return resolve(null);
        return new Promise<void>((release) => resolve(release));
      }).catch(reject);
    });
  } catch {
    // Some private contexts deny even access to the lock manager. Keep the storage fallbacks.
    return unlocked;
  }
}

export type SaveSlot = 'main' | 'backup' | 'settings';

export interface KeyValueStore {
  /** False when a reload would discard every slot. */
  readonly persistent?: boolean;
  /** True when the primary persistent store could not be opened and this store is only a temporary fallback. */
  readonly primaryUnavailable?: boolean;
  read(slot: SaveSlot): Promise<string | null>;
  write(slot: SaveSlot, text: string): Promise<void>;
  clearSaves(): Promise<void>;
  /** A synchronous copy for a page going away, when an asynchronous write may never finish. */
  writeRescue(text: string): void;
  readRescue(): string | null;
  clearRescue(): void;
}

/** Exit writes are best effort. Reads must distinguish a blocked rescue from a missing one. */
const browserRescue = {
  writeRescue(text: string): void {
    try {
      localStorage.setItem(RESCUE_KEY, text);
    } catch {
      // Without storage there is nowhere left to put it.
    }
  },
  readRescue(): string | null {
    return localStorage.getItem(RESCUE_KEY);
  },
  clearRescue(): void {
    try {
      localStorage.removeItem(RESCUE_KEY);
    } catch {
      // Nothing could have been stored either.
    }
  },
};

const NOTE_KEY = `${FALLBACK_PREFIX}note`;

/**
 * A short note for the next page load of this tab only, such as what an import changed, which the
 * reload that follows it would otherwise forget. Lost quietly when storage is blocked.
 */
export const reloadNote = {
  write(text: string): void {
    try {
      sessionStorage.setItem(NOTE_KEY, text);
    } catch {
      // The note is a courtesy; the save itself is already written.
    }
  },
  /** Reads the note and removes it, so it is only ever shown once. */
  take(): string | null {
    try {
      const text = sessionStorage.getItem(NOTE_KEY);
      sessionStorage.removeItem(NOTE_KEY);
      return text;
    } catch {
      return null;
    }
  },
};

class IndexedDbStore implements KeyValueStore {
  readonly writeRescue = browserRescue.writeRescue;
  readonly readRescue = browserRescue.readRescue;
  readonly clearRescue = browserRescue.clearRescue;
  private db: Promise<IDBDatabase> | null = null;

  private connect(): Promise<IDBDatabase> {
    if (this.db) return this.db;
    const opening = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE);
      request.onsuccess = () => {
        // The browser may close the connection at any time; the next save reopens it.
        request.result.onclose = () => {
          if (this.db === opening) this.db = null;
        };
        resolve(request.result);
      };
      request.onerror = () => reject(request.error ?? new Error('IndexedDB failed to open'));
    });
    this.db = opening;
    void opening.catch(() => {
      if (this.db === opening) this.db = null;
    });
    return opening;
  }

  private async attempt<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    const db = await this.connect();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const request = action(tx.objectStore(STORE));
      // A successful put can still be rolled back, e.g. at the quota check on commit.
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
      request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'));
    });
  }

  private async run<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    try {
      return await this.attempt(mode, action);
    } catch (error) {
      // An aborted transaction (e.g. quota) leaves the connection usable.
      if (!(error instanceof DOMException) || error.name !== 'InvalidStateError') throw error;
      this.db = null;
      return this.attempt(mode, action);
    }
  }

  async read(slot: SaveSlot): Promise<string | null> {
    const value = await this.run<unknown>('readonly', (store) => store.get(slot));
    if (typeof value === 'string') return value;
    if (slot === 'settings') return null;
    // get() also returns undefined for an existing record containing undefined.
    if (value === undefined && await this.run('readonly', (store) => store.getKey(slot)) === undefined) return null;
    throw new Error('Unexpected save record');
  }

  async write(slot: SaveSlot, text: string): Promise<void> {
    await this.run('readwrite', (store) => store.put(text, slot));
    if (slot === 'main') {
      try {
        if (localStorage.getItem(SOURCE_KEY) === null) localStorage.setItem(SOURCE_KEY, 'db');
      } catch {
        // This is only a hint. The database transaction already committed.
      }
    }
  }

  async clearSaves(): Promise<void> {
    // An old local copy must not resurface when the database becomes empty.
    const previous = localStorage.getItem(SOURCE_KEY);
    const updateSource = previous !== 'db';
    if (updateSource) localStorage.setItem(SOURCE_KEY, 'db');
    try {
      // A late abort must roll back both deletes together. Settings stay in this store.
      await this.run('readwrite', (store) => {
        store.delete('backup');
        return store.delete('main');
      });
    } catch (error) {
      if (updateSource) {
        try {
          if (previous === null) localStorage.removeItem(SOURCE_KEY);
          else localStorage.setItem(SOURCE_KEY, previous);
        } catch {
          // Best-effort rollback if localStorage cannot be restored.
        }
      }
      throw error;
    }
  }
}

class LocalStorageStore implements KeyValueStore {
  readonly writeRescue = browserRescue.writeRescue;
  readonly readRescue = browserRescue.readRescue;
  readonly clearRescue = browserRescue.clearRescue;

  async read(slot: SaveSlot): Promise<string | null> {
    return localStorage.getItem(FALLBACK_PREFIX + slot);
  }

  async write(slot: SaveSlot, text: string): Promise<void> {
    // A blocked database on a visit to the title alone must not switch a
    // returning player to an empty fallback on their next visit.
    const claim = slot === 'main' && localStorage.getItem(SOURCE_KEY) === null;
    if (claim) localStorage.setItem(SOURCE_KEY, 'local');
    try {
      localStorage.setItem(FALLBACK_PREFIX + slot, text);
    } catch (error) {
      if (claim) localStorage.removeItem(SOURCE_KEY);
      throw error;
    }
  }

  async clearSaves(): Promise<void> {
    if (localStorage.getItem(SOURCE_KEY) !== 'local') localStorage.setItem(SOURCE_KEY, 'local');
    localStorage.removeItem(FALLBACK_PREFIX + 'backup');
    localStorage.removeItem(FALLBACK_PREFIX + 'main');
  }
}

class MemoryStore implements KeyValueStore {
  readonly persistent = false;
  readonly primaryUnavailable: boolean;
  private readonly values = new Map<SaveSlot, string>();
  private rescue: string | null = null;

  constructor(primaryUnavailable = false) {
    this.primaryUnavailable = primaryUnavailable;
  }

  writeRescue(text: string): void {
    this.rescue = text;
  }

  readRescue(): string | null {
    return this.rescue;
  }

  clearRescue(): void {
    this.rescue = null;
  }

  async read(slot: SaveSlot): Promise<string | null> {
    return this.values.get(slot) ?? null;
  }

  async write(slot: SaveSlot, text: string): Promise<void> {
    this.values.set(slot, text);
  }

  async clearSaves(): Promise<void> {
    this.values.delete('backup');
    this.values.delete('main');
  }
}

/** Keep the same slots across a reload, even if storage permissions changed.
 * Opening a second set of slots would silently roll back an import or wipe. */
export async function openStore(): Promise<KeyValueStore> {
  let source: string | null = null;
  let legacyLocal = false;
  try {
    source = localStorage.getItem(SOURCE_KEY);
    if (source !== null && source !== 'local' && source !== 'db') return new MemoryStore(true);
    legacyLocal = !source && ['main', 'backup'].some((slot) => localStorage.getItem(FALLBACK_PREFIX + slot) !== null);
  } catch {
    return new MemoryStore(true);
  }
  if (source !== 'local') {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const store = new IndexedDbStore();
        await store.read('settings');
        // Before source tracking, both could exist. Keep IndexedDB's original
        // priority, but never prefer an empty database to a fallback save.
        if (!legacyLocal || await store.read('main') !== null || await store.read('backup') !== null) {
          return store;
        }
        break;
      } catch (error) {
        const blocked = error instanceof DOMException && error.name === 'SecurityError';
        if (!blocked && attempt === 0) {
          await new Promise<void>((resolve) => setTimeout(resolve, 120));
          continue;
        }
        // An absent source hint does not prove that a temporarily inaccessible database is empty.
        return new MemoryStore(true);
      }
    }
  }
  return new LocalStorageStore();
}

export function memoryStore(): KeyValueStore {
  return new MemoryStore();
}
