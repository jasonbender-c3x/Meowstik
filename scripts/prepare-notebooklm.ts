/**
 * =============================================================================
 * PREPARE NOTEBOOKLM INGESTION PACKAGE
 * =============================================================================
 *
 * Transforms the repository into text files optimised for Google NotebookLM.
 *
 * OUTPUTS (in ./notebooklm-ingest/):
 *   server.txt  – Server-side source code  (server/)
 *   client.txt  – Client-side source code  (client/)
 *   other.txt   – Everything else that is not docs/logs and not in server/ or client/
 *   docs.txt    – Documentation (.md, docs/, etc.)
 *   logs.txt    – Logs and memory (logs/, memory/)
 *   files.txt   – Full filesystem map
 *
 * Usage:
 *   npm run prepare:notebooklm
 */

import * as fs from 'fs';
import * as path from 'path';

// =============================================================================
// CONFIGURATION
// =============================================================================

const OUTPUT_DIR = path.resolve(process.cwd(), 'notebooklm-ingest');
const MAX_OUTPUT_BYTES = 2 * 1024 * 1024;

const CODE_EXTENSIONS = new Set([
  '.ts', '.tsx', '.js', '.jsx', '.html', '.css', '.scss', '.sql',
  '.json', '.yaml', '.yml', '.xml', '.sh', '.bat', '.config', '.toml',
]);

const DOC_EXTENSIONS = new Set(['.md', '.mdx', '.txt', '.csv']);

const IGNORED_ITEMS = new Set([
  'node_modules', 'dist', 'build', 'coverage', '.git', '.cache',
  '.vscode', 'tmp', 'temp', '__pycache__', 'venv', 'notebooklm-ingest',
  'notebooklm-output', 'attached_assets', '.next', '.output',
  'package-lock.json', 'yarn.lock','py','pnpm-lock.yaml',
]);

const DOCS_DIRS = new Set(['docs']);
const LOGS_DIRS = new Set(['logs', 'memory']);

/** Top-level directory names that map to specific output streams. */
const SERVER_ROOT = 'server';
const CLIENT_ROOT = 'client';

const BINARY_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.ico', '.svg',
  '.pdf', '.zip', '.tar', '.gz', '.7z', '.rar',
  '.exe', '.dll', '.so', '.dylib', '.bin',
  '.mp3', '.wav', '.mp4', '.mov', '.avi', '.mkv',
  '.ttf', '.otf', '.woff', '.woff2', '.eot',
]);

const stats = { server: 0, client: 0, other: 0, docs: 0, logs: 0, skipped: 0 };

interface OutputTarget {
  bucket: Bucket;
  fileName: string;
  title: string;
  generatedFiles: string[];
  currentPath: string;
  partNumber: number;
  bytesWritten: number;
}

// =============================================================================
// MAIN
// =============================================================================

