import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { access, unlink } from 'node:fs/promises';
import * as kernel from '@/kernel';

type BufferList = kernel.BufferList;

function forward(list: BufferList) {
  const nodes = [];
  let current = list.sentinel.nextFree;

  while (current.kind === 'buffer') {
    nodes.push(current);
    current = current.nextFree;
    assert.ok(nodes.length < 16);
  }

  return nodes;
}

function ids(list: BufferList) {
  return forward(list).map((buf) => buf.id);
}

function assertDoublyLinked(list: BufferList) {
  for (const node of [list.sentinel, ...forward(list)]) {
    assert.equal(node.nextFree.prevFree, node);
    assert.equal(node.prevFree.nextFree, node);
  }
}

describe('BufferList', () => {
  it('番兵付きの環としてバッファを持つ', () => {
    const list = new kernel.FreeList(3);
    const nodes = forward(list);

    assert.equal(list.sentinel.id, 0);
    assert.equal(list.sentinel.kind, 'sentinel');
    assert.deepEqual(ids(list), [1, 2, 3]);
    assert.equal(list.count, 3);
    for (const node of nodes) {
      assert.equal(node.blockNo, -1);
      assert.equal(node.state, kernel.BufferStatus.Free);
      assert.equal(node.isValid, false);
    }
    assertDoublyLinked(list);

    const single = new kernel.FreeList(1);
    assert.deepEqual(ids(single), [1]);
    assert.equal(single.count, 1);
    assert.equal(single.sentinel.nextFree, single.sentinel.prevFree);
    assertDoublyLinked(single);
  });

  it('get と remove は輪を保ったまま外し、空なら番兵が自分を指す', () => {
    const list = new kernel.FreeList(3);
    const head = list.sentinel.nextFree;
    assert.ok(head.kind === 'buffer');
    const middle = head.nextFree;
    assert.ok(middle.kind === 'buffer');

    assert.equal(list.remove(middle), middle);
    assert.deepEqual(ids(list), [1, 3]);
    assert.equal(list.count, 2);
    assertDoublyLinked(list);

    assert.equal(list.get().id, 1);
    assert.deepEqual(ids(list), [3]);
    assert.equal(list.count, 1);

    const tail = list.sentinel.prevFree;
    assert.ok(tail.kind === 'buffer');
    assert.equal(list.remove(tail).id, 3);
    assert.deepEqual(ids(list), []);
    assert.equal(list.count, 0);
    assert.equal(list.sentinel.nextFree, list.sentinel);
    assert.equal(list.sentinel.prevFree, list.sentinel);
    assert.throws(() => list.get());
  });

  it('put は末尾か先頭へ戻し、空のリストでは同じ一つの輪になる', () => {
    const toTail = new kernel.FreeList(3);
    const taken = toTail.get();
    toTail.put(taken);
    assert.deepEqual(ids(toTail), [2, 3, 1]);
    assert.equal(toTail.count, 3);
    assertDoublyLinked(toTail);

    const toHead = new kernel.FreeList(3);
    const again = toHead.get();
    toHead.put(again, true);
    assert.deepEqual(ids(toHead), [1, 2, 3]);
    assert.equal(toHead.count, 3);
    assertDoublyLinked(toHead);

    for (const toHeadFlag of [false, true]) {
      const empty = new kernel.FreeList(1);
      const buf = empty.get();
      empty.put(buf, toHeadFlag);
      assert.deepEqual(ids(empty), [1]);
      assert.equal(empty.count, 1);
      assert.equal(empty.sentinel.nextFree, buf);
      assert.equal(empty.sentinel.prevFree, buf);
      assertDoublyLinked(empty);
    }
  });
});

function hashForward(list: kernel.HashList) {
  const nodes = [];
  let current = list.sentinel.nextHash;

  while (current.kind === 'buffer') {
    nodes.push(current);
    current = current.nextHash;
    assert.ok(nodes.length < 16);
  }

  return nodes;
}

