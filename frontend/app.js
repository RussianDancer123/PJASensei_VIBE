// Signs the user in with authorization code and PKCE on the identity provider's own page, so this
// page never sees a password. The sign-in lives in sessionStorage, so it ends with the tab.
const TOKEN_KEY = "pjasensei.accessToken";
const PENDING_SIGN_IN_KEY = "pjasensei.pendingSignIn";
// Without a slash, as registered in Cognito: it compares the address character by character.
const REDIRECT_URI = location.origin;

// Embedded in an IDE plugin (docs/plugin-contract.md), the plugin signs in and hands over its token.
// It stays in memory, because a parent on this origin shares sessionStorage with this page.
const EMBEDDED = new URLSearchParams(location.search).has("embedded");
let pluginToken = null;
let pluginOrigins = [];
// A VS Code webview has a different origin each time, so it is trusted by scheme (ADR 0002).
let trustsWebview = false;
let webviewOrigin = null;
const WEBVIEW_SCHEME = "vscode-webview:";
const THEME_KEY = "samurai.theme";

// An Assignment's course is only a prefix of its title ("course-name"), split at the first "-", so
// Spring stores a plain title. A course therefore has no "-" of its own; a name may have any.
const DEFAULT_COURSE = "ogolne";
// Only what is shown has the Polish letter; typed back in, it normalizes to the stored form.
const DEFAULT_COURSE_LABEL = "ogólne";
const MAX_TITLE_LENGTH = 200;
const MAX_COURSE_LENGTH = 40;
const COURSE_TITLE = /^([a-z0-9]+)-(.+)$/s;

// Lower case letters and digits only. Polish letters lose their marks; "ł" has none to take off.
function normalizeCourse(text) {
  return text.toLowerCase().replaceAll("ł", "l").normalize("NFD").replace(/[^a-z0-9]/g, "").slice(0, MAX_COURSE_LENGTH);
}

function courseLabel(course) {
  return course === DEFAULT_COURSE ? DEFAULT_COURSE_LABEL : course;
}

// A title without such a prefix belongs to the default course and is shown whole.
function splitTitle(title) {
  const match = COURSE_TITLE.exec(title ?? "");
  return match ? { course: match[1], name: match[2] } : { course: DEFAULT_COURSE, name: title ?? "" };
}

// Oldest first, both the courses and what is in them (a higher id is newer); the default course last.
function groupByCourse(assignments) {
  const courses = new Map();
  for (const assignment of [...assignments].sort((a, b) => a.id - b.id)) {
    const { course } = splitTitle(assignment.title);
    if (!courses.has(course)) {
      courses.set(course, []);
    }
    courses.get(course).push(assignment);
  }
  return [...courses]
    .map(([course, items]) => ({ course, items }))
    .sort((a, b) => (a.course === DEFAULT_COURSE) - (b.course === DEFAULT_COURSE));
}

// A Course's title is its Jekyll-style front matter title, or else its first "# " heading, as
// Spring reads it (CourseMarkdown.java). Spring stores the Markdown without the front matter, so a saved
// Course comes with its title, and its first heading is the title only when the two match.
const FRONT_MATTER = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/;
const FRONT_MATTER_TITLE = /^title:[ \t]*(.*?)[ \t]*$/m;
const ATX_HEADING = /^ {0,3}#/;

