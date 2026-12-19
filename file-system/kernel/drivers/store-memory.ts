import type { BlockStore } from './store-interface';

export type MemoryStore = BlockStore & {
  reset(): void;
};

export function createMemoryStore(): MemoryStore {
  return {
    async read(_blockNo: number): Promise<string> {
      // TODO: メモリからブロックを読む
      throw new Error('TODO: memoryStore.read');
    },

    async write(_blockNo: number, _content: string): Promise<void> {
      // TODO: メモリへブロックを書く
      throw new Error('TODO: memoryStore.write');
    },

    reset() {
      // TODO: 保持しているブロックを捨てる
    },
  };
}

export const memoryStore = createMemoryStore();
