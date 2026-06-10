import { Action, ActionPanel, Alert, Clipboard, Color, Icon, List, confirmAlert, showToast, Toast } from "@raycast/api";
import { execFile } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { useEffect, useMemo, useState } from "react";
import type { SavedClip } from "./types";
import { clipSearchKeywords, displayPreview, displayTitle, readRaycastClipboardParts, toClipboardContent } from "./lib/clipboard-content";
import { clearClips, deleteClip, getStorePath, markClipUsed, readClips, saveCurrentClipboard, setClipPinned, setClipSensitivity } from "./lib/store";

type ClipFilter = "all" | "pinned" | "recent" | "today" | "images" | "sensitive";

const execFileAsync = promisify(execFile);

export default function Command() {
  const [clips, setClips] = useState<SavedClip[]>([]);
  const [currentClip, setCurrentClip] = useState<SavedClip | null>(null);
  const [filter, setFilter] = useState<ClipFilter>("all");
  const [isLoading, setIsLoading] = useState(true);

  async function refresh() {
    setIsLoading(true);
    const [nextCurrentClip, nextClips] = await Promise.all([readCurrentClipboardPreview(), readClips()]);
    setCurrentClip(nextCurrentClip);
    setClips(nextClips);
    setIsLoading(false);
  }

  useEffect(() => {
    refresh();
  }, []);

  const currentHash = currentClip?.hash;
  const currentIsSaved = Boolean(currentHash && clips.some((clip) => clip.hash === currentHash));
  const currentIsVisible = Boolean(currentClip && !currentIsSaved && shouldShowCurrentClip(currentClip, filter));
  const filteredClips = useMemo(() => filterClips(clips, filter), [clips, filter]);
  const pinnedClips = useMemo(() => filteredClips.filter((clip) => clip.pinnedAt), [filteredClips]);
  const historyClips = useMemo(() => filteredClips.filter((clip) => !clip.pinnedAt), [filteredClips]);

  return (
    <List
      isLoading={isLoading}
      isShowingDetail
      searchBarPlaceholder="Search clipboard history..."
      navigationTitle="Clipgoat"
      searchBarAccessory={<ClipFilterDropdown filter={filter} onChange={setFilter} />}
      actions={<GlobalActions onRefresh={refresh} />}
    >
      <List.EmptyView
        icon={Icon.Clipboard}
        title={emptyTitle(filter)}
        description="Copy something, then reopen Clipgoat."
        actions={<GlobalActions onRefresh={refresh} />}
      />
      {currentIsVisible && currentClip ? (
        <List.Section title="Current Clipboard">
          <CurrentClipboardItem clip={currentClip} onRefresh={refresh} />
        </List.Section>
      ) : null}
      {pinnedClips.length ? (
        <List.Section title={`Pinned (${pinnedClips.length})`}>
          {pinnedClips.map((clip) => (
            <ClipListItem key={clip.id} clip={clip} isCurrent={clip.hash === currentHash} onRefresh={refresh} />
          ))}
        </List.Section>
      ) : null}
      {historyClips.length ? (
        <List.Section title={sectionTitle(filter, historyClips.length)}>
          {historyClips.map((clip) => (
            <ClipListItem key={clip.id} clip={clip} isCurrent={clip.hash === currentHash} onRefresh={refresh} />
          ))}
        </List.Section>
      ) : null}
    </List>
  );
}

function ClipFilterDropdown({ filter, onChange }: { filter: ClipFilter; onChange: (filter: ClipFilter) => void }) {
  return (
    <List.Dropdown tooltip="Filter Clips" value={filter} onChange={(value) => onChange(value as ClipFilter)}>
      <List.Dropdown.Item title="All" value="all" icon={Icon.List} />
      <List.Dropdown.Item title="Pinned" value="pinned" icon={Icon.Pin} />
      <List.Dropdown.Item title="Recent" value="recent" icon={Icon.Clock} />
      <List.Dropdown.Item title="Today" value="today" icon={Icon.Calendar} />
      <List.Dropdown.Item title="Images" value="images" icon={Icon.Image} />
      <List.Dropdown.Item title="Sensitive" value="sensitive" icon={Icon.Lock} />
    </List.Dropdown>
  );
}

