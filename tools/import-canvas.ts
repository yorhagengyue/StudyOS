// StudyOS importer for an existing local course export. Uses the fictional sample by default.
// Run with bun tools/import-canvas.ts. No school login or network access is needed.
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { extname, join, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "..");
const args = process.argv.slice(2);
const opt = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const FROM = resolve(opt("from") ?? join(ROOT, "sample"));
const OUT = resolve(opt("out") ?? join(ROOT, "data", "workspace"));
const demo = JSON.parse(readFileSync(resolve(opt("config") ?? join(FROM, "config.json")), "utf8"));
const EXTRACT = resolve(opt("extract") ?? join(FROM, "extract"));
demo.student.name ??= demo.student.id;
const M = join(FROM, "state", "materials");

function readJson<T>(path: string, fallback: T): T {
  if (!existsSync(path)) return fallback;
  try {
    return JSON.parse(readFileSync(path, "utf8")) as T;
  } catch {
    return fallback;
  }
}
function writeJson(path: string, value: unknown): void {
  writeFileSync(path, JSON.stringify(value, null, 2) + "\n", "utf8");
}
const safe = (id: string) => id.replace(/[^a-zA-Z0-9_-]/g, "_");

const TYPES: Record<string, string> = { 官方大纲: "outline", 页面: "page", 文件: "file", 测验: "quiz", 作业: "assignment", 公告: "announcement", 讨论主题: "discussion", 外部内容: "external" };

type Item = { id: string; type: string; title: string; week?: number; chars?: number; file?: { name: string; stored: string; size: number; ext: string; text: boolean } };
type Section = { title: string; week?: number; items: Item[] };

function weekFromTitle(title: string): number | undefined {
  const m = /^\s*(?:Week|Module|Wk)\s*0*(\d{1,2})\b/i.exec(title);
  return m ? Number(m[1]) : undefined;
}

