#!/usr/bin/env node
import { createHash, randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { access, mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const POLL_INTERVAL_MS = Number(process.env.CLIPGOAT_POLL_INTERVAL_MS || 750);
const IMAGE_RETENTION_DAYS = Number(process.env.CLIPGOAT_IMAGE_RETENTION_DAYS || 7);
const CLEANUP_INTERVAL_MS = 60 * 60 * 1000;
const STORAGE_DIRECTORY = getStoreDirectory();
const STORE_PATH = join(STORAGE_DIRECTORY, "clips.json");
const IMAGE_DIRECTORY = process.env.CLIPGOAT_IMAGE_DIRECTORY || join(STORAGE_DIRECTORY, "images");
const HELPER_PATH = process.env.CLIPGOAT_HELPER_PATH || join(STORAGE_DIRECTORY, "bin", "clipgoat-pasteboard-helper");

let lastHash = "";
let lastCleanupAt = 0;
let stopped = false;

process.on("SIGINT", stop);
process.on("SIGTERM", stop);

if (process.argv.includes("--once")) {
  await captureOnce();
} else {
  await runForever();
}

async function runForever() {
  while (!stopped) {
    await cleanupExpiredImagesIfDue();
    await captureOnce();
    await sleep(POLL_INTERVAL_MS);
  }
}

async function captureOnce() {
  const imageParts = await readImageClipboard();

  if (imageParts) {
    if (imageParts.hash === lastHash) {
      return;
    }

    lastHash = imageParts.hash;
    await saveClipParts(imageParts);
    return;
  }

  const text = await readPlainClipboard();

  if (!text) {
    return;
  }

  const parts = buildTextClipParts(text);

  if (parts.hash === lastHash) {
    return;
  }

  lastHash = parts.hash;
  await saveClipParts(parts);
}

async function readImageClipboard() {
  try {
    await access(HELPER_PATH);
    await mkdir(IMAGE_DIRECTORY, { recursive: true });

    const { stdout } = await execFileAsync(HELPER_PATH, ["read-image", IMAGE_DIRECTORY], {
      encoding: "utf8",
      timeout: 5000,
      maxBuffer: 1024 * 1024,
    });
    const result = JSON.parse(stdout);

    if (result.kind !== "image") {
      return null;
    }

    const tempPath = result.path;
    const data = await readFile(tempPath);
    const hash = createHash("sha256").update("image").update("\0").update(data).digest("hex");
    const imagePath = join(IMAGE_DIRECTORY, `${hash}.png`);

    if (await fileExists(imagePath)) {
      await unlink(tempPath).catch(() => {});
    } else {
      await rename(tempPath, imagePath);
    }

    return {
      kind: "image",
      imagePath,
      imageWidth: Number(result.width) || undefined,
      imageHeight: Number(result.height) || undefined,
      byteSize: Number(result.byteSize) || data.length,
      preview: imagePreview(Number(result.width), Number(result.height)),
      hash,
      isSensitive: false,
      expiresAt: imageExpiryDate(),
    };
  } catch (error) {
    if (process.env.CLIPGOAT_DEBUG) {
      console.error(error);
    }

    return null;
  }
}

async function readPlainClipboard() {
  try {
    const { stdout } = await execFileAsync("/usr/bin/pbpaste", [], {
      encoding: "utf8",
      maxBuffer: 5 * 1024 * 1024,
    });

    return stdout.replace(/\r\n/g, "\n").trim();
  } catch {
    return "";
  }
}

async function readFrontmostApp() {
  try {
    const { stdout } = await execFileAsync(
      "/usr/bin/osascript",
      ["-e", 'tell application "System Events" to get name of first application process whose frontmost is true'],
      {
        encoding: "utf8",
        timeout: 3000,
        maxBuffer: 64 * 1024,
      },
    );

    return stdout.trim() || undefined;
  } catch {
    return undefined;
  }
}

async function saveClipParts(parts) {
  const store = await readStore();
  const now = new Date().toISOString();
  const duplicate = store.clips.find((clip) => clip.hash === parts.hash);

  if (duplicate) {
    duplicate.updatedAt = now;
    duplicate.source = duplicate.source === "manual" ? "manual" : "watcher";

    if (duplicate.kind === "image" && !duplicate.pinnedAt) {
      duplicate.expiresAt = imageExpiryDate();
    }

    await writeStore(await pruneExpiredImages(store));
    return;
  }

  store.clips.unshift({
    id: randomUUID(),
    ...parts,
    source: "watcher",
    sourceApp: await readFrontmostApp(),
    createdAt: now,
    updatedAt: now,
    useCount: 0,
  });

  await writeStore(await pruneExpiredImages(store));
}

async function cleanupExpiredImagesIfDue() {
  const now = Date.now();

  if (now - lastCleanupAt < CLEANUP_INTERVAL_MS) {
    return;
  }

  lastCleanupAt = now;
  const store = await readStore();
  await writeStore(await pruneExpiredImages(store));
}

async function pruneExpiredImages(store) {
  const now = Date.now();
  const kept = [];

  for (const clip of store.clips) {
    const isExpiredImage = clip.kind === "image" && !clip.pinnedAt && clip.expiresAt && new Date(clip.expiresAt).getTime() <= now;

    if (isExpiredImage) {
      await removeImageFile(clip);
    } else {
      kept.push(clip);
    }
  }

  return { version: 1, clips: kept };
}

async function removeImageFile(clip) {
  if (!clip.imagePath) {
    return;
  }

  await unlink(clip.imagePath).catch(() => {});
}

async function readStore() {
  try {
    const raw = await readFile(STORE_PATH, "utf8");
    const parsed = JSON.parse(raw);

    if (parsed.version === 1 && Array.isArray(parsed.clips)) {
      return parsed;
    }
  } catch (error) {
    if (error?.code !== "ENOENT") {
      console.error(error);
    }
  }

  return { version: 1, clips: [] };
}

async function writeStore(store) {
  await mkdir(dirname(STORE_PATH), { recursive: true });
  const tempPath = `${STORE_PATH}.tmp`;
  const sorted = {
    version: 1,
    clips: sortClips(store.clips),
  };

  await writeFile(tempPath, JSON.stringify(sorted, null, 2), "utf8");
  await rename(tempPath, STORE_PATH);
}

function buildTextClipParts(text) {
  const normalizedText = text.replace(/\r\n/g, "\n").trim();
  const hash = createHash("sha256").update("text").update("\0").update(normalizedText).update("\0\0").digest("hex");

  return {
    kind: "text",
    text: normalizedText,
    preview: normalizedText.replace(/\s+/g, " ").slice(0, 180),
    hash,
    isSensitive: looksSensitive(normalizedText),
  };
}

function sortClips(clips) {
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

function looksSensitive(value) {
  const text = value.trim();

  if (!text) {
    return false;
  }

  const secretContext = /(api[_ -]?key|access[_ -]?token|auth[_ -]?token|bearer|client[_ -]?secret|secret[_ -]?key|password|private[_ -]?key)\s*[:=]/i;
  const commonToken = /\b(AKIA[0-9A-Z]{16}|sk-[A-Za-z0-9_-]{20,}|ghp_[A-Za-z0-9_]{20,}|xox[baprs]-[A-Za-z0-9-]{20,})\b/;
  const singleToken = /^[A-Za-z0-9_.+=/@:-]{32,}$/;

  return secretContext.test(text) || commonToken.test(text) || singleToken.test(text);
}

function imagePreview(width, height) {
  if (width && height) {
    return `Image (${width}x${height})`;
  }

  return "Image";
}

function imageExpiryDate() {
  return new Date(Date.now() + IMAGE_RETENTION_DAYS * 24 * 60 * 60 * 1000).toISOString();
}

async function fileExists(path) {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

function getStoreDirectory() {
  return process.env.CLIPGOAT_STORAGE_DIRECTORY || join(homedir(), "Library", "Application Support", "Clipgoat");
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function stop() {
  stopped = true;
}