function CurrentClipboardItem({ clip, onRefresh }: { clip: SavedClip; onRefresh: () => Promise<void> }) {
  return (
    <List.Item
      id={clip.id}
      icon={clipIcon(clip)}
      title={clipTitle(clip)}
      subtitle={clipSubtitle(clip, true)}
      keywords={clipSearchKeywords(clip)}
      accessories={clipAccessories(clip, { isCurrent: true, isUnsaved: true })}
      detail={<ClipDetail clip={clip} reveal={false} isCurrent isUnsaved />}
      actions={<CurrentClipboardActions clip={clip} onRefresh={onRefresh} />}
    />
  );
}

function ClipListItem({ clip, isCurrent, onRefresh }: { clip: SavedClip; isCurrent: boolean; onRefresh: () => Promise<void> }) {
  return (
    <List.Item
      id={clip.id}
      icon={clipIcon(clip)}
      title={clipTitle(clip)}
      subtitle={clipSubtitle(clip, false)}
      keywords={clipSearchKeywords(clip)}
      accessories={clipAccessories(clip, { isCurrent })}
      detail={<ClipDetail clip={clip} reveal={false} isCurrent={isCurrent} />}
      actions={<ClipActions clip={clip} isCurrent={isCurrent} onRefresh={onRefresh} />}
    />
  );
}

function CurrentClipboardActions({ clip, onRefresh }: { clip: SavedClip; onRefresh: () => Promise<void> }) {
  async function pasteClip() {
    await Clipboard.paste(toClipboardContent(clip));
  }

  return (
    <ActionPanel>
      <Action title="Save Current Clipboard" icon={Icon.Plus} onAction={() => saveAndRefresh(onRefresh)} />
      <Action title="Save and Pin Current Clipboard" icon={Icon.Pin} shortcut={{ modifiers: ["cmd"], key: "p" }} onAction={() => saveAndPinCurrent(onRefresh)} />
      <Action title="Paste Current Clipboard" icon={Icon.TextCursor} shortcut={{ modifiers: ["cmd"], key: "return" }} onAction={pasteClip} />
      <Action.Push title={clip.isSensitive ? "Reveal Clipboard" : "Show Clipboard"} icon={Icon.Eye} shortcut={{ modifiers: ["cmd"], key: "r" }} target={<RevealClipDetail clip={clip} reveal />} />
      <ArchiveActions onRefresh={onRefresh} />
    </ActionPanel>
  );
}

