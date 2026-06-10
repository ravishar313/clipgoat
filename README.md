# Clipgoat

Clipgoat is a local-first Raycast clipboard history replacement for saving, searching, pinning, and pasting the clips you care about.

## Command

- `Clipgoat`: shows the current clipboard and your saved archive in one searchable Raycast view.

Inside `Clipgoat`, use the action panel to paste or copy saved clips, pin or unpin clips, reveal sensitive clips, mark clips as sensitive, delete clips, or clear history while preserving pinned clips.

The default view is compact. Use `Show Clip` when you want the larger preview and metadata pane.

## Filters

Use the search-bar dropdown to filter:

- `All`
- `Pinned`
- `Recent`
- `Today`
- `Sensitive`

## Clipboard Watcher

Clipgoat includes a small LaunchAgent watcher that captures text and image clipboard changes in the background, similar to a local clipboard manager. It also tries to store the frontmost app name for new clips. Install it once:

```sh
npm run watcher:install
```

Uninstall it with:

```sh
npm run watcher:uninstall
```

Image clips are stored as PNG files in `~/Library/Application Support/Clipgoat/images`. Unpinned image clips expire after 7 days by default. Pinned images do not expire while pinned.

You can change image retention before installing or restarting the watcher:

```sh
CLIPGOAT_IMAGE_RETENTION_DAYS=4 npm run watcher:install
```

Files need a richer native macOS watcher in a future version.

## Storage

By default, clips are stored locally at `~/Library/Application Support/Clipgoat/clips.json`.

To sync across Macs, open Raycast Preferences, select Clipgoat, and set `Storage Directory` to a folder that already syncs, such as iCloud Drive or Dropbox. Clipgoat will create or use `clips.json` in that folder. The watcher uses the default folder unless installed with `CLIPGOAT_STORAGE_DIRECTORY` set.

This is local-first sync, so concurrent edits from two Macs are last-write-wins. If that becomes annoying, the next version should move to a tiny SQLite database or cloud-backed append log.

Sensitive-looking clips are masked in the Raycast UI by default, but v1 stores the underlying clip content in plaintext inside `clips.json`.

## Development

Install dependencies, then run the extension in Raycast:

```sh
npm install
npm run dev
```

The Raycast CLI (`ray`) is installed by Raycast when developer tools are available.
