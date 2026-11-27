// ---------- Constants ----------
const TERMS = [
  'Level 1 Term I', 'Level 1 Term II',
  'Level 2 Term I', 'Level 2 Term II',
  'Level 3 Term I', 'Level 3 Term II',
  'Level 4 Term I', 'Level 4 Term II'
];
const TYPES = ['Note', 'PDF', 'Question', 'Lab Report', 'Other'];
const EXAM_KINDS = ['Mid', 'Final', 'Class Test', 'Quiz', 'Assignment', 'Other'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const DAY_ORDER = [6, 0, 1, 2, 3, 4, 5]; // week starts on Saturday
const TAB_LABELS = { all: 'All', written: 'Written Notes', qbank: 'Question Bank', progress: 'Progress', info: 'Course Info' };

const ICONS = {
  '.pdf': '📕', '.doc': '📘', '.docx': '📘',
  '.ppt': '📙', '.pptx': '📙', '.xls': '📗', '.xlsx': '📗',
  '.png': '🖼️', '.jpg': '🖼️', '.jpeg': '🖼️',
  '.txt': '📝', '.md': '📝', '.zip': '🗜️'
};
const IMAGE_EXTS = ['.png', '.jpg', '.jpeg', '.gif', '.webp'];
const TEXT_EXTS = ['.txt', '.md', '.csv', '.json', '.js', '.py', '.c', '.cpp', '.java', '.html', '.css', '.log'];

// ---------- State ----------
let db = { courses: [], files: [], notes: [], exams: [], routine: [], chapters: [] };
let page = 'home'; // 'home' | 'course' | 'planner'
let selectedCourseId = null;
let tab = 'all';
let viewing = null; // { kind: 'file' | 'note', id }
let fabActions = [];
let addPrefs = { type: 'Note', exam: 'Mid', year: String(new Date().getFullYear()) };
let collapsed = {};
try { collapsed = JSON.parse(localStorage.getItem('collapsed') || '{}'); } catch { collapsed = {}; }

// ---------- Helpers ----------
const $ = (id) => document.getElementById(id);

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function btn(label, onClick, cls = '') {
  const b = el('button', cls, label);
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
}

function field(type, placeholder, value = '') {
  const i = el('input');
  i.type = type;
  i.placeholder = placeholder;
  i.value = value;
  return i;
}

function extOf(name) {
  const i = name.lastIndexOf('.');
  return i >= 0 ? name.slice(i).toLowerCase() : '';
}

function iconFor(name) {
  return ICONS[extOf(name)] || '📄';
}

function courseOf(id) {
  return db.courses.find((c) => c.id === id);
}

function daysLeft(dateStr) {
  const d = new Date(dateStr + 'T00:00:00');
  const t = new Date();
  t.setHours(0, 0, 0, 0);
  return Math.round((d - t) / 86400000);
}

function leftLabel(n) {
  if (n < 0) return 'Finished';
  if (n === 0) return 'Today!';
  if (n === 1) return 'Tomorrow';
  return n + ' days left';
}

function fmtDate(dateStr) {
  return new Date(dateStr + 'T00:00:00').toLocaleDateString('en-GB');
}

function showMessage(text) {
  const t = $('toast');
  t.textContent = text;
  t.classList.add('show');
  clearTimeout(showMessage.timer);
  showMessage.timer = setTimeout(() => t.classList.remove('show'), 2500);
}

// ---------- Note auto-save ----------
let saveTimer = null;
let pendingSave = null;

async function flushSave() {
  clearTimeout(saveTimer);
  if (pendingSave) {
    const fn = pendingSave;
    pendingSave = null;
    await fn();
  }
}

// ---------- Navigation ----------
async function navigate(p, courseId = null, newTab = 'all') {
  await flushSave();
  page = p;
  selectedCourseId = courseId;
  tab = newTab;
  viewing = null;
  $('globalSearch').value = '';
  $('search').value = '';
  render();
}

async function closeViewer() {
  await flushSave();
  viewing = null;
  render();
}

function openInApp(kind, item) {
  page = 'course';
  selectedCourseId = item.courseId;
  if (tab === 'progress' || tab === 'info') tab = 'all';
  viewing = { kind, id: item.id };
  $('globalSearch').value = '';
  item.lastOpenedAt = Date.now();
  window.api.touch(kind, item.id);
  render();
}

async function openExternal(id) {
  const error = await window.api.openFile(id);
  if (error) showMessage('Could not open file: ' + error);
}

// Delete buttons: first click asks "Confirm?", a second click within 3 seconds deletes
function confirmClick(button, action, armedLabel = 'Confirm?') {
  let armed = false;
  const original = button.textContent;
  button.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!armed) {
      armed = true;
      button.textContent = armedLabel;
      button.classList.add('armed');
      setTimeout(() => {
        armed = false;
        button.textContent = original;
        button.classList.remove('armed');
      }, 3000);
    } else {
      action();
    }
  });
}

// ---------- Pop-up form (modal) ----------
function closeFabMenu() {
  $('fabMenu').classList.add('hidden');
}

function closeModal() {
  $('modal').classList.add('hidden');
  $('modalCard').replaceChildren();
}

function openModal(title, build) {
  closeFabMenu();
  const card = $('modalCard');
  card.replaceChildren(el('h3', 'modal-title', title));
  build(card);
  $('modal').classList.remove('hidden');
}

function formRow(labelText, input) {
  const r = el('label', 'form-row');
  r.append(el('span', 'form-label', labelText), input);
  return r;
}

function modalActions(submitLabel) {
  const wrap = el('div', 'modal-actions');
  const cancel = el('button', '', 'Cancel');
  cancel.type = 'button';
  cancel.addEventListener('click', closeModal);
  const ok = el('button', 'primary', submitLabel);
  ok.type = 'submit';
  wrap.append(cancel, ok);
  return wrap;
}

// ---------- Markdown (rendered safely) ----------
function renderMarkdownInto(target, md) {
  if (!window.marked) {
    target.textContent = md;
    return;
  }
  const html = window.marked.parse(md || '', { breaks: true, gfm: true });
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('script,iframe,object,embed,style,link,meta,form').forEach((n) => n.remove());
  doc.querySelectorAll('*').forEach((n) => {
    [...n.attributes].forEach((a) => {
      if (/^on/i.test(a.name) || /^\s*javascript:/i.test(a.value)) n.removeAttribute(a.name);
    });
  });
  target.replaceChildren(...doc.body.childNodes);
}