function ClipActions({ clip, isCurrent, onRefresh }: { clip: SavedClip; isCurrent: boolean; onRefresh: () => Promise<void> }) {
  async function pasteClip() {
    await pasteClipContent(clip);
    await markClipUsed(clip.id);
    await onRefresh();
  }

  async function copyClip() {
    await copyClipContent(clip);
    await markClipUsed(clip.id);
    await showToast({ style: Toast.Style.Success, title: "Copied clip" });
    await onRefresh();
  }

  async function deleteSavedClip() {
    const confirmed = await confirmAlert({
      title: "Delete clip?",
      message: clip.pinnedAt ? "This clip is pinned. Delete it anyway?" : "This only removes it from Clipgoat.",
      primaryAction: {
        title: "Delete",
        style: Alert.ActionStyle.Destructive,
      },
    });

    if (!confirmed) {
      return;
    }

    await deleteClip(clip.id);
    await showToast({ style: Toast.Style.Success, title: "Deleted clip" });
    await onRefresh();
  }

  async function toggleSensitive() {
    await setClipSensitivity(clip.id, !clip.isSensitive);
    await onRefresh();
  }

  async function togglePinned() {
    await setClipPinned(clip.id, !clip.pinnedAt);
    await onRefresh();
  }

  return (
    <ActionPanel>
      <Action title="Paste" icon={Icon.TextCursor} onAction={pasteClip} />
      <Action title="Copy to Clipboard" icon={Icon.Clipboard} shortcut={{ modifiers: ["cmd"], key: "return" }} onAction={copyClip} />
      <Action title={clip.pinnedAt ? "Unpin Clip" : "Pin Clip"} icon={clip.pinnedAt ? Icon.PinDisabled : Icon.Pin} shortcut={{ modifiers: ["cmd"], key: "p" }} onAction={togglePinned} />
      <Action.Push title={clip.isSensitive ? "Reveal Clip" : "Show Clip"} icon={Icon.Eye} shortcut={{ modifiers: ["cmd"], key: "r" }} target={<RevealClipDetail clip={clip} reveal />} />
      <Action title={clip.isSensitive ? "Mark as Visible" : "Mark as Sensitive"} icon={clip.isSensitive ? Icon.Eye : Icon.EyeDisabled} onAction={toggleSensitive} />
      {isCurrent ? null : <Action title="Make Current Clipboard" icon={Icon.Clipboard} onAction={copyClip} />}
      <Action title="Delete Clip" icon={Icon.Trash} style={Action.Style.Destructive} shortcut={{ modifiers: ["cmd"], key: "backspace" }} onAction={deleteSavedClip} />
      <ArchiveActions onRefresh={onRefresh} />
    </ActionPanel>
  );
}

function ArchiveActions({ onRefresh }: { onRefresh: () => Promise<void> }) {
  return (
    <ActionPanel.Section title="Archive">
      <Action title="Save Current Clipboard" icon={Icon.Plus} shortcut={{ modifiers: ["cmd", "shift"], key: "s" }} onAction={() => saveAndRefresh(onRefresh)} />
      <Action title="Clear History Except Pinned" icon={Icon.Eraser} shortcut={{ modifiers: ["cmd", "shift"], key: "backspace" }} style={Action.Style.Destructive} onAction={() => clearHistory({ keepPinned: true, onRefresh })} />
      <Action title="Clear All History" icon={Icon.Trash} style={Action.Style.Destructive} onAction={() => clearHistory({ keepPinned: false, onRefresh })} />
      <Action.CopyToClipboard title="Copy Archive Path" content={getStorePath()} icon={Icon.Folder} />
      <Action.ShowInFinder title="Show Archive in Finder" path={getStorePath()} />
      <Action title="Refresh" icon={Icon.ArrowClockwise} onAction={onRefresh} />
    </ActionPanel.Section>
  );
}

function GlobalActions({ onRefresh }: { onRefresh: () => Promise<void> }) {
  return (
    <ActionPanel>
      <Action title="Save Current Clipboard" icon={Icon.Plus} onAction={() => saveAndRefresh(onRefresh)} />
      <Action title="Save and Pin Current Clipboard" icon={Icon.Pin} shortcut={{ modifiers: ["cmd"], key: "p" }} onAction={() => saveAndPinCurrent(onRefresh)} />
      <ArchiveActions onRefresh={onRefresh} />
    </ActionPanel>
  );
}

function RevealClipDetail({ clip, reveal }: { clip: SavedClip; reveal: boolean }) {
  return (
    <List navigationTitle="Clipgoat" isShowingDetail>
      <List.Item title={clipTitle(clip)} detail={<ClipDetail clip={clip} reveal={reveal} />} />
    </List>
  );
}