function unquoted(value) {
  const quoted = value.length >= 2 && /^(["']).*\1$/s.test(value);
  return quoted ? value.slice(1, -1).trim() : value;
}

// Rendered in the browser, so it is sanitised like a README. Each "##" becomes a section of the
// table of contents; idPrefix keeps the preview's sections apart from an opened Course's.
function readCourse(markdown, knownTitle = null, idPrefix = "sekcja") {
  let body = (markdown ?? "").replace(/\uFEFF/g, "");
  let title = knownTitle;
  const frontMatter = FRONT_MATTER.exec(body);
  if (frontMatter) {
    const named = FRONT_MATTER_TITLE.exec(frontMatter[1]);
    title ??= named && unquoted(named[1]) ? unquoted(named[1]) : null;
    body = body.slice(frontMatter[0].length);
  }
  const tokens = marked.lexer(body);
  const heading = tokens.findIndex((t) => t.type === "heading" && t.depth === 1 && ATX_HEADING.test(t.raw));
  if (heading >= 0 && (title === null || title === tokens[heading].text)) {
    title = tokens[heading].text;
    tokens.splice(heading, 1);
  }
  const container = document.createElement("div");
  container.innerHTML = DOMPurify.sanitize(marked.parser(tokens));
  const toc = [...container.querySelectorAll("h2")].map((section, index) => {
    section.id = `${idPrefix}-${index + 1}`;
    // The same number the page draws beside the heading (style.css, .course-text h2::before).
    return { id: section.id, number: String(index + 1).padStart(2, "0"), text: section.textContent };
  });
  highlightCode(container);
  const titleHtml = title === null ? "" : DOMPurify.sanitize(marked.parseInline(title));
  return { title, titleHtml, html: container.innerHTML, toc };
}

// Colours each code block and puts it under a bar with its language and a copy button. Runs after
// DOMPurify, on text highlight.js escapes itself, so the bar is the page's own markup.
function highlightCode(container) {
  container.querySelectorAll("pre > code").forEach((code) => {
    const language = [...code.classList].find((name) => name.startsWith("language-"))?.slice("language-".length);
    hljs.highlightElement(code);
    const pre = code.parentElement;
    const block = document.createElement("div");
    block.className = "code-block";
    const head = document.createElement("div");
    head.className = "code-head";
    const label = document.createElement("span");
    label.textContent = language || "kod";
    const copy = document.createElement("button");
    copy.type = "button";
    copy.className = "code-copy";
    copy.textContent = "Kopiuj";
    head.append(label, copy);
    pre.replaceWith(block);
    block.append(head, pre);
  });
}

// One listener on a Course's text serves every copy button in it, whatever x-html put there.
async function copyCode(event) {
  const button = event.target.closest(".code-copy");
  if (!button) {
    return;
  }
  try {
    await navigator.clipboard.writeText(button.closest(".code-block").querySelector("pre").textContent);
    button.textContent = "Skopiowano";
  } catch {
    button.textContent = "Nie udało się";
  }
  setTimeout(() => (button.textContent = "Kopiuj"), 1500);
}

// Each snippet is shown as typed and as it renders in a Course.
const CHEAT_SHEET = [
  { snippet: "# Tytuł", note: "duży tytuł na górze kursu (pierwszy w pliku)" },
  { snippet: "## Rozdział", note: "rozdział w spisie treści" },
  { snippet: '```python\nimie = input("Jak masz na imię? ")\nprint(f"Cześć, {imie}!")\n```', note: "kod z kolorowaniem" },
  { snippet: "- jabłko\n- gruszka\n\n1. pierwszy\n2. drugi", note: "listy" },
  { snippet: "To jest **ważne**.", note: "pogrubienie" },
  { snippet: "Wywołaj `print()`.", note: "kod w tekście" },
  { snippet: "[Dokumentacja Pythona](https://docs.python.org/3/)", note: "link" },
  { snippet: "> Uwaga: wcięcia w Pythonie mają znaczenie.", note: "notatka" },
].map((entry) => {
  const container = document.createElement("div");
  container.innerHTML = DOMPurify.sanitize(marked.parse(entry.snippet));
  highlightCode(container);
  return { ...entry, html: container.innerHTML };
});

function readTheme() {
  const saved = localStorage.getItem(THEME_KEY);
  if (saved === "dark" || saved === "light") {
    return saved;
  }
  return matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function detectSshOs() {
  const ua = navigator.userAgent.toLowerCase();
  if (ua.includes("win")) return "windows";
  if (ua.includes("mac")) return "mac";
  return "linux";
}

function applyTheme(theme) {
  document.documentElement.classList.toggle("dark", theme === "dark");
  localStorage.setItem(THEME_KEY, theme);
}

function observeReveals() {
  const nodes = [...document.querySelectorAll(".reveal:not(.in)")];
  if (!nodes.length) {
    return;
  }
  if (!("IntersectionObserver" in window)) {
    nodes.forEach((node) => node.classList.add("in"));
    return;
  }
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          entry.target.classList.add("in");
          observer.unobserve(entry.target);
        }
      }
    },
    { threshold: 0.16, rootMargin: "0px 0px -8% 0px" },
  );
  nodes.forEach((node) => observer.observe(node));
}

document.addEventListener("DOMContentLoaded", observeReveals);
document.addEventListener("alpine:initialized", () => {
  queueMicrotask(observeReveals);
});