// ---------- Search ----------
function matches(kind, data, q, includeCourse) {
  const parts = kind === 'note'
    ? [data.title, data.content]
    : [data.name, data.type, data.exam || '', data.year || ''];
  if (includeCourse) {
    const c = courseOf(data.courseId);
    if (c) parts.push(c.name);
  }
  parts.push(...(data.tags || []));
  return parts.join(' ').toLowerCase().includes(q);
}

function courseItems(courseId) {
  return [
    ...db.files
      .filter((f) => f.courseId === courseId)
      .map((f) => ({ kind: 'file', data: f, time: f.addedAt, fav: f.favorite ? 1 : 0 })),
    ...db.notes
      .filter((n) => n.courseId === courseId)
      .map((n) => ({ kind: 'note', data: n, time: n.updatedAt, fav: 0 }))
  ];
}

// ---------- Sidebar ----------
function renderSidebar() {
  const gq = $('globalSearch').value.trim();
  $('homeBtn').classList.toggle('active', page === 'home' && !gq);
  $('plannerBtn').classList.toggle('active', page === 'planner' && !gq);

  const list = $('courseList');
  list.replaceChildren();

  if (db.courses.length === 0) {
    list.append(el('p', 'hint', 'No courses yet. Add one below.'));
    return;
  }

  // standard terms first, then any unknown old values so nothing disappears
  const extra = [...new Set(db.courses.map((c) => c.semester).filter((s) => !TERMS.includes(s)))];

  [...TERMS, ...extra].forEach((term) => {
    const courses = db.courses.filter((c) => c.semester === term);
    if (!courses.length) return;

    const isCollapsed = !!collapsed[term];
    const head = el('div', 'sem-title toggle', (isCollapsed ? '▸ ' : '▾ ') + term + ' (' + courses.length + ')');
    head.addEventListener('click', () => {
      collapsed[term] = !collapsed[term];
      localStorage.setItem('collapsed', JSON.stringify(collapsed));
      renderSidebar();
    });
    list.append(head);
    if (isCollapsed) return;

    courses.forEach((c) => {
      const active = page === 'course' && c.id === selectedCourseId && !gq;
      const row = el('div', 'course' + (active ? ' active' : ''));
      const count = courseItems(c.id).length;
      row.append(el('span', 'course-name', c.name), el('span', 'count', String(count)));
      row.addEventListener('click', () => navigate('course', c.id));
      list.append(row);
    });
  });
}

// ---------- Home screen ----------
function miniRow(kind, data) {
  const course = courseOf(data.courseId);
  const isNote = kind === 'note';
  const row = el('div', 'mini');
  const info = el('div', 'file-info');
  info.append(el('div', 'file-name', isNote ? data.title : data.name));
  info.append(el('div', 'file-meta', (course ? course.name : '') + ' · ' + (isNote ? 'Written Note' : data.type)));
  row.append(el('div', 'file-icon', isNote ? '📝' : iconFor(data.name)), info);
  row.title = 'Click to open inside the app';
  row.addEventListener('click', () => openInApp(kind, data));
  return row;
}

function examRow(ex, withDelete) {
  const n = daysLeft(ex.date);
  const c = courseOf(ex.courseId);
  const row = el('div', 'mini exam' + (n >= 0 && n <= 3 ? ' soon' : ''));
  const info = el('div', 'file-info');
  info.append(
    el('div', 'file-name', ex.title),
    el('div', 'file-meta', [c ? c.name : '', fmtDate(ex.date), ex.time, ex.room].filter(Boolean).join(' · '))
  );
  row.append(el('div', 'countdown' + (n < 0 ? ' past' : ''), leftLabel(n)), info);

  if (withDelete) {
    const del = el('button', 'icon-btn', '🗑️');
    del.title = 'Delete';
    confirmClick(del, async () => {
      db = await window.api.listDelete('exams', ex.id);
      render();
    });
    row.append(del);
  } else {
    row.addEventListener('click', () => navigate('planner'));
  }
  return row;
}

function sortedExams() {
  return [...db.exams]
    .filter((x) => x.date)
    .sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')));
}

function heroLogo() {
  const img = el('img', 'hero-logo');
  img.src = 'assets/logo.png';
  img.alt = 'CampusNotes';
  return img;
}

function renderHome(list) {
  const home = el('div', 'home');

  const hero = el('div', 'hero');
  hero.append(
    heroLogo(),
    el('h1', '', 'CampusNotes'),
    el('p', '', 'All my department notes in one place')
  );
  home.append(hero);

  const stats = el('div', 'stats');
  [
    [db.courses.length, 'Courses'],
    [db.files.length, 'Total Files'],
    [db.notes.length, 'Written Notes'],
    [db.files.filter((f) => f.favorite).length, 'Favorites']
  ].forEach(([num, label]) => {
    const card = el('div', 'stat');
    card.append(el('div', 'num', String(num)), el('div', 'label', label));
    stats.append(card);
  });
  home.append(stats);

  if (db.courses.length === 0) {
    const box = el('div', 'box');
    box.append(el('h3', '', '🚀 Getting started'));
    const ol = el('ol', 'steps');
    [
      'In the sidebar, pick a Level/Term, type a course name and press "+ Add Course"',
      'Open a course, then use the buttons there to add files or write a note',
      'You can also drag & drop PDF, DOCX or PPT files into the course',
      'Use "Routine & Exams" to add your class routine and exam dates'
    ].forEach((t) => ol.append(el('li', '', t)));
    box.append(ol);
    home.append(box);
    list.append(home);
    return;
  }

  const cols = el('div', 'home-cols');

  // Exam countdown
  const exBox = el('div', 'box');
  exBox.append(el('h3', '', '⏳ Exam Countdown'));
  const upcoming = sortedExams().filter((x) => daysLeft(x.date) >= 0).slice(0, 4);
  if (upcoming.length) upcoming.forEach((x) => exBox.append(examRow(x, false)));
  else exBox.append(el('p', 'hint', 'No upcoming exams. Add one from "Routine & Exams"'));

  // Today's classes
  const today = new Date().getDay();
  const classBox = el('div', 'box');
  classBox.append(el('h3', '', "🗓️ Today's Classes (" + DAYS[today] + ')'));
  const todays = db.routine.filter((r) => r.day === today).sort((a, b) => a.start.localeCompare(b.start));
  if (todays.length) todays.forEach((r) => classBox.append(routineRow(r, false)));
  else classBox.append(el('p', 'hint', 'No classes today 🎉'));

  // Recently opened
  const recent = el('div', 'box');
  recent.append(el('h3', '', '🕒 Recently Opened'));
  const opened = [
    ...db.files.map((d) => ({ kind: 'file', d })),
    ...db.notes.map((d) => ({ kind: 'note', d }))
  ]
    .filter((x) => x.d.lastOpenedAt)
    .sort((a, b) => b.d.lastOpenedAt - a.d.lastOpenedAt)
    .slice(0, 6);
  if (opened.length) opened.forEach((x) => recent.append(miniRow(x.kind, x.d)));
  else recent.append(el('p', 'hint', 'Files and notes you open will show up here'));

  // Favorites
  const favs = el('div', 'box');
  favs.append(el('h3', '', '⭐ Favorite Files'));
  const favFiles = db.files.filter((f) => f.favorite).slice(0, 6);
  if (favFiles.length) favFiles.forEach((f) => favs.append(miniRow('file', f)));
  else favs.append(el('p', 'hint', 'Press ☆ next to a file to add it here'));

  cols.append(exBox, classBox, recent, favs);
  home.append(cols);
  list.append(home);
}

