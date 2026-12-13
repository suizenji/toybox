import { read, write } from './driver';
import assert from 'node:assert/strict';

export enum BufferStatus {
  Free = 0,
  Busy = 1,
}

type BufferLinks = {
  prevFree: BufferNode;
  nextFree: BufferNode;
  prevHash: BufferNode;
  nextHash: BufferNode;
  id?: number;
};

export type SentinelNode = BufferLinks & {
  kind: 'sentinel';
};

export type BufferHeader = BufferLinks & {
  kind: 'buffer';
  // device noは一旦無視
  blockNo: number;
  state: BufferStatus;
  isDirty?: boolean;
  data?: string;
};

export type BufferNode = SentinelNode | BufferHeader;

export class BufferList {
  sentinel: SentinelNode;
  count: number;

  constructor() {
    const sentinel = {
      kind: 'sentinel',
      id: 0,
    } as SentinelNode;
    sentinel.prevFree = sentinel;
    sentinel.nextFree = sentinel;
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

    let current: BufferNode = this.sentinel;
    for (let i = 1; i <= length; i++) {
      current = this.alloc(current);
      current.id = i;
    }
  }

  put(buf: BufferHeader, toHead = false) {
    if (toHead) {
      const currentFirst = this.sentinel.nextFree;

      this.sentinel.nextFree = buf;
      buf.nextFree = currentFirst;

      currentFirst.prevFree = buf;
      buf.prevFree = this.sentinel;
    } else {
      const currentTail = this.sentinel.prevFree;

      currentTail.nextFree = buf;
      buf.nextFree = this.sentinel;

      this.sentinel.prevFree = buf;
      buf.prevFree = currentTail;
    }

    this.count++;
  }

  remove(buf: BufferHeader): BufferHeader {
    assert.ok(this.count > 0);

    const prev = buf.prevFree;
    const next = buf.nextFree;

    assert.notEqual(prev, buf, 'free listから外れている場合はNG');
    assert.notEqual(next, buf, 'free listから外れている場合はNG');

    prev.nextFree = next;
    next.prevFree = prev;
    this.count--;

    buf.nextFree = buf;
    buf.prevFree = buf;

    return buf;
  }

  get(): BufferHeader {
    const head = this.sentinel.nextFree;
    assert.ok(head.kind === 'buffer');

    return this.remove(head);
  }

  private alloc(target: BufferNode): BufferHeader {
    const prev = target;
    const next = prev.nextFree;

    const newBuf = {
      kind: 'buffer',
      blockNo: -1,
      state: BufferStatus.Free,
      prevFree: prev,
      nextFree: next,
    } as BufferHeader;
    newBuf.nextHash = newBuf;
    newBuf.prevHash = newBuf;

    prev.nextFree = newBuf;
    next.prevFree = newBuf;
    this.count++;

    return newBuf;
  }
}

export class HashList extends BufferList {
  put(buf: BufferHeader) {
    const currentTail = this.sentinel.prevHash;

    currentTail.nextHash = buf;
    buf.nextHash = this.sentinel;

    this.sentinel.prevHash = buf;
    buf.prevHash = currentTail;

    this.count++;
  }

  remove(buf: BufferHeader): BufferHeader {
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

  find(blockNo: number): BufferHeader | null {
    let current = this.sentinel.nextHash;

    while (current.kind === 'buffer') {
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

export async function getblk(blockNo: number): Promise<BufferHeader> {
  const hashList = getHashList(blockNo);
  assert.ok(hashList);
  const hashedBuf = hashList.find(blockNo);

  if (hashedBuf) {
    // TODO: freeになるまで待機
    if (hashedBuf.state !== BufferStatus.Free) return getblk(blockNo);

    hashedBuf.state = BufferStatus.Busy;

    // free listから除外
    freeList.remove(hashedBuf);

    return hashedBuf;
  }

  // TODO: 自由リストが空くまで待機
  if (freeList.count < 1) return getblk(blockNo);

  const freeBuf = freeList.get();
  // assert.ok(!!freeBuf);

  // 遅延書き込み
  if (freeBuf.isDirty) {
    assert.ok(freeBuf.data !== void 0);

    const flushed = write(freeBuf.blockNo, freeBuf.data)
      .then(() => {
        freeBuf.isDirty = false;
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
  freeBuf.state = BufferStatus.Busy;
  hashList.put(freeBuf);

  return freeBuf;
}

export async function brelse(buf: BufferHeader) {
  // TODO: 解放待ちのwake up

  if (buf.isDirty) {
    freeList.put(buf, true);
  } else {
    freeList.put(buf);
  }

  buf.state = BufferStatus.Free;
}

export async function bread(blockNo: number): Promise<string> {
  // TODO: implementation
  const contents = await read(blockNo);
  return contents;
}

export function dumpBufferNode(node: BufferNode) {
  const links = {
    id: node.id,
    kind: node.kind,
    prevFree: node.prevFree.id,
    nextFree: node.nextFree.id,
    prevHash: node.prevHash.id,
    nextHash: node.nextHash.id,
  };

  if (node.kind === 'sentinel') return JSON.stringify(links);

  return JSON.stringify({
    ...links,
    blockNo: node.blockNo,
    state: node.state,
  });
}

export function dumpFreeList() {
  const bufList: string[] = [];
  let current: BufferNode = freeList.sentinel;

  do {
    bufList.push(dumpBufferNode(current));
    current = current.nextFree;
  } while (current !== freeList.sentinel);

  console.log('count, bufs', freeList.count, bufList);
}

export function dumpHashLists() {
  const bufLists: any = [];
  const counts: number[] = [];

  hashLists.forEach((hashList, index) => {
    const bufList: string[] = [];
    let current: BufferNode = hashList.sentinel;
    bufLists.push(bufList);
    counts.push(hashList.count);

    do {
      bufList.push(dumpBufferNode(current));
      current = current.nextHash;
    } while (current !== hashList.sentinel);
  });

  console.log('counts, bufs', counts, bufLists);
}

export function db() {
  dumpFreeList();
  dumpHashLists();
}
