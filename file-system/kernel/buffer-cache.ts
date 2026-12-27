import assert from 'node:assert/strict';
import { read, write } from './drivers/store';
import { Timer } from './utils/timer';
import { logger } from './utils/logger';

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
  state: BufferStatus; // 誰かがバッファを掴んでいるか否か
  isValid: boolean; // data がこの blockNo の内容として信用できるか
  isDirty?: boolean; // 再利用や解放の前に書き戻す必要があるか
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
      isValid: false,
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

const timer = new Timer();
export const bcTimer = timer;

export function getHashList(blockNo: number): HashList | null {
  // 初回取得時はcache miss (blockNo: -1) のためnull
  return hashLists[blockNo % HASH_LIST_SIZE] ?? null;
}

export async function getblk(blockNo: number): Promise<BufferHeader> {
  logger.log(`[getblk(${blockNo})] called`);

  const hashList = getHashList(blockNo);
  assert.ok(hashList);
  const hashedBuf = hashList.find(blockNo);

  if (hashedBuf) {
    logger.log(`[getblk(${blockNo})] hash hit`);

    // freeになるまで待機
    if (hashedBuf.state !== BufferStatus.Free) {
      logger.log(`[getblk(${blockNo})] freeになるまで待機`);
      return timer.sleep(() => getblk(blockNo));
    }

    hashedBuf.state = BufferStatus.Busy;

    // free listから除外
    freeList.remove(hashedBuf);

    return hashedBuf;
  }

  // 自由リストが空くまで待機
  if (freeList.count < 1) {
    logger.log(`[getblk(${blockNo})] 自由リストが空くまで待機`);
    return timer.sleep(() => getblk(blockNo));
  }

  const freeBuf = freeList.get();

  // 遅延書き込み
  if (freeBuf.isDirty) {
    logger.log(`[getblk(${blockNo})] isDirty`);

    assert.ok(freeBuf.data !== void 0);

    freeBuf.state = BufferStatus.Busy;

    try {
      await write(freeBuf.blockNo, freeBuf.data);
      freeBuf.isDirty = false;
    } finally {
      freeList.put(freeBuf);
      freeBuf.state = BufferStatus.Free;
      timer.wakeup();
    }

    return getblk(blockNo);
  }

  // hashに配置
  const oldHashList = getHashList(freeBuf.blockNo);
  oldHashList?.remove(freeBuf);
  freeBuf.isValid = false;
  delete freeBuf.data;
  freeBuf.blockNo = blockNo;
  freeBuf.state = BufferStatus.Busy;
  hashList.put(freeBuf);

  return freeBuf;
}

export async function brelse(buf: BufferHeader) {
  logger.log(`[brelse(${buf.blockNo})] called`);

  if (buf.isDirty) {
    freeList.put(buf, true);
  } else {
    freeList.put(buf);
  }

  buf.state = BufferStatus.Free;

  timer.wakeup();
}

export async function bread(blockNo: number): Promise<BufferHeader> {
  logger.log(`[bread(${blockNo})] called`);
  const block = await getblk(blockNo);

  if (block.isValid) {
    assert.notEqual(block.data, undefined);
    return block;
  }

  try {
    block.data = await read(blockNo);
    block.isValid = true;
    return block;
  } catch (error) {
    await brelse(block);
    throw error;
  }
}

export async function bwrite(buf: BufferHeader) {
  logger.log(`[bwrite(${buf})] called`);
  assert.equal(buf.state, BufferStatus.Busy);
  assert.ok(buf.data !== void 0);

  await write(buf.blockNo, buf.data);
  buf.isValid = true;
  buf.isDirty = false;
}