function ClipDetail({ clip, reveal, isCurrent = false, isUnsaved = false }: { clip: SavedClip; reveal: boolean; isCurrent?: boolean; isUnsaved?: boolean }) {
  return (
    <List.Item.Detail
      markdown={detailMarkdown(clip, reveal)}
      metadata={
        <List.Item.Detail.Metadata>
          <List.Item.Detail.Metadata.Label title="Information" />
          <List.Item.Detail.Metadata.Separator />
          <List.Item.Detail.Metadata.Label title="Source" text={isUnsaved ? "Current Clipboard" : clip.sourceApp || sourceLabel(clip)} />
          <List.Item.Detail.Metadata.Label title="Content Type" text={contentTypeLabel(clip)} />
          <List.Item.Detail.Metadata.Label title="Size" text={contentSizeLabel(clip)} />
          <List.Item.Detail.Metadata.Label title="Lines" text={`${lineCount(clip)}`} />
          <List.Item.Detail.Metadata.Label title="Current" text={isCurrent ? "Yes" : "No"} />
          <List.Item.Detail.Metadata.Label title="Pinned" text={clip.pinnedAt ? formatDateTime(clip.pinnedAt) : "No"} />
          <List.Item.Detail.Metadata.Label title="Sensitive" text={clip.isSensitive ? "Yes" : "No"} />
          {clip.kind === "image" ? <List.Item.Detail.Metadata.Label title="Expires" text={clip.pinnedAt ? "Never while pinned" : clip.expiresAt ? formatDateTime(clip.expiresAt) : "No expiry"} /> : null}
          <List.Item.Detail.Metadata.Separator />
          <List.Item.Detail.Metadata.Label title="Saved" text={formatDateTime(clip.createdAt)} />
          <List.Item.Detail.Metadata.Label title="Updated" text={formatDateTime(clip.updatedAt)} />
          <List.Item.Detail.Metadata.Label title="Used" text={`${clip.useCount}`} />
          {clip.lastUsedAt ? <List.Item.Detail.Metadata.Label title="Last Used" text={formatDateTime(clip.lastUsedAt)} /> : null}
          <List.Item.Detail.Metadata.Separator />
          <List.Item.Detail.Metadata.Label title="Archive" text={getStorePath()} />
        </List.Item.Detail.Metadata>
      }
    />
  );
}

async function readCurrentClipboardPreview(): Promise<SavedClip | null> {
  const parts = await readRaycastClipboardParts();

  if (!parts) {
    return null;
  }

  const now = new Date().toISOString();

  return {
    id: "__current_clipboard__",
    ...parts,
    source: "manual",
    createdAt: now,
    updatedAt: now,
    useCount: 0,
  };
}

async function pasteClipContent(clip: SavedClip) {
  if (clip.kind === "image" && clip.imagePath) {
    await copyImageToClipboard(clip.imagePath);
    await Clipboard.paste({ file: clip.imagePath });
    return;
  }

  await Clipboard.paste(toClipboardContent(clip));
}

async function copyClipContent(clip: SavedClip) {
  if (clip.kind === "image" && clip.imagePath) {
    await copyImageToClipboard(clip.imagePath);
    return;
  }

  await Clipboard.copy(toClipboardContent(clip), { concealed: clip.isSensitive });
}

async function copyImageToClipboard(path: string) {
  await execFileAsync(getHelperPath(), ["copy-image", path], {
    encoding: "utf8",
    timeout: 5000,
    maxBuffer: 1024 * 1024,
  });
}

function getHelperPath(): string {
  return join(homedir(), "Library", "Application Support", "Clipgoat", "bin", "clipgoat-pasteboard-helper");
}

async function saveAndRefresh(onRefresh: () => Promise<void>) {
  const result = await saveCurrentClipboard("manual");

  if (!result) {
    await showToast({
      style: Toast.Style.Failure,
      title: "Nothing to save",
      message: "The current clipboard item has no readable text, HTML, or file.",
    });
    return;
  }

  await showToast({
    style: Toast.Style.Success,
    title: result.wasDuplicate ? "Already in history" : "Saved clipboard",
  });
  await onRefresh();
}

