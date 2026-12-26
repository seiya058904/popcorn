const DB_NAME = 'pop-popcorn';
const STORE = 'saves';
const FALLBACK_PREFIX = 'pop-popcorn:';
const RESCUE_KEY = `${FALLBACK_PREFIX}rescue`;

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
  read(slot: SaveSlot): Promise<string | null>;
  write(slot: SaveSlot, text: string): Promise<void>;
  clearSaves(): Promise<void>;
  /** A synchronous copy for a page going away, when an asynchronous write may never finish. */
  writeRescue(text: string): void;
  readRescue(): string | null;
  clearRescue(): void;
}

/** Storage can be blocked at any moment, and none of these calls may ever throw. */
const browserRescue = {
  writeRescue(text: string): void {
    try {
      localStorage.setItem(RESCUE_KEY, text);
    } catch {
      // Without storage there is nowhere left to put it.
    }
  },
  readRescue(): string | null {
    try {
      return localStorage.getItem(RESCUE_KEY);
    } catch {
      return null;
    }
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
    this.db ??= new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE);
      request.onsuccess = () => {
        // The browser may close the connection at any time; the next save reopens it.
        request.result.onclose = () => (this.db = null);
        resolve(request.result);
      };
      request.onerror = () => reject(request.error ?? new Error('IndexedDB failed to open'));
    });
    return this.db;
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
      this.db = null;
      if (!(error instanceof DOMException) || error.name !== 'InvalidStateError') throw error;
      return this.attempt(mode, action);
    }
  }

  async read(slot: SaveSlot): Promise<string | null> {
    const value = await this.run<unknown>('readonly', (store) => store.get(slot));
    return typeof value === 'string' ? value : null;
  }

  async write(slot: SaveSlot, text: string): Promise<void> {
    await this.run('readwrite', (store) => store.put(text, slot));
  }

  async clearSaves(): Promise<void> {
    // A late abort must roll back both deletes together. Settings stay in this store.
    await this.run('readwrite', (store) => {
      store.delete('backup');
      return store.delete('main');
    });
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
    localStorage.setItem(FALLBACK_PREFIX + slot, text);
  }

  async clearSaves(): Promise<void> {
    localStorage.removeItem(FALLBACK_PREFIX + 'backup');
    localStorage.removeItem(FALLBACK_PREFIX + 'main');
  }
}

class MemoryStore implements KeyValueStore {
  readonly persistent = false;
  private readonly values = new Map<SaveSlot, string>();
  private rescue: string | null = null;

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

/** IndexedDB, then localStorage, then memory: private windows may block the first two. */
export async function openStore(): Promise<KeyValueStore> {
  try {
    const store = new IndexedDbStore();
    await store.read('settings');
    return store;
  } catch {
    try {
      localStorage.setItem(`${FALLBACK_PREFIX}probe`, '1');
      localStorage.removeItem(`${FALLBACK_PREFIX}probe`);
      return new LocalStorageStore();
    } catch {
      return new MemoryStore();
    }
  }
}

export function memoryStore(): KeyValueStore {
  return new MemoryStore();
}
