import * as kernel from '@/kernel';
import * as bin from '@/bin';

kernel.logger.setLevel(kernel.LogLevel.All);

function dumpBufferNode(node: kernel.BufferNode) {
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

function dumpFreeList() {
  const bufList: string[] = [];
  let current: kernel.BufferNode = kernel.freeList.sentinel;

  do {
    bufList.push(dumpBufferNode(current));
    current = current.nextFree;
  } while (current !== kernel.freeList.sentinel);

  console.log('count, bufs', kernel.freeList.count, bufList);
}

function dumpHashLists() {
  const bufLists: string[][] = [];
  const counts: number[] = [];

  kernel.hashLists.forEach((hashList) => {
    const bufList: string[] = [];
    let current: kernel.BufferNode = hashList.sentinel;
    bufLists.push(bufList);
    counts.push(hashList.count);

    do {
      bufList.push(dumpBufferNode(current));
      current = current.nextHash;
    } while (current !== hashList.sentinel);
  });

  console.log('counts, bufs', counts, bufLists);
}

function db() {
  dumpFreeList();
  dumpHashLists();
}

async function ate() {
  const blocks: kernel.BufferHeader[] = [];

  for (let i = 0; i < kernel.FREE_LIST_SIZE; i++) {
    blocks.push(await kernel.getblk(i));
  }

  return blocks;
}

const bind = (obj: object) => {
  for (const [name, value] of Object.entries(obj)) {
    //  if (typeof value !== 'function') continue;
    (globalThis as Record<string, unknown>)[name] = value;
  }
};

bind(kernel);
bind(bin);
bind({ dumpBufferNode, dumpFreeList, dumpHashLists, db, ate });
