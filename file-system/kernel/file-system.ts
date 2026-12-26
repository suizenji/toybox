import { bread, BufferHeader } from './buffer-cache';
import assert from 'node:assert/strict';

export const iCache: { [key: number]: BufferHeader } = {};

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
  const block = await (async () => {
    if (ino in iCache) return iCache[ino];
    const _block = await bread(ino);
    return (iCache[ino] = _block);
  })();
  assert.ok(block?.data);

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
