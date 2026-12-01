import { KEY_PREFIX } from './constants';
import { runTransforms } from './transforms';
import { Persistoid, PersistConfig } from './types';
import { logger } from './utils';

type IntervalID = ReturnType<typeof setInterval>;

export default function createPersistoid(config: PersistConfig): Persistoid {
  const blocklist: Array<string> | null = config.blocklist || null;
  const allowlist: Array<string> | null = config.allowlist || null;
  const transforms = config.transforms || [];
  const throttle = config.throttle || 0;
  const storageKey = `${KEY_PREFIX}${config.key}`;
  const storage = config.storage;

  const writeFailHandler = config.writeFailHandler || null;

  // initialize stateful values
  let lastState: Record<string, any> = {};
  const stagedState: Record<string, string> = {};
  const keysToProcess: Array<string> = [];
  let timeIterator: IntervalID | null = null;
  let writePromise: Promise<any> | null = null;
  let failure: Error | null = null;

  const update = (state: Record<string, any>): void => {
    if (failure) return;

    // add any changed keys to the queue
    Object.keys(state).forEach(key => {
      if (!passesAllowBlocklists(key)) return; // is keyspace ignored? noop
      if (lastState[key] === state[key]) return; // value unchanged? noop
      if (keysToProcess.indexOf(key) !== -1) return; // is key already queued? noop
      keysToProcess.push(key); // add key to queue
    });

    //if any key is missing in the new state which was present in the lastState,
    //add it for processing too
    Object.keys(lastState).forEach(key => {
      if (
        state[key] === undefined &&
        passesAllowBlocklists(key) &&
        keysToProcess.indexOf(key) === -1 &&
        lastState[key] !== undefined
      ) {
        keysToProcess.push(key);
      }
    });

    // start the time iterator if not running (read: throttle)
    if (timeIterator === null) {
      timeIterator = setInterval(processNextKey, throttle);
    }

    lastState = state;
  };

  function processNextKey(): void {
    if (keysToProcess.length === 0) {
      if (timeIterator) clearInterval(timeIterator);
      timeIterator = null;
      return;
    }

    const key = keysToProcess.shift()!;
    let serialized: string | undefined;
    try {
      serialized = JSON.stringify(runTransforms({
        state: lastState[key],
        reducerName: key,
        direction: 'beforePersist',
        allTransforms: transforms,
      }));
    } catch (err) {
      fail(key, err);
      return;
    }

    // JSON.stringify returns undefined for e.g. undefined or functions
    if (serialized === undefined) {
      delete stagedState[key];
    } else {
      stagedState[key] = serialized;
    }

    if (keysToProcess.length === 0) {
      writeStagedState();
    }
  }

  function writeStagedState(): void {
    // cleanup any removed keys just before write.
    Object.keys(stagedState).forEach(key => {
      if (lastState[key] === undefined) {
        delete stagedState[key];
      }
    });

    // Wrap in promise to allow for synchronous `setItem` calls. We create a new Promise rather than
    // just using `Promise.resolve` so errors on synchronous writes are thrown correctly.
    writePromise = new Promise((resolve) => {
      // Values are already serialized, so join them into a JSON object
      const serialized = `{${Object.keys(stagedState).map(key => `${JSON.stringify(key)}:${stagedState[key]}`).join(',')}}`;
      return resolve(storage.setItem(storageKey, serialized));
    }).catch(onWriteFail);
  }

  // Writing the other keys would leave this key stale or missing in storage, so stop persisting entirely
  function fail(key: string, reason: unknown): void {
    const err = reason instanceof Error
      ? reason
      : new Error(`redux-persist: Failed to prepare "${key}" for storage for persist key "${config.key}"`);
    failure = err;
    keysToProcess.length = 0;
    if (timeIterator) clearInterval(timeIterator);
    timeIterator = null;

    logger.error(`Stopping persistence, as "${key}" could not be prepared for storage`, err);
    // `fail` can run inside a reducer during `flush`, where `onError` must not dispatch
    setTimeout(() => config.onError?.(err));
  }

  function passesAllowBlocklists(key: string): boolean {
    if (key === '_persist') return true;
    if (allowlist && allowlist.indexOf(key) === -1) return false;
    if (blocklist && blocklist.indexOf(key) !== -1) return false;
    return true;
  }

  function onWriteFail(err: Error): void {
    if (writeFailHandler) writeFailHandler(err);
    if (err) {
      logger.error('Error writing data to storage', err);
    }
  }

  const flush = (): Promise<any> => {
    while (keysToProcess.length !== 0) {
      processNextKey();
    }

    if (failure) return Promise.reject(failure);
    return writePromise || Promise.resolve();
  };

  return {
    update,
    flush,
  };
}
