import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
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
