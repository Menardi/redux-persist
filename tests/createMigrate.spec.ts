import { spy } from 'sinon';
import { describe, expect, it } from 'vitest';

import createMigrate from '../src/createMigrate';

describe('createMigrate', () => {
  it('rejects without running migrations when the stored version is newer than the current version', async () => {
    const migration = spy((state: any) => state);
    const migrate = createMigrate({ 2: migration, 3: migration });
    const state = { count: 5, _persist: { version: 3, rehydrated: true } };

    await expect(migrate(state, 2)).rejects.toThrow('Stored version 3 is newer than the current version 2, and downgrading is not supported');
    expect(migration.called).toBe(false);
  });
});
