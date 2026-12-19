import { open } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { BLOCK_SIZE, type BlockStore } from './store-interface';

export const BLOCK_PATH = `${__dirname}/../../disk`;

export const diskStore: BlockStore = {
  async read(blockNo: number): Promise<string> {
    assert.ok(blockNo >= 0);

    const file = await open(`${BLOCK_PATH}/${blockNo}`);

    try {
      // TODO: サイズの単位
      const buffer = Buffer.alloc(BLOCK_SIZE);
      const contents = await file.readFile({ buffer });
      console.log(contents);
      return contents.toString();
    } finally {
      await file.close();
    }
  },

  async write(blockNo: number, content: string): Promise<void> {
    assert.ok(blockNo >= 0);

    const file = await open(`${BLOCK_PATH}/${blockNo}`, 'w');

    try {
      await file.write(String(content).slice(0, BLOCK_SIZE));
      console.log('writed!');
    } finally {
      await file.close();
    }
  },
};
