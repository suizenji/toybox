import { open } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { BLOCK_SIZE, type BlockStore } from './store-interface';
import { logger } from '../utils/logger';

export const BLOCK_PATH = `${__dirname}/../../disk`;

function getPath(blockNo: number) {
  return `${BLOCK_PATH}/` + String(blockNo).padStart(2, '0');
}

export const diskStore: BlockStore = {
  async read(blockNo: number): Promise<string> {
    assert.ok(blockNo >= 0);

    const path = getPath(blockNo);
    const file = await open(path);

    try {
      // TODO: サイズの単位
      const buffer = Buffer.alloc(BLOCK_SIZE);
      const contents = await file.readFile({ buffer });
      logger.log(`[disk.read(${blockNo})] read!`);
      return contents.toString();
    } finally {
      await file.close();
    }
  },

  async write(blockNo: number, content: string): Promise<void> {
    assert.ok(blockNo >= 0);

    const path = getPath(blockNo);
    const file = await open(path, 'w');

    try {
      await file.write(String(content).slice(0, BLOCK_SIZE));
      logger.log(`[disk.write(${blockNo})] writed!`);
    } finally {
      await file.close();
    }
  },
};