// ---------- Routine & Exams page ----------
function routineRow(r, withDelete) {
  const c = courseOf(r.courseId);
  const row = el('div', 'mini');
  const info = el('div', 'file-info');
  info.append(
    el('div', 'file-name', c ? c.name : '—'),
    el('div', 'file-meta', r.room ? 'Room: ' + r.room : '')
  );
  row.append(el('div', 'time-chip', r.start + (r.end ? ' – ' + r.end : '')), info);
  if (withDelete) {
    const del = el('button', 'icon-btn', '🗑️');
    del.title = 'Delete';
    confirmClick(del, async () => {
      db = await window.api.listDelete('routine', r.id);
      render();
    });
    row.append(del);
  }
  return row;
}

function courseSelect() {
  const s = el('select');
  db.courses.forEach((c) => s.append(new Option(c.name + ' (' + c.semester + ')', c.id)));
  return s;
}

function openAddExam() {
  openModal('Add Exam', (card) => {
    const course = courseSelect();
    const title = field('text', 'e.g. Mid Term');
    const date = field('date', '');
    const time = field('time', '');
    const room = field('text', 'Optional');
    title.required = true;
    date.required = true;

    const form = el('form', 'modal-form');
    form.append(
      formRow('Course', course),
      formRow('Exam name', title),
      formRow('Date', date),
      formRow('Time', time),
      formRow('Room', room),
      modalActions('Add Exam')
    );
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      db = await window.api.listAdd('exams', course.value, {
        title: title.value, date: date.value, time: time.value, room: room.value
      });
      closeModal();
      render();
    });
    card.append(form);
    setTimeout(() => title.focus(), 0);
  });
}

function openAddClass() {
  openModal('Add Class', (card) => {
    const course = courseSelect();
    const day = el('select');
    DAY_ORDER.forEach((d) => day.append(new Option(DAYS[d], String(d))));
    const start = field('time', '');
    const end = field('time', '');
    const room = field('text', 'Optional');
    start.required = true;

    const form = el('form', 'modal-form');
    form.append(
      formRow('Course', course),
      formRow('Day', day),
      formRow('Start time', start),
      formRow('End time', end),
      formRow('Room', room),
      modalActions('Add Class')
    );
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      db = await window.api.listAdd('routine', course.value, {
        day: day.value, start: start.value, end: end.value, room: room.value
      });
      closeModal();
      render();
    });
    card.append(form);
  });
}

function renderPlanner(list) {
  const wrap = el('div', 'home planner');
  wrap.append(el('h2', 'page-title', '📅 Routine & Exams'));

  if (!db.courses.length) {
    const box = el('div', 'box');
    box.append(el('p', 'hint', 'Add at least one course from the sidebar first.'));
    wrap.append(box);
    list.append(wrap);
    return;
  }

  const cols = el('div', 'home-cols');

  // Exams
  const exBox = el('div', 'box');
  exBox.append(el('h3', '', '⏳ Exams & Countdown'));
  const exams = sortedExams();
  if (exams.length) exams.forEach((x) => exBox.append(examRow(x, true)));
  else exBox.append(el('p', 'hint', 'No exams yet.'), boxAddButton(ACTIONS.exam));

  // Class routine
  const rBox = el('div', 'box');
  rBox.append(el('h3', '', '🗓️ Weekly Class Routine'));
  const today = new Date().getDay();
  let any = false;
  DAY_ORDER.forEach((d) => {
    const items = db.routine.filter((r) => r.day === d).sort((a, b) => a.start.localeCompare(b.start));
    if (!items.length) return;
    any = true;
    rBox.append(el('div', 'day-title', DAYS[d] + (d === today ? ' (Today)' : '')));
    items.forEach((r) => rBox.append(routineRow(r, true)));
  });
  if (!any) rBox.append(el('p', 'hint', 'No classes yet.'), boxAddButton(ACTIONS.klass));

  cols.append(exBox, rBox);
  wrap.append(cols);
  list.append(wrap);
}

