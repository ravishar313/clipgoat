import { environment, getPreferenceValues } from "@raycast/api";
import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { dirname, join } from "node:path";
import { homedir } from "node:os";
import type { ClipSource, ClipStoreFile, SavedClip } from "../types";
import { type NormalizedClipParts, readRaycastClipboardParts } from "./clipboard-content";

type ClipgoatPreferences = {
  storageDirectory?: string;
};

type SaveResult = {
  clip: SavedClip;
  wasDuplicate: boolean;
};

export async function readStore(): Promise<ClipStoreFile> {
  const storePath = getStorePath();

  const primaryStore = await readStoreFile(storePath);

  if (primaryStore) {
    return primaryStore;
  }

  if (storePath !== getLegacyStorePath()) {
    const legacyStore = await readStoreFile(getLegacyStorePath());

    if (legacyStore) {
      return legacyStore;
    }
  }

  return { version: 1, clips: [] };
}

export async function readClips(): Promise<SavedClip[]> {
  const store = await readStore();
  const prunedStore = await pruneExpiredImages(store);

  if (prunedStore.clips.length !== store.clips.length) {
    await writeStore(prunedStore);
  }

  return sortClips(prunedStore.clips);
}

export async function saveCurrentClipboard(source: ClipSource): Promise<SaveResult | null> {
  const parts = await readRaycastClipboardParts();

  if (!parts) {
    return null;
  }

  return saveClipParts(parts, source);
}

export async function saveClipParts(parts: NormalizedClipParts, source: ClipSource): Promise<SaveResult> {
  const store = await readStore();
  const now = new Date().toISOString();
  const duplicate = store.clips.find((clip) => clip.hash === parts.hash);

  if (duplicate) {
    duplicate.updatedAt = now;
    duplicate.source = duplicate.source === "manual" ? "manual" : source;
    await writeStore(store);
    return { clip: duplicate, wasDuplicate: true };
  }

  const clip: SavedClip = {
    id: randomUUID(),
    ...parts,
    source,
    createdAt: now,
    updatedAt: now,
    useCount: 0,
  };

  store.clips.unshift(clip);
  await writeStore(store);

  return { clip, wasDuplicate: false };
}

async function readStoreFile(path: string): Promise<ClipStoreFile | null> {
  try {
    const raw = await readFile(path, "utf8");
    const parsed = JSON.parse(raw) as ClipStoreFile;

    if (parsed.version === 1 && Array.isArray(parsed.clips)) {
      return {
        version: 1,
        clips: parsed.clips,
      };
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      console.error(error);
    }
  }

  return null;
}

export async function markClipUsed(id: string): Promise<void> {
  const store = await readStore();
  const clip = store.clips.find((item) => item.id === id);

  if (!clip) {
    return;
  }

  clip.useCount += 1;
  clip.lastUsedAt = new Date().toISOString();
  await writeStore(store);
}

export async function setClipSensitivity(id: string, isSensitive: boolean): Promise<void> {
  const store = await readStore();
  const clip = store.clips.find((item) => item.id === id);

  if (!clip) {
    return;
  }

  clip.isSensitive = isSensitive;
  clip.updatedAt = new Date().toISOString();
  await writeStore(store);
}

export async function setClipPinned(id: string, pinned: boolean): Promise<void> {
  const store = await readStore();
  const clip = store.clips.find((item) => item.id === id);

  if (!clip) {
    return;
  }

  clip.pinnedAt = pinned ? new Date().toISOString() : undefined;
  clip.updatedAt = new Date().toISOString();
  await writeStore(store);
}

export async function clearClips(options: { keepPinned: boolean }): Promise<number> {
  const store = await readStore();
  const before = store.clips.length;
  const removedClips = options.keepPinned ? store.clips.filter((clip) => !clip.pinnedAt) : store.clips;
  store.clips = options.keepPinned ? store.clips.filter((clip) => clip.pinnedAt) : [];
  await removeClipFiles(removedClips);
  await writeStore(store);
  return before - store.clips.length;
}

export async function deleteClip(id: string): Promise<void> {
  const store = await readStore();
  const removedClips = store.clips.filter((clip) => clip.id === id);
  store.clips = store.clips.filter((clip) => clip.id !== id);
  await removeClipFiles(removedClips);
  await writeStore(store);
}

export function getStorePath(): string {
  const preferences = getPreferenceValues<ClipgoatPreferences>();
  const storageDirectory = preferences.storageDirectory?.trim();

  return join(storageDirectory || getDefaultStoreDirectory(), "clips.json");
}

async function writeStore(store: ClipStoreFile): Promise<void> {
  const storePath = getStorePath();
  const nextStore: ClipStoreFile = {
    version: 1,
    clips: sortClips(store.clips),
  };

  await mkdir(dirname(storePath), { recursive: true });
  const tempPath = `${storePath}.tmp`;
  await writeFile(tempPath, JSON.stringify(nextStore, null, 2), "utf8");
  await rename(tempPath, storePath);
}

function sortClips(clips: SavedClip[]): SavedClip[] {
  return [...clips].sort((a, b) => {
    if (a.pinnedAt && !b.pinnedAt) {
      return -1;
    }

    if (!a.pinnedAt && b.pinnedAt) {
      return 1;
    }

    return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
  });
}

async function pruneExpiredImages(store: ClipStoreFile): Promise<ClipStoreFile> {
  const now = Date.now();
  const kept: SavedClip[] = [];
  const expired: SavedClip[] = [];

  for (const clip of store.clips) {
    const isExpiredImage = clip.kind === "image" && !clip.pinnedAt && clip.expiresAt && new Date(clip.expiresAt).getTime() <= now;

    if (isExpiredImage) {
      expired.push(clip);
    } else {
      kept.push(clip);
    }
  }

  await removeClipFiles(expired);
  return { version: 1, clips: kept };
}

async function removeClipFiles(clips: SavedClip[]): Promise<void> {
  await Promise.all(
    clips.map(async (clip) => {
      if (clip.kind === "image" && clip.imagePath) {
        await unlink(clip.imagePath).catch(() => {});
      }
    }),
  );
}

function getDefaultStoreDirectory(): string {
  return join(homedir(), "Library", "Application Support", "Clipgoat");
}

function getLegacyStorePath(): string {
  return join(environment.supportPath, "clips.json");
}
