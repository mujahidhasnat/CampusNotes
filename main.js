const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');

// ডেটা রাখার জায়গা (আপডেট দিলেও হারাবে না)
const userData = app.getPath('userData');
const filesDir = path.join(userData, 'files');
const dbPath = path.join(userData, 'data.json');

fs.mkdirSync(filesDir, { recursive: true });

const TYPES = ['Note', 'Lecture Sheet', 'Question', 'Lab Report', 'Other'];
const LISTS = ['exams', 'routine', 'chapters'];
const COURSE_FIELDS = ['name', 'semester', 'teacher', 'email', 'credit', 'room'];
const TERMS = [
  'Level 1 Term I', 'Level 1 Term II',
  'Level 2 Term I', 'Level 2 Term II',
  'Level 3 Term I', 'Level 3 Term II',
  'Level 4 Term I', 'Level 4 Term II'
];

// ---------- ডেটাবেস (সহজ JSON ফাইল) ----------
const emptyDB = () => ({ courses: [], files: [], notes: [], exams: [], routine: [], chapters: [] });

function loadDB() {
  try {
    const raw = JSON.parse(fs.readFileSync(dbPath, 'utf-8'));
    const db = emptyDB();
    for (const k of Object.keys(db)) if (Array.isArray(raw[k])) db[k] = raw[k];
    // পুরোনো "Semester 3" নামকে নতুন Level/Term নামে বদলানো
    db.courses.forEach((c) => {
      const m = /^Semester (\d)$/.exec(c.semester || '');
      if (m && TERMS[Number(m[1]) - 1]) c.semester = TERMS[Number(m[1]) - 1];
    });
    return db;
  } catch {
    return emptyDB();
  }
}

function saveDB(db) {
  const tmp = dbPath + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
  fs.renameSync(tmp, dbPath);
}

// db পড়ে, বদলায়, সেভ করে, নতুন db ফেরত দেয়
function mutate(fn) {
  const db = loadDB();
  fn(db);
  saveDB(db);
  return db;
}

function newId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

function removeStored(storedName) {
  try {
    fs.unlinkSync(path.join(filesDir, path.basename(storedName)));
  } catch {
    // ফাইল আগেই মুছে গেছে, সমস্যা নেই
  }
}

function storedPath(f) {
  return path.join(filesDir, path.basename(f.storedName));
}

function str(v, max = 300) {
  return String(v == null ? '' : v).trim().slice(0, max);
}

function cleanTags(tags) {
  const out = [];
  for (const t of Array.isArray(tags) ? tags : []) {
    const v = str(t, 24).replace(/^#+/, '');
    if (v && !out.includes(v)) out.push(v);
  }
  return out.slice(0, 20);
}

// ---------- ফাইল কপি করে অ্যাপের ফোল্ডারে রাখা ----------
function addPaths(courseId, meta, paths) {
  meta = meta || {};
  const type = TYPES.includes(meta.type) ? meta.type : 'Other';

  return mutate((db) => {
    if (!db.courses.some((c) => c.id === courseId)) return;

    for (const p of Array.isArray(paths) ? paths : []) {
      try {
        if (!fs.statSync(p).isFile()) continue;
        const storedName = newId() + path.extname(p);
        fs.copyFileSync(p, path.join(filesDir, storedName));
        db.files.push({
          id: newId(),
          courseId,
          type,
          exam: type === 'Question' ? str(meta.exam, 30) : '',
          year: type === 'Question' ? str(meta.year, 4) : '',
          name: path.basename(p),
          storedName,
          addedAt: Date.now(),
          favorite: false,
          tags: []
        });
      } catch (err) {
        console.error('কপি করা যায়নি:', p, err.message);
      }
    }
  });
}

// ---------- কোর্স ----------
ipcMain.handle('db:get', () => loadDB());

ipcMain.handle('course:add', (e, semester, name) =>
  mutate((db) => {
    name = str(name, 100);
    if (name) db.courses.push({ id: newId(), semester: str(semester, 30), name });
  })
);

ipcMain.handle('course:update', (e, id, patch) =>
  mutate((db) => {
    const c = db.courses.find((x) => x.id === id);
    if (!c || !patch) return;
    for (const k of COURSE_FIELDS) {
      if (!(k in patch)) continue;
      const v = str(patch[k], 100);
      if (k === 'name' && !v) continue; // নাম ফাঁকা রাখা যাবে না
      c[k] = v;
    }
  })
);

ipcMain.handle('course:delete', (e, id) =>
  mutate((db) => {
    db.files.filter((f) => f.courseId === id).forEach((f) => removeStored(f.storedName));
    for (const k of ['files', 'notes', 'exams', 'routine', 'chapters']) {
      db[k] = db[k].filter((x) => x.courseId !== id);
    }
    db.courses = db.courses.filter((c) => c.id !== id);
  })
);

// ---------- ফাইল ----------
ipcMain.handle('file:pick', async (e, courseId, meta) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  const result = await dialog.showOpenDialog(win, {
    title: 'Choose files',
    properties: ['openFile', 'multiSelections'],
    filters: [
      { name: 'Documents', extensions: ['pdf', 'doc', 'docx', 'ppt', 'pptx', 'xls', 'xlsx', 'txt', 'md', 'png', 'jpg', 'jpeg'] },
      { name: 'All Files', extensions: ['*'] }
    ]
  });
  if (result.canceled) return loadDB();
  return addPaths(courseId, meta, result.filePaths);
});