function assertHashLinked(list: kernel.HashList) {
  for (const node of [list.sentinel, ...hashForward(list)]) {
    assert.equal(node.nextHash.prevHash, node);
    assert.equal(node.prevHash.nextHash, node);
  }
}

describe('HashList', () => {
  it('blockNo で探し、外しても輪が閉じる', () => {
    const hash = new kernel.HashList();
    assert.equal(hash.count, 0);
    assert.equal(hash.sentinel.nextHash, hash.sentinel);
    assert.equal(hash.sentinel.prevHash, hash.sentinel);
    assert.equal(hash.find(10), null);

    const buffers = new kernel.FreeList(3);
    const first = buffers.get();
    const second = buffers.get();
    const third = buffers.get();
    first.blockNo = 10;
    second.blockNo = 20;
    third.blockNo = 30;
    hash.put(first);
    hash.put(second);
    hash.put(third);

    assert.deepEqual(
      hashForward(hash).map((buf) => buf.blockNo),
      [10, 20, 30],
    );
    assert.equal(hash.count, 3);
    assert.equal(hash.find(20), second);
    assert.equal(hash.find(99), null);
    assertHashLinked(hash);

    assert.equal(hash.remove(second), second);
    assert.deepEqual(
      hashForward(hash).map((buf) => buf.blockNo),
      [10, 30],
    );
    assert.equal(hash.count, 2);
    assert.equal(hash.find(20), null);
    assert.equal(second.nextHash, second);
    assert.equal(second.prevHash, second);
    assertHashLinked(hash);

    hash.remove(first);
    hash.remove(third);
    assert.equal(hash.count, 0);
    assert.equal(hash.sentinel.nextHash, hash.sentinel);
    assert.equal(hash.sentinel.prevHash, hash.sentinel);
    assert.throws(() => hash.remove(first));
  });

  it('付け替えはフリーリストのリンクを変えない', () => {
    const free = new kernel.FreeList(3);
    const buf = free.get();
    const prev = buf.prevFree;
    const next = buf.nextFree;
    buf.blockNo = 7;

    const hash = new kernel.HashList();
    hash.put(buf);
    hash.remove(buf);

    assert.equal(buf.prevFree, prev);
    assert.equal(buf.nextFree, next);
    assert.deepEqual(ids(free), [2, 3]);
    assert.equal(free.count, 2);
    assertDoublyLinked(free);
  });
});

function hashList(blockNo: number) {
  const list = kernel.getHashList(blockNo);
  assert.ok(list);
  return list;
}

function hashCounts() {
  return kernel.hashLists.map((list) => list.count);
}

function diskPath(blockNo: number) {
  return `${kernel.BLOCK_PATH}/${blockNo}`;
}

async function removeDisk(blockNo: number) {
  await unlink(diskPath(blockNo)).catch((error: unknown) => {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return;
    }
    throw error;
  });
}

async function takeFree(blockNo: number) {
  const buf = await kernel.getblk(blockNo);
  assert.equal(buf.blockNo, blockNo);
  assert.equal(buf.state, kernel.BufferStatus.Busy);
  return buf;
}

async function takeAll(origin: number) {
  const total = kernel.freeList.count;
  const bufs = [];
  for (let i = 0; i < total; i++) {
    bufs.push(await takeFree(origin + i));
  }
  assert.equal(kernel.freeList.count, 0);
  return bufs;
}

async function restore(buf: kernel.BufferHeader | undefined) {
  if (!buf) return;

  buf.isDirty = false;
  if (buf.state === kernel.BufferStatus.Busy) {
    await kernel.brelse(buf);
    return;
  }
  if (buf.prevFree === buf) {
    kernel.freeList.put(buf);
    buf.state = kernel.BufferStatus.Free;
  }
}

