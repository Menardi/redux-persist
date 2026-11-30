import { KEY_PREFIX } from './constants';
import { runTransforms } from './transforms';
import { PersistConfig } from './types';
import { logger } from './utils';

export default async function getStoredState(
  config: PersistConfig,
): Promise<Record<string, any> | undefined> {
  const transforms = config.transforms || [];
  const storageKey = `${KEY_PREFIX}${config.key}`;
  const storage = config.storage;

  const serialized = await storage.getItem(storageKey);
  if (!serialized) return undefined;

  try {
    const state: Record<string, any> = {};
    const rawState: Record<string, any> = JSON.parse(serialized);
    // Pre-v10 data stores each value as a JSON string. Newer data always has `_persist` as an object,
    // so anything else (including legacy data where `_persist` was blocklisted) is the legacy format
    const isLegacyFormat = typeof rawState._persist !== 'object';

    Object.keys(rawState).forEach(key => {
      state[key] = runTransforms({
        allTransforms: transforms,
        direction: 'beforeHydrate',
        reducerName: key,
        state: isLegacyFormat ? JSON.parse(rawState[key]) : rawState[key],
      });
    });

    // Without a version, `createMigrate` would rerun every migration on already migrated data
    if (state._persist !== undefined && typeof state._persist?.version !== 'number') {
      throw new Error('redux-persist: Stored _persist has no valid version');
    }

    return state;
  } catch (err) {
    logger.log(`getStoredState: Error restoring data ${serialized}`, err);
    throw err;
  }
}