// ---------- Search across all courses ----------
function renderSearch(list, raw) {
  const q = raw.toLowerCase();
  const courses = db.courses.filter((c) => c.name.toLowerCase().includes(q));
  const items = [
    ...db.files.map((d) => ({ kind: 'file', data: d })),
    ...db.notes.map((d) => ({ kind: 'note', data: d }))
  ].filter(({ kind, data }) => matches(kind, data, q, true));

  const total = courses.length + items.length;
  list.append(el('h3', 'page-title', '🔍 "' + raw + '" — ' + total + (total === 1 ? ' result' : ' results')));

  if (!courses.length && !items.length) {
    list.append(el('div', 'empty', 'Nothing found.'));
    return;
  }

  courses.forEach((c) => {
    const row = el('div', 'file');
    const info = el('div', 'file-info clickable');
    info.append(el('div', 'file-name', c.name), el('div', 'file-meta', 'Course · ' + c.semester));
    info.addEventListener('click', () => navigate('course', c.id));
    row.append(el('div', 'file-icon', '📁'), info, btn('Open', () => navigate('course', c.id)));
    list.append(row);
  });

  items.forEach(({ kind, data }) => list.append(itemRow(kind, data, { showCourse: true })));
}

// ---------- File / note row ----------
function itemRow(kind, data, opts = {}) {
  const isNote = kind === 'note';
  const row = el('div', 'file');

  const info = el('div', 'file-info clickable');
  info.append(el('div', 'file-name', isNote ? data.title : data.name));

  const meta = el('div', 'file-meta');
  meta.append(el('span', 'badge', isNote ? 'Written Note' : data.type));
  if (opts.showCourse) {
    const c = courseOf(data.courseId);
    if (c) meta.append(el('span', 'badge course-badge', c.name));
  }
  if (!isNote && data.type === 'Question' && (data.exam || data.year)) {
    meta.append(el('span', 'badge', [data.exam, data.year].filter(Boolean).join(' ')));
  }
  (data.tags || []).forEach((t) => {
    const tg = el('span', 'tag', '#' + t);
    tg.title = 'Show everything with this tag';
    tg.addEventListener('click', (e) => {
      e.stopPropagation();
      const target = opts.showCourse ? $('globalSearch') : $('search');
      target.value = t;
      render();
    });
    meta.append(tg);
  });
  meta.append(document.createTextNode(new Date(isNote ? data.updatedAt : data.addedAt).toLocaleDateString('en-GB')));
  info.append(meta);
  info.addEventListener('click', () => openInApp(kind, data));
  row.append(el('div', 'file-icon', isNote ? '📝' : iconFor(data.name)), info);

  if (!isNote) {
    const star = el('button', 'icon-btn star', data.favorite ? '⭐' : '☆');
    star.title = 'Favorite';
    star.addEventListener('click', async () => {
      db = await window.api.toggleFavorite(data.id);
      render();
    });
    row.append(star);
  }
  row.append(btn(isNote ? 'Open' : 'View', () => openInApp(kind, data)));

  const del = el('button', 'icon-btn', '🗑️');
  del.title = isNote ? 'Delete note' : 'Delete file';
  confirmClick(del, async () => {
    db = isNote ? await window.api.deleteNote(data.id) : await window.api.deleteFile(data.id);
    render();
  });
  row.append(del);
  return row;
}

// ---------- Course page ----------
function renderTabs(course) {
  const nav = $('tabs');
  nav.replaceChildren();

  const files = db.files.filter((f) => f.courseId === course.id);
  const notes = db.notes.filter((n) => n.courseId === course.id);
  const chs = db.chapters.filter((c) => c.courseId === course.id);
  const pct = chs.length ? Math.round((chs.filter((c) => c.done).length * 100) / chs.length) + '%' : '';

  const defs = [
    ['all', '📁 All', files.length + notes.length],
    ...TYPES.map((t) => [t, t, files.filter((f) => f.type === t).length]),
    ['written', '✍️ Written Notes', notes.length],
    ['qbank', '🗂️ Question Bank', files.filter((f) => f.type === 'Question').length],
    ['progress', '📈 Progress', pct],
    ['info', 'ℹ️ Course Info', '']
  ];

  defs.forEach(([key, label, count]) => {
    const b = el('button', 'tab' + (tab === key ? ' active' : ''), label + (count !== '' ? ' ' + count : ''));
    b.addEventListener('click', () => {
      tab = key;
      if (TYPES.includes(key)) addPrefs.type = key;
      if (key === 'qbank') addPrefs.type = 'Question';
      render();
    });
    nav.append(b);
  });
}

// Does this item belong to the currently selected tab?
function inTab(kind, data) {
  if (tab === 'written') return kind === 'note';
  if (tab === 'qbank') return kind === 'file' && data.type === 'Question';
  if (TYPES.includes(tab)) return kind === 'file' && data.type === tab;
  return true;
}

function tabItemCount(course) {
  return courseItems(course.id).filter(({ kind, data }) => inTab(kind, data)).length;
}

// Which "add" actions make sense on the current tab
function tabActions() {
  if (tab === 'written') return [ACTIONS.note];
  if (tab === 'qbank') return [ACTIONS.question];
  if (TYPES.includes(tab)) return [ACTIONS.file];
  return [ACTIONS.file, ACTIONS.note];
}

// Shown when a list is empty: the message plus the buttons to add the first item
function emptyState(message, actions) {
  const box = el('div', 'empty');
  const inner = el('div', 'empty-inner');
  inner.append(el('p', '', message));
  if (actions.length) {
    const row = el('div', 'empty-btns');
    actions.forEach((a, i) => row.append(btn(a.icon + '  ' + a.label, a.run, i === 0 ? 'primary' : '')));
    inner.append(row);
  }
  box.append(inner);
  return box;
}

function boxAddButton(action) {
  const wrap = el('div', 'box-add');
  wrap.append(btn(action.icon + '  ' + action.label, action.run, 'primary'));
  return wrap;
}

function renderItems(list, course) {
  const q = $('search').value.trim().toLowerCase();

  let items = courseItems(course.id).filter(({ kind, data }) => inTab(kind, data));

  if (items.length === 0) {
    const msg = tab === 'written'
      ? 'No written notes yet.\nWrite your first note to get started.'
      : 'Nothing here yet.\nAdd your first file or note to get started.\nYou can also drag & drop files here.';
    list.append(emptyState(msg, tabActions()));
    return;
  }

  if (q) items = items.filter(({ kind, data }) => matches(kind, data, q, false));
  items.sort((a, b) => b.fav - a.fav || b.time - a.time);

  if (items.length === 0) {
    list.append(el('div', 'empty', 'Nothing found.'));
    return;
  }

  items.forEach(({ kind, data }) => list.append(itemRow(kind, data)));
}