describe('getblk と brelse', { concurrency: false }, () => {
  it('未割当バッファのミスは Busy でハッシュに載り、フリーリストの count は輪と一致する', async () => {
    const before = kernel.freeList.count;
    const beforeHash = hashCounts();
    const hash = hashList(10);
    assert.equal(hash.find(10), null);

    const buf = await kernel.getblk(10);

    assert.equal(buf.blockNo, 10);
    assert.equal(buf.state, kernel.BufferStatus.Busy);
    assert.equal(kernel.freeList.count, before - 1);
    assert.equal(forward(kernel.freeList).length, kernel.freeList.count);
    assert.equal(forward(kernel.freeList).includes(buf), false);
    const expectedHash = [...beforeHash];
    const hashIndex = 10 % kernel.HASH_LIST_SIZE;
    const bucketCount = expectedHash[hashIndex];
    assert.ok(bucketCount !== undefined);
    expectedHash[hashIndex] = bucketCount + 1;
    assert.deepEqual(hashCounts(), expectedHash);
    assert.equal(hash.find(10), buf);
    assertHashLinked(hash);

    await kernel.brelse(buf);
    assert.equal(buf.state, kernel.BufferStatus.Free);
    assert.equal(kernel.freeList.count, before);
    assert.equal(forward(kernel.freeList).includes(buf), true);
    assert.equal(hash.find(10), buf);
    assertDoublyLinked(kernel.freeList);
  });

  it('解放済みのブロックは同じバッファを返し、別のバッファは消費しない', async () => {
    const first = await takeFree(20);
    await kernel.brelse(first);
    const count = kernel.freeList.count;
    const buckets = hashCounts();

    const second = await takeFree(20);

    assert.equal(second, first);
    assert.equal(kernel.freeList.count, count - 1);
    assert.deepEqual(hashCounts(), buckets);
    assert.equal(forward(kernel.freeList).includes(second), false);

    await kernel.brelse(second);
  });

  it('ハッシュにあるダーティバッファは書き出さずに返す', async () => {
    const buf = await takeFree(21);
    buf.data = 'keep';
    buf.isDirty = true;
    await kernel.brelse(buf);

    const again = await takeFree(21);

    assert.equal(again, buf);
    assert.equal(again.data, 'keep');
    assert.equal(again.isDirty, true);
    assert.equal(hashList(21).find(21), again);
    await assert.rejects(() => access(diskPath(21)));

    again.isDirty = false;
    await kernel.brelse(again);
  });

  it('クリーンは末尾、ダーティは先頭へ戻り、ハッシュには残る', async () => {
    assert.ok(kernel.freeList.count >= 4);

    const clean = await takeFree(30);
    const explicit = await takeFree(32);
    const dirty = await takeFree(31);
    explicit.isDirty = false;
    dirty.data = 'head';
    dirty.isDirty = true;

    await kernel.brelse(clean);
    assert.equal(clean.state, kernel.BufferStatus.Free);
    assert.equal(kernel.freeList.sentinel.prevFree, clean);
    assert.notEqual(kernel.freeList.sentinel.nextFree, clean);
    assert.equal(hashList(30).find(30), clean);

    await kernel.brelse(explicit);
    assert.equal(kernel.freeList.sentinel.prevFree, explicit);
    assert.notEqual(kernel.freeList.sentinel.nextFree, explicit);

    await kernel.brelse(dirty);
    assert.equal(dirty.state, kernel.BufferStatus.Free);
    assert.equal(kernel.freeList.sentinel.nextFree, dirty);
    assert.equal(kernel.freeList.sentinel.prevFree, explicit);
    assert.equal(hashList(31).find(31), dirty);
    assertDoublyLinked(kernel.freeList);

    dirty.isDirty = false;
  });

  it('フリーリストに1個のバッファへのヒットは輪から外せる', async () => {
    const held = await takeAll(700);
    const only = held[0];
    assert.ok(only);

    try {
      await kernel.brelse(only);
      assert.equal(kernel.freeList.count, 1);
      assert.equal(kernel.freeList.sentinel.nextFree, only);
      assert.equal(kernel.freeList.sentinel.prevFree, only);

      const again = await takeFree(700);
      assert.equal(again, only);
      assert.equal(kernel.freeList.count, 0);
      assert.equal(kernel.freeList.sentinel.nextFree, kernel.freeList.sentinel);
      assert.equal(kernel.freeList.sentinel.prevFree, kernel.freeList.sentinel);
    } finally {
      for (const buf of held) await restore(buf);
    }
  });

  it('別ブロックのミスは先頭のダーティを書き出してから別バッファを返す', async () => {
    const dirty = await takeFree(40);
    dirty.data = 'delayed';
    dirty.isDirty = true;
    let taken: kernel.BufferHeader | undefined;

    try {
      await kernel.brelse(dirty);
      assert.equal(kernel.freeList.sentinel.nextFree, dirty);

      taken = await takeFree(41);

      assert.notEqual(taken, dirty);
      assert.equal(dirty.blockNo, 40);
      assert.equal(dirty.isDirty, false);
      assert.equal(dirty.state, kernel.BufferStatus.Free);
      assert.equal(hashList(40).find(40), dirty);
      assert.equal(kernel.freeList.sentinel.prevFree, dirty);
      assert.equal(forward(kernel.freeList).includes(dirty), true);
      assertDoublyLinked(kernel.freeList);
      await access(diskPath(40));
    } finally {
      await removeDisk(40);
      await restore(taken);
      await restore(dirty);
    }
  });

  it('空きがダーティ一つのときは書き戻してからそのバッファを要求ブロックに使う', async () => {
    const held = await takeAll(900);
    const only = held[0];
    assert.ok(only);
    only.data = 'only';
    only.isDirty = true;

    try {
      await kernel.brelse(only);
      assert.equal(kernel.freeList.count, 1);
      assert.equal(kernel.freeList.sentinel.nextFree, only);
      assert.equal(kernel.freeList.sentinel.prevFree, only);

      const taken = await takeFree(990);

      assert.equal(taken, only);
      assert.equal(taken.isDirty, false);
      assert.equal(hashList(900).find(900), null);
      assert.equal(hashList(990).find(990), taken);
      assert.equal(kernel.freeList.count, 0);
      await access(diskPath(900));
    } finally {
      await removeDisk(900);
      for (const buf of held) await restore(buf);
    }
  });

  it('付け替えは旧ハッシュから外し、新しいハッシュへ載せる', async () => {
    const held = await takeAll(800);
    const sameBucket = held[0];
    const otherBucket = held[1];
    assert.ok(sameBucket);
    assert.ok(otherBucket);

    try {
      assert.equal(sameBucket.blockNo, 800);
      await kernel.brelse(sameBucket);
      const stayed = await takeFree(808);
      assert.equal(stayed, sameBucket);
      assert.equal(hashList(800), hashList(808));
      assert.equal(hashList(800).find(800), null);
      assert.equal(hashList(808).find(808), stayed);
      assertHashLinked(hashList(808));

      assert.equal(otherBucket.blockNo, 801);
      const from = hashList(801);
      const to = hashList(810);
      const fromCount = from.count;
      const toCount = to.count;
      await kernel.brelse(otherBucket);
      const moved = await takeFree(810);

      assert.equal(moved, otherBucket);
      assert.notEqual(from, to);
      assert.equal(from.find(801), null);
      assert.equal(to.find(810), moved);
      assert.equal(from.count, fromCount - 1);
      assert.equal(to.count, toCount + 1);
      assertHashLinked(from);
      assertHashLinked(to);
    } finally {
      for (const buf of held) await restore(buf);
    }
  });

  it('data の無いダーティバッファは再利用に失敗し、フリーリストから外れたままになる', async () => {
    const buf = await takeFree(50);
    delete buf.data;
    buf.isDirty = true;
    assert.equal(buf.data, undefined);
    await kernel.brelse(buf);
    assert.equal(kernel.freeList.sentinel.nextFree, buf);
    const before = kernel.freeList.count;

    try {
      await assert.rejects(() => kernel.getblk(51));
      assert.equal(buf.prevFree, buf);
      assert.equal(buf.nextFree, buf);
      assert.equal(buf.isDirty, true);
      assert.equal(kernel.freeList.count, before - 1);
      assert.equal(forward(kernel.freeList).includes(buf), false);
    } finally {
      await removeDisk(50);
      await restore(buf);
    }

    assert.equal(kernel.freeList.count, before);
    assertDoublyLinked(kernel.freeList);
  });

  it('同じブロックのヒットは有効ビットとデータを保つ', async () => {
    const buf = await takeFree(61);
    buf.data = 'cached';
    buf.isValid = true;
    buf.isDirty = true;
    await kernel.brelse(buf);

    const again = await takeFree(61);

    assert.equal(again, buf);
    assert.equal(again.isValid, true);
    assert.equal(again.data, 'cached');
    assert.equal(again.isDirty, true);

    again.isDirty = false;
    await kernel.brelse(again);
  });

  it('別ブロックへの付け替えは有効ビットを落とし data を消す', async () => {
    const held = await takeAll(1100);
    const only = held[0];
    assert.ok(only);
    only.data = 'stale';
    only.isValid = true;

    try {
      await kernel.brelse(only);
      const taken = await takeFree(1110);

      assert.equal(taken, only);
      assert.equal(taken.blockNo, 1110);
      assert.equal(taken.isValid, false);
      assert.equal(taken.data, undefined);
    } finally {
      for (const buf of held) await restore(buf);
    }
  });

  it('bread の失敗後は Free に戻り、次の読み出しはディスクを読む', async () => {
    const blockNo = 1800;
    let buf: kernel.BufferHeader | null | undefined;

    try {
      await removeDisk(blockNo);
      await assert.rejects(() => kernel.bread(blockNo));

      buf = hashList(blockNo).find(blockNo);
      assert.ok(buf);
      assert.equal(buf.state, kernel.BufferStatus.Free);
      assert.equal(buf.isValid, false);
      assert.equal(buf.data, undefined);
      assert.equal(forward(kernel.freeList).includes(buf), true);

      await kernel.write(blockNo, 'fresh');
      const again = await kernel.bread(blockNo);

      assert.equal(again, buf);
      assert.equal(again.state, kernel.BufferStatus.Busy);
      assert.equal(again.isValid, true);
      assert.equal(again.data, 'fresh');
    } finally {
      await removeDisk(blockNo);
      await restore(buf ?? hashList(blockNo).find(blockNo) ?? undefined);
    }
  });

  it('有効なバッファはディスクが無くても data を返す', async () => {
    const blockNo = 1900;
    let buf: kernel.BufferHeader | undefined;

    try {
      await kernel.write(blockNo, 'cached');
      buf = await kernel.bread(blockNo);

      assert.equal(buf.state, kernel.BufferStatus.Busy);
      assert.equal(buf.isValid, true);
      assert.equal(buf.data, 'cached');

      await kernel.brelse(buf);
      await removeDisk(blockNo);

      const again = await kernel.bread(blockNo);
      assert.equal(again, buf);
      assert.equal(again.isValid, true);
      assert.equal(again.data, 'cached');
    } finally {
      await removeDisk(blockNo);
      await restore(buf ?? hashList(blockNo).find(blockNo) ?? undefined);
    }
  });
});

