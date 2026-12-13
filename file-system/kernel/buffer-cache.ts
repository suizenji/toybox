import { read, write } from './driver';
import assert from 'node:assert/strict';

export enum BufferStatus {
  NO_USE = -1,
  FREE = 0,
  USED = 1,
}

type BufferCache = {
  // device no
  blockNo: number;
  state: BufferStatus;
  prevCache: BufferCache;
  nextCache: BufferCache;
  prevHash: BufferCache;
  nextHash: BufferCache;
  id?: number;
  isDurty?: boolean;
  data?: string;
};

export class BufferList {
  sentinel: BufferCache;
  count: number;

  constructor() {
    const sentinel = {
      id: 0,
      blockNo: -1,
      state: BufferStatus.NO_USE,
    } as BufferCache;
    sentinel.prevCache = sentinel;
    sentinel.nextCache = sentinel;
    sentinel.prevHash = sentinel;
    sentinel.nextHash = sentinel;

    this.sentinel = sentinel;
    this.count = 0;
  }
}

export class FreeList extends BufferList {
  constructor(length: number) {
    assert.ok(length > 0);

    super();

    let current = this.sentinel;
    for (let i = 1; i <= length; i++) {
      current = this.alloc(current);
      current.id = i;
    }
  }

  put(buf: BufferCache, toHead = false) {
    if (toHead) {
      const currentFirst = this.sentinel.nextCache;

      this.sentinel.nextCache = buf;
      buf.nextCache = currentFirst;

      currentFirst.prevCache = buf;
      buf.prevCache = this.sentinel;
    } else {
      const currentTail = this.sentinel.prevCache;

      currentTail.nextCache = buf;
      buf.nextCache = this.sentinel;

      this.sentinel.prevCache = buf;
      buf.prevCache = currentTail;
    }

    this.count++;
  }

  remove(buf: BufferCache): BufferCache {
    assert.ok(this.count > 0);

    const prev = buf.prevCache;
    const next = buf.nextCache;
    prev.nextCache = next;
    next.prevCache = prev;
    this.count--;

    buf.nextCache = buf;
    buf.prevCache = buf;

    return buf;
  }

  get(): BufferCache {
    return this.remove(this.sentinel.nextCache);
  }

  private alloc(target: BufferCache): BufferCache {
    const prev = target;
    const next = prev.nextCache;

    const newBuf = {
      blockNo: -1,
      state: BufferStatus.FREE,
      prevCache: prev,
      nextCache: next,
    } as BufferCache;
    newBuf.nextHash = newBuf;
    newBuf.prevHash = newBuf;

    prev.nextCache = newBuf;
    next.prevCache = newBuf;
    this.count++;

    return newBuf;
  }
}

export class HashList extends BufferList {
  put(buf: BufferCache) {
    const currentTail = this.sentinel.prevHash;

    currentTail.nextHash = buf;
    buf.nextHash = this.sentinel;

    this.sentinel.prevHash = buf;
    buf.prevHash = currentTail;

    this.count++;
  }

  remove(buf: BufferCache): BufferCache {
    assert.ok(this.count > 0);

    const prev = buf.prevHash;
    const next = buf.nextHash;
    prev.nextHash = next;
    next.prevHash = prev;
    this.count--;

    buf.nextHash = buf;
    buf.prevHash = buf;

    return buf;
  }

  find(blockNo: number): BufferCache | null {
    let current = this.sentinel.nextHash;

    while (current !== this.sentinel) {
      if (current.blockNo === blockNo) return current;
      current = current.nextHash;
    }

    return null;
  }
}

export const FREE_LIST_SIZE = 8;
export const freeList = new FreeList(FREE_LIST_SIZE);
export const f = freeList;

export const HASH_LIST_SIZE = 4;
export const hashLists: HashList[] = Array.from(
  { length: HASH_LIST_SIZE },
  () => new HashList(),
);
export const h = hashLists;

export function getHashList(blockNo: number): HashList | null {
  return hashLists[blockNo % HASH_LIST_SIZE] ?? null;
}

export async function getblk(blockNo: number): Promise<BufferCache> {
  const hashList = getHashList(blockNo);
  assert.ok(hashList);
  const hashedBuf = hashList.find(blockNo);

  if (hashedBuf) {
    // TODO: freeになるまで待機
    if (hashedBuf.state !== BufferStatus.FREE) return getblk(blockNo);

    hashedBuf.state = BufferStatus.USED;

    // free listから除外
    freeList.remove(hashedBuf);

    return hashedBuf;
  }

  // TODO: 自由リストが空くまで待機
  if (freeList.count < 1) return getblk(blockNo);

  const freeBuf = freeList.get();
  // assert.ok(!!freeBuf);

  // 遅延書き込み
  if (freeBuf.isDurty) {
    assert.ok(freeBuf.data !== void 0);

    const flushed = write(freeBuf.blockNo, freeBuf.data)
      .then(() => {
        freeBuf.isDurty = false;
      })
      .finally(() => {
        freeList.put(freeBuf);
      });

    return flushed.then(() => getblk(blockNo));
  }

  // hashに配置
  const oldHashList = getHashList(freeBuf.blockNo);
  oldHashList?.remove(freeBuf);
  freeBuf.blockNo = blockNo;
  hashList.put(freeBuf);

  return freeBuf;
}

export async function brelse(buf: BufferCache) {
  // TODO: 解放待ちのwake up

  if (buf.isDurty) {
    freeList.put(buf, true);
  } else {
    freeList.put(buf);
  }
}

export async function bread(blockNo: number): Promise<string> {
  // TODO: implementation
  const contents = await read(blockNo);
  return contents;
}

export function dumpBufferCache(buf: BufferCache) {
  return JSON.stringify({
    id: buf.id,
    blockNo: buf.blockNo,
    state: buf.state,
    prevCache: buf.prevCache.id,
    nextCache: buf.nextCache.id,
    prevHash: buf.prevHash.id,
    nextHash: buf.nextHash.id,
  });
}

export function dumpFreeList() {
  const bufList: any = [];
  let current = freeList.sentinel;

  do {
    bufList.push(dumpBufferCache(current));
    current = current.nextCache;
  } while (current !== freeList.sentinel);

  console.log('count, bufs', freeList.count, bufList);
}

export function dumpHashLists() {
  const bufLists: any = [];
  const counts: number[] = [];

  hashLists.forEach((hashList, index) => {
    const bufList: any = [];
    let current = hashList.sentinel;
    bufLists.push(bufList);
    counts.push(hashList.count);

    do {
      bufList.push(dumpBufferCache(current));
      current = current.nextHash;
    } while (current !== hashList.sentinel);
  });

  console.log('counts, bufs', counts, bufLists);
}

export function db() {
  dumpFreeList();
  dumpHashLists();
}
