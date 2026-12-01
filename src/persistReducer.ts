import type { Reducer } from 'redux';

import {
  FLUSH,
  PAUSE,
  PERSIST,
  PURGE,
  REHYDRATE,
  DEFAULT_VERSION,
} from './constants';
import createPersistoid from './createPersistoid';
import getStoredState from './getStoredState';
import purgeStoredState from './purgeStoredState';
import autoMerge from './stateReconciler/autoMerge';
import {
  PersistConfig,
  PersistedState,
  PersistState,
  Persistoid,
} from './types';
import { logger } from './utils';

type PersistPartial = { _persist: PersistState };

// Internal action types with callbacks
interface PersistAction {
  type: typeof PERSIST;
  register: (key: string) => void;
  rehydrate: (key: string, payload: any, err?: any) => void;
  [key: string]: any;
}

interface PurgeAction {
  type: typeof PURGE;
  result: (result: Promise<any>) => void;
  [key: string]: any;
}

interface FlushAction {
  type: typeof FLUSH;
  result: (result: Promise<any> | null) => void;
  [key: string]: any;
}

interface PauseAction {
  type: typeof PAUSE;
  [key: string]: any;
}

interface RehydrateInternalAction {
  type: typeof REHYDRATE;
  key: string;
  payload?: any;
  err?: any;
  [key: string]: any;
}

type InternalAction = PersistAction | PurgeAction | FlushAction | PauseAction | RehydrateInternalAction;

const INTERNAL_ACTION_TYPES: ReadonlySet<string> = new Set([PERSIST, PURGE, FLUSH, PAUSE, REHYDRATE]);

function isInternalAction(action: any): action is InternalAction {
  return action && typeof action.type === 'string' && INTERNAL_ACTION_TYPES.has(action.type);
}