describe('bwrite', { concurrency: false }, () => {
  it('同期書き込みはディスクへ出し、有効かつクリーンな Busy バッファのまま残す', async () => {
    const blockNo = 2000;
    let buf: kernel.BufferHeader | undefined;

    try {
      await removeDisk(blockNo);
      buf = await takeFree(blockNo);
      buf.data = 'written';
      buf.isDirty = true;
      buf.isValid = false;
      const freeCount = kernel.freeList.count;

      await kernel.bwrite(buf);

      assert.equal(buf.state, kernel.BufferStatus.Busy);
      assert.equal(buf.isValid, true);
      assert.equal(buf.isDirty, false);
      assert.equal(buf.data, 'written');
      assert.equal(kernel.freeList.count, freeCount);
      assert.equal(forward(kernel.freeList).includes(buf), false);
      assert.equal(await kernel.read(blockNo), 'written');

      await kernel.brelse(buf);
      assert.equal(buf.state, kernel.BufferStatus.Free);
      assert.equal(kernel.freeList.sentinel.prevFree, buf);
      assert.equal(hashList(blockNo).find(blockNo), buf);
    } finally {
      await removeDisk(blockNo);
      await restore(buf ?? hashList(blockNo).find(blockNo) ?? undefined);
    }
  });

  it('書き込み後はディスクが無くても bread がキャッシュを返す', async () => {
    const blockNo = 2010;
    let buf: kernel.BufferHeader | undefined;

    try {
      buf = await takeFree(blockNo);
      buf.data = 'cached-write';
      buf.isDirty = true;
      await kernel.bwrite(buf);
      await kernel.brelse(buf);
      await removeDisk(blockNo);

      const again = await kernel.bread(blockNo);
      assert.equal(again, buf);
      assert.equal(again.state, kernel.BufferStatus.Busy);
      assert.equal(again.isValid, true);
      assert.equal(again.isDirty, false);
      assert.equal(again.data, 'cached-write');
    } finally {
      await removeDisk(blockNo);
      await restore(buf ?? hashList(blockNo).find(blockNo) ?? undefined);
    }
  });

  it('空文字の data も書き込める', async () => {
    const blockNo = 2020;
    let buf: kernel.BufferHeader | undefined;

    try {
      buf = await takeFree(blockNo);
      buf.data = '';
      buf.isDirty = true;

      await kernel.bwrite(buf);

      assert.equal(buf.isValid, true);
      assert.equal(buf.isDirty, false);
      assert.equal(buf.data, '');
      assert.equal(await kernel.read(blockNo), '');
    } finally {
      await removeDisk(blockNo);
      await restore(buf ?? hashList(blockNo).find(blockNo) ?? undefined);
    }
  });

  it('data が無いバッファは書き込まず、状態を変えない', async () => {
    const blockNo = 2030;
    let buf: kernel.BufferHeader | undefined;

    try {
      buf = await takeFree(blockNo);
      delete buf.data;
      buf.isDirty = true;
      buf.isValid = false;

      await assert.rejects(() => kernel.bwrite(buf!));

      assert.equal(buf.state, kernel.BufferStatus.Busy);
      assert.equal(buf.isDirty, true);
      assert.equal(buf.isValid, false);
      assert.equal(buf.data, undefined);
      await assert.rejects(() => access(diskPath(blockNo)));
    } finally {
      await removeDisk(blockNo);
      await restore(buf ?? hashList(blockNo).find(blockNo) ?? undefined);
    }
  });

  it('Free のバッファは書き込まない', async () => {
    const blockNo = 2040;
    let buf: kernel.BufferHeader | undefined;

    try {
      buf = await takeFree(blockNo);
      buf.data = 'free';
      buf.isDirty = true;
      await kernel.brelse(buf);
      assert.equal(buf.state, kernel.BufferStatus.Free);

      await assert.rejects(() => kernel.bwrite(buf!));

      assert.equal(buf.state, kernel.BufferStatus.Free);
      assert.equal(buf.isDirty, true);
      assert.equal(buf.data, 'free');
      assert.equal(forward(kernel.freeList).includes(buf), true);
      await assert.rejects(() => access(diskPath(blockNo)));
    } finally {
      await removeDisk(blockNo);
      await restore(buf ?? hashList(blockNo).find(blockNo) ?? undefined);
    }
  });

  it('書き込み失敗時は dirty と valid を維持し Busy のまま残す', async () => {
    const blockNo = 2050;
    let buf: kernel.BufferHeader | undefined;

    try {
      buf = await takeFree(blockNo);
      buf.data = 'fail';
      buf.isDirty = true;
      buf.isValid = false;
      buf.blockNo = -1;

      await assert.rejects(() => kernel.bwrite(buf!));

      assert.equal(buf.state, kernel.BufferStatus.Busy);
      assert.equal(buf.isDirty, true);
      assert.equal(buf.isValid, false);
      assert.equal(buf.data, 'fail');
    } finally {
      if (buf) buf.blockNo = blockNo;
      await removeDisk(blockNo);
      await restore(buf ?? hashList(blockNo).find(blockNo) ?? undefined);
    }
  });
});
