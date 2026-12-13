export type Directory = Direct[];

export type Direct = {
  fileName: string;
  iNodeNo: number;
};

export type INode = DiskINode & {
  isLocked: boolean;
  isDirty: boolean;
  refCount: number;
  diskINodeBlockAddr: number;
};

export type DiskINode = {
  mode: number;
  linkedNameCount: number;
  blockAddrs: number[];
  dataSize: number;
  createdAt: Date;
};
