# Changelog

## [10.0.0] - 2026-12-01

This version is focused on making it harder to accidentally cause data loss, by making more scenarios throw an error instead of silently deleting or overwriting the stored data.

### Changed

- **Breaking**: The `onError` config option is now required, as failures to load or save data would otherwise go unnoticed in production
- **Breaking**: Stored state is now written as plain JSON, instead of JSON containing a separately serialized string for each reducer key. This makes writes and reads faster and stored data around 20% smaller
  - Data stored in the old format is still read, and is rewritten in the new format on the next write
  - Code which reads the stored data directly (outside of this library) will need to be updated
  - Once data is written in the new format, earlier versions cannot read it, so downgrading is not supported
- **Breaking**: An error is thrown when the configured `version` is a downgrade of the stored data (instead of logging and continuing)
- **Breaking**: Any transform or serialization errors now call `onError`, instead of skipping that key and continuing writing
- **Breaking**: `createMigrate` migrations must now return a state object, and are never called with `undefined`
- The default `timeout` is now 10 seconds (increased from 5s)
- `react` is now declared as an optional peer dependency (only needed if using `@menardi/redux-persist/integration/react`)

### Removed

- **Breaking**: `createPersistoid`, `getStoredState` and the `Persistoid` type are no longer exported, as they are internal to `persistReducer`
- **Breaking**: `_persist` can no longer be blocklisted or have transforms applied to it
  - This key is for internal use, so removing these options helps prevent accidental breaking of persistence

### Fixed

- Fixed a type error when passing an explicit state type to `persistReducer` with a reducer from `combineReducers`
- Fixed Node import issues (the library is now bundled using `tsdown`)
- Fixed persistence only working for the timeout period after a pause and resume
- Fixed stored data still being rehydrated if loading finished after the timeout, after `onError` had already been called
- Fixed stored data being overwritten with initial state if storage or a migration rejected with a falsy value (e.g. `Promise.reject()`)
- Fixed stored data being overwritten with initial state if a transform or migration returned `undefined`
- Fixed synchronous migration failures not calling `onError`

## [9.0.0] - 2026-11-14

### Changed

- **Breaking**: Stored state is now deeply merged by default (set `rehydrationDepthLimit: 2` to keep the previous behaviour)
  - `rehydrationDepth` has been renamed to `rehydrationDepthLimit` (defaults to no limit)
  - Stored values which are not plain objects (e.g. `null`) now always replace initial values, instead of being ignored or spread into them
  - Stored `undefined` values are now always ignored, keeping the initial value

### Removed

- **Breaking**: The deprecated `whitelist` and `blacklist` config options have been removed (use `allowlist` and `blocklist` instead)
- **Breaking**: The deprecated `serialize` and `deserialize` config options have been removed (use `transforms` instead)

## [8.0.0] - 2026-02-17

### Changed

- **Breaking**: `createTransform` now takes an object argument to allow for stronger typing, and to make it more clear when each transform is called
- The `serialize` and `deserialize` config options have been marked as deprecated (in favour of using `transforms`) and will be removed in a future version

### Fixed

- Fixed non-toolkit reducers being typed as `never`

### Removed

- Removed `debug` config option, which was being used inconsistently internally

## [7.0.1] - 2026-02-16

### Added

- Added support for using synchronous storage directly without a wrapper

## [7.0.0] - 2026-02-10

This is the first version of `@menardi/redux-persist`, forked from `redux-persist@6.0.0`.

### Added

- Added `rehydrationDepth` config option to simplify state reconciliation
- Added tests to cover more cases, replacing `ava` with `vitest`

### Changed

- Migrated the codebase from Flow to Typescript
- Errors are now thrown when something goes wrong, instead of deleting the persisted data and starting the persistor from scratch
- State reconciliation defaults to level 2, which means that adding new keys inside a reducer with default values works as expected
- The `whitelist` and `blacklist` config options have been renamed to `allowlist` and `blocklist`, but the old names are still supported for backwards compatibility

### Fixed

- Fixed Typescript errors when using Redux v5 and @reduxjs/toolkit

### Removed

- The `stateReconciler` config option has been removed, and replaced with `rehydrationDepth`
- `persistCombineReducers` has been removed
- The `redux-persist/lib/storage` export has been removed
- The deprecated `keyPrefix` config option has been removed