async function main() {
  console.log('📦 Starting NotebookLM Preparation…');
  console.log(`   Working Directory: ${process.cwd()}`);

  // Recreate output directory
  if (fs.existsSync(OUTPUT_DIR)) {
    fs.rmSync(OUTPUT_DIR, { recursive: true, force: true });
  }
  fs.mkdirSync(OUTPUT_DIR, { recursive: true });
  console.log(`📂 Output directory: ${OUTPUT_DIR}`);

  const serverTarget = createOutputTarget('server', 'server.txt', 'MEOWSTIK — SERVER SOURCE CODE');
  const clientTarget = createOutputTarget('client', 'client.txt', 'MEOWSTIK — CLIENT SOURCE CODE');
  const otherTarget  = createOutputTarget('other', 'other.txt', 'MEOWSTIK — OTHER SOURCE CODE (scripts, shared, root, etc.)');
  const docsTarget   = createOutputTarget('docs', 'docs.txt', 'MEOWSTIK — DOCUMENTATION');
  const logsTarget   = createOutputTarget('logs', 'logs.txt', 'MEOWSTIK — LOGS & MEMORY');

  console.log('🔍 Scanning repository…');
  processDirectory(process.cwd(), serverTarget, clientTarget, otherTarget, docsTarget, logsTarget);

  writeOutputTarget(serverTarget);
  writeOutputTarget(clientTarget);
  writeOutputTarget(otherTarget);
  writeOutputTarget(docsTarget);
  writeOutputTarget(logsTarget);

  const total = stats.server + stats.client + stats.other + stats.docs + stats.logs;
  console.log('✅ Content processing complete.');
  console.log(`   Server  : ${stats.server} files → server.txt`);
  console.log(`   Client  : ${stats.client} files → client.txt`);
  console.log(`   Other   : ${stats.other} files → other.txt`);
  console.log(`   Docs    : ${stats.docs}   files → docs.txt`);
  console.log(`   Logs    : ${stats.logs}   files → logs.txt`);
  console.log(`   Total   : ${total}`);
  console.log(`   Skipped : ${stats.skipped}`);

  // Filesystem map
  const filesTarget = createOutputTarget('other', 'files.txt', 'MEOWSTIK — FULL FILESYSTEM MAP');
  try {
    const fileList = generateFileList(process.cwd());
    writeToTarget(filesTarget, `${fileList.join('\n')}\n`);
    finalizeTarget(filesTarget);
    console.log(`✅ Generated ${filesTarget.generatedFiles.join(', ')}`);
  } catch (err) {
    console.error('❌ Failed to generate files.txt', err);
  }

  console.log('\n🎉 Done! Upload these files to NotebookLM:');
  const uploadFiles = [
    ...serverTarget.generatedFiles,
    ...clientTarget.generatedFiles,
    ...otherTarget.generatedFiles,
    ...docsTarget.generatedFiles,
    ...logsTarget.generatedFiles,
    ...filesTarget.generatedFiles,
  ];
  uploadFiles.forEach((fileName, index) => {
    console.log(`   ${index + 1}. ${fileName}`);
  });
}

// =============================================================================
// TRAVERSAL
// =============================================================================

function processDirectory(
  currentPath: string,
  serverTarget: OutputTarget,
  clientTarget: OutputTarget,
  otherTarget: OutputTarget,
  docsTarget: OutputTarget,
  logsTarget: OutputTarget,
): void {
  let entries: string[];
  try {
    entries = fs.readdirSync(currentPath);
  } catch {
    return;
  }

  for (const entry of entries) {
    if (IGNORED_ITEMS.has(entry)) continue;

    const fullPath = path.join(currentPath, entry);
    const relPath  = path.relative(process.cwd(), fullPath);

    let stat: fs.Stats;
    try {
      stat = fs.statSync(fullPath);
    } catch {
      continue;
    }

    if (stat.isDirectory()) {
      processDirectory(fullPath, serverTarget, clientTarget, otherTarget, docsTarget, logsTarget);
      continue;
    }

    if (!stat.isFile()) continue;

    const ext = path.extname(entry).toLowerCase();
    if (BINARY_EXTENSIONS.has(ext)) { stats.skipped++; continue; }

    // Determine which stream receives this file
    const dest = resolveDestination(relPath, ext, serverTarget, clientTarget, otherTarget, docsTarget, logsTarget);
    if (dest) {
      appendFileToTarget(fullPath, relPath, dest);
      stats[dest.bucket]++;
    } else {
      stats.skipped++;
    }
  }
}

type Bucket = 'server' | 'client' | 'other' | 'docs' | 'logs';

function resolveDestination(
  relPath: string,
  ext: string,
  serverTarget: OutputTarget,
  clientTarget: OutputTarget,
  otherTarget: OutputTarget,
  docsTarget: OutputTarget,
  logsTarget: OutputTarget,
): OutputTarget | null {
  const parts = relPath.split(path.sep);
  const topLevel = parts[0];

  // Logs (always wins for log dirs)
  if (parts.some(p => LOGS_DIRS.has(p))) {
    return logsTarget;
  }

  // Docs directory or markdown/text files
  if (parts.some(p => DOCS_DIRS.has(p)) || DOC_EXTENSIONS.has(ext)) {
    return docsTarget;
  }

  // Only code/config files below this point
  if (!CODE_EXTENSIONS.has(ext)) return null;

  if (topLevel === SERVER_ROOT) return serverTarget;
  if (topLevel === CLIENT_ROOT) return clientTarget;
  return otherTarget;
}

// =============================================================================
// HELPERS
// =============================================================================

