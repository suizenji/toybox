import { bread, bwrite, brelse, BufferHeader } from './buffer-cache';
import assert from 'node:assert/strict';
import { Timer } from './utils/timer';
import { logger } from './utils/logger';

export type DiskINode = {
  mode: number;
  linkCount: number;
  dataBlocks: number[];
  dataSize: number;
  createdAt: Date;
};

export type INode = DiskINode & {
  bufferHeader: BufferHeader;
  ino: number;
  isLocked: boolean;
  isDirty: boolean;
  refCount: number;
  iBlock: number;
};

const timer = new Timer();
export const iTimer = timer;

export const iCache: { [key: number]: INode } = {};

export async function iget(ino: number): Promise<INode> {
  logger.log(`[iget(ino: ${ino})] called`);

  const cachedINode: INode | undefined = iCache[ino];
  if (cachedINode) {
    logger.log(`[iget(ino: ${ino})] cache hit`);

    if (cachedINode.isLocked) {
      logger.log(`[iget(ino: ${ino})] cachedINode.isLocked. sleep...`);
      return timer.sleep(() => iget(ino));
    }

    cachedINode.refCount++;

    return cachedINode;
  }

  const block = await bread(ino);
  assert.ok(block?.data);

  const diskINode = JSON.parse(block.data) as DiskINode;
  const iNode: INode = {
    ...diskINode,
    bufferHeader: block,
    ino: ino,
    isLocked: false,
    isDirty: false,
    refCount: 1,
    iBlock: ino,
  };

  iCache[ino] = iNode;

  return iNode;
}

export async function iput(iNode: INode) {
  iNode.isLocked = true;
  iNode.refCount--;
  assert.ok(iNode.refCount >= 0);

  if (iNode.refCount === 0) {
    if (iNode.linkCount === 0) {
      // TODO: ifree
    }

    // TODO: iCacheとbuffer cacheがある。
    // 変更はiCacheにあるので、buffer cacheを記録しても意味がない。
    if (iNode.isDirty) {
      await bwrite(iNode.bufferHeader);
      iNode.isDirty = false;
    }

    delete iCache[iNode.ino];
    await brelse(iNode.bufferHeader);

    return;
  }

  iNode.isLocked = false;
}