document.addEventListener("alpine:init", () => {
  Alpine.data("session", () => ({
    embedded: EMBEDDED,
    me: null,
    error: null,
    loading: true,
    theme: readTheme(),
    view: "home",
    instructorTab: "exercises",
    // A Student's Courses, an Instructor's own Courses, and the one opened for reading.
    courses: [],
    myCourses: [],
    openedCourse: null,
    activeSection: null,
    courseBack: "courses",
    courseFileName: null,
    courseError: null,
    courseMessage: null,
    // The "Dodaj kurs" form; its preview is redrawn a moment after the last change.
    courseMarkdown: "",
    courseClassGroups: [],
    coursePreview: readCourse("", null, "podglad"),
    courseFormError: null,
    savingCourse: false,
    cheatSheet: CHEAT_SHEET,
    sshModal: false,
    sshMode: "wizard", // "wizard" | "manage"
    sshStep: 1,
    sshOs: detectSshOs(),
    copiedCmd: null,
    classGroups: [],
    refreshFailures: [],
    refreshing: false,
    courseName: "",
    title: "",
    sourceUrl: "",
    search: "",
    selected: [],
    sendStep: null,
    sentMessage: null,
    sendError: null,
    studentNumbersWithoutRepository: [],
    assignments: [],
    sentAssignments: [],
    openedAssignment: null,
    browseError: null,
    preview: null,
    cloneCommand: null,
    copied: false,
    workError: null,
    // Browser layout: the opened item of the list, as { kind: "mine" | "sent" | "send" | "keys", id }.
    open: null,
    copiedKey: null,
    // Plugin layout: which sections and rows are open.
    mineOpen: true,
    sentOpen: false,
    expandedMine: null,
    expandedSent: null,
    publicKey: "",
    registeringKey: false,
    keyMessage: null,
    keyError: null,
    keys: [],
    keysLoaded: false,
    // --- NOWE START (frontend): Sensei scoring state — tylko pola z Spring/AI; null = API nic nie odesłało ---
    labProgress: null,
    gradePayload: null,
    progressError: null,
    summarizing: false,
    celebration: null,
    labResults: [],
    labResultsError: null,
    tutorResults: null,
    tutorResultsError: null,
    observe: null,
    observeError: null,
    observeStudent: null,
    // --- NOWE END ---

    splitTitle,
    courseLabel,
    groupByCourse,
    normalizeCourse,

    // The Instructor's own courses, as Spring lists only what they sent; the default is always offered.
    get courseOptions() {
      const used = groupByCourse(this.sentAssignments).map((group) => group.course);
      return [...new Set([...used, DEFAULT_COURSE])];
    },

    get maxNameLength() {
      return MAX_TITLE_LENGTH - (this.courseName || DEFAULT_COURSE).length - 1;
    },

    get isInstructor() {
      return this.me?.roles?.includes("INSTRUCTOR");
    },

    get isStudent() {
      return this.me?.roles?.includes("STUDENT");
    },

    get navTitle() {
      if (this.view === "courses" || this.view === "course") return "Kursy";
      if (this.view === "exercises" || this.view === "mine") return "Ćwiczenia";
      if (["instructor", "send", "sent", "addCourse"].includes(this.view)) return "Panel Wykładowcy";
      if (this.view === "results") return "Wyniki";
      return "Samurai";
    },

    get sshGenerateCommand() {
      if (this.sshOs === "windows") {
        return "ssh-keygen -t ed25519 -C \"twoj@email.edu.pl\"";
      }
      return "ssh-keygen -t ed25519 -C \"twoj@email.edu.pl\"";
    },

    get sshGenerateHint() {
      if (this.sshOs === "windows") {
        return "Otwórz PowerShell lub Windows Terminal. Enter potwierdza domyślną ścieżkę; hasło do klucza jest opcjonalne.";
      }
      if (this.sshOs === "mac") {
        return "Otwórz Terminal (Spotlight → Terminal). Enter potwierdza domyślną ścieżkę (~/.ssh/id_ed25519).";
      }
      return "Otwórz terminal. Enter potwierdza domyślną ścieżkę (~/.ssh/id_ed25519). Hasło do klucza jest opcjonalne, ale zalecane.";
    },

    get sshCopyCommand() {
      if (this.sshOs === "windows") {
        return "Get-Content $env:USERPROFILE\\.ssh\\id_ed25519.pub | Set-Clipboard";
      }
      if (this.sshOs === "mac") {
        return "pbcopy < ~/.ssh/id_ed25519.pub";
      }
      return "cat ~/.ssh/id_ed25519.pub";
    },

    toggleTheme() {
      this.theme = this.theme === "dark" ? "light" : "dark";
      applyTheme(this.theme);
    },

    sshStepClass(step) {
      if (this.sshStep === step) return "active";
      if (this.sshStep > step) return "done";
      return "";
    },

    startSshWizard() {
      this.sshMode = "wizard";
      this.sshStep = 1;
      this.keyMessage = null;
      this.keyError = null;
      this.publicKey = "";
      this.copiedCmd = null;
    },

    closeSshModal() {
      this.sshModal = false;
      this.copiedCmd = null;
    },

    async copySshCommand(text) {
      const which = text === this.sshGenerateCommand ? "generate" : "copy";
      try {
        await navigator.clipboard.writeText(text);
        this.copiedCmd = which;
        setTimeout(() => {
          if (this.copiedCmd === which) this.copiedCmd = null;
        }, 1500);
      } catch {
        this.keyError = "Nie udało się skopiować. Zaznacz komendę ręcznie.";
      }
    },

    goHome() {
      this.view = "home";
      this.open = null;
      this.openedCourse = null;
      this.preview = null;
      this.openedAssignment = null;
    },

    showCourses() {
      this.view = "courses";
      this.open = null;
      this.openedCourse = null;
      this.courseError = null;
    },

    showExercises() {
      this.view = "exercises";
      this.open = null;
      this.preview = null;
      this.openedAssignment = null;
    },

    showInstructor(tab = "exercises") {
      this.view = "instructor";
      this.instructorTab = tab;
      this.open = null;
    },

    // An Instructor opens their own Course as its Students see it, and goes back to where they were.
    async openCourse(id, own = false) {
      this.courseError = null;
      this.openedCourse = null;
      this.courseBack = this.view === "instructor" ? "panel" : "courses";
      this.view = "course";
      try {
        const response = await callApi(own ? `/api/courses/${id}` : `/api/student/courses/${id}`);
        if (!response.ok) {
          throw new Error(await reasonFrom(response));
        }
        const course = await response.json();
        const listed = this.courses.find((c) => c.id === course.id);
        this.openedCourse = {
          id: course.id,
          own,
          classGroups: course.classGroups ?? listed?.classGroups ?? [],
          ...readCourse(course.markdown, course.title),
        };
        this.activeSection = this.openedCourse.toc[0]?.id ?? null;
        window.scrollTo({ top: 0 });
      } catch (error) {
        this.courseError = error.message;
      }
    },

    // Marks in the contents the last section whose heading has passed under the sticky nav.
    trackSection() {
      if (this.view !== "course" || !this.openedCourse) {
        return;
      }
      let current = this.openedCourse.toc[0]?.id ?? null;
      for (const section of this.openedCourse.toc) {
        const heading = document.getElementById(section.id);
        if (heading && heading.getBoundingClientRect().top <= 120) {
          current = section.id;
        }
      }
      this.activeSection = current;
    },

    copyCode,

    leaveCourse() {
      if (this.courseBack === "panel") {
        this.showInstructor("courses");
      } else {
        this.showCourses();
      }
    },

    scrollToSection(id) {
      document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
    },

    // Kept apart from what called it, like the Assignments: a failure shows only with the Courses.
    async reloadCourses() {
      this.courseError = null;
      try {
        if (this.isInstructor) {
          this.myCourses = await fetchList("/api/courses", "courses");
        }
        if (this.isStudent) {
          this.courses = await fetchList("/api/student/courses", "courses");
        }
      } catch (error) {
        this.courseError = error.message;
      }
    },

    showAddCourse() {
      this.view = "addCourse";
      this.courseFormError = null;
      this.courseMessage = null;
    },

    updateCoursePreview() {
      this.coursePreview = readCourse(this.courseMarkdown, null, "podglad");
    },

    async loadCourseFile(event) {
      const file = event.target.files[0];
      event.target.value = "";
      if (!file) {
        return;
      }
      this.courseMarkdown = await file.text();
      this.courseFileName = file.name;
      this.updateCoursePreview();
    },

    // Spring decides what makes a Course; its reason shows under the form.
    async saveCourse() {
      // The preview may be up to half a second behind, and its title goes into the message.
      this.updateCoursePreview();
      this.courseFormError = null;
      this.savingCourse = true;
      try {
        const response = await callApi("/api/courses", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ markdown: this.courseMarkdown, classGroups: this.courseClassGroups }),
        });
        if (!response.ok) {
          throw new Error(await reasonFrom(response));
        }
        const title = this.coursePreview.title;
        this.courseMarkdown = "";
        this.courseFileName = null;
        this.courseClassGroups = [];
        this.updateCoursePreview();
        await this.reloadCourses();
        this.showInstructor("courses");
        this.courseMessage = `Zapisano kurs „${title}”.`;
      } catch (error) {
        this.courseFormError = error.message;
      } finally {
        this.savingCourse = false;
      }
    },

    async deleteCourse(course) {
      if (!confirm(`Usunąć kurs „${course.title}”? Studenci przestaną go widzieć.`)) {
        return;
      }
      this.courseError = null;
      this.courseMessage = null;
      try {
        const response = await callApi(`/api/courses/${course.id}`, { method: "DELETE" });
        if (!response.ok) {
          throw new Error(await reasonFrom(response));
        }
        this.courseMessage = `Usunięto kurs „${course.title}”.`;
      } catch (error) {
        this.courseError = error.message;
      }
      await this.reloadCourses();
    },

    openSshModal() {
      this.sshModal = true;
      this.keyMessage = null;
      this.keyError = null;
      this.keysLoaded = false;
      this.copiedCmd = null;
      this.publicKey = "";
      this.sshOs = detectSshOs();
      this.loadKeys().then(() => {
        if (this.keys.length > 0) {
          this.sshMode = "manage";
        } else {
          this.startSshWizard();
        }
      });
    },

    goalTone(status) {
      if (status === "done") return "goal-done";
      if (status === "in_progress") return "goal-progress";
      return "goal-todo";
    },

    goalLabel(status) {
      if (status === "done") return "Done";
      if (status === "in_progress") return "In progress";
      return "Not started";
    },

    // Kept apart from what called it: a failure here is neither a failed send nor a reason to hide
    // the Assignments of someone who is also a Student.
    async reloadSentAssignments() {
      this.browseError = null;
      try {
        this.sentAssignments = await fetchSentAssignments();
      } catch (error) {
        this.browseError = error.message;
      }
    },

    toggleMine(id) {
      this.expandedMine = this.expandedMine === id ? null : id;
      if (this.expandedMine !== null) {
        this.openPreview(id);
      }
    },

    toggleSent(id) {
      this.expandedSent = this.expandedSent === id ? null : id;
      if (this.expandedSent !== null) {
        this.openSentAssignment(id);
      }
    },

    renderMarkdown,

    openItem(kind, id = null) {
      this.open = { kind, id };
      this.view = kind === "keys" ? this.view : kind;
      this.copiedKey = null;
      this.workError = null;
      this.browseError = null;
      this.keyMessage = null;
      this.keyError = null;
      this.progressError = null;
      this.celebration = null;
      this.observe = null;
      this.observeStudent = null;
      this.observeError = null;
      if (kind === "keys") {
        this.openSshModal();
      } else if (kind === "mine") {
        this.openPreview(id);
      } else if (kind === "sent") {
        this.openSentAssignment(id);
      } else if (kind === "results") {
        this.loadLabResultsList();
      } else if (kind === "send") {
        this.view = "send";
      }
    },

    isOpen(kind, id = null) {
      return this.open?.kind === kind && this.open.id === id;
    },

    async copyText(text, key) {
      try {
        await navigator.clipboard.writeText(text);
        this.copiedKey = key;
      } catch {
        this.workError = "Could not copy. Please select the text and copy it yourself.";
      }
    },

    async openSentAssignment(id) {
      this.browseError = null;
      this.tutorResultsError = null;
      this.openedAssignment = null;
      this.tutorResults = null;
      this.observe = null;
      try {
        const response = await callApi(`/api/assignments/${id}`);
        if (!response.ok) {
          throw new Error(await reasonFrom(response));
        }
        this.openedAssignment = await response.json();
        await this.loadTutorResults(id);
      } catch (error) {
        this.browseError = error.message;
      }
    },

    // --- NOWE START (frontend): instructor cohort + observe ---
    async loadTutorResults(id) {
      this.tutorResultsError = null;
      try {
        const response = await callApi(`/api/assignments/${id}/tutor-results`);
        if (!response.ok) {
          throw new Error(await reasonFrom(response));
        }
        this.tutorResults = await response.json();
      } catch (error) {
        this.tutorResults = null;
        this.tutorResultsError = error.message;
      }
    },

    async openStudentObserve(studentSub, studentNumber) {
      this.observeError = null;
      this.observe = null;
      this.observeStudent = { sub: studentSub, studentNumber };
      try {
        const response = await callApi(
          `/api/assignments/${this.openedAssignment.id}/tutor-results/${encodeURIComponent(studentSub)}`,
        );
        if (!response.ok) {
          throw new Error(await reasonFrom(response));
        }
        this.observe = await response.json();
      } catch (error) {
        this.observeError = error.message;
      }
    },
    // --- NOWE END ---

    async openPreview(id) {
      this.workError = null;
      this.progressError = null;
      this.preview = null;
      this.labProgress = null;
      this.gradePayload = null;
      this.celebration = null;
      this.cloneCommand = null;
      this.copied = false;
      try {
        const response = await callApi(`/api/student/assignments/${id}`);
        if (!response.ok) {
          throw new Error(await reasonFrom(response));
        }
        this.preview = await response.json();
        await this.loadLabProgress(id);
      } catch (error) {
        this.workError = error.message;
      }
    },

    // --- NOWE START (frontend): student progress / summary / Lab results list ---
    async loadLabProgress(id) {
      this.progressError = null;
      try {
        const response = await callApi(`/api/student/assignments/${id}/tutor-session`);
        if (!response.ok) {
          throw new Error(await reasonFrom(response));
        }
        this.labProgress = await response.json();
        this.gradePayload = this.labProgress.grade_payload ?? null;
        const checkpoint = this.labProgress.next_checkpoint;
        if (checkpoint?.unlocked && checkpoint.hint) {
          this.celebration = checkpoint.hint;
        }
      } catch (error) {
        this.labProgress = null;
        this.progressError = error.message;
      }
    },

    async requestSummary() {
      if (!this.preview?.id) {
        return;
      }
      this.summarizing = true;
      this.progressError = null;
      try {
        const response = await callApi(`/api/student/assignments/${this.preview.id}/tutor-session/summary`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: "{}",
        });
        if (!response.ok) {
          throw new Error(await reasonFrom(response));
        }
        this.gradePayload = await response.json();
        await this.loadLabProgress(this.preview.id);
      } catch (error) {
        this.progressError = error.message;
      } finally {
        this.summarizing = false;
      }
    },

    async loadLabResultsList() {
      this.labResultsError = null;
      this.labResults = [];
      try {
        const rows = await Promise.all(
          this.assignments.map(async (assignment) => {
            try {
              const response = await callApi(`/api/student/assignments/${assignment.id}/tutor-session`);
              if (!response.ok) {
                return { ...assignment, progress: null, error: await reasonFrom(response) };
              }
              return { ...assignment, progress: await response.json(), error: null };
            } catch (error) {
              return { ...assignment, progress: null, error: error.message };
            }
          }),
        );
        this.labResults = rows;
      } catch (error) {
        this.labResultsError = error.message;
      }
    },
    // --- NOWE END ---

    async getRepository() {
      this.workError = null;
      try {
        const response = await callApi(`/api/student/assignments/${this.preview.id}/ssh-address`);
        if (!response.ok) {
          throw new Error(await reasonFrom(response));
        }
        const { sshUrl } = await response.json();
        if (EMBEDDED) {
          this.sendCloneToPlugin(sshUrl, this.preview.id);
          return;
        }
        this.cloneCommand = `git clone ${sshUrl}`;
        this.copied = false;
      } catch (error) {
        this.workError = error.message;
      }
    },

    // A failed save puts the checkbox back, and the error shows where Clone errors do.
    async setFinished(event) {
      this.workError = null;
      const finished = event.target.checked;
      const preview = this.preview;
      try {
        const response = await callApi(`/api/student/assignments/${preview.id}/finished`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ finished }),
        });
        if (!response.ok) {
          throw new Error(await reasonFrom(response));
        }
        preview.finished = finished;
        const listed = this.assignments.find((a) => a.id === preview.id);
        if (listed) {
          listed.finished = finished;
        }
      } catch (error) {
        event.target.checked = !finished;
        this.workError = error.message;
      }
    },

    sendCloneToPlugin(sshUrl, assignmentId) {
      sendToPlugin({ type: "clone", sshUrl, assignmentId });
    },

    async copyCloneCommand() {
      try {
        await navigator.clipboard.writeText(this.cloneCommand);
        this.copied = true;
      } catch {
        this.workError = "Could not copy. Please select the command and copy it yourself.";
      }
    },

    // A failure here shows in the SSH keys section only; the rest of the page stays as it is.
    async loadKeys() {
      try {
        const response = await callApi("/api/ssh-keys");
        if (!response.ok) {
          throw new Error(await reasonFrom(response));
        }
        this.keys = await response.json();
        this.keysLoaded = true;
      } catch (error) {
        this.keyError = error.message;
      }
    },

    async deleteKey(key) {
      if (!confirm(`Delete key ${key.fingerprint}? Git over SSH from the computer that uses this key will stop working.`)) {
        return;
      }
      this.keyError = null;
      this.keyMessage = null;
      try {
        const response = await callApi(`/api/ssh-keys/${key.id}`, { method: "DELETE" });
        if (!response.ok) {
          throw new Error(await reasonFrom(response));
        }
        this.keyMessage = "Key deleted.";
      } catch (error) {
        this.keyError = error.message;
      }
      await this.loadKeys();
    },

    formatDate(iso) {
      return new Date(iso).toLocaleDateString();
    },

    async registerKey() {
      this.keyError = null;
      this.keyMessage = null;
      this.registeringKey = true;
      try {
        const response = await callApi("/api/ssh-keys", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ publicKey: this.publicKey }),
        });
        if (!response.ok) {
          throw new Error(await reasonFrom(response));
        }
        this.publicKey = "";
        this.keyMessage = "Klucz dodany.";
        await this.loadKeys();
      } catch (error) {
        this.keyError = error.message;
      } finally {
        this.registeringKey = false;
      }
    },

    async registerKeyFromWizard() {
      await this.registerKey();
      if (!this.keyError && this.keys.length > 0) {
        this.keyMessage = "Klucz dodany. Możesz zamknąć kreator i użyć Clone przy Assignmentcie.";
      }
    },

    matchingStudents(classGroup) {
      const search = this.search.trim().toLowerCase();
      return classGroup.students.filter((student) => student.studentNumber.toLowerCase().includes(search));
    },

    areMatchingStudentsSelected(classGroup) {
      return this.matchingStudents(classGroup).every((student) => this.selected.includes(student.sub));
    },

    // With no search active every Student matches, so this covers the whole ClassGroup.
    // A Student may be in several ClassGroups, so selection is kept per Student.
    selectMatchingStudents(classGroup, chosen) {
      const subs = this.matchingStudents(classGroup).map((student) => student.sub);
      const others = this.selected.filter((sub) => !subs.includes(sub));
      this.selected = chosen ? [...others, ...subs] : others;
    },

    // Two requests, so a wrong URL is obvious at once, before any StudentRepository is attempted.
    async send() {
      this.sendError = null;
      this.sentMessage = null;
      this.studentNumbersWithoutRepository = [];
      const name = this.title.trim();
      const title = `${this.courseName || DEFAULT_COURSE}-${name}`;
      if (!name || title.length > MAX_TITLE_LENGTH) {
        this.sendError = !name ? "Podaj nazwę zadania." : "Kurs i nazwa zadania są razem za długie.";
        return;
      }
      this.sendStep = "copying";
      try {
        const created = await callApi("/api/assignments", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ title, sourceUrl: this.sourceUrl, recipients: this.selected }),
        });
        if (!created.ok) {
          throw new Error(await reasonFrom(created));
        }
        const { id } = await created.json();

        // The Assignment exists now, so sending the form again would make a second one.
        const recipientCount = this.selected.length;
        const sent = `"${title}" to ${recipientCount} Student(s)`;
        this.courseName = "";
        this.title = "";
        this.sourceUrl = "";
        this.selected = [];

        this.sendStep = "creating";
        const repositories = await callApi(`/api/assignments/${id}/repositories`, { method: "POST" });
        if (!repositories.ok) {
          throw new Error(`The repository was copied, but sending ${sent} did not finish. ${await reasonFrom(repositories)}`);
        }

        const { failures } = await repositories.json();
        this.studentNumbersWithoutRepository = failures.map((failure) => failure.studentNumber);
        this.sentMessage = `Sent "${title}" to ${recipientCount - failures.length} of ${recipientCount} Student(s).`;
        await this.reloadSentAssignments();
      } catch (error) {
        this.sendError = error.message;
      } finally {
        this.sendStep = null;
      }
    },

    async init() {
      applyTheme(this.theme);
      this.$watch("view", () => queueMicrotask(observeReveals));
      try {
        if (EMBEDDED) {
          await this.connectToPlugin();
        } else {
          await completeSignIn();
          await this.loadAccount();
        }
      } catch (error) {
        this.error = error.message;
      } finally {
        this.loading = false;
        queueMicrotask(observeReveals);
      }
    },

    async loadAccount() {
      this.me = await fetchMe();
      // Someone with both roles starts on My Assignments; an Instructor alone has only the sent ones.
      this.sentOpen = !this.isStudent;
      if (this.isInstructor) {
        this.classGroups = await fetchClassGroups();
        await this.reloadSentAssignments();
      }
      if (this.isStudent) {
        this.assignments = await fetchStudentAssignments();
      }
      if (!EMBEDDED) {
        await this.reloadCourses();
      }
    },

    // The listener is in place before "ready" goes out, so the answer cannot be missed.
    async connectToPlugin() {
      const frameAncestors = (await getJson("/config.json")).frameAncestors;
      pluginOrigins = originsOf(frameAncestors);
      trustsWebview = frameAncestors.split(/\s+/).includes(WEBVIEW_SCHEME);
      // The webview's own origin is not in the list, so it is read from the browser. Only the
      // direct parent's origin is taken, and a message still has to come from window.parent.
      const parentOrigin = location.ancestorOrigins?.[0];
      if (isWebviewOrigin(parentOrigin)) {
        webviewOrigin = parentOrigin;
      }
      window.addEventListener("message", (event) => {
        if (event.source !== window.parent || !isAllowedOrigin(event.origin)) {
          return;
        }
        if (isWebviewOrigin(event.origin)) {
          webviewOrigin = event.origin;
        }
        if (event.data?.type === "token" && typeof event.data.accessToken === "string") {
          this.receiveToken(event.data.accessToken);
        }
      });
      sendToPlugin({ type: "ready" });
    },

    // A renewed token only replaces the old one, leaving whatever is open on the page alone.
    async receiveToken(token) {
      pluginToken = token;
      if (this.me) {
        return;
      }
      this.error = null;
      try {
        await this.loadAccount();
      } catch (error) {
        this.error = error.message;
      }
    },

    async signIn() {
      this.error = null;
      try {
        await startSignIn();
      } catch (error) {
        this.error = error.message;
      }
    },

    // Cognito also ends its own login session, which would otherwise sign the next person straight
    // back in. The mock keeps none, so its discovery document has no end_session_endpoint.
    async signOut() {
      sessionStorage.removeItem(TOKEN_KEY);
      const { clientId, end_session_endpoint: endSession } = await identityProvider().catch(() => ({}));
      if (endSession) {
        // Cognito's own parameters, and logout_uri has to be one of the client's sign-out URLs.
        location.assign(`${endSession}?${new URLSearchParams({ client_id: clientId, logout_uri: location.origin })}`);
        return;
      }
      this.me = null;
      this.error = null;
      this.classGroups = [];
      this.refreshFailures = [];
      this.courseName = "";
      this.title = "";
      this.sourceUrl = "";
      this.search = "";
      this.selected = [];
      this.sentMessage = null;
      this.sendError = null;
      this.studentNumbersWithoutRepository = [];
      this.assignments = [];
      this.sentAssignments = [];
      this.openedAssignment = null;
      this.browseError = null;
      this.preview = null;
      this.cloneCommand = null;
      this.copied = false;
      this.workError = null;
      this.expandedMine = null;
      this.expandedSent = null;
      this.open = null;
      this.view = "home";
      this.courses = [];
      this.myCourses = [];
      this.openedCourse = null;
      this.courseError = null;
      this.courseMessage = null;
      this.courseMarkdown = "";
      this.courseFileName = null;
      this.activeSection = null;
      this.courseClassGroups = [];
      this.updateCoursePreview();
      this.courseFormError = null;
      this.sshModal = false;
      this.sshMode = "wizard";
      this.sshStep = 1;
      this.copiedCmd = null;
      this.copiedKey = null;
      this.publicKey = "";
      this.keyMessage = null;
      this.keyError = null;
      this.keys = [];
      this.keysLoaded = false;
    },

    async refresh() {
      this.error = null;
      this.refreshing = true;
      try {
        const response = await callApi("/api/refresh", { method: "POST" });
        if (!response.ok) {
          throw new Error(`Refresh failed: Spring answered ${response.status}.`);
        }
        this.refreshFailures = (await response.json()).failures;
        this.classGroups = await fetchClassGroups();
        // Someone who has left no longer shows, so they could not be unticked.
        const present = this.classGroups.flatMap((classGroup) => classGroup.students.map((student) => student.sub));
        this.selected = this.selected.filter((sub) => present.includes(sub));
        const names = this.classGroups.map((classGroup) => classGroup.name);
        this.courseClassGroups = this.courseClassGroups.filter((name) => names.includes(name));
      } catch (error) {
        this.error = error.message;
      } finally {
        this.refreshing = false;
      }
    },
  }));
});

