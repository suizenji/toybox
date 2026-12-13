import { open } from 'node:fs/promises';
import assert from 'node:assert/strict';

//export const BLOCK_SIZE = 3;
export const BLOCK_SIZE = 1024;
export const BLOCK_PATH = `${__dirname}/../disk`;

export async function read(blockNo: number) {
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
}

export async function write(blockNo: number, content: string) {
  assert.ok(blockNo >= 0);

  const file = await open(`${BLOCK_PATH}/${blockNo}`, 'w');

  try {
    await file.write(String(content).slice(0, BLOCK_SIZE));
    console.log('writed!');
  } finally {
    await file.close();
  }
}
