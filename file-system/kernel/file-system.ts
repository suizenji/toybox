import { bread } from './buffer-cache';
import assert from 'node:assert/strict';

export type INode = DiskINode & {
  isLocked: boolean;
  isDirty: boolean;
  refCount: number;
  iBlock: number;
};

export type DiskINode = {
  mode: number;
  linkCount: number;
  dataBlocks: number[];
  dataSize: number;
  createdAt: Date;
};

export async function iget(ino: number): Promise<INode> {
  // TODO: inode cache

  const block = await bread(ino);
  assert.ok(block.data);

  const diskINode = JSON.parse(block.data) as DiskINode;
  const iNode: INode = {
    ...diskINode,
    isLocked: false,
    isDirty: false,
    refCount: 0,
    iBlock: ino,
  };

  return iNode;
}
