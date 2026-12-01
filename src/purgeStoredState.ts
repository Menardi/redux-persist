import { KEY_PREFIX } from './constants';
import { PersistConfig } from './types';

export default function purgeStoredState(config: Pick<PersistConfig, 'key' | 'storage'>): Promise<any> {
  const storage = config.storage;
  const storageKey = `${KEY_PREFIX}${config.key}`;
  return new Promise(resolve => resolve(storage.removeItem(storageKey)));
}