ipcMain.handle('file:addPaths', (e, courseId, meta, paths) => addPaths(courseId, meta, paths));

ipcMain.handle('file:open', async (e, id) => {
  const f = loadDB().files.find((x) => x.id === id);
  if (!f) return 'File not found';
  return shell.openPath(storedPath(f)); // সফল হলে খালি লেখা ফেরত দেয়
});

ipcMain.handle('file:delete', (e, id) =>
  mutate((db) => {
    const f = db.files.find((x) => x.id === id);
    if (f) removeStored(f.storedName);
    db.files = db.files.filter((x) => x.id !== id);
  })
);

ipcMain.handle('file:favorite', (e, id) =>
  mutate((db) => {
    const f = db.files.find((x) => x.id === id);
    if (f) f.favorite = !f.favorite;
  })
);

ipcMain.handle('file:update', (e, id, patch) =>
  mutate((db) => {
    const f = db.files.find((x) => x.id === id);
    if (!f || !patch) return;
    if (TYPES.includes(patch.type)) f.type = patch.type;
    if (f.type === 'Question') {
      f.exam = str(patch.exam, 30);
      f.year = str(patch.year, 4);
    } else {
      f.exam = '';
      f.year = '';
    }
  })
);

ipcMain.handle('file:data', (e, id) => {
  const f = loadDB().files.find((x) => x.id === id);
  if (!f) return null;
  try {
    return fs.readFileSync(storedPath(f));
  } catch {
    return null;
  }
});

ipcMain.handle('file:url', (e, id) => {
  const f = loadDB().files.find((x) => x.id === id);
  if (!f || !fs.existsSync(storedPath(f))) return null;
  return pathToFileURL(storedPath(f)).href;
});

ipcMain.handle('file:text', (e, id) => {
  const f = loadDB().files.find((x) => x.id === id);
  if (!f) return null;
  try {
    const p = storedPath(f);
    if (fs.statSync(p).size > 2 * 1024 * 1024) return 'This file is too large to preview (over 2 MB). Use "↗ Open Externally".';
    return fs.readFileSync(p, 'utf-8');
  } catch {
    return null;
  }
});

ipcMain.handle('file:saveAs', async (e, id) => {
  const f = loadDB().files.find((x) => x.id === id);
  if (!f) return false;
  const win = BrowserWindow.fromWebContents(e.sender);
  const r = await dialog.showSaveDialog(win, { title: 'Save file', defaultPath: f.name });
  if (r.canceled || !r.filePath) return false;
  try {
    fs.copyFileSync(storedPath(f), r.filePath);
    return true;
  } catch {
    return false;
  }
});

