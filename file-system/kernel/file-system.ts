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
    ino: ino,
    isLocked: false,
    isDirty: false,
    refCount: 1,
    iBlock: ino,
  };

  iCache[ino] = iNode;
  await brelse(block);

  return iNode;
}

export async function iput(iNode: INode) {
  logger.log(`[iput(${iNode.ino})] called`);
  iNode.isLocked = true;
  iNode.refCount--;
  assert.ok(iNode.refCount >= 0);

  if (iNode.refCount === 0) {
    logger.log(`[iput(${iNode.ino})] ファイルオープンなし`);

    if (iNode.linkCount === 0) {
      logger.log(`[iput(${iNode.ino})] ファイル参照なし`);
      // TODO: ifree
    }

    if (iNode.isDirty) {
      logger.log(`[iput(${iNode.ino})] isDirty`);

      const diskINode: DiskINode = {
        mode: iNode.mode,
        linkCount: iNode.linkCount,
        dataBlocks: iNode.dataBlocks,
        dataSize: iNode.dataSize,
        createdAt: iNode.createdAt,
      };
      const data = JSON.stringify(diskINode);

      const block = await bread(iNode.iBlock);
      block.data = data;

      await bwrite(block);
      iNode.isDirty = false;

      await brelse(block);
    }

    delete iCache[iNode.ino];

    return;
  }

  iNode.isLocked = false;
}
