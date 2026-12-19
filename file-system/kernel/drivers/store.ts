import { diskStore } from './store-disk';
import type { BlockStore } from './store-interface';

export { BLOCK_SIZE } from './store-interface';
export type { BlockStore } from './store-interface';

let currentStore: BlockStore = diskStore;

export function getStore(): BlockStore {
  return currentStore;
}

export function setStore(store: BlockStore) {
  currentStore = store;
}

export async function read(blockNo: number): Promise<string> {
  return currentStore.read(blockNo);
}

export async function write(blockNo: number, content: string): Promise<void> {
  return currentStore.write(blockNo, content);
}
