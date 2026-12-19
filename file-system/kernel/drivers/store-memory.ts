import assert from 'node:assert/strict';
import { BLOCK_SIZE, type BlockStore } from './store-interface';

export type MemoryStore = BlockStore & {
  has(blockNo: number): boolean;
  reset(): void;
};

export function createMemoryStore(): MemoryStore {
  const blocks = new Map<number, string>();

  return {
    async read(blockNo: number): Promise<string> {
      assert.ok(blockNo >= 0);

      const content = blocks.get(blockNo);
      assert.ok(content !== undefined);
      return content;
    },

    async write(blockNo: number, content: string): Promise<void> {
      assert.ok(blockNo >= 0);
      blocks.set(blockNo, String(content).slice(0, BLOCK_SIZE));
    },

    has(blockNo: number) {
      return blocks.has(blockNo);
    },

    reset() {
      blocks.clear();
    },
  };
}

export const memoryStore = createMemoryStore();
