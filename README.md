<p align="center">
  <img src="assets/logo.png" alt="CampusNotes logo" width="130">
</p>

<h1 align="center">CampusNotes</h1>

<p align="center">
  An offline Windows desktop app that keeps all your department notes, PDFs and past exam questions in one organized place.
</p>

---

## Overview

University notes usually end up scattered across Messenger, Google Drive, phones and pen drives. Finding the right file before an exam is slow, and last year's questions are easy to lose.

**CampusNotes** solves this by organizing everything by **Level/Term → Course → File**. It works completely offline, and all data stays on your own computer.

## Features

**Organize**
- Level/Term and course structure (Level 1 Term I to Level 4 Term II)
- Add files with a button or by drag & drop
- File types: Note, PDF, Question, Lab Report, Other
- Tags and favorites for important files

**Read and write**
- Open PDFs, images, text and Markdown files inside the app
- Built-in Markdown note editor with auto-save, live preview and print
- Search inside a course, or across all courses at once

**Study tools**
- Question Bank: past questions grouped by year and exam type (Mid, Final, and more)
- Progress tracker: chapter checklist with a progress bar
- Course info card: teacher, email, credit and room
- Weekly class routine and exam countdown
- Home dashboard: today's classes, upcoming exams, recently opened and favorite files

**Experience**
- Dark and light themes
- Clean empty states that guide you to add your first file or note
- Works offline, no account or sign-up needed

## Tech Stack

| Technology | Purpose |
| --- | --- |
| [Electron](https://www.electronjs.org/) | Desktop app framework |
| Node.js | File handling and app logic in the main process |
| HTML, CSS, JavaScript | User interface |
| [pdf.js](https://mozilla.github.io/pdf.js/) | In-app PDF viewer |
| [marked](https://marked.js.org/) | Markdown rendering |
| [electron-builder](https://www.electron.build/) | Windows installer |

## Getting Started

### Option 1: Install the app (Windows)

1. Go to the **Releases** page of this repository.
2. Download `CampusNotes-Setup-1.0.0.exe` and run it.
3. If Windows shows **"Windows protected your PC"**, click **More info → Run anyway**. The installer is not code-signed, so Windows shows this warning for new apps.

### Option 2: Run from source

**Requirements:** [Node.js](https://nodejs.org/) (LTS version) and [Git](https://git-scm.com/).

```bash
git clone https://github.com/<mujahidhasnat>/CampusNotes.git
cd CampusNotes
npm install
npm start
```

### Build the installer yourself

```bash
npm run dist
```

The installer is created in the `dist/` folder as `CampusNotes-Setup-1.0.0.exe`.

## How to Use

1. **Add a course.** In the sidebar, pick a Level/Term, type the course name and press **+ Add Course**.
2. **Add content.** Open the course and press **Add File** or **Write Note**. After you have some content, a round **+** button appears at the bottom right for adding more. You can also drag & drop files into the course.
3. **Open files.** Press **View** to open a file inside the app, and **← Back** to return.
4. **Find things fast.** Use the search box inside a course, the sidebar search for all courses, or click a tag.
5. **Prepare for exams.** Add past papers as type **Question** with the exam type and year, then use the **Question Bank**, **Progress** and **Routine & Exams** pages.

## Project Structure

```text
CampusNotes/
├── assets/
│   ├── logo.png         App logo
│   └── icon.ico         Windows icon
├── main.js              Main process: window, files, data storage
├── preload.js           Secure bridge between UI and main process
├── index.html           Page structure
├── renderer.js          UI logic
├── style.css            Styling and themes
├── package.json         Project info, scripts and installer settings
└── README.md
```

## How It Works

Electron apps have two parts that talk to each other:

- **Main process** (`main.js`) runs on Node.js. It opens the window, copies files, reads and writes data, and shows system dialogs.
- **Renderer process** (`index.html`, `renderer.js`, `style.css`) is the user interface.
- **Preload script** (`preload.js`) exposes only a small, fixed set of functions (`window.api`) to the interface, so the UI never touches the file system directly.

Security choices: `contextIsolation` is on, `nodeIntegration` is off, a Content Security Policy is set, and Markdown output is sanitized before it is shown.

## Your Data

All data is stored locally and nothing is sent over the internet.

- `data.json` holds courses, file details, notes, exams, routine and chapters.
- A `files/` folder holds copies of the files you add.
- Both live in `%APPDATA%\campusnotes`, outside the app folder, so updating or reinstalling the app does not delete your data.

## Limitations and Roadmap

- Windows only for now (macOS and Linux builds are possible later).
- No cloud sync; data stays on one computer.
- The installer is not code-signed.
- PDF contents are not searchable yet (file names, types, tags and note text are).

Ideas for the future: SQLite storage, backup and restore, Google Drive sync, searching inside PDFs, exam reminders and automatic updates.

## Author

**Mujahid Hasnat**

## License

Released under the ISC License.