async function startSignIn() {
  const { clientId, authorization_endpoint: authorizationEndpoint } = await identityProvider();

  const state = randomString();
  const codeVerifier = randomString();
  sessionStorage.setItem(PENDING_SIGN_IN_KEY, JSON.stringify({ state, codeVerifier }));

  const url = new URL(authorizationEndpoint);
  url.search = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: REDIRECT_URI,
    scope: "openid email profile",
    state,
    code_challenge: await challengeOf(codeVerifier),
    code_challenge_method: "S256",
  });
  location.assign(url);
}

// The identity provider sends the browser back here, with a code or an error in the query.
async function completeSignIn() {
  const params = new URLSearchParams(location.search);
  if (!params.has("code") && !params.has("error")) {
    return;
  }
  const pending = JSON.parse(sessionStorage.getItem(PENDING_SIGN_IN_KEY));
  sessionStorage.removeItem(PENDING_SIGN_IN_KEY);
  history.replaceState(null, "", location.pathname);

  if (params.has("error")) {
    throw new Error(`Sign-in failed: ${params.get("error_description") ?? params.get("error")}`);
  }
  if (pending?.state !== params.get("state")) {
    throw new Error("Sign-in failed: the answer does not belong to this tab. Please try again.");
  }

  const { clientId, token_endpoint: tokenEndpoint } = await identityProvider();
  const response = await fetch(tokenEndpoint, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      client_id: clientId,
      code: params.get("code"),
      redirect_uri: REDIRECT_URI,
      code_verifier: pending.codeVerifier,
    }),
  });
  if (!response.ok) {
    throw new Error(`Sign-in failed: the identity provider answered ${response.status}.`);
  }
  sessionStorage.setItem(TOKEN_KEY, (await response.json()).access_token);
}

