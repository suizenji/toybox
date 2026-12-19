export const BLOCK_SIZE = 1024;

export interface BlockStore {
  read(blockNo: number): Promise<string>;
  write(blockNo: number, content: string): Promise<void>;
}
