#!/usr/bin/env node
import { execFile } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const repoRoot = resolve(import.meta.dirname, "..");
const sourcePath = join(repoRoot, "scripts", "clipgoat-pasteboard-helper.swift");
const outputDirectory = join(homedir(), "Library", "Application Support", "Clipgoat", "bin");
const outputPath = join(outputDirectory, "clipgoat-pasteboard-helper");

await mkdir(outputDirectory, { recursive: true });
await execFileAsync("/usr/bin/swiftc", [sourcePath, "-o", outputPath]);
console.log(outputPath);