ipcMain.handle('file:touch', (e, kind, id) => {
  const db = loadDB();
  const item = (kind === 'note' ? db.notes : db.files).find((x) => x.id === id);
  if (item) {
    item.lastOpenedAt = Date.now();
    saveDB(db);
  }
});

ipcMain.handle('tags:set', (e, kind, id, tags) =>
  mutate((db) => {
    const item = (kind === 'note' ? db.notes : db.files).find((x) => x.id === id);
    if (item) item.tags = cleanTags(tags);
  })
);

// ---------- লেখা নোট ----------
ipcMain.handle('note:add', (e, courseId) =>
  mutate((db) => {
    if (!db.courses.some((c) => c.id === courseId)) return;
    const now = Date.now();
    db.notes.push({
      id: newId(),
      courseId,
      title: 'New Note',
      content: '',
      tags: [],
      createdAt: now,
      updatedAt: now
    });
  })
);

ipcMain.handle('note:update', (e, id, title, content) =>
  mutate((db) => {
    const n = db.notes.find((x) => x.id === id);
    if (!n) return;
    n.title = str(title, 200) || 'Untitled Note';
    n.content = String(content == null ? '' : content);
    n.updatedAt = Date.now();
  })
);

ipcMain.handle('note:delete', (e, id) =>
  mutate((db) => {
    db.notes = db.notes.filter((x) => x.id !== id);
  })
);

// ---------- পরীক্ষা / রুটিন / চ্যাপ্টার ----------
ipcMain.handle('list:add', (e, list, courseId, fields) =>
  mutate((db) => {
    if (!LISTS.includes(list) || !db.courses.some((c) => c.id === courseId)) return;
    fields = fields || {};
    const item = { id: newId(), courseId };

    if (list === 'exams') {
      item.title = str(fields.title, 100);
      item.date = str(fields.date, 10);
      item.time = str(fields.time, 5);
      item.room = str(fields.room, 50);
      if (!item.title || !item.date) return;
    } else if (list === 'routine') {
      item.day = Number(fields.day);
      item.start = str(fields.start, 5);
      item.end = str(fields.end, 5);
      item.room = str(fields.room, 50);
      if (!(item.day >= 0 && item.day <= 6) || !item.start) return;
    } else {
      item.title = str(fields.title, 150);
      item.done = false;
      if (!item.title) return;
    }
    db[list].push(item);
  })
);

ipcMain.handle('list:update', (e, list, id, patch) =>
  mutate((db) => {
    if (!LISTS.includes(list) || !patch) return;
    const item = db[list].find((x) => x.id === id);
    if (item && list === 'chapters' && 'done' in patch) item.done = !!patch.done;
  })
);

ipcMain.handle('list:delete', (e, list, id) =>
  mutate((db) => {
    if (LISTS.includes(list)) db[list] = db[list].filter((x) => x.id !== id);
  })
);

// ---------- ইমেইল ----------
ipcMain.handle('mail:open', async (e, email) => {
  email = str(email, 120);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return false;
  await shell.openExternal('mailto:' + email);
  return true;
});