async function saveAndPinCurrent(onRefresh: () => Promise<void>) {
  const result = await saveCurrentClipboard("manual");

  if (!result) {
    await showToast({
      style: Toast.Style.Failure,
      title: "Nothing to pin",
      message: "The current clipboard item has no readable text, HTML, or file.",
    });
    return;
  }

  await setClipPinned(result.clip.id, true);
  await showToast({ style: Toast.Style.Success, title: "Pinned clipboard" });
  await onRefresh();
}

async function clearHistory({ keepPinned, onRefresh }: { keepPinned: boolean; onRefresh: () => Promise<void> }) {
  const confirmed = await confirmAlert({
    title: keepPinned ? "Clear history except pinned?" : "Clear all Clipgoat history?",
    message: keepPinned ? "Pinned clips will stay. Everything else in Clipgoat will be removed." : "This removes every saved Clipgoat clip, including pinned clips.",
    primaryAction: {
      title: keepPinned ? "Clear Unpinned" : "Clear All",
      style: Alert.ActionStyle.Destructive,
    },
  });

  if (!confirmed) {
    return;
  }

  const deletedCount = await clearClips({ keepPinned });
  await showToast({ style: Toast.Style.Success, title: `Deleted ${deletedCount} ${deletedCount === 1 ? "clip" : "clips"}` });
  await onRefresh();
}

function filterClips(clips: SavedClip[], filter: ClipFilter): SavedClip[] {
  if (filter === "recent") {
    return [...clips].sort(byUpdatedDescending).slice(0, 30);
  }

  if (filter === "pinned") {
    return clips.filter((clip) => clip.pinnedAt);
  }

  if (filter === "today") {
    return clips.filter((clip) => isToday(clip.updatedAt));
  }

  if (filter === "sensitive") {
    return clips.filter((clip) => clip.isSensitive);
  }

  if (filter === "images") {
    return clips.filter((clip) => clip.kind === "image");
  }

  return clips;
}

function shouldShowCurrentClip(clip: SavedClip, filter: ClipFilter): boolean {
  if (filter === "pinned") {
    return false;
  }

  if (filter === "sensitive") {
    return clip.isSensitive;
  }

  if (filter === "images") {
    return clip.kind === "image";
  }

  return true;
}

function clipTitle(clip: SavedClip): { value: string; tooltip: string } {
  const value = displayPreview(clip, false) || displayTitle(clip);
  return {
    value,
    tooltip: value,
  };
}

function clipSubtitle(clip: SavedClip, isUnsaved: boolean): string {
  const pieces = [isUnsaved ? "Not saved yet" : clip.sourceApp || sourceLabel(clip), textStats(clip), formatRelativeDate(clip.updatedAt)].filter(Boolean);
  return pieces.join("  ·  ");
}

function clipAccessories(clip: SavedClip, options: { isCurrent?: boolean; isUnsaved?: boolean }): List.Item.Accessory[] {
  const accessories: List.Item.Accessory[] = [];

  if (options.isCurrent) {
    accessories.push({ tag: { value: "Current", color: Color.Blue }, tooltip: "This is on your clipboard now" });
  }

  if (options.isUnsaved) {
    accessories.push({ tag: { value: "Unsaved", color: Color.Orange } });
  }

  if (clip.pinnedAt) {
    accessories.push({ icon: Icon.Pin, tooltip: "Pinned" });
  }

  if (clip.isSensitive) {
    accessories.push({ tag: { value: "Sensitive", color: Color.Red } });
  }

  accessories.push({ date: new Date(clip.updatedAt), tooltip: formatDateTime(clip.updatedAt) });
  return accessories;
}

function detailMarkdown(clip: SavedClip, reveal: boolean): string {
  if (clip.kind === "image" && clip.imagePath) {
    return `# Preview\n\n![Image Preview](${fileUrl(clip.imagePath)})`;
  }

  const value = displayPreview(clip, reveal);
  const language = clip.kind === "html" ? "html" : "";
  const warning = clip.isSensitive && !reveal ? "\n\nSensitive content is hidden. Use Reveal Clip to view it.\n" : "";
  const heading = clip.isSensitive && !reveal ? "Preview hidden" : "Preview";

  return `# ${heading}\n${warning}\n\`\`\`${language}\n${escapeFence(value)}\n\`\`\``;
}

