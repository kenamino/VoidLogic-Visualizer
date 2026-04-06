/**
 * Java Logic Visualizer — Electron Main Process
 * Supports Apple Silicon (arm64) and Intel (x64) on macOS
 */

const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const AdmZip = require('adm-zip');

// ── Window Management ──────────────────────────────────────────────────────

let mainWindow = null;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 680,
    titleBarStyle: 'hiddenInset',   // macOS native traffic lights
    backgroundColor: '#060d1a',
    title: 'Java Logic Visualizer',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,       // Security: isolate renderer context
      nodeIntegration: false,       // Security: no direct Node in renderer
      sandbox: false,
    },
    icon: path.join(__dirname, 'assets', 'icon.png'),
    show: false,                    // Show after ready-to-show for smooth startup
  });

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  // Show window when fully loaded (avoids white flash)
  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
    if (process.argv.includes('--dev')) {
      mainWindow.webContents.openDevTools();
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(() => {
  createWindow();

  // macOS: re-create window when dock icon is clicked
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  // On macOS, keep app running until Cmd+Q
  if (process.platform !== 'darwin') app.quit();
});

// ── IPC: Open File Dialog ──────────────────────────────────────────────────

/**
 * Open native file picker for .java files or directories.
 * Returns array of { name, path, content } objects.
 */
ipcMain.handle('open-file-dialog', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Select Java Source Files',
    buttonLabel: 'Parse & Visualize',
    filters: [
      { name: 'Java Source Files', extensions: ['java'] },
      { name: 'ZIP Archives', extensions: ['zip'] },
      { name: 'All Files', extensions: ['*'] },
    ],
    properties: ['openFile', 'multiSelections'],
  });

  if (result.canceled || result.filePaths.length === 0) return null;

  return readJavaFiles(result.filePaths);
});

/**
 * Open native folder picker — recursively finds all .java files.
 */
ipcMain.handle('open-folder-dialog', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Select Java Project Folder',
    buttonLabel: 'Scan Folder',
    properties: ['openDirectory'],
  });

  if (result.canceled || result.filePaths.length === 0) return null;

  const folderPath = result.filePaths[0];
  const javaPaths = findJavaFilesRecursive(folderPath, 200); // max 200 files

  if (javaPaths.length === 0) {
    return { error: `No .java files found in: ${path.basename(folderPath)}` };
  }

  return readJavaFiles(javaPaths);
});

// ── IPC: Parse Java Content (sent from renderer) ───────────────────────────

ipcMain.handle('parse-java-content', async (_event, files) => {
  // files: Array<{ name: string, content: string }>
  try {
    const fileResults = files.map(f => ({
      filename: f.name,
      classes: parseJavaSource(f.name, f.content),
    }));
    const sourceMap = new Map(files.map(f => [f.name, f.content]));
    return buildGraph(fileResults, sourceMap);
  } catch (err) {
    return { error: String(err.message || err) };
  }
});

// ── IPC: Open External Link ────────────────────────────────────────────────

ipcMain.handle('open-external', async (_event, url) => {
  await shell.openExternal(url);
});

// ── IPC: Get App Version ───────────────────────────────────────────────────

ipcMain.handle('get-app-version', () => app.getVersion());

// ── File Utilities ─────────────────────────────────────────────────────────

function readJavaFiles(filePaths) {
  const results = [];
  const errors = [];

  for (const filePath of filePaths) {
    try {
      const ext = path.extname(filePath).toLowerCase();

      if (ext === '.zip') {
        // Extract .java files from ZIP
        const zip = new AdmZip(filePath);
        const entries = zip.getEntries();
        for (const entry of entries) {
          if (!entry.isDirectory && entry.entryName.endsWith('.java')) {
            const content = entry.getData().toString('utf8');
            results.push({
              name: path.basename(entry.entryName),
              path: entry.entryName,
              content,
            });
          }
        }
      } else {
        const content = fs.readFileSync(filePath, 'utf8');
        results.push({
          name: path.basename(filePath),
          path: filePath,
          content,
        });
      }
    } catch (err) {
      errors.push(`Failed to read ${path.basename(filePath)}: ${err.message}`);
    }
  }

  return { files: results, errors };
}

