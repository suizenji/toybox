export { BLOCK_SIZE, getStore, read, setStore, write } from './drivers/store';
export type { BlockStore } from './drivers/store';
export { BLOCK_PATH, diskStore } from './drivers/store-disk';
export { createMemoryStore, memoryStore } from './drivers/store-memory';
export type { MemoryStore } from './drivers/store-memory';