function clipIcon(clip: SavedClip): Icon | string {
  if (clip.kind === "image") {
    return clip.imagePath || Icon.Image;
  }

  if (clip.isSensitive) {
    return Icon.Lock;
  }

  if (clip.kind === "file") {
    return Icon.Document;
  }

  if (clip.kind === "html") {
    return Icon.Code;
  }

  return Icon.Text;
}

function sectionTitle(filter: ClipFilter, count: number): string {
  if (filter === "recent") {
    return `Recent (${count})`;
  }

  if (filter === "today") {
    return `Today (${count})`;
  }

  if (filter === "sensitive") {
    return `Sensitive (${count})`;
  }

  if (filter === "images") {
    return `Images (${count})`;
  }

  if (filter === "pinned") {
    return `Pinned (${count})`;
  }

  return `History (${count})`;
}

function emptyTitle(filter: ClipFilter): string {
  if (filter === "pinned") {
    return "No pinned clips";
  }

  if (filter === "sensitive") {
    return "No sensitive clips";
  }

  return "No clips yet";
}

function sourceLabel(clip: SavedClip): string {
  return clip.source === "watcher" ? "Clipboard" : "Manual";
}

function textStats(clip: SavedClip): string | null {
  if (clip.kind === "image") {
    return clip.imageWidth && clip.imageHeight ? `${clip.imageWidth}x${clip.imageHeight}` : null;
  }

  const value = clip.text || clip.html || clip.file || "";

  if (!value) {
    return null;
  }

  const lineCount = value.split("\n").length;

  if (lineCount > 1) {
    return `${lineCount} lines`;
  }

  return `${value.length} chars`;
}

function contentTypeLabel(clip: SavedClip): string {
  if (clip.kind === "image") {
    return "Image";
  }

  if (clip.kind === "html") {
    return "HTML";
  }

  if (clip.kind === "file") {
    return "File";
  }

  return "Text";
}

function contentSizeLabel(clip: SavedClip): string {
  if (clip.byteSize) {
    return formatBytes(clip.byteSize);
  }

  const value = clip.text || clip.html || clip.file || "";
  const bytes = Buffer.byteLength(value, "utf8");

  return formatBytes(bytes);
}

function lineCount(clip: SavedClip): number {
  if (clip.kind === "image") {
    return 0;
  }

  const value = clip.text || clip.html || clip.file || "";
  return value ? value.split("\n").length : 0;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }

  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(bytes < 1024 * 100 ? 1 : 0)} KB`;
  }

  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function fileUrl(path: string): string {
  return `file://${path.split("/").map(encodeURIComponent).join("/")}`;
}

function formatRelativeDate(value: string): string {
  const then = new Date(value).getTime();
  const diffMs = Date.now() - then;

  if (diffMs < 60_000) {
    return "now";
  }

  if (diffMs < 3_600_000) {
    return `${Math.floor(diffMs / 60_000)}m ago`;
  }

  if (diffMs < 86_400_000) {
    return `${Math.floor(diffMs / 3_600_000)}h ago`;
  }

  return formatDate(value);
}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" }).format(new Date(value));
}

function formatDateTime(value: string): string {
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}

function isToday(value: string): boolean {
  const date = new Date(value);
  const now = new Date();
  return date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth() && date.getDate() === now.getDate();
}

function byUpdatedDescending(a: SavedClip, b: SavedClip): number {
  return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
}

function escapeFence(value: string): string {
  return value.replace(/```/g, "`\u200b``");
}

function escapeMarkdown(value: string): string {
  return value.replace(/([\\*_#[\]()])/g, "\\$1");
}