function findJavaFilesRecursive(dir, maxFiles = 200) {
  const results = [];

  function walk(currentDir, depth) {
    if (depth > 10 || results.length >= maxFiles) return;
    let entries;
    try {
      entries = fs.readdirSync(currentDir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (results.length >= maxFiles) break;
      // Skip common non-source directories
      if (entry.isDirectory()) {
        const skip = ['node_modules', '.git', 'build', 'target', 'out', '.gradle', '.idea', '__pycache__'];
        if (!skip.includes(entry.name)) {
          walk(path.join(currentDir, entry.name), depth + 1);
        }
      } else if (entry.isFile() && entry.name.endsWith('.java')) {
        results.push(path.join(currentDir, entry.name));
      }
    }
  }

  walk(dir, 0);
  return results;
}

// ── Java Parser (Regex-based, same logic as web backend) ──────────────────

function extractPackage(source) {
  const m = source.match(/^\s*package\s+([\w.]+)\s*;/m);
  return m ? m[1] : 'default';
}

function extractAnnotations(block) {
  const annotations = [];
  const re = /@(\w+)/g;
  let m;
  while ((m = re.exec(block)) !== null) annotations.push(m[1]);
  return annotations;
}

function extractMethods(classBody) {
  const methods = [];
  const re = /(?:public|protected|private|static|final|synchronized|abstract)?\s+(?:[\w<>\[\],\s]+)\s+(\w+)\s*\(([^)]*)\)\s*(?:throws\s+[\w,\s]+)?\s*[{;]/g;
  let m;
  const seen = new Set();
  const skip = new Set(['if', 'for', 'while', 'switch', 'catch', 'new', 'return', 'class', 'interface']);
  while ((m = re.exec(classBody)) !== null) {
    const name = m[1];
    if (skip.has(name) || seen.has(name)) continue;
    seen.add(name);
    const paramCount = m[2].trim() ? m[2].split(',').length : 0;
    methods.push(`${name}(${paramCount > 0 ? paramCount + ' params' : ''})`);
    if (methods.length >= 10) break;
  }
  return methods;
}

function extractFieldTypes(classBody) {
  const types = [];
  const re = /(?:private|protected|public|final|static)?\s+([A-Z]\w+)(?:<[^>]*>)?\s+\w+\s*[=;,]/g;
  const primitives = new Set(['String', 'Integer', 'Long', 'Boolean', 'Double', 'Float', 'List', 'Map', 'Set', 'Optional', 'Collection']);
  let m;
  while ((m = re.exec(classBody)) !== null) {
    if (!primitives.has(m[1])) types.push(m[1]);
  }
  return types;
}

function extractClassBody(source, classStart) {
  let depth = 0, start = -1;
  for (let i = classStart; i < source.length; i++) {
    if (source[i] === '{') { depth++; if (start === -1) start = i; }
    else if (source[i] === '}') { depth--; if (depth === 0 && start !== -1) return source.slice(start + 1, i); }
  }
  return '';
}

function parseJavaSource(filename, source) {
  const classes = [];
  const pkg = extractPackage(source);
  const lines = source.split('\n').length;
  const stripped = source.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, ' ');

  const classRe = /((?:@\w+(?:\([^)]*\))?\s*)*)((?:(?:public|protected|private|static|final|abstract)\s+)*)(class|interface|enum)\s+(\w+)(?:<[^>]*>)?\s*(?:extends\s+([\w<>, ]+?))?\s*(?:implements\s+([\w<>, ]+?))?\s*\{/g;
  let m;
  while ((m = classRe.exec(stripped)) !== null) {
    const annotations = extractAnnotations(m[1] ?? '');
    const modifiers = m[2] ?? '';
    const kind = m[3];
    const name = m[4];
    const extendsClause = m[5]?.trim();
    const implementsClause = m[6]?.trim();

    let type = 'class';
    if (kind === 'interface') type = 'interface';
    else if (kind === 'enum') type = 'enum';
    else if (modifiers.includes('abstract')) type = 'abstract';
    if (annotations.some(a => ['Service', 'Component'].includes(a))) type = 'service';
    if (annotations.some(a => ['Controller', 'RestController'].includes(a))) type = 'controller';
    if (annotations.some(a => ['Repository'].includes(a))) type = 'repository';

    let superClass;
    if (extendsClause) superClass = extendsClause.split(/[<,\s]/)[0].trim() || undefined;

    const interfaces = [];
    if (implementsClause) {
      implementsClause.split(',').forEach(i => {
        const n = i.trim().split(/[<\s]/)[0].trim();
        if (n) interfaces.push(n);
      });
    }

    const body = extractClassBody(stripped, m.index);
    classes.push({
      name, type, pkg,
      superClass, interfaces,
      methods: extractMethods(body),
      fieldTypes: extractFieldTypes(body),
      linesOfCode: lines,
    });
  }
  return classes;
}

