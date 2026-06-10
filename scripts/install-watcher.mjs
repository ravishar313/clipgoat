#!/usr/bin/env node
import { execFile } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { homedir, userInfo } from "node:os";
import { dirname, join, resolve } from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const label = "com.clipgoat.watcher";
const uid = userInfo().uid;
const repoRoot = resolve(import.meta.dirname, "..");
const watcherPath = join(repoRoot, "scripts", "clipgoat-watcher.mjs");
const helperSourcePath = join(repoRoot, "scripts", "clipgoat-pasteboard-helper.swift");
const plistPath = join(homedir(), "Library", "LaunchAgents", `${label}.plist`);
const logDirectory = join(homedir(), "Library", "Logs", "Clipgoat");
const storageDirectory = process.env.CLIPGOAT_STORAGE_DIRECTORY || join(homedir(), "Library", "Application Support", "Clipgoat");
const imageDirectory = join(storageDirectory, "images");
const helperDirectory = join(storageDirectory, "bin");
const helperPath = join(helperDirectory, "clipgoat-pasteboard-helper");
const imageRetentionDays = process.env.CLIPGOAT_IMAGE_RETENTION_DAYS || "7";

await mkdir(dirname(plistPath), { recursive: true });
await mkdir(logDirectory, { recursive: true });
await mkdir(storageDirectory, { recursive: true });
await mkdir(imageDirectory, { recursive: true });
await mkdir(helperDirectory, { recursive: true });
await execFileAsync("/usr/bin/swiftc", [helperSourcePath, "-o", helperPath]);

await writeFile(plistPath, plist(), "utf8");
await execFileAsync("/bin/launchctl", ["bootout", `gui/${uid}`, plistPath]).catch(() => {});
await execFileAsync("/bin/launchctl", ["bootstrap", `gui/${uid}`, plistPath]);
await execFileAsync("/bin/launchctl", ["kickstart", "-k", `gui/${uid}/${label}`]);

console.log(`Installed ${label}`);
console.log(plistPath);

function plist() {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${label}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${process.execPath}</string>
    <string>${watcherPath}</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>CLIPGOAT_STORAGE_DIRECTORY</key>
    <string>${storageDirectory}</string>
    <key>CLIPGOAT_IMAGE_DIRECTORY</key>
    <string>${imageDirectory}</string>
    <key>CLIPGOAT_HELPER_PATH</key>
    <string>${helperPath}</string>
    <key>CLIPGOAT_IMAGE_RETENTION_DAYS</key>
    <string>${imageRetentionDays}</string>
  </dict>
  <key>KeepAlive</key>
  <true/>
  <key>RunAtLoad</key>
  <true/>
  <key>WorkingDirectory</key>
  <string>${repoRoot}</string>
  <key>StandardOutPath</key>
  <string>${join(logDirectory, "watcher.log")}</string>
  <key>StandardErrorPath</key>
  <string>${join(logDirectory, "watcher.error.log")}</string>
</dict>
</plist>
`;
}