function currentToken() {
  return EMBEDDED ? pluginToken : sessionStorage.getItem(TOKEN_KEY);
}

// Who may embed this page is also who may talk to it. A CSP source that is not one exact origin,
// such as a wildcard or a bare host, cannot be compared with the origin of a message, so it counts
// for nothing here. Such a source parses to the origin "null", which postMessage refuses as a target.
function originsOf(frameAncestors) {
  return frameAncestors.split(/\s+/).flatMap((source) => {
    if (source === "'self'") {
      return [location.origin];
    }
    const origin = URL.canParse(source) ? new URL(source).origin : "null";
    return origin !== "null" && !source.includes("*") ? [origin] : [];
  });
}

function isWebviewOrigin(origin) {
  return typeof origin === "string" && origin.startsWith(`${WEBVIEW_SCHEME}//`);
}

function isAllowedOrigin(origin) {
  return pluginOrigins.includes(origin) || (trustsWebview && isWebviewOrigin(origin));
}

// Goes only to a parent on an allowed origin: the browser drops it for any other.
function sendToPlugin(message) {
  const targets = trustsWebview && webviewOrigin ? [...pluginOrigins, webviewOrigin] : pluginOrigins;
  targets.forEach((origin) => window.parent.postMessage(message, origin));
}

// A README is pushed by anyone, so its HTML is made harmless before it is shown.
function renderMarkdown(text) {
  return DOMPurify.sanitize(marked.parse(text ?? ""));
}

