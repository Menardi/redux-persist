import { configureStore, createSlice } from '@reduxjs/toolkit';
import { combineReducers, createStore } from 'redux';
import { spy } from 'sinon';
import { describe, expect, it } from 'vitest';

import persistReducer from '../src/persistReducer';
import persistStore from '../src/persistStore';
import brokenStorage from './utils/brokenStorage';
import { createInMemoryStorage } from './utils/inMemoryStorage';
import { ALL_PERSIST_ACTIONS } from '../src/constants';

const reducer = () => ({});
const config = {
  key: 'persist-reducer-test',
  version: 1,
  storage: createInMemoryStorage(),
  timeout: 5,
  onError: () => {},
};

describe('complete integration', () => {
  it('multiple persistReducers work together', () => {
    return new Promise<void>((resolve) => {
      const r1 = persistReducer(config, reducer);
      const r2 = persistReducer(config, reducer);
      const rootReducer = combineReducers({ r1, r2 });
      const store = createStore(rootReducer);
      const persistor = persistStore(store, {}, () => {
        expect(persistor.getState().bootstrapped).toBe(true);
        resolve();
      });
    });
  });

  it('persistStore timeout 0 never bootstraps', () => {
    return new Promise<void>((resolve, reject) => {
      const r1 = persistReducer({...config, storage: brokenStorage, timeout: 0}, reducer);
      const rootReducer = combineReducers({ r1 });
      const store = createStore(rootReducer);
      const persistor = persistStore(store, null, () => {
        reject();
      });
      setTimeout(() => {
        expect(persistor.getState().bootstrapped).toBe(false);
        resolve();
      }, 10);
    });
  });

  it('persistStore timeout calls onError and does not bootstrap', () => {
    return new Promise<void>((resolve) => {
      const onError = spy();
      const r1 = persistReducer({...config, storage: brokenStorage, onError}, reducer);
      const rootReducer = combineReducers({ r1 });
      const store = createStore(rootReducer);
      const persistor = persistStore(store, null);
      setTimeout(() => {
        expect(persistor.getState().bootstrapped).toBe(false);
        expect(onError.callCount).toBe(1);
        expect(onError.firstCall.args[0].message).toContain('Persist timed out');
        resolve();
      }, 10);
    });
  });

  it('persists and rehydrates with redux-toolkit', async () => {
    const storage = createInMemoryStorage();
    const persistConfig = {
      key: 'rtk-test',
      version: 1,
      storage,
      timeout: 5,
      onError: () => {},
    };

    const counterSlice = createSlice({
      name: 'counter',
      initialState: { value: 26 },
      reducers: {
        increment: (state) => { state.value += 1; },
      },
    });

    const persistedReducer = persistReducer(persistConfig, counterSlice.reducer);
    const store1 = configureStore({
      reducer: persistedReducer,
      middleware: (getDefaultMiddleware) =>
        getDefaultMiddleware({ serializableCheck: { ignoredActions: ALL_PERSIST_ACTIONS } }),
    });

    // Wait for first rehydration
    let persistor1!: ReturnType<typeof persistStore>;
    await new Promise<void>((resolve) => { persistor1 = persistStore(store1, null, resolve); });

    // After first rehydration, dispatch an action to change state
    store1.dispatch(counterSlice.actions.increment());
    expect(store1.getState().value).toBe(27);

    // Flush to ensure state is written to storage
    await persistor1.flush();

    // Create a second store with the same storage to verify rehydration
    const persistedReducer2 = persistReducer(persistConfig, counterSlice.reducer);
    const store2 = configureStore({
      reducer: persistedReducer2,
      middleware: (getDefaultMiddleware) =>
        getDefaultMiddleware({ serializableCheck: { ignoredActions: ALL_PERSIST_ACTIONS } }),
    });

    await new Promise<void>((resolve) => { persistStore(store2, null, resolve); });
    expect(store2.getState().value).toBe(27);
  });

  it('rehydrates legacy stored data and rewrites it in the new format', async () => {
    const storage = createInMemoryStorage();
    const persistConfig = { key: 'legacy-test', version: 1, storage, timeout: 5, onError: () => {} };
    await storage.setItem('persist:legacy-test', JSON.stringify({
      value: JSON.stringify(26),
      label: JSON.stringify('count'),
      _persist: JSON.stringify({ version: 1, rehydrated: true }),
    }));

    const counterSlice = createSlice({
      name: 'counter',
      initialState: { value: 0, label: '' },
      reducers: {
        increment: (state) => { state.value += 1; },
      },
    });

    const store = configureStore({
      reducer: persistReducer(persistConfig, counterSlice.reducer),
      middleware: (getDefaultMiddleware) =>
        getDefaultMiddleware({ serializableCheck: { ignoredActions: ALL_PERSIST_ACTIONS } }),
    });

    let persistor!: ReturnType<typeof persistStore>;
    await new Promise<void>((resolve) => { persistor = persistStore(store, null, resolve); });
    expect(store.getState()).toMatchObject({ value: 26, label: 'count' });

    store.dispatch(counterSlice.actions.increment());
    await persistor.flush();

    expect(JSON.parse(await storage.getItem('persist:legacy-test'))).toEqual({
      value: 27,
      label: 'count',
      _persist: { version: 1, rehydrated: true },
    });
  });

  describe.each([undefined, null, 0, '', 'read failed', Object.create(null)])('when loading rejects with %o', (reason) => {
    const stored = JSON.stringify({ count: 4200, _persist: { version: 1, rehydrated: true } });
    const countReducer = (state = { count: 0 }, action: { type: string }) =>
      action.type === 'INCREMENT' ? { count: state.count + 1 } : state;

    it.each(['getItem', 'migrate'])('%s: calls onError and never overwrites stored data', async (source) => {
      const storage = createInMemoryStorage();
      await storage.setItem('persist:falsy-reject-test', stored);
      const setItem = spy(storage, 'setItem');
      const readStored = storage.getItem;
      const onError = spy();
      const reject = () => Promise.reject(reason);
      if (source === 'getItem') storage.getItem = reject;
      const migrate = source === 'migrate' ? reject : undefined;

      const store = createStore(persistReducer({ key: 'falsy-reject-test', version: 1, storage, migrate, onError }, countReducer));
      const persistor = persistStore(store);
      await new Promise((resolve) => setTimeout(resolve, 10));
      store.dispatch({ type: 'INCREMENT' });
      await persistor.flush();

      expect(persistor.getState().bootstrapped).toBe(false);
      expect(onError.callCount).toBe(1);
      expect(onError.firstCall.args[0]).toBeInstanceOf(Error);
      expect(setItem.callCount).toBe(0);
      expect(await readStored('persist:falsy-reject-test')).toBe(stored);
    });
  });
});
