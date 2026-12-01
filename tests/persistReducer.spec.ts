import { spy, type SinonSpy } from 'sinon';
import { describe, it, expect, beforeEach, vi } from 'vitest';

import { PAUSE, PERSIST, REHYDRATE } from '../src/constants';
import createMigrate from '../src/createMigrate';
import persistReducer from '../src/persistReducer';
import type { PersistConfig } from '../src/types';
import { createInMemoryStorage } from './utils/inMemoryStorage';
import sleep from './utils/sleep';
import * as autoMergeModule from '../src/stateReconciler/autoMerge';

const autoMergeSpy = vi.spyOn(autoMergeModule, 'default');

const emptyReducer = () => ({});
const config = {
  key: 'persist-reducer-test',
  version: 1,
  storage: createInMemoryStorage(),
  onError: () => {},
};

describe('persistReducer', () => {
  let register: SinonSpy;
  let rehydrate: SinonSpy;

  beforeEach(() => {
    register = spy();
    rehydrate = spy();
  });

  it('does not automatically set _persist state', () => {
    const persistedReducer = persistReducer(config, emptyReducer);
    const state = persistedReducer({} as any, {});
    expect(state._persist).toBe(undefined);
  });

  it('returns versioned, rehydrate tracked _persist state upon PERSIST', () => {
    const persistedReducer = persistReducer(config, emptyReducer);
    const state = persistedReducer({} as any, { type: PERSIST, register, rehydrate });
    expect(state._persist).toEqual({ version: 1, rehydrated: false});
  });

  it('calls register and rehydrate after PERSIST', async () => {
    const persistedReducer = persistReducer(config, emptyReducer);
    persistedReducer({} as any, { type: PERSIST, register, rehydrate });
    await sleep(1);
    expect(register.callCount).toBe(1);
    expect(rehydrate.callCount).toBe(1);
  });

  it('does not rehydrate on storage error and calls onError', async () => {
    const errorStorage = {
      getItem: () => Promise.reject(new Error('storage read error')),
      setItem: () => Promise.resolve(),
      removeItem: () => Promise.resolve(),
    };
    const onError = spy();
    const errorConfig = {
      key: 'persist-reducer-error-test',
      version: 1,
      storage: errorStorage,
      onError,
    };
    const persistedReducer = persistReducer(errorConfig, emptyReducer);
    persistedReducer({} as any, { type: PERSIST, register, rehydrate });
    // wait for getStoredState rejection + setTimeout for onError
    await sleep(10);
    expect(rehydrate.callCount).toBe(0);
    expect(onError.callCount).toBe(1);
    expect(onError.firstCall.args[0].message).toBe('storage read error');
  });

  it('pauses persistence on rehydration error', async () => {
    const errorStorage = {
      getItem: () => Promise.reject(new Error('storage error')),
      setItem: spy(() => Promise.resolve()),
      removeItem: () => Promise.resolve(),
    };
    const onError = spy();
    const errorConfig = {
      key: 'persist-reducer-pause-test',
      version: 1,
      storage: errorStorage,
      onError,
    };
    const baseReducer = (state: any = { count: 0 }, action: any) => {
      if (action.type === 'INCREMENT') return { ...state, count: state.count + 1 };
      return state;
    };

    const persistedReducer = persistReducer(errorConfig, baseReducer);
    const state = persistedReducer(undefined, { type: PERSIST, register, rehydrate });
    await sleep(10);
    // After the error, _paused should be true, so updates should not persist
    persistedReducer(state, { type: 'INCREMENT' });
    await sleep(10);
    // setItem should never have been called since persistence is paused
    expect(errorStorage.setItem.callCount).toBe(0);
  });

  it('keeps persisting after resuming from a pause for longer than the timeout', async () => {
    const storage = createInMemoryStorage();
    const onError = spy();
    const testConfig = { key: 'persist-reducer-resume-test', version: 1, storage, timeout: 20, onError };
    const baseReducer = (state: any = { count: 0 }, action: any) => {
      if (action.type === 'INCREMENT') return { ...state, count: state.count + 1 };
      return state;
    };

    const persistedReducer = persistReducer(testConfig, baseReducer);
    let state = persistedReducer(undefined, { type: 'INIT' });
    state = persistedReducer(state, { type: PERSIST, register, rehydrate });
    await sleep(1);
    state = persistedReducer(state, { type: REHYDRATE, key: testConfig.key, payload: rehydrate.firstCall.args[1] });
    state = persistedReducer(state, { type: PAUSE });
    state = persistedReducer(state, { type: PERSIST, register, rehydrate });
    await sleep(40);
    persistedReducer(state, { type: 'INCREMENT' });
    await sleep(10);

    expect(onError.callCount).toBe(0);
    expect(JSON.parse(await storage.getItem('persist:persist-reducer-resume-test')).count).toBe(1);
  });

  it.each([
    ['resolves', () => sleep(30).then(() => JSON.stringify({ count: 5, _persist: { version: 1, rehydrated: true } }))],
    ['rejects', () => sleep(30).then(() => Promise.reject(new Error('late storage error')))],
  ])('ignores a load which %s after the timeout', async (_, getItem) => {
    const storage = {
      getItem,
      setItem: spy(() => Promise.resolve()),
      removeItem: () => Promise.resolve(),
    };
    const onError = spy();
    const testConfig = { key: 'persist-reducer-late-test', version: 1, storage, timeout: 10, onError };
    const baseReducer = (state: any = { count: 0 }, action: any) => {
      if (action.type === 'INCREMENT') return { ...state, count: state.count + 1 };
      return state;
    };

    const persistedReducer = persistReducer(testConfig, baseReducer);
    const state = persistedReducer(undefined, { type: PERSIST, register, rehydrate });
    await sleep(50);
    persistedReducer(state, { type: 'INCREMENT' });
    await sleep(10);

    expect(rehydrate.callCount).toBe(0);
    expect(onError.callCount).toBe(1);
    expect(onError.firstCall.args[0].message).toContain('Persist timed out');
    expect(storage.setItem.callCount).toBe(0);
  });

  it.each(['throws', 'rejects'])('does not rehydrate and calls onError when migrate %s', async (mode) => {
    const storage = createInMemoryStorage();
    // Pre-populate storage so getStoredState returns data
    await storage.setItem('persist:persist-reducer-migrate-test', JSON.stringify({ foo: 'bar', _persist: { version: 1, rehydrated: true } }));
    const onError = spy();
    const error = new Error('migration failed');
    const migrateConfig = {
      key: 'persist-reducer-migrate-test',
      version: 2,
      storage,
      onError,
      timeout: 0,
      migrate: () => {
        if (mode === 'throws') throw error;
        return Promise.reject(error);
      },
    };
    const persistedReducer = persistReducer(migrateConfig, emptyReducer);
    persistedReducer({} as any, { type: PERSIST, register, rehydrate });
    await sleep(10);
    expect(rehydrate.callCount).toBe(0);
    expect(onError.callCount).toBe(1);
    expect(onError.firstCall.args[0]).toBe(error);
  });

  it('does not rerun migrations or write when legacy _persist has no valid version', async () => {
    const storage = createInMemoryStorage();
    const stored = JSON.stringify({ count: JSON.stringify(5), _persist: JSON.stringify('encoded') });
    await storage.setItem('persist:legacy-version-test', stored);
    const onError = spy();
    const migration = spy((state: any) => ({ ...state, count: state.count + 1 }));
    const legacyConfig = {
      key: 'legacy-version-test',
      version: 2,
      storage,
      onError,
      migrate: createMigrate({ 1: migration, 2: migration }),
    };
    const persistedReducer = persistReducer(legacyConfig, (state: any = { count: 0 }) => state);
    persistedReducer(undefined, { type: PERSIST, register, rehydrate });
    await sleep(10);
    expect(migration.called).toBe(false);
    expect(rehydrate.callCount).toBe(0);
    expect(onError.callCount).toBe(1);
    expect(onError.firstCall.args[0].message).toContain('Stored _persist has no valid version');
    expect(await storage.getItem('persist:legacy-version-test')).toBe(stored);
  });

  describe('does not rehydrate or overwrite stored data', () => {
    const stored = JSON.stringify({ count: 5, _persist: { version: 3, rehydrated: true } });

    const load = async (overrides: Partial<PersistConfig>) => {
      const storage = createInMemoryStorage();
      await storage.setItem('persist:load-fail-test', stored);
      const onError = spy();
      const persistedReducer = persistReducer(
        { key: 'load-fail-test', version: 3, storage, onError, ...overrides },
        (state: any = { count: 0 }) => state,
      );
      persistedReducer(undefined, { type: PERSIST, register, rehydrate });
      await sleep(10);
      expect(rehydrate.callCount).toBe(0);
      expect(onError.callCount).toBe(1);
      expect(await storage.getItem('persist:load-fail-test')).toBe(stored);
      return onError.firstCall.args[0].message;
    };

    it('when the stored version is newer than the current version', async () => {
      expect(await load({ version: 2 })).toContain('Stored version 3 for persist key "load-fail-test" is newer than the current version 2');
    });

    it('when the stored version is newer than the current version with createMigrate', async () => {
      expect(await load({ version: 2, migrate: createMigrate({ 2: s => s }) })).toContain('Stored version 3');
    });

    it.each([undefined, null, 5])('when a createMigrate migration returns %s', async (result) => {
      const migrate = createMigrate({ 4: () => result as any });
      expect(await load({ version: 4, migrate })).toContain(`Migration 4 returned ${String(result)} instead of a state object`);
    });

    it.each([undefined, null, 5])('when migrate resolves %s', async (result) => {
      const migrate = () => Promise.resolve(result as any);
      expect(await load({ migrate })).toContain(`migrate returned ${String(result)} instead of a state object`);
    });

    it('when a transform returns undefined while rehydrating', async () => {
      const transforms = [{ reducerName: 'count', onBeforeRehydrate: () => undefined }];
      expect(await load({ transforms })).toContain('onBeforeRehydrate transform for "count" returned undefined');
    });
  });

  it('rehydrates when migrate resolves undefined and there is no stored state', async () => {
    const onError = spy();
    const testConfig = { key: 'migrate-empty-test', version: 1, storage: createInMemoryStorage(), onError, migrate: () => Promise.resolve(undefined) };
    const persistedReducer = persistReducer(testConfig, (state: any = { count: 0 }) => state);
    persistedReducer(undefined, { type: PERSIST, register, rehydrate });
    await sleep(10);
    expect(onError.callCount).toBe(0);
    expect(rehydrate.callCount).toBe(1);
  });

  describe('rehydrationDepthLimit', () => {
    const baseReducer = (state: any = { count: 0 }, action: any) => {
      if (action.type === 'INCREMENT') return { ...state, count: state.count + 1 };
      return state;
    };

    beforeEach(() => {
      autoMergeSpy.mockClear();
    });

    it.each([
      [undefined, Infinity],
      [1, 1],
      [2, 2],
      [3, 3],
    ])('reconciles with depth limit %s -> %s', async (rehydrationDepthLimit, expectedDepth) => {
      const storage = createInMemoryStorage();
      await storage.setItem('persist:depth-test', JSON.stringify({ count: 5, _persist: { version: 1, rehydrated: true } }));
      const testConfig = { key: 'depth-test', version: 1, storage, rehydrationDepthLimit, onError: () => {} };

      const persistedReducer = persistReducer(testConfig, baseReducer);
      const state = persistedReducer(undefined, { type: PERSIST, register, rehydrate });
      await sleep(10);

      const payload = rehydrate.firstCall.args[1];
      const rehydratedState = persistedReducer(state, { type: REHYDRATE, key: testConfig.key, payload });

      expect(autoMergeSpy).toHaveBeenCalledOnce();
      expect(autoMergeSpy.mock.calls[0][3]).toBe(expectedDepth);
      expect(rehydratedState.count).toBe(5);
    });

    it('deeply merges nested stored state by default', async () => {
      const initialState = { settings: { display: { theme: { name: 'light', contrast: 'normal' }, zoom: 1 } } };
      const storage = createInMemoryStorage();
      const stored = { display: { theme: { name: 'dark' } } };
      await storage.setItem('persist:depth-deep', JSON.stringify({ settings: stored, _persist: { version: 1, rehydrated: true } }));
      const testConfig = { key: 'depth-deep', version: 1, storage, onError: () => {} };

      const persistedReducer = persistReducer(testConfig, (state: any = initialState) => state);
      const initialisedState = persistedReducer(undefined, { type: 'INIT' });
      const state = persistedReducer(initialisedState, { type: PERSIST, register, rehydrate });
      await sleep(10);

      const payload = rehydrate.firstCall.args[1];
      const rehydratedState = persistedReducer(state, { type: REHYDRATE, key: testConfig.key, payload });

      expect(rehydratedState.settings).toEqual({ display: { theme: { name: 'dark', contrast: 'normal' }, zoom: 1 } });
    });

    it.each([0, -1, 1.5, NaN, Infinity])('throws for invalid rehydrationDepthLimit %s', rehydrationDepthLimit => {
      const testConfig = { key: 'depth-invalid', version: 1, storage: createInMemoryStorage(), rehydrationDepthLimit, onError: () => {} };

      expect(() => persistReducer(testConfig, baseReducer)).toThrow('rehydrationDepthLimit must be a positive integer');
    });

    it('throws if the renamed rehydrationDepth option is set', () => {
      const testConfig = { key: 'depth-renamed', version: 1, storage: createInMemoryStorage(), rehydrationDepth: 2, onError: () => {} } as any;

      expect(() => persistReducer(testConfig, baseReducer)).toThrow('rehydrationDepth has been renamed to config.rehydrationDepthLimit');
    });
  });

  it('throws if onError is not set', () => {
    const testConfig = { ...config, onError: undefined };

    expect(() => persistReducer(testConfig as any, emptyReducer)).toThrow('config.onError is required');
  });
});
