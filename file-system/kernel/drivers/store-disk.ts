import type { BlockStore } from './store-interface';

export const BLOCK_PATH = '';

export const diskStore: BlockStore = {
  async read(_blockNo: number): Promise<string> {
    // TODO: ディスクからブロックを読む
    throw new Error('TODO: diskStore.read');
  },

  async write(_blockNo: number, _content: string): Promise<void> {
    // TODO: ディスクへブロックを書く
    throw new Error('TODO: diskStore.write');
  },
};
