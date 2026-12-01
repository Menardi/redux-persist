import { spy, useFakeTimers, type SinonFakeTimers, type SinonSpy } from 'sinon';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';

import createPersistoid from '../src/createPersistoid';
import { PersistConfig } from '../src/types';
import { createInMemoryStorage } from './utils/inMemoryStorage';

describe('createPersistoid', () => {
  let memoryStorage: ReturnType<typeof createInMemoryStorage>;
  let setItemSpy: SinonSpy;
  let clock: SinonFakeTimers;
  let config: PersistConfig;

  beforeEach(() => {
    memoryStorage = createInMemoryStorage();
    setItemSpy = spy(memoryStorage, 'setItem');
    clock = useFakeTimers();
    config = {
      key: 'persist-reducer-test',
      version: 1,
      storage: memoryStorage,
      onError: () => {},
    };
  });

  afterEach(() => {
    clock.restore();
  });

  it('writes transformed data to storage', () => {
    const { update } = createPersistoid({
      ...config,
      transforms: [
        {
          reducerName: 'count',
          onBeforePersist: (state: number) => state * 10,
        },
      ],
    });

    update({ count: 5 });
    clock.tick(1);

    expect(setItemSpy.calledOnce).toBe(true);
    // The transform should have turned 5 into 50
    expect(setItemSpy.firstCall.args[1]).toBe('{"count":50}');
  });

  it('does not write any keys and stops persisting if a transform fails', () => {
    const onError = spy();
    let shouldThrow = true;
    const { update } = createPersistoid({
      ...config,
      onError,
      transforms: [
        {
          reducerName: 'count',
          onBeforePersist: (state: number) => {
            if (shouldThrow) throw new Error('transform error');
            return state;
          },
        },
        {
          reducerName: 'name',
          onBeforePersist: (state: string) => state.toUpperCase(),
        },
      ],
    });

    update({ count: 5, name: 'alice' });
    clock.tick(10);
    expect(setItemSpy.called).toBe(false);
    expect(onError.callCount).toBe(1);
    expect(onError.firstCall.args[0].message).toBe('transform error');

    shouldThrow = false;
    update({ count: 6, name: 'bob' });
    clock.tick(10);
    expect(setItemSpy.called).toBe(false);
    expect(onError.callCount).toBe(1);
  });

  it('does not write and calls onError if serialization fails for a key', () => {
    const onError = spy();
    const { update } = createPersistoid({ ...config, onError });

    update({ a: BigInt(1), b: 1 });
    clock.tick(10);
    expect(setItemSpy.called).toBe(false);
    expect(onError.callCount).toBe(1);
    expect(onError.firstCall.args[0].message).toContain('BigInt');
  });

  it('does not write and calls onError if a transform returns undefined', () => {
    const onError = spy();
    const { update } = createPersistoid({
      ...config,
      onError,
      transforms: [{ reducerName: 'count', onBeforePersist: () => undefined }],
    });

    update({ count: 5 });
    clock.tick(10);
    expect(setItemSpy.called).toBe(false);
    expect(onError.callCount).toBe(1);
    expect(onError.firstCall.args[0].message).toContain('onBeforePersist transform for "count" returned undefined');
  });

  it('rejects flush if a key cannot be prepared for storage', async () => {
    const { update, flush } = createPersistoid(config);

    update({ a: BigInt(1) });
    await expect(flush()).rejects.toThrow('BigInt');
    expect(setItemSpy.called).toBe(false);
  });

  it('skips keys whose values cannot be serialized to JSON', () => {
    const { update } = createPersistoid(config);

    update({ fn: () => {}, a: 1 });
    clock.tick(1);
    expect(setItemSpy.firstCall.args[1]).toBe('{"a":1}');
  });

  it('only writes valid JSON for keys which need escaping', () => {
    const { update } = createPersistoid(config);
    const state = { 'say "hi"': 'back\\slash', 'line\nbreak': { x: '"' } };

    update(state);
    clock.tick(1);
    expect(JSON.parse(setItemSpy.firstCall.args[1])).toEqual(state);
  });
});