// ---------- PDF মার্জ (pdf-lib লাগবে) ----------
ipcMain.handle('pdf:merge', async (e, courseId, ids, name) => {
  const db = loadDB();
  try {
    const { PDFDocument } = require('pdf-lib');
    const out = await PDFDocument.create();
    let used = 0;

    for (const id of Array.isArray(ids) ? ids : []) {
      const f = db.files.find((x) => x.id === id && x.courseId === courseId);
      if (!f || path.extname(f.name).toLowerCase() !== '.pdf') continue;
      const src = await PDFDocument.load(fs.readFileSync(storedPath(f)), { ignoreEncryption: true });
      const pages = await out.copyPages(src, src.getPageIndices());
      pages.forEach((p) => out.addPage(p));
      used++;
    }
    if (used < 2) return { db, error: 'Select at least 2 PDFs' };

    const base = str(name, 80).replace(/[\\/:*?"<>|]/g, '').replace(/\.pdf$/i, '') || 'Merged';
    const storedName = newId() + '.pdf';
    fs.writeFileSync(path.join(filesDir, storedName), await out.save());

    db.files.push({
      id: newId(),
      courseId,
      type: 'PDF',
      exam: '',
      year: '',
      name: base + '.pdf',
      storedName,
      addedAt: Date.now(),
      favorite: false,
      tags: []
    });
    saveDB(db);
    return { db };
  } catch (err) {
    const missing = err && err.code === 'MODULE_NOT_FOUND';
    return { db, error: missing ? 'Run in the terminal first: npm install pdf-lib' : 'Merge failed: ' + err.message };
  }
});

// ---------- ব্যাকআপ / রিস্টোর (adm-zip লাগবে) ----------
ipcMain.handle('backup:export', async (e) => {
  try {
    const AdmZip = require('adm-zip');
    const win = BrowserWindow.fromWebContents(e.sender);
    const date = new Date().toISOString().slice(0, 10);
    const r = await dialog.showSaveDialog(win, {
      title: 'Save backup',
      defaultPath: 'CampusNotes-backup-' + date + '.zip',
      filters: [{ name: 'Zip', extensions: ['zip'] }]
    });
    if (r.canceled || !r.filePath) return { ok: false };

    const zip = new AdmZip();
    zip.addFile('data.json', Buffer.from(JSON.stringify(loadDB(), null, 2), 'utf-8'));
    zip.addLocalFolder(filesDir, 'files');
    zip.writeZip(r.filePath);
    return { ok: true };
  } catch (err) {
    const missing = err && err.code === 'MODULE_NOT_FOUND';
    return { ok: false, error: missing ? 'Run in the terminal first: npm install adm-zip' : err.message };
  }
});

ipcMain.handle('backup:import', async (e) => {
  try {
    const AdmZip = require('adm-zip');
    const win = BrowserWindow.fromWebContents(e.sender);
    const r = await dialog.showOpenDialog(win, {
      title: 'Choose backup zip',
      properties: ['openFile'],
      filters: [{ name: 'Zip', extensions: ['zip'] }]
    });
    if (r.canceled || !r.filePaths.length) return { ok: false };

    const zip = new AdmZip(r.filePaths[0]);
    const entry = zip.getEntry('data.json');
    if (!entry) return { ok: false, error: 'This is not a CampusNotes backup file' };

    const incoming = JSON.parse(entry.getData().toString('utf-8'));
    let added = 0;

    const db = mutate((cur) => {
      for (const key of Object.keys(emptyDB())) {
        const have = new Set(cur[key].map((x) => x.id));
        for (const item of Array.isArray(incoming[key]) ? incoming[key] : []) {
          if (!item || typeof item.id !== 'string' || have.has(item.id)) continue;

          if (key === 'files') {
            const name = path.basename(String(item.storedName || ''));
            const fe = name && zip.getEntry('files/' + name);
            if (!fe) continue;
            fs.writeFileSync(path.join(filesDir, name), fe.getData());
            item.storedName = name;
          }
          cur[key].push(item);
          added++;
        }
      }
    });
    return { ok: true, db, added };
  } catch (err) {
    const missing = err && err.code === 'MODULE_NOT_FOUND';
    return { ok: false, error: missing ? 'Run in the terminal first: npm install adm-zip' : err.message };
  }
});

// ---------- উইন্ডো ----------
function createWindow() {
  const win = new BrowserWindow({
    width: 1200,
    height: 760,
    minWidth: 900,
    minHeight: 560,
    title: 'CampusNotes',
    backgroundColor: '#0f172a',
    icon: path.join(__dirname, 'assets', process.platform === 'win32' ? 'icon.ico' : 'logo.png'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  win.loadFile('index.html');
}

// টাস্কবারে Electron-এর বদলে CampusNotes-এর নিজের আইকন দেখানোর জন্য (Windows)
app.setAppUserModelId('com.campusnotes.app');

app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
