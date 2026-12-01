import { useFakeTimers } from 'sinon';
import { describe, expect, it } from 'vitest';

import createPersistoid from '../src/createPersistoid';
import getStoredState from '../src/getStoredState';
import { PersistConfig, Storage } from '../src/types';
import { createInMemoryStorage } from './utils/inMemoryStorage';

const createStorage = (serialized: string, sync = false): Storage => {
  const getItem = (key: string) => (key === 'persist:test' ? serialized : null);
  return sync
    ? { getItem, setItem: () => {}, removeItem: () => {} }
    : { getItem: (key: string) => Promise.resolve(getItem(key)), setItem: () => Promise.resolve(), removeItem: () => Promise.resolve() };
};

describe('getStoredState', () => {
  const _persist = { version: 1, rehydrated: true };
  const serialized = JSON.stringify({ counter: 15, user: 'tester', _persist });

  it('works with an asynchronous getItem (promise)', async () => {
    const config: PersistConfig = { key: 'test', onError: () => {}, storage: createStorage(serialized) };

    const result = await getStoredState(config);
    expect(result).toEqual({ counter: 15, user: 'tester', _persist });
  });

  it('works with a synchronous getItem', async () => {
    const config: PersistConfig = { key: 'test', onError: () => {}, storage: createStorage(serialized, true) };

    const result = await getStoredState(config);
    expect(result).toEqual({ counter: 15, user: 'tester', _persist });
  });

  it('does not mistake new data with only string values for legacy data', async () => {
    const stringValues = JSON.stringify({ a: '1', b: 'true', _persist });
    const config: PersistConfig = { key: 'test', onError: () => {}, storage: createStorage(stringValues) };

    const result = await getStoredState(config);
    expect(result).toEqual({ a: '1', b: 'true', _persist });
  });

  it('reads legacy data where each key was serialized separately', async () => {
    const legacy = JSON.stringify({
      counter: JSON.stringify(15),
      user: JSON.stringify('tester'),
      _persist: JSON.stringify(_persist),
    });
    const config: PersistConfig = { key: 'test', onError: () => {}, storage: createStorage(legacy) };

    const result = await getStoredState(config);
    expect(result).toEqual({ counter: 15, user: 'tester', _persist });
  });

  it('reads legacy data where _persist was blocklisted', async () => {
    const legacy = JSON.stringify({ counter: JSON.stringify(15), user: JSON.stringify('tester') });
    const config: PersistConfig = { key: 'test', onError: () => {}, storage: createStorage(legacy) };

    const result = await getStoredState(config);
    expect(result).toEqual({ counter: 15, user: 'tester' });
  });

  it('throws if legacy _persist has no valid version', async () => {
    const legacy = JSON.stringify({ counter: JSON.stringify(15), _persist: JSON.stringify('encoded') });
    const config: PersistConfig = { key: 'test', onError: () => {}, storage: createStorage(legacy) };

    await expect(getStoredState(config)).rejects.toThrow('Stored _persist has no valid version');
  });

  it('throws rather than guessing if data without _persist is not in the legacy format', async () => {
    const config: PersistConfig = { key: 'test', onError: () => {}, storage: createStorage(JSON.stringify({ settings: { theme: 'dark' } })) };

    await expect(getStoredState(config)).rejects.toThrow(SyntaxError);
  });

  it('runs beforeHydrate transforms on both formats', async () => {
    const legacy = JSON.stringify({ counter: JSON.stringify(15), _persist: JSON.stringify(_persist) });
    const transforms = [{ reducerName: 'counter', onBeforeRehydrate: (state: number) => state * 2 }];

    expect(await getStoredState({ key: 'test', onError: () => {}, storage: createStorage(serialized), transforms }))
      .toMatchObject({ counter: 30 });
    expect(await getStoredState({ key: 'test', onError: () => {}, storage: createStorage(legacy), transforms }))
      .toMatchObject({ counter: 30 });
  });

  it('reads back what createPersistoid writes', async () => {
    const clock = useFakeTimers();
    const storage = createInMemoryStorage();
    const config: PersistConfig = { key: 'test', onError: () => {}, storage };
    const state = { counter: 15, user: 'tester', nested: { quote: 'say "hi" \\ bye' }, _persist };

    createPersistoid(config).update(state);
    clock.tick(1);
    clock.restore();

    expect(await getStoredState(config)).toEqual(state);
  });
});