const DEFAULT_TIMEOUT = 10000;
/*
  @TODO add validation / handling for:
  - persisting a reducer which has nested _persist
  - handling actions that fire before reydrate is called
*/
export default function persistReducer<State, PreloadedState = any>(
  config: PersistConfig,
  baseReducer: Reducer<State, any, PreloadedState>,
): Reducer<State & PersistPartial, any> {
  if (process.env.NODE_ENV !== 'production') {
    if (!config) throw new Error('config is required for persistReducer');
    if (!config.key) throw new Error('key is required in persistor config');
    if (!config.storage) {
      throw new Error(
        'redux-persist: config.storage is required. See https://github.com/menardi/redux-persist#storage for storage options',
      );
    }

    if (typeof config.onError !== 'function') {
      throw new Error('redux-persist: config.onError is required. See https://github.com/menardi/redux-persist#error-handling');
    }

    if ('rehydrationDepth' in config) {
      throw new Error('redux-persist: config.rehydrationDepth has been renamed to config.rehydrationDepthLimit');
    }

    const limit = config.rehydrationDepthLimit;
    if (limit !== undefined && !(Number.isInteger(limit) && limit >= 1)) {
      throw new Error(`redux-persist: config.rehydrationDepthLimit must be a positive integer, received ${limit}`);
    }
  }

  const version = config.version !== undefined ? config.version : DEFAULT_VERSION;

  const rehydrationDepthLimit = config.rehydrationDepthLimit ?? Infinity;

  const timeout = config.timeout !== undefined ? config.timeout : DEFAULT_TIMEOUT;
  let _persistoid: Persistoid | null = null;
  let _purge = false;
  let _paused = true;
  const conditionalUpdate = (state: State & PersistPartial): State & PersistPartial => {
    // update the persistoid only if we are rehydrated and not paused
    state._persist.rehydrated &&
      _persistoid &&
      !_paused &&
      _persistoid.update(state);
    return state;
  };

  return (state: State | undefined, action: any): State & PersistPartial => {
    const { _persist, ...rest } = (state || {}) as any;
    const restState: State = rest as State;

    if (isInternalAction(action)) {
      switch (action.type) {
        case PERSIST: {
          let _sealed = false;
          const _rehydrate = (payload: any): void => {
            // Errors are final, so a load which finishes after the timeout is ignored
            if (_sealed) {
              logger.error(`rehydrate for "${config.key}" called after timeout, ignoring`);
              return;
            }

            action.rehydrate(config.key, payload);
            _sealed = true;
          };

          // Storage and migrations can reject with any value, including falsy ones like `undefined`
          const _fail = (reason: unknown): void => {
            if (_sealed) {
              logger.error(`load for "${config.key}" failed after timeout, ignoring`, reason);
              return;
            }

            const detail = typeof reason === 'string' && reason ? `: ${reason}` : '';
            const err = reason instanceof Error
              ? reason
              : new Error(`redux-persist: Failed to load stored state for persist key "${config.key}"${detail}`);
            logger.error('Not rehydrating due to', err);
            _sealed = true;
            _paused = true; // stop any further redux-persist processing
            setTimeout(() => config.onError(err)); // wrapped in setTimeout to ensure it breaks out of the promise
          };

          /** PERSIST resumes if paused. */
          _paused = false;

          /** only ever create persistoid once, ensure we call it at least once, even if _persist has already been set */
          if (!_persistoid) _persistoid = createPersistoid(config);

          /** PERSIST can be called multiple times, noop after the first */
          if (_persist) {
            // We still need to call the base reducer because there might be nested
            // uses of persistReducer which need to be aware of the PERSIST action
            return {
              ...baseReducer(restState, action),
              _persist,
            };
          }

          if (
            typeof action.rehydrate !== 'function' ||
            typeof action.register !== 'function'
          ) {
            throw new Error(
              'redux-persist: either rehydrate or register is not a function on the PERSIST action. This can happen if the action is being replayed.',
            );
          }

          timeout &&
            setTimeout(() => {
              !_sealed && _fail(new Error(`redux-persist: Persist timed out for persist key "${config.key}"`));
            }, timeout);

          action.register(config.key);

          getStoredState(config)
            .then(async (restoredState) => {
              const state = restoredState as PersistedState;
              const storedVersion = state?._persist?.version;
              if (storedVersion !== undefined && storedVersion > version) {
                throw new Error(
                  `redux-persist: Stored version ${storedVersion} for persist key "${config.key}" is newer than the current version ${version}, and downgrading is not supported`,
                );
              }

              if (!config.migrate) return state;

              const migratedState = await config.migrate(state, version);
              // Rehydrating `undefined` would overwrite the stored data with initial state
              if (state !== undefined && (typeof migratedState !== 'object' || migratedState === null)) {
                throw new Error(`redux-persist: migrate returned ${String(migratedState)} instead of a state object for persist key "${config.key}"`);
              }

              return migratedState;
            })
            .then(_rehydrate, _fail);

          return {
            ...baseReducer(restState, action),
            _persist: { version, rehydrated: false },
          };
        }
        case PURGE: {
          _purge = true;
          action.result(purgeStoredState(config));
          return {
            ...baseReducer(restState, action),
            _persist,
          };
        }
        case FLUSH: {
          action.result(_persistoid && _persistoid.flush());
          return {
            ...baseReducer(restState, action),
            _persist,
          };
        }
        case PAUSE: {
          _paused = true;
          break;
        }
        case REHYDRATE: {
          // noop on restState if purging
          if (_purge) {
            return {
              ...restState,
              _persist: { ..._persist, rehydrated: true },
            } as State & PersistPartial;
          }

          /** if key does not match, will continue to default below */
          if (action.key === config.key) {
            const reducedState = baseReducer(restState, action);
            const inboundState = action.payload;
            // only reconcile state if inboundState is defined
            const reconciledRest: State =
              inboundState !== undefined
                ? autoMerge(inboundState, state as any, reducedState, rehydrationDepthLimit)
                : reducedState;

            const newState = {
              ...reconciledRest,
              _persist: { ..._persist, rehydrated: true },
            };
            return conditionalUpdate(newState);
          }

          break;
        }
      }
    }

    // if we have not already handled PERSIST, straight passthrough
    if (!_persist) return baseReducer(state, action) as State & PersistPartial;

    // run base reducer:
    // is state modified ? return original : return updated
    const newState = baseReducer(restState, action);
    if (newState === restState) return state as State & PersistPartial;
    return conditionalUpdate({ ...newState, _persist });
  };
}
