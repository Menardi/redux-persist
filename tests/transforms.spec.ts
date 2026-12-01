import { describe, expect, it, vi } from 'vitest';

import { createTransform, runTransforms } from '../src/transforms';

describe('runTransform', () => {
  it('throws an error if the transform function throws an error', () => {
    const transforms = [
      {
        reducerName: 'counter' as const,
        onBeforePersist: () => {
          throw new Error('transform failed');
        },
      },
    ];

    expect(() =>
      runTransforms({
        allTransforms: transforms,
        reducerName: 'counter',
        direction: 'beforePersist',
        state: 1,
      }),
    ).toThrow('transform failed');
  });

  it('only runs transforms for the given key', () => {
    const userSpy = vi.fn();
    const transforms = [
      {
        reducerName: 'counter' as const,
        onBeforePersist: (state: number) => state + 10,
      },
      {
        reducerName: 'user' as const,
        onBeforePersist: userSpy,
      },
    ];

    const result = runTransforms({
      allTransforms: transforms,
      reducerName: 'counter',
      direction: 'beforePersist',
      state: 1,
    });

    expect(result).toBe(11);
    expect(userSpy).not.toHaveBeenCalled();
  });

  it('applies transforms from left to right when persisting', () => {
    const transforms = [
      {
        reducerName: 'counter' as const,
        onBeforePersist: (state: number) => state * 2,
      },
      {
        reducerName: 'counter' as const,
        onBeforePersist: (state: number) => state + 3,
      },
    ];

    // Left to right: 5 * 2 = 10, then 10 + 3 = 13
    const result = runTransforms({
      allTransforms: transforms,
      reducerName: 'counter',
      direction: 'beforePersist',
      state: 5,
    });

    expect(result).toBe(13);
  });

  it('applies transforms from right to left when hydrating', () => {
    const transforms = [
      {
        reducerName: 'counter' as const,
        onBeforeRehydrate: (state: number) => state * 2,
      },
      {
        reducerName: 'counter' as const,
        onBeforeRehydrate: (state: number) => state + 3,
      },
    ];

    // Right to left: 5 + 3 = 8, then 8 * 2 = 16
    const result = runTransforms({
      allTransforms: transforms,
      reducerName: 'counter',
      direction: 'beforeHydrate',
      state: 5,
    });

    expect(result).toBe(16);
  });
  it.each(['beforePersist', 'beforeHydrate'] as const)('throws if a transform returns undefined %s', direction => {
    const transforms = [{ reducerName: 'counter', onBeforePersist: () => undefined, onBeforeRehydrate: () => undefined }];
    const fnName = direction === 'beforePersist' ? 'onBeforePersist' : 'onBeforeRehydrate';

    expect(() => runTransforms({ allTransforms: transforms, reducerName: 'counter', direction, state: 5 }))
      .toThrow(`${fnName} transform for "counter" returned undefined`);
  });

  it('allows a transform to return undefined for undefined state', () => {
    const transforms = [{ reducerName: 'counter', onBeforePersist: () => undefined }];

    expect(runTransforms({ allTransforms: transforms, reducerName: 'counter', direction: 'beforePersist', state: undefined }))
      .toBeUndefined();
  });
});

describe('_persist', () => {
  it('is never transformed', () => {
    const transforms = [
      { reducerName: '_persist', onBeforePersist: () => 'encrypted', onBeforeRehydrate: () => 'decrypted' },
    ];
    const _persist = { version: 1, rehydrated: true };

    expect(runTransforms({ allTransforms: transforms, reducerName: '_persist', direction: 'beforePersist', state: _persist }))
      .toBe(_persist);
    expect(runTransforms({ allTransforms: transforms, reducerName: '_persist', direction: 'beforeHydrate', state: _persist }))
      .toBe(_persist);
  });

  it('cannot be passed to createTransform', () => {
    expect(() => {
      // @ts-expect-error _persist is excluded from the allowed reducer names
      createTransform<{ _persist: object }, '_persist'>({ reducerName: '_persist', onBeforePersist: s => s });
    }).toThrow('Transforms cannot be applied to _persist');
  });
});