function renderQBank(list, course) {
  const files = db.files.filter((f) => f.courseId === course.id && f.type === 'Question');
  if (!files.length) {
    list.append(emptyState(
      'No questions yet.\nAdd a question paper, then pick the exam type (Mid/Final) and the year.',
      [ACTIONS.question]
    ));
    return;
  }

  const years = [...new Set(files.map((f) => f.year || ''))].sort((a, b) => (b || '0').localeCompare(a || '0'));
  years.forEach((y) => {
    list.append(el('div', 'year-title', '📅 ' + (y || 'Unknown year')));
    files
      .filter((f) => (f.year || '') === y)
      .sort((a, b) => EXAM_KINDS.indexOf(a.exam || 'Other') - EXAM_KINDS.indexOf(b.exam || 'Other'))
      .forEach((f) => list.append(itemRow('file', f)));
  });
}

function openAddChapter() {
  const course = courseOf(selectedCourseId);
  if (!course) return;
  openModal('Add Chapter', (card) => {
    const title = field('text', 'e.g. Chapter 3: Stack');
    title.required = true;
    const form = el('form', 'modal-form');
    form.append(formRow('Chapter name', title), modalActions('Add Chapter'));
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      db = await window.api.listAdd('chapters', course.id, { title: title.value });
      closeModal();
      render();
    });
    card.append(form);
    setTimeout(() => title.focus(), 0);
  });
}

function renderProgress(list, course) {
  const chapters = db.chapters.filter((c) => c.courseId === course.id);
  if (!chapters.length) {
    list.append(emptyState(
      'No chapters yet.\nAdd the chapters of this course to track your study progress.',
      [ACTIONS.chapter]
    ));
    return;
  }
  const done = chapters.filter((c) => c.done).length;
  const pct = chapters.length ? Math.round((done * 100) / chapters.length) : 0;

  const box = el('div', 'box');
  box.append(el('h3', '', '📈 Study Progress'));

  const bar = el('div', 'bar');
  const fill = el('div', 'bar-fill');
  fill.style.width = pct + '%';
  bar.append(fill);
  box.append(bar, el('div', 'muted', done + '/' + chapters.length + ' chapters done (' + pct + '%)'));

  chapters.forEach((ch) => {
    const row = el('div', 'chapter' + (ch.done ? ' done' : ''));
    const cb = el('input');
    cb.type = 'checkbox';
    cb.checked = !!ch.done;
    cb.addEventListener('change', async () => {
      db = await window.api.listUpdate('chapters', ch.id, { done: cb.checked });
      render();
    });
    const del = el('button', 'icon-btn', '🗑️');
    del.title = 'Delete chapter';
    confirmClick(del, async () => {
      db = await window.api.listDelete('chapters', ch.id);
      render();
    });
    row.append(cb, el('span', 'chapter-title', ch.title), del);
    box.append(row);
  });

  list.append(box);
}

function renderInfo(list, course) {
  const box = el('div', 'box info-card');
  box.append(el('h3', '', 'ℹ️ Course Info'));

  const grid = el('div', 'info-grid');
  const inputs = {};

  const nameIn = field('text', 'Course name', course.name);
  const semIn = el('select');
  if (!TERMS.includes(course.semester)) semIn.append(new Option(course.semester, course.semester));
  TERMS.forEach((s) => semIn.append(new Option(s, s)));
  semIn.value = course.semester;
  inputs.name = nameIn;
  inputs.semester = semIn;

  grid.append(el('label', '', 'Course name'), nameIn, el('label', '', 'Level / Term'), semIn);

  [
    ['teacher', '👨‍🏫 Teacher', 'text'],
    ['email', '✉️ Email', 'email'],
    ['credit', '🎓 Credit', 'text'],
    ['room', '🏫 Room / Building', 'text']
  ].forEach(([key, label, type]) => {
    inputs[key] = field(type, label, course[key] || '');
    grid.append(el('label', '', label), inputs[key]);
  });
  box.append(grid);

  const actions = el('div', 'list-tools');
  actions.append(btn('💾 Save', async () => {
    const patch = {};
    Object.entries(inputs).forEach(([k, i]) => (patch[k] = i.value));
    db = await window.api.updateCourse(course.id, patch);
    showMessage('Course info saved ✓');
    render();
  }, 'primary'));

  if (course.email) {
    actions.append(btn('✉️ Send Email', async () => {
      const ok = await window.api.openMail(course.email);
      if (!ok) showMessage('That email address does not look valid');
    }));
  }
  box.append(actions);

  // Danger zone: delete this course
  const danger = el('div', 'danger-zone');
  danger.append(
    el('h4', '', 'Danger Zone'),
    el('p', 'muted', 'Deleting this course also deletes all its files, notes, chapters, exams and routine entries. This cannot be undone.')
  );
  const delBtn = el('button', 'danger', '🗑️ Delete This Course');
  delBtn.type = 'button';
  confirmClick(delBtn, async () => {
    db = await window.api.deleteCourse(course.id);
    page = 'home';
    selectedCourseId = null;
    viewing = null;
    tab = 'all';
    showMessage('Course deleted');
    render();
  }, 'Click again to confirm');
  danger.append(delBtn);
  box.append(danger);

  list.append(box);
}

function renderCourse(list, course) {
  $('title').textContent = course.name;
  $('subtitle').textContent = [
    course.semester + ' › ' + (TAB_LABELS[tab] || tab),
    course.teacher && '👨‍🏫 ' + course.teacher,
    course.credit && 'Credit ' + course.credit
  ].filter(Boolean).join(' · ');

  renderTabs(course);
  $('controls').classList.toggle('hidden', tab === 'progress' || tab === 'info');

  if (tab === 'progress') renderProgress(list, course);
  else if (tab === 'info') renderInfo(list, course);
  else if (tab === 'qbank') renderQBank(list, course);
  else renderItems(list, course);
}

