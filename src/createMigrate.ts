import { DEFAULT_VERSION } from './constants';
import { PersistedState, MigrationManifest, PersistMigrate } from './types';
import { logger } from './utils';

export default function createMigrate(
  migrations: MigrationManifest,
): PersistMigrate {
  return function (
    state: PersistedState,
    currentVersion: number,
  ): Promise<PersistedState> {
    if (!state) {
      logger.debug('createMigrate: No inbound state, skipping migration');
      return Promise.resolve(undefined);
    }

    const inboundVersion: number =
      state._persist && state._persist.version !== undefined
        ? state._persist.version
        : DEFAULT_VERSION;

    if (inboundVersion === currentVersion) {
      logger.debug('createMigrate: Versions match, noop migration');
      return Promise.resolve(state);
    }

    if (inboundVersion > currentVersion) {
      return Promise.reject(new Error(
        `redux-persist: Stored version ${inboundVersion} is newer than the current version ${currentVersion}, and downgrading is not supported`,
      ));
    }

    const migrationKeys = Object.keys(migrations)
      .map(ver => parseInt(ver))
      .filter(key => currentVersion >= key && key > inboundVersion)
      .sort((a, b) => a - b);

    try {
      const migratedState = migrationKeys.reduce((state: NonNullable<PersistedState>, versionKey) => {
        logger.log(`Running migration for version ${versionKey}`);
        const result = migrations[versionKey](state);
        if (typeof result !== 'object' || result === null) {
          throw new Error(`redux-persist: Migration ${versionKey} returned ${String(result)} instead of a state object`);
        }

        return result;
      }, state);
      return Promise.resolve(migratedState);
    } catch (err) {
      return Promise.reject(err);
    }
  };
}