function generateFileList(startPath: string): string[] {
  const fileList: string[] = [];

  function crawl(currentPath: string) {
    let entries: string[];
    try { entries = fs.readdirSync(currentPath); } catch { return; }

    for (const entry of entries) {
      if (IGNORED_ITEMS.has(entry)) continue;
      const fullPath = path.join(currentPath, entry);
      const relPath  = path.relative(startPath, fullPath);
      fileList.push(relPath);
      try {
        if (fs.statSync(fullPath).isDirectory()) crawl(fullPath);
      } catch { /* ignore */ }
    }
  }

  crawl(startPath);
  return fileList;
}

function createOutputTarget(bucket: Bucket, fileName: string, title: string): OutputTarget {
  cleanupExistingSplitFiles(fileName);
  const currentPath = buildPartPath(fileName, 1);
  const header = buildHeader(title, 1);
  fs.writeFileSync(currentPath, header);

  return {
    bucket,
    fileName,
    title,
    generatedFiles: [path.basename(currentPath)],
    currentPath,
    partNumber: 1,
    bytesWritten: Buffer.byteLength(header, 'utf8'),
  };
}

function buildHeader(title: string, partNumber: number): string {
  return `################################################################################\n# ${title}\n# Part ${partNumber}\n# Generated: ${new Date().toISOString()}\n################################################################################\n\n`;
}

function buildPartPath(baseFileName: string, partNumber: number): string {
  return path.join(OUTPUT_DIR, baseFileName.replace(/\.txt$/i, `-${String(partNumber).padStart(2, '0')}.txt`));
}

function appendFileToTarget(filePath: string, relPath: string, target: OutputTarget): void {
  try {
    const content = fs.readFileSync(filePath, 'utf8');
    writeToTarget(target, `\n================================================================================\nFILE: ${relPath}\n================================================================================\n\n${content}\n\n`);
  } catch (err) {
    console.warn(`⚠️  Could not read ${relPath}:`, err);
  }
}

function sliceToByteLimit(content: string, maxBytes: number): string {
  let end = Math.min(content.length, maxBytes);
  let chunk = content.slice(0, end);
  while (chunk.length > 0 && Buffer.byteLength(chunk, 'utf8') > maxBytes) {
    end -= 1;
    chunk = content.slice(0, end);
  }
  return chunk;
}

function rotateTarget(target: OutputTarget): void {
  target.partNumber += 1;
  target.currentPath = buildPartPath(target.fileName, target.partNumber);
  const header = buildHeader(target.title, target.partNumber);
  fs.writeFileSync(target.currentPath, header);
  target.bytesWritten = Buffer.byteLength(header, 'utf8');
  target.generatedFiles.push(path.basename(target.currentPath));
}

function writeToTarget(target: OutputTarget, content: string): void {
  let remaining = content;

  while (remaining.length > 0) {
    const availableBytes = MAX_OUTPUT_BYTES - target.bytesWritten;
    if (availableBytes <= 0) {
      rotateTarget(target);
      continue;
    }

    const chunk = sliceToByteLimit(remaining, availableBytes);
    if (!chunk) {
      rotateTarget(target);
      continue;
    }

    fs.appendFileSync(target.currentPath, chunk);
    target.bytesWritten += Buffer.byteLength(chunk, 'utf8');
    remaining = remaining.slice(chunk.length);
  }
}

function cleanupExistingSplitFiles(baseFileName: string): void {
  if (!fs.existsSync(OUTPUT_DIR)) {
    return;
  }

  const baseName = baseFileName.replace(/\.txt$/i, '');
  for (const fileName of fs.readdirSync(OUTPUT_DIR)) {
    if (fileName === baseFileName || new RegExp(`^${baseName}-\\d{2}\\.txt$`).test(fileName)) {
      fs.rmSync(path.join(OUTPUT_DIR, fileName), { force: true });
    }
  }
}

function finalizeTarget(target: OutputTarget): void {
  if (target.partNumber === 1) {
    const finalPath = path.join(OUTPUT_DIR, target.fileName);
    fs.renameSync(target.currentPath, finalPath);
    target.generatedFiles = [target.fileName];
  }
}

function writeOutputTarget(target: OutputTarget): void {
  finalizeTarget(target);
}

// Run
main().catch(console.error);