// ---------- Tag editor ----------
function tagEditor(kind, startItem) {
  let item = startItem;
  const wrap = el('div', 'tag-editor');
  const chips = el('span', 'chips');
  const input = el('input');
  input.type = 'text';
  input.maxLength = 24;
  input.placeholder = '🏷️ Type a tag and press Enter (e.g. exam-important)';

  function drawChips() {
    chips.replaceChildren();
    (item.tags || []).forEach((t) => {
      const chip = el('span', 'tag removable', '#' + t + ' ');
      const x = el('button', 'tag-x', '✕');
      x.title = 'Remove tag';
      x.addEventListener('click', () => save((item.tags || []).filter((y) => y !== t)));
      chip.append(x);
      chips.append(chip);
    });
  }

  async function save(tags) {
    await flushSave();
    db = await window.api.setTags(kind, item.id, tags);
    const list = kind === 'note' ? db.notes : db.files;
    item = list.find((x) => x.id === item.id) || item;
    drawChips();
  }

  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      const v = input.value.trim().replace(/^#+/, '');
      if (!v) return;
      input.value = '';
      save([...(item.tags || []), v]);
    }
  });

  drawChips();
  wrap.append(chips, input);
  return wrap;
}

// ---------- PDF viewer (pdf.js) ----------
let pdfjsPromise = null;
let pdfToken = 0;

function loadPdfJs() {
  if (!pdfjsPromise) {
    pdfjsPromise = import('./node_modules/pdfjs-dist/build/pdf.min.mjs')
      .then((m) => {
        m.GlobalWorkerOptions.workerSrc = new URL(
          './node_modules/pdfjs-dist/build/pdf.worker.min.mjs',
          location.href
        ).href;
        return m;
      })
      .catch((err) => {
        pdfjsPromise = null;
        throw err;
      });
  }
  return pdfjsPromise;
}

function buildPdfView(body, pdf, token) {
  let scale = 1.3;
  let renderId = 0;

  const bar = el('div', 'pdf-bar');
  const label = el('span', 'muted', '');
  const pages = el('div', 'pdf-pages');
  body.replaceChildren(bar, pages);

  const zoom = (delta) => {
    scale = Math.min(3, Math.max(0.6, scale + delta));
    draw();
  };
  bar.append(btn('−', () => zoom(-0.2)), label, btn('+', () => zoom(0.2)), el('span', 'muted', pdf.numPages + ' pages'));

  async function draw() {
    const id = ++renderId;
    label.textContent = Math.round(scale * 100) + '%';
    pages.replaceChildren();

    const first = await pdf.getPage(1);
    const vp1 = first.getViewport({ scale });

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach(async (en) => {
          if (!en.isIntersecting) return;
          const holder = en.target;
          observer.unobserve(holder);
          if (id !== renderId || token !== pdfToken) return;
          try {
            const page = await pdf.getPage(Number(holder.dataset.page));
            const vp = page.getViewport({ scale });
            const ratio = window.devicePixelRatio || 1;
            const canvas = document.createElement('canvas');
            canvas.width = Math.floor(vp.width * ratio);
            canvas.height = Math.floor(vp.height * ratio);
            canvas.style.width = vp.width + 'px';
            canvas.style.height = vp.height + 'px';
            holder.style.width = '';
            holder.style.minHeight = '';
            holder.replaceChildren(canvas);
            await page.render({
              canvasContext: canvas.getContext('2d'),
              viewport: vp,
              transform: ratio !== 1 ? [ratio, 0, 0, ratio, 0, 0] : null
            }).promise;
          } catch (err) {
            console.error('Could not draw page:', err);
          }
        });
      },
      { root: body, rootMargin: '700px 0px' }
    );

    for (let i = 1; i <= pdf.numPages; i++) {
      const holder = el('div', 'pdf-page');
      holder.dataset.page = String(i);
      holder.style.width = vp1.width + 'px';
      holder.style.minHeight = vp1.height + 'px';
      pages.append(holder);
      observer.observe(holder);
    }
  }

  draw();
}

async function showPdf(body, f) {
  const token = ++pdfToken;
  body.append(el('div', 'empty', 'Loading PDF...'));
  try {
    const [pdfjs, data] = await Promise.all([loadPdfJs(), window.api.getFileData(f.id)]);
    if (!data) throw new Error('File not found');
    const pdf = await pdfjs.getDocument({ data }).promise;
    if (token !== pdfToken) return;
    buildPdfView(body, pdf, token);
  } catch (err) {
    console.error('pdf.js failed:', err);
    if (token !== pdfToken) return;
    // Fallback: the browser's built-in PDF viewer
    const url = await window.api.getFileUrl(f.id);
    body.replaceChildren();
    if (url) {
      const frame = el('iframe', 'pdf-frame');
      frame.src = url;
      body.append(frame);
    } else {
      body.append(el('div', 'empty', 'Could not open this PDF.\nTry "↗ Open Externally".'));
    }
  }
}

// ---------- File viewer ----------
async function loadFileBody(body, f) {
  const ext = extOf(f.name);

  if (ext === '.pdf') {
    await showPdf(body, f);
  } else if (IMAGE_EXTS.includes(ext)) {
    const url = await window.api.getFileUrl(f.id);
    if (!url) {
      body.append(el('div', 'empty', 'File not found'));
      return;
    }
    const img = el('img', 'img-view');
    img.src = url;
    body.append(img);
  } else if (TEXT_EXTS.includes(ext)) {
    const text = await window.api.getFileText(f.id);
    if (ext === '.md' && text !== null) {
      const md = el('div', 'md');
      md.style.padding = '16px';
      renderMarkdownInto(md, text);
      body.append(md);
    } else {
      body.append(el('pre', 'text-view', text === null ? 'Could not read file' : text));
    }
  } else {
    body.append(
      el('div', 'empty',
        'This file type (' + (ext || 'unknown') + ') cannot be previewed inside the app.\nUse the "↗ Open Externally" button above.')
    );
  }
}

function metaEditor(f) {
  const wrap = el('div', 'meta-editor');

  const typeSel = el('select');
  TYPES.forEach((t) => typeSel.append(new Option(t, t)));
  typeSel.value = f.type;

  const qbox = el('span', 'meta-editor');
  const examSel = el('select');
  EXAM_KINDS.forEach((t) => examSel.append(new Option(t, t)));
  examSel.value = f.exam || 'Mid';
  const year = field('number', 'Year', f.year || '');
  qbox.append(examSel, year);

  const sync = () => qbox.classList.toggle('hidden', typeSel.value !== 'Question');
  sync();

  async function save() {
    db = await window.api.updateFile(f.id, { type: typeSel.value, exam: examSel.value, year: year.value });
    sync();
    showMessage('Saved ✓');
  }
  typeSel.addEventListener('change', save);
  examSel.addEventListener('change', save);
  year.addEventListener('change', save);

  wrap.append(el('span', 'muted', 'Type:'), typeSel, qbox);
  return wrap;
}

