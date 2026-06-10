export type ClipKind = "text" | "html" | "file" | "image";

export type ClipSource = "manual" | "watcher";

export type SavedClip = {
  id: string;
  kind: ClipKind;
  title?: string;
  text?: string;
  html?: string;
  file?: string;
  imagePath?: string;
  imageWidth?: number;
  imageHeight?: number;
  byteSize?: number;
  preview: string;
  hash: string;
  source: ClipSource;
  sourceApp?: string;
  isSensitive: boolean;
  pinnedAt?: string;
  expiresAt?: string;
  createdAt: string;
  updatedAt: string;
  lastUsedAt?: string;
  useCount: number;
};

export type ClipStoreFile = {
  version: 1;
  clips: SavedClip[];
};