async function fetchMe() {
  const token = currentToken();
  if (!token) {
    return null;
  }
  const response = await fetch("/api/me", { headers: { Authorization: `Bearer ${token}` } });
  if (response.status === 401) {
    // Expired or no longer accepted: back to the sign-in button, or to waiting for the plugin. A
    // renewed token may have arrived during this request, and that one is still good.
    if (pluginToken === token) {
      pluginToken = null;
    }
    sessionStorage.removeItem(TOKEN_KEY);
    return null;
  }
  if (!response.ok) {
    throw new Error(`Spring answered ${response.status}.`);
  }
  return response.json();
}

function fetchClassGroups() {
  return fetchList("/api/class-groups", "classGroups");
}

function fetchSentAssignments() {
  return fetchList("/api/assignments", "assignments");
}

function fetchStudentAssignments() {
  return fetchList("/api/student/assignments", "assignments");
}

// A list from Spring. Someone Refresh has not added to the database yet is refused, and simply
// has nothing to show so far.
async function fetchList(path, field) {
  const response = await callApi(path);
  if (response.status === 403) {
    return [];
  }
  if (!response.ok) {
    throw new Error(`Spring answered ${response.status}.`);
  }
  return (await response.json())[field];
}

function callApi(path, options = {}) {
  return fetch(path, { ...options, headers: { ...options.headers, Authorization: `Bearer ${currentToken()}` } });
}

// Spring explains what it refuses in `detail`, though Spring Security's own refusals have no body.
async function reasonFrom(response) {
  const body = await response.json().catch(() => null);
  return body?.detail ?? `Spring answered ${response.status}.`;
}

async function identityProvider() {
  const { issuer, clientId } = await getJson("/config.json");
  return { clientId, ...(await getJson(`${issuer}/.well-known/openid-configuration`)) };
}

async function getJson(url) {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`${url} answered ${response.status}.`);
  }
  return response.json();
}

function randomString() {
  return base64Url(crypto.getRandomValues(new Uint8Array(32)));
}

async function challengeOf(codeVerifier) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(codeVerifier));
  return base64Url(new Uint8Array(digest));
}

function base64Url(bytes) {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