function renderFileViewer(box, f) {
  const bar = el('div', 'viewer-bar');

  const star = el('button', 'icon-btn star', f.favorite ? '⭐' : '☆');
  star.title = 'Favorite';
  star.addEventListener('click', async () => {
    db = await window.api.toggleFavorite(f.id);
    render();
  });

  const del = el('button', 'icon-btn', '🗑️');
  del.title = 'Delete file';
  confirmClick(del, async () => {
    db = await window.api.deleteFile(f.id);
    viewing = null;
    render();
  });

  bar.append(
    btn('← Back', closeViewer, 'primary back-btn'),
    el('div', 'viewer-title', f.name),
    star,
    btn('⬇️ Save As', async () => {
      if (await window.api.saveFileAs(f.id)) showMessage('File saved ✓');
    }),
    btn('↗ Open Externally', () => openExternal(f.id)),
    del
  );

  const body = el('div', 'viewer-body');
  box.append(bar, tagEditor('file', f), metaEditor(f), body);
  loadFileBody(body, f);
}

// ---------- Note editor (Markdown) ----------
function renderNoteEditor(box, n) {
  const bar = el('div', 'viewer-bar');

  const titleInput = el('input', 'note-title');
  titleInput.value = n.title;
  titleInput.placeholder = 'Note title';
  titleInput.maxLength = 200;

  const status = el('span', 'muted', 'Saved');

  const split = el('div', 'note-split');
  const area = el('textarea', 'note-area');
  area.value = n.content;
  area.placeholder = 'Write your note here... (Markdown works: # Heading, **bold**, - list, `code`)\nIt saves automatically.';
  const preview = el('div', 'md note-preview');
  split.append(area, preview);

  const previewOn = localStorage.getItem('notePreview') === '1';
  split.classList.toggle('with-preview', previewOn);
  if (previewOn) renderMarkdownInto(preview, area.value);

  const pBtn = btn(previewOn ? '👁️ Hide Preview' : '👁️ Preview', () => {
    const on = split.classList.toggle('with-preview');
    localStorage.setItem('notePreview', on ? '1' : '0');
    pBtn.textContent = on ? '👁️ Hide Preview' : '👁️ Preview';
    if (on) renderMarkdownInto(preview, area.value);
  });

  const printBtn = btn('🖨️ Print', () => {
    const pa = $('printArea');
    const body = el('div', 'md');
    renderMarkdownInto(body, area.value);
    pa.replaceChildren(el('h1', '', titleInput.value), body);
    window.print();
  });

  const del = el('button', 'icon-btn', '🗑️');
  del.title = 'Delete note';
  confirmClick(del, async () => {
    clearTimeout(saveTimer);
    pendingSave = null;
    db = await window.api.deleteNote(n.id);
    viewing = null;
    render();
  });

  bar.append(btn('← Back', closeViewer, 'primary back-btn'), titleInput, status, pBtn, printBtn, del);

  function queueSave() {
    status.textContent = 'Saving...';
    pendingSave = async () => {
      await window.api.updateNote(n.id, titleInput.value, area.value);
      const cur = db.notes.find((x) => x.id === n.id) || n;
      cur.title = titleInput.value.trim() || 'Untitled Note';
      cur.content = area.value;
      cur.updatedAt = Date.now();
      status.textContent = 'Saved ✓';
    };
    clearTimeout(saveTimer);
    saveTimer = setTimeout(flushSave, 600);
    if (split.classList.contains('with-preview')) renderMarkdownInto(preview, area.value);
  }

  titleInput.addEventListener('input', queueSave);
  area.addEventListener('input', queueSave);

  box.append(bar, tagEditor('note', n), split);

  if (n.content === '' && n.title === 'New Note') {
    setTimeout(() => {
      titleInput.focus();
      titleInput.select();
    }, 0);
  }
}

function renderViewer(list) {
  const item =
    viewing.kind === 'note'
      ? db.notes.find((n) => n.id === viewing.id)
      : db.files.find((f) => f.id === viewing.id);

  if (!item) {
    viewing = null;
    render();
    return;
  }

  const box = el('div', 'viewer');
  if (viewing.kind === 'note') renderNoteEditor(box, item);
  else renderFileViewer(box, item);
  list.append(box);
}

// ---------- Main area ----------
function renderMain() {
  const list = $('fileList');
  list.replaceChildren();

  const gq = $('globalSearch').value.trim();
  const course = courseOf(selectedCourseId);
  if (page === 'course' && !course) page = 'home';
  const inCourse = page === 'course';

  $('topbar').classList.toggle('hidden', !inCourse || !!viewing || !!gq);

  if (gq) return renderSearch(list, gq);
  if (page === 'planner') return renderPlanner(list);
  if (!inCourse) return renderHome(list);
  if (viewing) return renderViewer(list);
  renderCourse(list, course);
}

function render() {
  renderSidebar();
  renderMain();
  updateFab();
}

// ---------- Floating + button ----------
async function addNewNote() {
  if (!selectedCourseId) return;
  db = await window.api.addNote(selectedCourseId);
  const mine = db.notes.filter((n) => n.courseId === selectedCourseId);
  if (!mine.length) return;
  viewing = { kind: 'note', id: mine[mine.length - 1].id };
  render();
}

