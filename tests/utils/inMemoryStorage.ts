export function createInMemoryStorage() {
  const state: Record<string, string> = {};

  return {
    getItem(key: string): Promise<string> {
      return Promise.resolve(state[key]);
    },
    setItem(key: string, value: string): Promise<void> {
      state[key] = value;
      return Promise.resolve();
    },
    removeItem(key: string): Promise<void> {
      delete state[key];
      return Promise.resolve();
    },
    getAllKeys(): Promise<Array<string>> {
      return Promise.resolve(Object.keys(state));
    },
  };
}
