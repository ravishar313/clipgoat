#!/usr/bin/env node
import { execFile } from "node:child_process";
import { unlink } from "node:fs/promises";
import { homedir, userInfo } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const label = "com.clipgoat.watcher";
const uid = userInfo().uid;
const plistPath = join(homedir(), "Library", "LaunchAgents", `${label}.plist`);

await execFileAsync("/bin/launchctl", ["bootout", `gui/${uid}`, plistPath]).catch(() => {});
await unlink(plistPath).catch((error) => {
  if (error?.code !== "ENOENT") {
    throw error;
  }
});

console.log(`Uninstalled ${label}`);