function openAddFile() {
  if (!selectedCourseId) return;
  openModal('Add File', (card) => {
    const typeSel = el('select');
    TYPES.forEach((t) => typeSel.append(new Option(t, t)));
    typeSel.value = addPrefs.type;

    const examSel = el('select');
    EXAM_KINDS.forEach((t) => examSel.append(new Option(t, t)));
    examSel.value = addPrefs.exam;
    const year = field('number', 'Year', addPrefs.year);
    year.min = '2000';
    year.max = '2100';

    const examRowEl = formRow('Exam type', examSel);
    const yearRowEl = formRow('Year', year);
    const sync = () => {
      const isQ = typeSel.value === 'Question';
      examRowEl.classList.toggle('hidden', !isQ);
      yearRowEl.classList.toggle('hidden', !isQ);
    };
    typeSel.addEventListener('change', sync);
    sync();

    const actions = el('div', 'modal-actions');
    const cancel = btn('Cancel', closeModal);
    const choose = btn('Choose Files…', async () => {
      addPrefs = { type: typeSel.value, exam: examSel.value, year: year.value.trim() };
      closeModal();
      const before = db.files.length;
      db = await window.api.pickFiles(selectedCourseId, addMeta());
      const added = db.files.length - before;
      if (added > 0) showMessage(added + (added === 1 ? ' file added' : ' files added'));
      render();
    }, 'primary');
    actions.append(cancel, choose);

    card.append(
      el('p', 'muted', 'Pick the type first, then choose one or more files from your computer.'),
      formRow('Type', typeSel), examRowEl, yearRowEl, actions
    );
  });
}

function addMeta() {
  const isQ = addPrefs.type === 'Question';
  return {
    type: addPrefs.type,
    exam: isQ ? addPrefs.exam : '',
    year: isQ ? addPrefs.year : ''
  };
}

// All the "add" actions in one place (used by the + button and by empty states)
const ACTIONS = {
  file: { label: 'Add File', icon: '📎', run: openAddFile },
  note: { label: 'Write Note', icon: '✍️', run: addNewNote },
  question: { label: 'Add Question Paper', icon: '🗂️', run: openAddFile },
  chapter: { label: 'Add Chapter', icon: '📖', run: openAddChapter },
  exam: { label: 'Add Exam', icon: '⏳', run: openAddExam },
  klass: { label: 'Add Class', icon: '🗓️', run: openAddClass }
};

// The + button only appears once the list already has something in it.
// While a list is empty, the add buttons are shown inside the empty message instead.
function updateFab() {
  const gq = $('globalSearch').value.trim();
  let actions = [];

  if (!gq && !viewing) {
    const course = courseOf(selectedCourseId);
    if (page === 'course' && course) {
      if (tab === 'progress') {
        if (db.chapters.some((c) => c.courseId === course.id)) actions = [ACTIONS.chapter];
      } else if (tab !== 'info' && tabItemCount(course) > 0) {
        actions = tabActions();
      }
    } else if (page === 'planner' && (db.exams.length || db.routine.length)) {
      actions = [ACTIONS.exam, ACTIONS.klass];
    }
  }

  fabActions = actions;
  const fab = $('fab');
  fab.classList.toggle('hidden', actions.length === 0);
  fab.title = actions.length === 1 ? actions[0].label : 'Add';
  closeFabMenu();
}

$('fab').addEventListener('click', () => {
  if (fabActions.length === 1) {
    fabActions[0].run();
    return;
  }
  const menu = $('fabMenu');
  if (!menu.classList.contains('hidden')) {
    closeFabMenu();
    return;
  }
  menu.replaceChildren();
  fabActions.forEach((a) => {
    const b = el('button', 'fab-item', a.icon + '  ' + a.label);
    b.addEventListener('click', () => {
      closeFabMenu();
      a.run();
    });
    menu.append(b);
  });
  menu.classList.remove('hidden');
});

document.addEventListener('click', (e) => {
  if (!e.target.closest('#fab, #fabMenu')) closeFabMenu();
});

$('modal').addEventListener('mousedown', (e) => {
  if (e.target === $('modal')) closeModal();
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    closeModal();
    closeFabMenu();
  }
});

// ---------- Events ----------
$('courseForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const name = $('courseName').value.trim();
  if (!name) return;

  await flushSave();
  const before = db.courses.length;
  db = await window.api.addCourse($('semesterSelect').value, name);
  if (db.courses.length > before) {
    page = 'course';
    selectedCourseId = db.courses[db.courses.length - 1].id;
    tab = 'all';
    viewing = null;
    $('globalSearch').value = '';
  }
  $('courseName').value = '';
  render();
});

$('homeBtn').addEventListener('click', () => navigate('home'));
$('plannerBtn').addEventListener('click', () => navigate('planner'));
$('brandTitle').addEventListener('click', () => navigate('home'));
$('search').addEventListener('input', renderMain);
$('globalSearch').addEventListener('input', render);

// ---------- Drag & Drop ----------
const mainArea = document.querySelector('main');

['dragover', 'drop'].forEach((ev) => document.addEventListener(ev, (e) => e.preventDefault()));

mainArea.addEventListener('dragover', () => mainArea.classList.add('dragging'));
mainArea.addEventListener('dragleave', (e) => {
  if (!mainArea.contains(e.relatedTarget)) mainArea.classList.remove('dragging');
});
mainArea.addEventListener('drop', async (e) => {
  mainArea.classList.remove('dragging');
  if (page !== 'course' || !selectedCourseId) {
    showMessage('Open a course first');
    return;
  }
  const paths = [...e.dataTransfer.files].map((f) => window.api.getPathForFile(f)).filter(Boolean);
  if (!paths.length) return;

  await flushSave();
  const before = db.files.length;
  const meta = addMeta();
  db = await window.api.addPaths(selectedCourseId, meta, paths);
  const added = db.files.length - before;
  showMessage(added + (added === 1 ? ' file' : ' files') + ' added as "' + meta.type + '"');
  render();
});

// ---------- Dark / light theme ----------
function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  $('themeBtn').textContent = theme === 'dark' ? '☀️' : '🌙';
  localStorage.setItem('theme', theme);
}

$('themeBtn').addEventListener('click', () => {
  applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
});

// ---------- Hide splash screen ----------
function hideSplash() {
  const splash = $('splash');
  setTimeout(() => {
    splash.classList.add('hide');
    setTimeout(() => splash.remove(), 600);
  }, 1500);
}

// ---------- Start ----------
async function init() {
  TERMS.forEach((s) => $('semesterSelect').append(new Option(s, s)));

  const saved = localStorage.getItem('theme');
  applyTheme(saved || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));

  db = await window.api.getDB();
  render();
  hideSplash();
}

init();