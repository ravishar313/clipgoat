import { Clipboard } from "@raycast/api";
import { basename } from "node:path";
import { createHash } from "node:crypto";
import type { ClipKind, SavedClip } from "../types";

type ReadContent = Awaited<ReturnType<typeof Clipboard.read>>;
export type NormalizedClipParts = Pick<SavedClip, "kind" | "text" | "html" | "file" | "preview" | "hash" | "isSensitive">;

export async function readRaycastClipboardParts(): Promise<NormalizedClipParts | null> {
  const content = await Clipboard.read();
  const parts = normalizeReadContent(content);

  if (parts) {
    return parts;
  }

  const text = await Clipboard.readText();
  return normalizeTextContent(text);
}

export function normalizeReadContent(content: ReadContent): NormalizedClipParts | null {
  const text = normalizeText(content.text);
  const html = normalizeText(content.html);
  const file = content.file;

  if (text) {
    return buildClipParts("text", { text });
  }

  if (html) {
    return buildClipParts("html", { html, text: stripHtml(html) });
  }

  if (file) {
    return buildClipParts("file", { file, text: basename(file) });
  }

  return null;
}

export function normalizeTextContent(text: string | undefined): NormalizedClipParts | null {
  const normalizedText = normalizeText(text);

  if (!normalizedText) {
    return null;
  }

  return buildClipParts("text", { text: normalizedText });
}

export function toClipboardContent(clip: SavedClip): Clipboard.Content | string {
  if (clip.kind === "image" && clip.imagePath) {
    return { file: clip.imagePath };
  }

  if (clip.kind === "file" && clip.file) {
    return { file: clip.file };
  }

  if (clip.kind === "html" && clip.html) {
    return { html: clip.html, text: clip.text };
  }

  return clip.text ?? "";
}

export function displayTitle(clip: SavedClip): string {
  if (clip.title) {
    return clip.title;
  }

  if (clip.isSensitive) {
    return "Sensitive clip";
  }

  if (clip.kind === "file" && clip.file) {
    return basename(clip.file);
  }

  if (clip.kind === "image") {
    return imageTitle(clip);
  }

  return clip.preview || "Empty clip";
}

export function displayPreview(clip: SavedClip, reveal = false): string {
  if (clip.kind === "image") {
    return imageTitle(clip);
  }

  const raw = clip.text || clip.html || clip.file || clip.preview;

  if (!clip.isSensitive || reveal) {
    return raw || "";
  }

  return maskSensitiveText(raw);
}

export function clipSearchKeywords(clip: SavedClip): string[] {
  const text = [clip.title, clip.preview, clip.text, clip.html ? stripHtml(clip.html) : undefined, clip.file, clip.imagePath].filter(Boolean).join(" ");
  const words = text
    .split(/[^A-Za-z0-9_./:@-]+/)
    .map((word) => word.trim())
    .filter((word) => word.length >= 2);

  return Array.from(new Set(words)).slice(0, 120);
}

function imageTitle(clip: SavedClip): string {
  if (clip.imageWidth && clip.imageHeight) {
    return `Image (${clip.imageWidth}x${clip.imageHeight})`;
  }

  return "Image";
}

export function sensitivityLabel(clip: SavedClip): string {
  return clip.isSensitive ? "Hidden by default" : "Visible";
}

function buildClipParts(kind: ClipKind, values: Pick<SavedClip, "text" | "html" | "file">): NormalizedClipParts {
  const searchable = values.text || values.html || values.file || "";
  const preview = compactPreview(searchable);
  const hash = createHash("sha256").update(kind).update("\0").update(values.text || "").update("\0").update(values.html || "").update("\0").update(values.file || "").digest("hex");

  return {
    kind,
    ...values,
    preview,
    hash,
    isSensitive: looksSensitive(searchable),
  };
}

function compactPreview(value: string): string {
  return normalizeText(value).replace(/\s+/g, " ").slice(0, 180);
}

function normalizeText(value: string | undefined): string {
  return (value ?? "").replace(/\r\n/g, "\n").trim();
}

function stripHtml(html: string): string {
  return html
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, " ")
    .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
}

function looksSensitive(value: string): boolean {
  const text = value.trim();

  if (!text) {
    return false;
  }

  const secretContext = /(api[_ -]?key|access[_ -]?token|auth[_ -]?token|bearer|client[_ -]?secret|secret[_ -]?key|password|private[_ -]?key)\s*[:=]/i;
  const commonToken = /\b(AKIA[0-9A-Z]{16}|sk-[A-Za-z0-9_-]{20,}|ghp_[A-Za-z0-9_]{20,}|xox[baprs]-[A-Za-z0-9-]{20,})\b/;
  const singleToken = /^[A-Za-z0-9_.+=/@:-]{32,}$/;

  return secretContext.test(text) || commonToken.test(text) || singleToken.test(text);
}

function maskSensitiveText(value: string): string {
  if (!value) {
    return "";
  }

  if (value.length <= 12) {
    return "[hidden]";
  }

  return `${value.slice(0, 4)}...${value.slice(-4)}`;
}