function estimateComplexity(source) {
  let count = 1;
  ['if', 'else', 'for', 'while', 'do', 'switch', 'case', 'catch', 'throw'].forEach(kw => {
    const matches = source.match(new RegExp(`\\b${kw}\\b`, 'g'));
    if (matches) count += matches.length;
  });
  count += (source.match(/\?/g) || []).length;
  count += (source.match(/&&/g) || []).length;
  count += (source.match(/\|\|/g) || []).length;
  return Math.min(count, 50);
}

function buildGraph(fileResults, sourceMap) {
  const nodeMap = new Map();
  const edges = [];

  // Collect all class names first
  const allNames = new Set();
  fileResults.forEach(({ classes }) => classes.forEach(c => allNames.add(c.name)));

  // Build nodes
  fileResults.forEach(({ filename, classes }) => {
    const source = sourceMap.get(filename) ?? '';
    classes.forEach(cls => {
      if (nodeMap.has(cls.name)) return;
      nodeMap.set(cls.name, {
        id: cls.name,
        label: cls.name,
        type: cls.type,
        pkg: cls.pkg || 'default',
        methods: cls.methods.slice(0, 10),
        fields: [],
        linesOfCode: cls.linesOfCode,
        complexity: estimateComplexity(source),
        description: `${cls.type.charAt(0).toUpperCase() + cls.type.slice(1)} in ${cls.pkg || 'default'}`,
      });
    });
  });

  // Build edges
  fileResults.forEach(({ classes }) => {
    classes.forEach(cls => {
      if (!nodeMap.has(cls.name)) return;
      if (cls.superClass && nodeMap.has(cls.superClass)) {
        edges.push({ source: cls.name, target: cls.superClass, type: 'extends', weight: 3 });
      }
      cls.interfaces.forEach(iface => {
        if (nodeMap.has(iface)) {
          edges.push({ source: cls.name, target: iface, type: 'implements', weight: 3 });
        }
      });
      const seen = new Set();
      cls.fieldTypes.forEach(t => {
        if (nodeMap.has(t) && t !== cls.name && !seen.has(t)) {
          seen.add(t);
          const tNode = nodeMap.get(t);
          edges.push({ source: cls.name, target: t, type: ['service', 'repository', 'class'].includes(tNode.type) ? 'calls' : 'uses', weight: 2 });
        }
      });
    });
  });

  // Deduplicate edges
  const edgeKeys = new Set();
  const uniqueEdges = edges.filter(e => {
    const k = `${e.source}-${e.target}-${e.type}`;
    if (edgeKeys.has(k)) return false;
    edgeKeys.add(k);
    return true;
  });

  return {
    nodes: Array.from(nodeMap.values()),
    edges: uniqueEdges,
    errors: [],
    sourceFiles: fileResults.map(f => f.filename),
  };
}