/** INDEX.md 是程序生成的：每个「## 节」下面一张表，每行「| `id` | 类型 | 标题 | 状态 |」。 */
function parseIndex(code: string): Section[] {
  const lines = readFileSync(join(FROM, "courses", code, "INDEX.md"), "utf8").split(/\r?\n/);
  const sections: Section[] = [];
  let current: Section | undefined;
  for (const line of lines) {
    if (line.startsWith("## ")) {
      current = { title: line.slice(3).trim(), items: [] };
      sections.push(current);
      continue;
    }
    if (!current || !line.startsWith("| `")) continue;
    const cells = line.replace(/^\|\s*/, "").replace(/\s*\|\s*$/, "").split(" | ");
    if (cells.length < 4) continue;
    const id = cells[0].replace(/`/g, "").trim();
    const type = TYPES[cells[1].trim()] ?? "other";
    const title = cells.slice(2, -1).join(" | ").trim();
    current.items.push({ id, type, title });
  }
  return sections;
}

/** bundle/<课>/part-N.txt：每份资料以「===== id: … | 类型 | 标题 =====」开头。返回 id → 文字。 */
function parseBundle(code: string): Map<string, string> {
  const dir = join(M, "bundle", code);
  const out = new Map<string, string>();
  if (!existsSync(dir)) return out;
  const parts = readdirSync(dir)
    .filter((n) => /^part-\d+\.txt$/.test(n))
    .sort((a, b) => Number(a.match(/\d+/)![0]) - Number(b.match(/\d+/)![0]));
  for (const part of parts) {
    const text = readFileSync(join(dir, part), "utf8");
    const marks = [...text.matchAll(/^===== id: (.+?) \| .+? \| .*? =====\s*$/gm)];
    marks.forEach((m, i) => {
      const start = m.index! + m[0].length;
      const end = i + 1 < marks.length ? marks[i + 1].index! : text.length;
      const id = m[1].trim();
      // 一份太长的资料会被分到几个 part 里，接起来。
      out.set(id, ((out.get(id) ?? "") + text.slice(start, end)).trim());
    });
  }
  return out;
}

const ALLOWED = new Set(["p", "br", "strong", "em", "b", "i", "u", "ul", "ol", "li", "table", "thead", "tbody", "tr", "td", "th", "h1", "h2", "h3", "h4", "h5", "h6", "a", "span", "div", "blockquote", "hr", "sup", "sub", "pre", "code"]);
/** 课程平台给的 HTML 只留排版用的标签：脚本、样式、图片、内嵌页都去掉，链接只留 http(s) 的并且开新窗口。 */
function sanitize(html: string | null | undefined): string {
  if (!html) return "";
  return html
    .replace(/<(script|style|iframe|object|svg)\b[\s\S]*?<\/\1\s*>/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<\/?([a-zA-Z][a-zA-Z0-9]*)\b([^>]*)>/g, (whole, tag: string, attrs: string) => {
      const t = tag.toLowerCase();
      if (!ALLOWED.has(t)) return "";
      if (whole.startsWith("</")) return `</${t}>`;
      if (t === "a") {
        const href = /\bhref\s*=\s*"(https?:\/\/[^"<>]*)"/i.exec(attrs)?.[1];
        return href ? `<a href="${href}" target="_blank" rel="noopener noreferrer">` : "<a>";
      }
      if (t === "td" || t === "th") {
        const col = /\bcolspan\s*=\s*"?(\d{1,2})/i.exec(attrs)?.[1];
        const row = /\browspan\s*=\s*"?(\d{1,2})/i.exec(attrs)?.[1];
        return `<${t}${col ? ` colspan="${col}"` : ""}${row ? ` rowspan="${row}"` : ""}>`;
      }
      return `<${t}>`;
    })
    .trim();
}

// ---- 周次和日期 ----
const DAY = 86400000;
const week1 = Date.parse(`${demo.term.week1}T00:00:00Z`);
/** 第 n 周的周一（按日期算，不带时区）。期中假那一周不算周次。 */
function weekMonday(n: number): string {
  const skip = n > demo.term.breakAfterWeek ? demo.term.breakWeeks : 0;
  return new Date(week1 + (n - 1 + skip) * 7 * DAY).toISOString().slice(0, 10);
}
const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);

type CalEvent = {
  id: string;
  course: string;
  title: string;
  kind: string;
  allDay: boolean;
  start?: string; // 带时间的：UTC 的 ISO
  end?: string | null;
  startDate?: string; // 整天的：当地日期
  endDate?: string;
  week?: number | null;
  weekOnly?: boolean;
  weight?: string | null;
  note?: string;
  location?: string;
  conflict?: boolean;
  assignment?: string; // 课程里那条作业的 id（assignment:123）
  section?: number; // 这一周的资料在课程页的第几节
  links: { submit?: string; page?: string };
  files: string[]; // file:123
  sources: { where: string; ref: string; quote: string }[];
};

const summary: any[] = [];
const calendar: CalEvent[] = [];
mkdirSync(join(OUT, "courses"), { recursive: true });

for (const code of Object.keys(demo.courses)) {
  if (!/^[a-zA-Z0-9_-]+$/.test(code)) throw new Error("Invalid course code");
  const raw = join(M, "raw", code);
  const dir = join(OUT, "courses", code);
  for (const sub of ["files", "text", "items"]) mkdirSync(join(dir, sub), { recursive: true });

  const info = readJson<any>(join(raw, "course.json"), {});
  const texts = parseBundle(code);
  const sections = parseIndex(code);

  // 原件：files/<课>/<编号>-<指纹>-<原名>
  const stored = new Map<string, { stored: string; name: string }>();
  const filesDir = join(M, "files", code);
  if (existsSync(filesDir)) {
    for (const name of readdirSync(filesDir)) {
      const m = /^(\d+)-[0-9a-f]+-(.*)$/.exec(name);
      if (m) stored.set(m[1], { stored: name, name: m[2] });
    }
  }

  let copied = 0;
  let fileCount = 0;
  const seen = new Set<string>();
  for (const section of sections) {
    const fixed = /^不在模块里的/.test(section.title) ? undefined : weekFromTitle(section.title);
    if (fixed) section.week = fixed;
    let running: number | undefined;
    for (const item of section.items) {
      if (!/^不在模块里的/.test(section.title)) {
        if (fixed) item.week = fixed;
        else {
          if (item.type === "page") running = weekFromTitle(item.title) ?? (/^week/i.test(item.title) ? running : undefined);
          if (running && (item.type === "page" || item.type === "file")) item.week = running;
        }
      }
      if (item.type === "file") {
        const id = item.id.slice(5);
        if (!/^\d+$/.test(id)) continue;
        const src = stored.get(id);
        const textSrc = join(M, "text", code, `file_${id}.txt`);
        const hasText = existsSync(textSrc);
        if (src) {
          const from = join(filesDir, src.stored);
          const to = join(dir, "files", src.stored);
          if (!existsSync(to)) {
            copyFileSync(from, to);
            copied++;
          }
          item.file = { name: src.name, stored: src.stored, size: statSync(from).size, ext: extname(src.name).slice(1).toLowerCase(), text: hasText };
          if (!seen.has(id)) fileCount++;
        }
        if (hasText) {
          const to = join(dir, "text", `file_${id}.txt`);
          if (!existsSync(to)) copyFileSync(textSrc, to);
          item.chars = statSync(textSrc).size;
        }
        seen.add(id);
      } else {
        const text = texts.get(item.id);
        if (text) {
          writeFileSync(join(dir, "items", `${safe(item.id)}.txt`), text, "utf8");
          item.chars = text.length;
        }
      }
    }
  }

  // 作业、测验、公告
  const groups = readJson<any[]>(join(raw, "assignment_groups.json"), []);
  const groupOf = new Map(groups.map((g) => [g.id, g]));
  const assignments = readJson<any[]>(join(raw, "assignments.json"), []).map((a) => {
    const files = [...String(a.description ?? "").matchAll(/\/files\/(\d+)/g)].map((m) => m[1]).filter((id, i, all) => stored.has(id) && all.indexOf(id) === i);
    return {
      id: `assignment:${a.id}`,
      name: String(a.name ?? "").trim(),
      due: a.due_at ?? null,
      unlock: a.unlock_at ?? null,
      lock: a.lock_at ?? null,
      points: a.points_possible ?? null,
      types: a.submission_types ?? [],
      quiz: (a.submission_types ?? []).includes("online_quiz"),
      group: groupOf.get(a.assignment_group_id)?.name ?? null,
      groupWeight: groupOf.get(a.assignment_group_id)?.group_weight ?? null,
      submitUrl: a.html_url ?? null,
      html: sanitize(a.description),
      files: files.map((id) => `file:${id}`),
    };
  });
  const announcements = readJson<any[]>(join(raw, "announcements.json"), [])
    .map((n) => ({ id: `announcement:${n.id}`, title: String(n.title ?? "").trim(), postedAt: n.posted_at ?? null, author: n.user_name ?? null, url: n.html_url ?? null, html: sanitize(n.message) }))
    .sort((a, b) => String(b.postedAt).localeCompare(String(a.postedAt)));

  // 日历：先放 Canvas 字段里有的
  const mine: CalEvent[] = [];
  const byAssignment = new Map<string, CalEvent>();
  for (const a of assignments) {
    if (!a.due) continue;
    const event: CalEvent = {
      id: `${code}:${a.id}`,
      course: code,
      title: a.name,
      kind: a.quiz ? "quiz" : "assignment",
      allDay: false,
      start: a.due,
      end: null,
      assignment: a.id,
      links: { submit: a.submitUrl ?? undefined },
      files: a.files,
      sources: [{ where: "assignment-field", ref: a.id, quote: `due_at: ${a.due}` }],
    };
    mine.push(event);
    byAssignment.set(a.id, event);
  }
  for (const e of readJson<any[]>(join(raw, "calendar_events.json"), [])) {
    if (!e.start_at) continue;
    mine.push({
      id: `${code}:calendar:${e.id}`,
      course: code,
      title: String(e.title ?? "").trim(),
      kind: /consult|drop.?in/i.test(e.title ?? "") ? "consultation" : "class",
      allDay: Boolean(e.all_day),
      start: e.start_at,
      end: e.end_at ?? null,
      location: e.location_name ?? undefined,
      links: { page: e.html_url ?? undefined },
      files: [],
      sources: [{ where: "calendar", ref: String(e.id), quote: `${e.title} ${e.start_at}` }],
    });
  }

  // 再并进子代理从大纲和公告里读出来的
  // 两种文件名都认：<课>.events.json（只有日期和每周主题），<课>.json（另带备考用的事实：考试、章节、能练的题）。
  const extract = readJson<any>(join(EXTRACT, `${code}.events.json`), null) ?? readJson<any>(join(EXTRACT, `${code}.json`), null);
  let added = 0;
  let merged = 0;
  if (extract) {
    (extract.events ?? []).forEach((ev: any, i: number) => {
      const sources = (ev.sources ?? []).map((s: any) => ({ where: String(s.where ?? ""), ref: String(s.ref ?? ""), quote: String(s.quote ?? "").slice(0, 240) }));
      // 只来自 Canvas 日历的那些，上面已经放过了。
      if (sources.length && sources.every((s: any) => s.where === "calendar")) return;
      const aid = ev.assignment_id ? `assignment:${ev.assignment_id}` : undefined;
      const existing = aid ? byAssignment.get(aid) : undefined;
      if (existing) {
        existing.weight = ev.weight ?? existing.weight ?? null;
        existing.week = ev.week ?? existing.week ?? null;
        existing.note = ev.note || existing.note;
        existing.conflict = Boolean(ev.conflict);
        for (const s of sources) if (s.where !== "assignment-field") existing.sources.push(s);
        merged++;
        return;
      }
      const a = aid ? assignments.find((x) => x.id === aid) : undefined;
      const event: CalEvent = {
        id: `${code}:x:${i}`,
        course: code,
        title: String(ev.title ?? a?.name ?? "").trim(),
        kind: String(ev.kind ?? "other"),
        allDay: false,
        week: ev.week ?? null,
        weight: ev.weight ?? null,
        note: ev.note || undefined,
        conflict: Boolean(ev.conflict),
        assignment: a?.id,
        links: { submit: a?.submitUrl ?? undefined },
        files: a?.files ?? [],
        // 这一条的日期不是从作业页的截止时间来的（那个字段是空的），所以「作业页的截止时间」不算它的出处。
        sources: sources.filter((s: any) => s.where !== "assignment-field"),
      };
      const date = typeof ev.date === "string" ? ev.date : null;
      if (date && /T\d\d:\d\d/.test(date) && !ev.all_day) {
        // 和 Canvas 日历里同一时刻的那条是同一件事（公告里又说了一遍）：并进去，不另放一条。
        const instant = new Date(date).getTime();
        const same = mine.find((x) => !x.assignment && x.start && new Date(x.start).getTime() === instant);
        if (same) {
          if (same.kind === "class" && event.kind !== "other") same.kind = event.kind;
          same.note = event.note ?? same.note;
          for (const s of sources) if (s.where !== "calendar") same.sources.push(s);
          merged++;
          return;
        }
        event.start = new Date(date).toISOString();
        event.end = typeof ev.end === "string" && /T\d\d:\d\d/.test(ev.end) ? new Date(ev.end).toISOString() : null;
      } else if (date) {
        event.allDay = true;
        event.startDate = date.slice(0, 10);
        event.endDate = typeof ev.end === "string" ? ev.end.slice(0, 10) : date.slice(0, 10);
      } else if (typeof ev.week === "number" && ev.week >= 1 && ev.week <= demo.term.weeks) {
        // 只有周次：摆成那一周周一到周五的一条。
        event.allDay = true;
        event.weekOnly = true;
        event.startDate = weekMonday(ev.week);
        event.endDate = addDays(event.startDate, 4);
      } else {
        return; // 没有日期也没有周次的，日历上放不了；课程页的作业列表里有。
      }
      mine.push(event);
      added++;
    });
    // 每周讲什么
    for (const w of extract.weeks ?? []) {
      if (typeof w.week !== "number" || w.week < 1 || w.week > demo.term.weeks || !w.topic) continue;
      const sectionIndex = sections.findIndex((s) => s.week === w.week);
      const weekItems = sections.flatMap((s) => s.items).filter((it) => it.week === w.week && it.type === "file");
      mine.push({
        id: `${code}:week:${w.week}`,
        course: code,
        title: String(w.topic).trim(),
        kind: "topic",
        allDay: true,
        startDate: weekMonday(w.week),
        endDate: weekMonday(w.week),
        week: w.week,
        note: (w.activities ?? []).join(" · ") || undefined,
        section: sectionIndex >= 0 ? sectionIndex : undefined,
        links: {},
        files: weekItems.slice(0, 12).map((it) => it.id),
        sources: [{ where: String(w.source ?? "outline"), ref: "outline", quote: `Week ${String(w.week).padStart(2, "0")} | ${String(w.topic).slice(0, 200)}` }],
      });
    }
  }
  // 设定里写明的期末考时间（课程平台上没写、从学校公开的考试时间表查到的）：资料里没有日期的那一条用它补上，出处照写。
  const fixed = demo.exams?.[code];
  const final = extract?.exam?.final;
  if (fixed) {
    const source = { where: String(fixed.source?.where ?? "timetable"), ref: String(fixed.source?.ref ?? ""), quote: String(fixed.source?.quote ?? "") };
    let ev = mine.find((x) => x.kind === "exam" && /final/i.test(x.title));
    if (!ev) {
      ev = { id: `${code}:final`, course: code, title: "Final examination", kind: "exam", allDay: false, weight: final?.weight ?? null, links: {}, files: [], sources: [] };
      mine.push(ev);
    }
    let used = false;
    if (!ev.start) {
      ev.allDay = false;
      ev.weekOnly = false;
      delete ev.startDate;
      delete ev.endDate;
      ev.start = new Date(fixed.start).toISOString();
      used = true;
    }
    if (!ev.end && fixed.end) {
      ev.end = new Date(fixed.end).toISOString();
      used = true;
    }
    if (used) ev.sources.push(source);
    if (final) {
      let patched = false;
      if (!final.date) {
        final.date = fixed.start;
        patched = true;
      }
      if (!final.end && fixed.end) {
        final.end = fixed.end;
        patched = true;
      }
      if (patched) (final.sources ??= []).push(source);
    }
  }
  calendar.push(...mine);
  // 备考用的事实（读资料的子代理抽的，每条带出处）：课程页和这门课的 bot 都用。
  if (extract?.exam) writeJson(join(dir, "exam.json"), { exam: extract.exam, grading: extract.grading ?? [], topics: extract.topics ?? [], practice: extract.practice ?? [], conflicts: extract.conflicts ?? [], not_found: extract.not_found ?? [], unread: extract.unread ?? [] });

  const outline = texts.get("outline") ?? "";
  if (outline) writeFileSync(join(dir, "items", "outline.txt"), outline, "utf8");
  const course = {
    code,
    name: String(info.name ?? code).replace(new RegExp(`^${code}\\s*`), ""),
    fullName: info.name ?? code,
    short: demo.courses[code].short,
    color: demo.courses[code].color,
    shape: demo.courses[code].shape,
    tools: demo.courses[code].tools,
    timezone: info.time_zone ?? demo.timezone,
    start: info.start_at ?? null,
    end: info.end_at ?? null,
    grading: groups.map((g) => ({ name: g.name, weight: g.group_weight })),
    weeks: (extract?.weeks ?? []).map((w: any) => ({ week: w.week, topic: w.topic, activities: w.activities ?? [] })),
    sections,
  };
  writeJson(join(dir, "course.json"), course);
  writeJson(join(dir, "assignments.json"), assignments);
  writeJson(join(dir, "announcements.json"), announcements);
  summary.push({
    code,
    name: course.name,
    short: course.short,
    color: course.color,
    shape: course.shape,
    tools: course.tools,
    counts: { sections: sections.length, items: sections.reduce((n, s) => n + s.items.length, 0), files: fileCount, assignments: assignments.length, dated: assignments.filter((a) => a.due).length, announcements: announcements.length, events: mine.length },
  });
  console.log(`${code}：${sections.length} 节，${fileCount} 个文件（新拷 ${copied}），${assignments.length} 个作业，日历 ${mine.length} 条（子代理补 ${added}，并进作业 ${merged}）${extract ? "" : "；还没有 extract 的结果"}`);
}

calendar.sort((a, b) => String(a.start ?? a.startDate).localeCompare(String(b.start ?? b.startDate)));
writeJson(join(OUT, "calendar.json"), calendar);
writeJson(join(OUT, "workspace.json"), {
  student: { id: demo.student.id, name: demo.student.name },
  source: { kind: "canvas", label: "Canvas", note: demo.sourceNote ?? "Imported from a local course export.", importedAt: new Date().toISOString() },
  today: demo.today ?? null,
  timezone: demo.timezone,
  term: demo.term,
  courses: summary,
});
console.log(`写好了：${OUT}，日历一共 ${calendar.length} 条。`);
