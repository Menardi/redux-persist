# @menardi/redux-persist

```
npm install @menardi/redux-persist
```

A fork of [redux-persist](https://github.com/rt2zz/redux-persist) (forked from v6.0.0) which is focused on more reliable usage as a permanent store rather than a cache.

## Main differences to redux-persist

I use this fork for my mobile apps, so my main goal is to ensure it stores data reliably inside a mobile app like React Native or Capacitor.

- Throws errors instead of silently deleting data when something goes wrong
- Stored state is deeply merged into your initial state by default, so new keys you add to your initial state with default values work as expected
- Support for Redux v5 and @reduxjs/toolkit

### Key breaking changes from redux-persist v6

1. The `stateReconciler` config option has been removed, and replaced with `rehydrationDepthLimit`
    - `stateReconciler: autoMergeLevel1` -> `rehydrationDepthLimit: 1`
    - `stateReconciler: autoMergeLevel2` -> `rehydrationDepthLimit: 2`
    - `stateReconciler: hardSet` -> removed
    - By default there is no limit, so stored state is deeply merged into the initial state
2. The `whitelist` and `blacklist` config options have been renamed
    - `whitelist` -> `allowlist`
    - `blacklist` -> `blocklist`
3. `persistCombineReducers` has been removed
    - If you were using this, separately call `combineReducers` and `persistReducer` instead
4. The `redux-persist/lib/storage` export has been removed
    - This offered browser-specific storage. Instead, set `storage: localStorage` or `storage: sessionStorage` directly
5. The deprecated `keyPrefix` config option has been removed
6. The `createTransform` function now takes an object argument
    - `createTransform(in, out, { whitelist: ['myReducer'] })` -> `createTransform({ reducerName: 'myReducer', onBeforePersist: in, onBeforeRehydrate: out })`
7. The `serialize` and `deserialize` config options have been removed
    - Use `transforms` instead
8. Stored data is written in a new format
    - Data stored by redux-persist v6 is still read, and is rewritten in the new format on the next write
    - Once data is written in the new format, it cannot be read by redux-persist v6 or versions of this fork before v10, so you cannot switch back
9. The `onError` config option is now required
    - Without it, failures to load or save data would go unnoticed in production

For a full list of breaking changes, check the [CHANGELOG](./CHANGELOG.md).

## Basic Usage
Basic usage involves adding `persistReducer` and `persistStore` to your setup.

```ts
// configureStore.ts
import { combineReducers, configureStore } from '@reduxjs/toolkit';
import { persistReducer, persistStore, ALL_PERSIST_ACTIONS } from '@menardi/redux-persist';

const rootReducer = combineReducers({
  // your reducers here
});

const persistedReducer = persistReducer({
  key: 'root',
  storage: MyStorage,
  onError: (err) => {
    // Typically these errors are unrecoverable, and you should use this to show an error message to the user
    console.error(err);
  },
}, rootReducer);

export const store = configureStore({
  reducer: persistedReducer,
  middleware: (getDefaultMiddleware) => (
    getDefaultMiddleware({
      serializableCheck: {
        // This tells redux-toolkit to ignore its serializability check for redux-persist's internal actions
        ignoredActions: ALL_PERSIST_ACTIONS,
      },
    })
  ),
});

export const persistor = persistStore(store);
```

### Usage with React

If you are using React, wrap your root component with `PersistGate`. This delays the rendering of your app's UI until your persisted state has been retrieved and saved to redux. **NOTE** the `PersistGate` loading prop can be null, or any react instance, e.g. `loading={<Loading />}`

```ts
import { PersistGate } from '@menardi/redux-persist/integration/react'

// ... normal setup, create store and persistor, import components etc.

const App = () => {
  return (
    <Provider store={store}>
      <PersistGate loading={null} persistor={persistor}>
        <RootComponent />
      </PersistGate>
    </Provider>
  );
};
```

## Error handling

One of the main changes from the original `redux-persist` is that if stored data cannot be loaded, we never overwrite it. Instead, we stop persisting for that key and call `onError`, which is required.

Some scenarios where `onError` will be called include:
- Reading from storage fails
- The stored data cannot be parsed
- A migration throws or rejects
- Loading takes longer than `timeout`
- State cannot be transformed or serialized for storage

If loading fails, the persistor never finishes bootstrapping, so `PersistGate` will keep showing its loading state. Use `onError` to report the error and show an error screen to the user.

If a write to storage fails, `writeFailHandler` is called instead, and persistence continues.

```ts
const persistedReducer = persistReducer({
  key: 'root',
  storage: MyStorage,
  onError: (err) => {
    console.error(err);
  },
  writeFailHandler: (err) => {
    console.error(err);
  },
}, rootReducer);
```

## Storage

Any storage which provides `getItem`, `setItem` and `removeItem` functions can be used for your persistor.

### React Native

If you're starting a new React Native project, `react-native-mmkv` is the recommended storage option due to its speed and synchronous reads.

#### react-native-mmkv

You can create your own wrapper around react-native-mmkv to match the format that redux-persist expects.

```ts
import { createMMKV } from 'react-native-mmkv';

const mmkvStorage = createMMKV();

const PersistCompatibleMmkv = {
  setItem: (key: string, value: string) => {
    mmkvStorage.set(key, value);
  },
  getItem: (key: string) => {
    return mmkvStorage.getString(key);
  },
  removeItem: (key: string) => {
    mmkvStorage.remove(key);
  },
};

const rootReducer = combineReducers({
  // your reducers here
});

const persistedReducer = persistReducer({
  key: 'root',
  storage: PersistCompatibleMmkv,
  onError: (err) => console.error(err),
}, rootReducer);
```

#### @react-native-async-storage/async-storage

AsyncStorage already provides the exact functions needed, and so can be passed directly to `persistReducer` as is.

```ts
import AsyncStorage from '@react-native-async-storage/async-storage';

const rootReducer = combineReducers({
  // your reducers here
});

const persistedReducer = persistReducer({
  key: 'root',
  storage: AsyncStorage,
  onError: (err) => console.error(err),
}, rootReducer);
```

### Capacitor

#### @capacitor/preferences

You can create your own wrapper around @capacitor/preferences to match the format that redux-persist expects.

```ts
import { Preferences } from '@capacitor/preferences'

const PersistCompatiblePreferences = {
  setItem: (key: string, value: string) => {
    return Preferences.set({ key, value });
  },
  getItem: async (key: string) => {
    const result = await Preferences.get({ key });
    return result.value;
  },
  removeItem: (key: string) => {
    return Preferences.remove({ key });
  },
};

const rootReducer = combineReducers({
  // your reducers here
});

const persistedReducer = persistReducer({
  key: 'root',
  storage: PersistCompatiblePreferences,
  onError: (err) => console.error(err),
}, rootReducer);
```

### Browser

#### localStorage

> [!IMPORTANT]
> If you're using redux-persist in a hybrid mobile app (like Capacitor or Cordova), do not use localStorage.
> The iOS system treats localStorage like a cache that can be cleared, so data can be lost unexpectedly.
> For hybrid apps, use a native storage option, like `@capacitor/preferences` above.

localStorage already provides the exact functions needed, and so can be passed directly to `persistReducer` as is.

```ts
const rootReducer = combineReducers({
  // your reducers here
});

const persistedReducer = persistReducer({
  key: 'root',
  storage: localStorage,
  onError: (err) => console.error(err),
}, rootReducer);
```

## Allowlist and Blocklist

To block specific reducers from being persisted, add them to the `blocklist` config array. If you want to only persist specific reducers, you can use the `allowlist` config option.

```js
// BLOCKLIST
const persistConfig = {
  key: 'root',
  storage: storage,
  onError: (err) => console.error(err),
  blocklist: ['navigation'] // navigation will not be persisted
};

// ALLOWLIST
const persistConfig = {
  key: 'root',
  storage: storage,
  onError: (err) => console.error(err),
  allowlist: ['navigation'] // only navigation will be persisted
};
```

## Migrations
`persistReducer` has a general purpose "migrate" config which will be called after getting stored state but before actually reconciling with the reducer. It can be any function which takes state as an argument and returns a promise to return a new state object.

Redux Persist ships with `createMigrate`, which helps create a synchronous migration for moving from any version of stored state to the current state version.

### Example with createMigrate
```ts
import { combineReducers, configureStore } from '@reduxjs/toolkit';
import { createMigrate, persistReducer, persistStore, ALL_PERSIST_ACTIONS } from '@menardi/redux-persist';

const rootReducer = combineReducers({
  // your reducers here
});

const migrations = {
  0: (state) => {
    // migration to delete "device"
    return {
      ...state,
      device: undefined
    }
  },
  1: (state) => {
    // migration to keep only "device"
    return {
      device: state.device
    }
  }
}

const persistedReducer = persistReducer({
  key: 'root',
  version: 1,
  storage: MyStorage,
  onError: (err) => console.error(err),
  migrate: createMigrate(migrations),
}, rootReducer);

...
```

### Alternative
The migrate method can be any function with which returns a promise of new state.
```ts
const persistedReducer = persistReducer({
  key: 'root',
  version: 1,
  storage: MyStorage,
  onError: (err) => console.error(err),
  migrate: (state) => {
    console.log('Migration Running!')
    return Promise.resolve(state)
  }
}, rootReducer);
```

## Transforms
Transforms allow you to customize the state object that gets persisted and rehydrated.

When the state object gets persisted, it first gets serialized with `JSON.stringify()`. If parts of your state object are not mappable to JSON objects, the serialization process may transform these parts of your state in unexpected ways. For example, the javascript [Set](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Set) type does not exist in JSON. When you try to serialize a Set via `JSON.stringify()`, it gets converted to an empty object, which is almost definitely not what you want.

Below is a Transform that successfully persists a Set property, which simply converts it to an array and back. In this way, the Set gets converted to an Array, which is a recognized data structure in JSON. When pulled out of the persisted store, the array gets converted back to a Set before being saved to the redux store.

```ts
import { createTransform } from '@menardi/redux-persist';

const rootReducer = combineReducers({
  reducerWithSet: ...
});

type RootState = ReturnType<typeof rootReducer>;

const SetTransform = createTransform<RootState, 'reducerWithSet'>({
  reducerName: 'reducerWithSet',
  onBeforePersist: (state) => {
    // Note that `state` is the state of the specified reducer (`reducerWithSet`), not the `rootReducer`
    return { ...state, mySet: [...state.mySet] };
  },
  onBeforeRehydrate: (state) => {
    return { ...state, mySet: new Set(state.mySet) };
  },
});

const persistedReducer = persistReducer({
  key: 'root',
  storage: MyStorage,
  onError: (err) => console.error(err),
  transforms: [SetTransform]
}, rootReducer);
```
