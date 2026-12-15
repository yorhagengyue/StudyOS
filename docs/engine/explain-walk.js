// StudyOS graph lesson renderer. The player supplies the clock and the captions.
// A full state per step makes a backward seek independent of playback history.
(() => {
  "use strict";
  const MO = window.EXPLAIN_MOTION;
  const I18N = window.I18N || null;
  const t = I18N ? I18N.t : (zh, en) => en || zh;
  const EN = !I18N || I18N.lang === "en";
  const pick = (p) => (p && typeof p === "object" ? String((EN ? p.en : null) ?? p.zh ?? "") : p == null ? "" : String(p));

  // ---------- 时间和缓动（explain-solve.js） ----------
  const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
  const lerp = (a, b, k) => a + (b - a) * k;
  const seg = (tt, a, b) => clamp((tt - a) / (b - a));
  const ease = (k) => k * k * (3 - 2 * k);

  // ---------- 颜色：和 explain-solve.js 的 THEMES 一样 ----------
  const THEMES = {
    light: { bg: "#ffffff", text: "#1a2032", sub: "#5a6377", teal: "#2a44a8", tealD: "#aab6e3", amber: "#b23a33", rule: "#dbe0ea", dim: "#9aa1b0", bgv: [255, 255, 255], ink: [26, 32, 50], acc: [42, 68, 168], red: [178, 58, 51], grey: [154, 161, 176], subv: [90, 99, 119], faint: 1 },
    dark: { bg: "#0a0a0a", text: "#f5f5f5", sub: "#a5a5a5", teal: "#4d9bff", tealD: "#284b78", amber: "#ff6463", rule: "#3e3e3e", dim: "#898989", bgv: [10, 10, 10], ink: [245, 245, 245], acc: [77, 155, 255], red: [255, 100, 99], grey: [137, 137, 137], subv: [165, 165, 165], faint: 2.2 },
  };
  let COL = THEMES.light;
  const rgba = (v, a) => `rgba(${v[0]}, ${v[1]}, ${v[2]}, ${a})`;
  const ACC = (a = 1) => rgba(COL.acc, a);
  const RED = (a = 1) => rgba(COL.red, a);
  const lift = (a) => clamp(a + (COL.faint - 1) * a * (1 - a) * (1 - a));
  const FA = (a) => ACC(lift(a));
  const mixv = (A, B, k) => A.map((v, i) => v + (B[i] - v) * clamp(k));
  const css = (v) => `rgb(${v.map(Math.round).join(", ")})`;
  const inkAcc = (k) => css(mixv(COL.ink, COL.acc, k));
  const inkGrey = (k) => css(mixv(COL.ink, COL.grey, k));
  const GREY = 0.62; // 讲过的、退下去的字有多灰

  // ---------- 字 ----------
  const FACE = '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  const MONO = 'Consolas, "Cascadia Mono", "Courier New", "Microsoft YaHei", monospace';
  const r1 = (n) => Math.round(n * 10) / 10;
  const font = (size, weight = 400) => `${weight} ${r1(size)}px ${FACE}`;
  const fontM = (size, weight = 400) => `${weight} ${r1(size)}px ${MONO}`;
  const WIDTHS = new Map();
  /** 一段字有多宽（记着，不重复量）。 */
  function tw(c, s, f) {
    const key = `${f}\u0001${s}`;
    let w = WIDTHS.get(key);
    if (w === undefined) {
      c.save();
      c.font = f;
      w = c.measureText(s).width;
      c.restore();
      if (WIDTHS.size > 30000) WIDTHS.clear();
      WIDTHS.set(key, w);
    }
    return w;
  }
  function put(c, s, x, y, f, color, align = "left") {
    c.font = f;
    c.fillStyle = color;
    c.textAlign = align;
    c.textBaseline = "alphabetic";
    c.fillText(s, x, y);
  }
  /** 讲稿里的两种记号：*字* 是蓝色强调，~字~ 是红线划掉。拆成一段一段：{ t, k }，k 是 0 平常、1 蓝、2 划掉。 */
  const RICH = new Map();
  function rich(s) {
    const str = String(s ?? "");
    let r = RICH.get(str);
    if (r) return r;
    r = [];
    let last = 0;
    for (const m of str.matchAll(/\*([^*\n]+)\*|~([^~\n]+)~/g)) {
      if (m.index > last) r.push({ t: str.slice(last, m.index), k: 0 });
      r.push(m[1] != null ? { t: m[1], k: 1 } : { t: m[2], k: 2 });
      last = m.index + m[0].length;
    }
    if (last < str.length) r.push({ t: str.slice(last), k: 0 });
    r.plain = r.map((q) => q.t).join("");
    if (RICH.size > 5000) RICH.clear();
    RICH.set(str, r);
    return r;
  }
  /** 一行带记号的字，可以从左到右写出来（explain-solve.js 的 written，多认了颜色和红线）。
      o：size、weight、mono、align、color（平常的字）、paint(k)（别的记号各是什么颜色）、k（写出来几成）、from（前面已经有的字数，不用再写）。返回宽。 */
  function runs(c, rs, x, y, o) {
    const f = (o.mono ? fontM : font)(o.size, o.weight ?? 400);
    const plain = rs.plain;
    const W = tw(c, plain, f);
    const k = o.k ?? 1;
    const from = Math.min(o.from ?? 0, plain.length);
    if ((k <= 0 && from <= 0) || !plain) return W;
    const x0 = o.align === "center" ? x - W / 2 : o.align === "right" ? x - W : x;
    c.save();
    c.font = f;
    c.textAlign = "left";
    c.textBaseline = "alphabetic";
    const base = c.globalAlpha;
    const fromW = from > 0 ? tw(c, plain.slice(0, from), f) : 0;
    const soft = o.size * 0.9;
    const head = k >= 1 ? Infinity : fromW + k * (W - fromW + soft);
    let n = 0;
    for (const r of rs) {
      const a = tw(c, plain.slice(0, n), f);
      const b = tw(c, plain.slice(0, n + r.t.length), f);
      c.fillStyle = (o.paint && o.paint(r.k)) || (r.k === 1 ? COL.teal : r.k === 2 ? COL.dim : (o.color ?? COL.text));
      if (head >= b + soft) {
        c.globalAlpha = base;
        c.fillText(r.t, x0 + a, y);
      } else if (head > a) {
        for (let j = 0; j < r.t.length; j++) {
          const at = tw(c, plain.slice(0, n + j), f);
          const cw = tw(c, plain.slice(0, n + j + 1), f) - at;
          const al = n + j < from ? 1 : clamp((head - at - cw / 2) / soft);
          if (al <= 0.003) break;
          c.globalAlpha = base * al;
          c.fillText(r.t[j], x0 + at, y);
        }
      }
      if (r.k === 2) {
        // 一道红线划过去（explain-solve.js 划掉一项的那一道）
        const kk = clamp((Math.min(head, b + 6) - a) / Math.max(1, b - a + 6));
        if (kk > 0) {
          c.globalAlpha = base;
          c.strokeStyle = RED(0.85);
          c.lineWidth = Math.max(3, o.size * 0.08);
          c.lineCap = "round";
          c.beginPath();
          c.moveTo(x0 + a - 3, y - o.size * 0.32);
          c.lineTo(x0 + a - 3 + (b - a + 6) * kk, y - o.size * 0.32);
          c.stroke();
        }
      }
      n += r.t.length;
    }
    c.restore();
    return W;
  }
  /** 带记号的一段字折成几行。每行是一串 { t, k }，带 plain 和 start（这一行从整段的第几个字开始）。 */
  function wrapRich(c, s, f, maxW) {
    const src = rich(s);
    const lines = [];
    let cur = [];
    let plain = "";
    let start = 0;
    let seen = 0;
    const flush = () => {
      const trimmed = plain.replace(/\s+$/, "");
      if (cur.length) {
        const drop = plain.length - trimmed.length;
        if (drop) cur[cur.length - 1] = { ...cur[cur.length - 1], t: cur[cur.length - 1].t.slice(0, Math.max(0, cur[cur.length - 1].t.length - drop)) };
        const line = cur.filter((q) => q.t);
        line.plain = trimmed;
        line.start = start;
        lines.push(line);
      }
      cur = [];
      plain = "";
    };
    for (const r of src) {
      for (const w of r.t.match(/[A-Za-z0-9.,'’“”()\-:;!?$/%°=+×−<>[\]_]+ ?|./g) || []) {
        if (plain && tw(c, (plain + w).replace(/\s+$/, ""), f) > maxW && !"，。、：；？！」）".includes(w[0])) {
          flush();
          start = seen;
          if (!w.trim()) {
            seen += w.length;
            start = seen;
            continue;
          }
        }
        if (cur.length && cur[cur.length - 1].k === r.k) cur[cur.length - 1] = { t: cur[cur.length - 1].t + w, k: r.k };
        else cur.push({ t: w, k: r.k });
        plain += w;
        seen += w.length;
      }
    }
    flush();
    return lines;
  }
  /** 带子：很浅的蓝底，左边一道深色的小竖条（explain-solve.js 的 band）。 */
  function band(c, x, y, w, h, a) {
    if (a <= 0.003) return;
    c.save();
    c.fillStyle = FA(0.065 * a);
    c.beginPath();
    c.roundRect(x, y, w, h, 16);
    c.fill();
    c.fillStyle = ACC(0.9 * a);
    c.beginPath();
    c.roundRect(x, y + h * 0.22, 5, h * 0.56, 2.5);
    c.fill();
    c.restore();
  }
  /** 竖着的带子（压在矩阵的一列上）：同样的浅蓝底，小条在上头。 */
  function vband(c, x, y, w, h, a) {
    if (a <= 0.003) return;
    c.save();
    c.fillStyle = FA(0.065 * a);
    c.beginPath();
    c.roundRect(x, y, w, h, 16);
    c.fill();
    c.fillStyle = ACC(0.9 * a);
    c.beginPath();
    c.roundRect(x + w * 0.22, y, w * 0.56, 5, 2.5);
    c.fill();
    c.restore();
  }
  /** 框出来的一格：蓝色的细圆角框。 */
  function frame(c, q, a) {
    if (a <= 0.003) return;
    c.save();
    c.globalAlpha *= a;
    c.strokeStyle = COL.teal;
    c.lineWidth = 3.5;
    c.beginPath();
    c.roundRect(q[0], q[1], q[2], q[3], 10);
    c.stroke();
    c.restore();
  }
  const mixq = (a, b, k) => [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k), lerp(a[3], b[3], k)];

  // ---------- 画幅 ----------
  // 横的 1920 × 1080 是本来的样子：电脑上、手机横过来、渲染成视频都是它。
  // 手机竖着拿的时候换成一块竖的（setFormat 给一个高）：宽 1080，高跟着舞台的长宽比走；同一个场景从上到下排（layoutScene 里 TALL 的那一支），
  // 字的大小还是那几个数，但一屏的宽只有 1080 个单位，所以同样的字在手机上比把横画面缩进来大将近一倍。
  let W = 1920;
  let H = 1080;
  let TALL = false;
  const AREA = { x0: 60, x1: 1860, y0: 40, y1: 922 };
  const SUB = { size: 44, y: 1012, lead: 58, maxW: 1700 };
  /** 换画幅。tall 是竖画幅的高（0 或者不给：横的）。换了以后要重新排版（plan）。返回是不是真的变了。 */
  function setFormat(tall) {
    const h = tall ? Math.round(tall) : 0;
    if (h ? TALL && H === h : !TALL) return false;
    TALL = !!h;
    W = h ? 1080 : 1920;
    H = h || 1080;
    // 竖的：两边各留 40；字幕在最底下，留出三行的地方（一行 22 个字上下，讲稿里最长的两行出头）
    Object.assign(AREA, h ? { x0: 40, x1: 1040, y0: 36, y1: h - 200 } : { x0: 60, x1: 1860, y0: 40, y1: 922 });
    Object.assign(SUB, h ? { y: h - 96, maxW: 1000 } : { y: 1012, maxW: 1700 });
    return true;
  }

  // Captions are rendered as accessible HTML in this player.
  const GAP = 0.35;
  function timeline(lesson, voice) {
    let at = 0;
    const cue = lesson.steps.map((s) => {
      const say = pick(s.say);
      const cap = say ? "" : pick(s.cap);
      const hold = Number(s.hold);
      const extra = Number.isFinite(hold) && hold > 0 ? hold : 0;
      let d;
      let tail = 0;
      let file = "";
      let voiced = 0;
      if (say) {
        const e = voice ? voice.entry(say) : null;
        if (e && e.seconds > 0) {
          voiced = e.seconds;
          file = e.file || "";
          d = voiced;
          tail = voice.gap + extra;
        } else {
          const n = [...say.replace(/\s+/g, "")].length;
          d = Math.max(2.6, 1 + n * (EN ? 0.062 : 0.2));
          tail = GAP + extra;
        }
      } else d = extra || 2;
      const one = { id: s.id, a: at, d, b: at + d + tail, text: say || cap, say, voiced, file, kind: s.kind || "" };
      at = one.b;
      return one;
    });
    return {
      n: cue.length,
      total: at,
      cue,
      idx(tt) {
        let lo = 0;
        let hi = cue.length - 1;
        while (lo < hi) {
          const mid = (lo + hi + 1) >> 1;
          if (cue[mid].a <= tt) lo = mid;
          else hi = mid - 1;
        }
        return lo;
      },
    };
  }

  // =====================================================================================
  // 排版：每个场景算一次。每样东西先报自己要多大（s 是放大几倍，tight 是行距收几成），再由栏来摆。
  // =====================================================================================
  const WIDGETS = ["stem", "graph", "adj", "matrix", "box", "out", "table", "code", "lines"];
  const adjText = (s) => (/,/.test(String(s)) ? `(${String(s).trim()})` : String(s));

  /** 这个场景的各步里用到的东西最多有多少（容器最多几格、表最多几行、点旁边的数最长是什么）。 */
  function usage(rs) {
    const use = { tags: new Map(), rings: new Set(), boxes: [], outs: new Set(), outLen: 0, rows: 0, cells: [], shown: new Set() };
    for (const r of rs) {
      for (const n of r.show) use.shown.add(n);
      const st = r.st;
      for (const id of st.ring || []) use.rings.add(String(id));
      for (const [id, v] of Object.entries(st.tag || {})) {
        const s = String(v);
        if (!((use.tags.get(id) || "").length >= s.length)) use.tags.set(id, s);
      }
      if (Array.isArray(st.box)) use.boxes.push(st.box);
      if (Array.isArray(st.out)) {
        use.outLen = Math.max(use.outLen, st.out.length);
        for (const o of st.out) use.outs.add(String(o));
      }
      const rows = (st.table && st.table.rows) || [];
      use.rows = Math.max(use.rows, rows.length);
      for (const row of rows) (row || []).forEach((cell, k) => (use.cells[k] ||= new Set()).add(rich(cell).plain));
    }
    return use;
  }

  const GEOM = {
    stem(c, d, use, s, tight, maxW) {
      const size = 36 * s;
      const f = font(size, 400);
      const lines = wrapRich(c, d.text, f, maxW);
      const lead = size * 1.42;
      return { w: Math.max(0, ...lines.map((l) => tw(c, l.plain, f))), h: lines.length * lead, size, lead, lines, plain: rich(d.text).plain };
    },
    adj(c, d, use, s, tight) {
      const size = 38 * s;
      const rows = d.rows || [];
      const pitch = lerp(54, 44, tight) * s;
      const titleH = d.title ? lerp(56, 48, tight) * s : 0;
      const fv = font(size, 600);
      const fe = font(size, 400);
      const vW = Math.max(30 * s, ...rows.map((r) => tw(c, String(r.v), fv)));
      const colW = Math.max(40 * s, ...rows.flatMap((r) => (r.to || []).map((x) => tw(c, adjText(x), fe)))) + 30 * s;
      const most = Math.max(1, ...rows.map((r) => (r.to || []).length));
      const barX = vW + 22 * s;
      const x0 = barX + 24 * s;
      const index = new Map(rows.map((r, k) => [String(r.v), k]));
      const g = { w: Math.max(x0 + most * colW - 30 * s, d.title ? tw(c, d.title, font(size, 600)) : 0), h: titleH + rows.length * pitch, size, pitch, titleH, vW, colW, barX, x0, index, s };
      g.rowY = (k) => g.y + titleH + k * pitch;
      g.row = (v) => (index.has(String(v)) ? [g.x - 12 * s, g.rowY(index.get(String(v))) + 3, g.w + 24 * s, pitch - 6] : null);
      g.cell = (v, j) => {
        const k = index.get(String(v));
        const to = k == null ? null : (rows[k].to || [])[j];
        if (to == null) return null;
        return [g.x + x0 + j * colW - 10 * s, g.rowY(k) + 5, tw(c, adjText(to), fe) + 20 * s, pitch - 10];
      };
      return g;
    },
    matrix(c, d, use, s, tight) {
      const size = 36 * s;
      const labels = (d.labels || []).map(String);
      const fl = font(size, 600);
      // 格子里是三位数（距离表）时，列按最宽的那一格放宽；一两个字的格子照旧
      const base = lerp(64, 54, tight) * s;
      const widest = Math.max(0, ...(d.cells || []).flat().map((t) => tw(c, String(t), fl)));
      const cw = widest > base - 12 * s ? widest + 26 * s : base;
      const ch = lerp(54, 46, tight) * s;
      const labW = Math.max(30 * s, ...labels.map((l) => tw(c, l, fl))) + 26 * s;
      const rowT = d.rowTitle ? tw(c, d.rowTitle, font(size, 500)) + 18 * s : 0;
      const colT = d.colTitle ? lerp(50, 44, tight) * s : 0;
      const index = new Map(labels.map((l, k) => [l, k]));
      const g = { w: rowT + labW + labels.length * cw, h: colT + ch + labels.length * ch, size, cw, ch, labW, rowT, colT, labels, index, s };
      g.cx = (k) => g.x + rowT + labW + k * cw;
      g.cy = (k) => g.y + colT + ch + k * ch;
      g.row = (l) => (index.has(String(l)) ? [g.x + rowT - 6 * s, g.cy(index.get(String(l))) + 2, labW + labels.length * cw + 6 * s, ch - 4] : null);
      g.col = (l) => (index.has(String(l)) ? [g.cx(index.get(String(l))) + 2, g.y + colT + 2, cw - 4, ch + labels.length * ch - 2] : null);
      g.cell = (a, b) => (index.has(String(a)) && index.has(String(b)) ? [g.cx(index.get(String(b))) + 5, g.cy(index.get(String(a))) + 4, cw - 10, ch - 8] : null);
      return g;
    },
    box(c, d, use, s, tight, maxW) {
      const size = 42 * s;
      const small = 36 * s;
      const cellH = lerp(76, 70, tight) * s;
      const gap = 10 * s;
      const rowGap = 10 * s;
      const titleH = d.title ? lerp(54, 46, tight) * s : 0;
      const ends = d.ends || [];
      const fEnd = font(small, 400);
      const lead = ends[0] ? tw(c, ends[0], fEnd) + 16 * s : 0;
      const tail = ends[1] ? tw(c, ends[1], fEnd) + 16 * s : 0;
      const g = { size, small, cellH, gap, rowGap, titleH, lead, tail, ends, s, maxW };
      g.cellW = (it) => {
        const a = tw(c, String(it.t ?? ""), font(size, 600));
        const b = it.s != null && it.s !== "" ? tw(c, String(it.s), font(small, 400)) + 12 * s : 0;
        return Math.max(cellH, a + b + 40 * s);
      };
      /** 一排格子怎么摆（相对这样东西的左上角）：放不下就折到下一排。 */
      g.flow = (items) => {
        const out = [];
        let x = lead;
        let row = 0;
        for (const it of items || []) {
          const w = g.cellW(it);
          if (x > lead && x + w > maxW - tail) {
            row++;
            x = lead;
          }
          out.push({ id: it.id, it, rx: x, ry: titleH + row * (cellH + rowGap), w, h: cellH });
          x += w + gap;
        }
        out.rows = row + 1;
        out.endX = out.length ? out[out.length - 1].rx + out[out.length - 1].w : lead;
        out.endY = out.length ? out[out.length - 1].ry : titleH;
        return out;
      };
      let w = lead + tail + cellH;
      let rows = 1;
      for (const items of use.boxes) {
        const fl = g.flow(items);
        rows = Math.max(rows, fl.rows);
        w = Math.max(w, ...fl.map((q) => q.rx + q.w + tail));
      }
      g.w = Math.max(w, d.title ? tw(c, d.title, font(38 * s, 600)) : 0);
      g.h = titleH + rows * cellH + (rows - 1) * rowGap;
      g.slots = (items) => g.flow(items).map((q) => ({ ...q, x: g.x + q.rx, y: g.y + q.ry }));
      return g;
    },
    out(c, d, use, s, tight, maxW) {
      const size = 42 * s;
      const fT = font(38 * s, 600);
      const titleW = d.title ? tw(c, d.title, fT) + 30 * s : 0;
      const pitch = Math.max(58 * s, ...[...use.outs].map((o) => tw(c, o, font(size, 600)) + 30 * s));
      const n = Math.max(1, use.outLen);
      const per = Math.max(1, Math.min(n, Math.floor((maxW - titleW) / pitch)));
      const rows = Math.ceil(n / per);
      const rowH = lerp(64, 58, tight) * s;
      const g = { w: titleW + Math.min(n, per) * pitch, h: rows * rowH, size, titleW, pitch, per, rowH, s };
      g.slot = (k) => ({ x: g.x + titleW + (k % per) * pitch + pitch / 2, y: g.y + Math.floor(k / per) * rowH + rowH / 2 });
      return g;
    },
    table(c, d, use, s, tight, maxW) {
      const size = 32 * s;
      const cols = (d.cols || []).map(String);
      const ratio = cols.map((_, k) => Math.max(0.2, Number((d.widths || [])[k]) || 1));
      const pitch = lerp(44, 38, tight) * s;
      const need = cols.map((h, k) => Math.max(tw(c, h, font(size, 600)), ...[...(use.cells[k] || [])].map((x) => tw(c, x, font(size, 500)))) + 40 * s);
      const sum = ratio.reduce((a, b) => a + b, 0);
      const unit = Math.max(...need.map((w, k) => w / ratio[k]));
      let widths = ratio.map((r) => r * unit);
      const all = need.reduce((a, b) => a + b, 0);
      // 照给的比例放不下：按各列自己要的宽分这么宽；连这样也放不下（cramped），格子里的字会缩，排版会先试别的摆法
      if (unit * sum > maxW) widths = need.map((w) => (w * maxW) / all);
      // 竖的画幅只有一千宽，带整句话的表（比较表、判断题的表）一行放不下：宽的那几列里的字折成两三行，每一行都加高，字不用缩。
      // 窄的列（不超过平均宽）照原样；剩下的宽按各自要的宽分给宽的列。折三行还放不下才算放不下（照旧整张缩小）。
      let wrap = 1;
      if (TALL && all > maxW + 0.5 && cols.length) {
        const fair = maxW / cols.length;
        const wide = need.map((w) => w > fair);
        const left = maxW - need.reduce((a, w, k) => a + (wide[k] ? 0 : w), 0);
        const want = need.reduce((a, w, k) => a + (wide[k] ? w : 0), 0);
        const tryW = need.map((w, k) => (wide[k] ? (w * left) / want : w));
        const fc = font(size, 500);
        let most = 1;
        if (left > 0) for (let k = 0; k < cols.length; k++) if (wide[k]) for (const x of use.cells[k] || []) most = Math.max(most, wrapRich(c, x, fc, tryW[k] - 24 * s).length);
        if (left > 0 && most <= 3 && tryW.every((w, k) => !wide[k] || w >= tw(c, cols[k], font(size, 600)) + 24 * s)) {
          widths = tryW;
          wrap = most;
        }
      }
      const xs = [0];
      for (const w of widths) xs.push(xs[xs.length - 1] + w);
      const lead = size * 1.2;
      const rowH = pitch + (wrap - 1) * lead + (wrap > 1 ? 10 * s : 0);
      const g = { w: xs[xs.length - 1], h: (use.rows + 1) * rowH, size, pitch: rowH, cols, xs, s, cramped: wrap === 1 && all > maxW + 0.5, wrap, lead };
      g.cell = (r, k) => (k >= 0 && k < cols.length ? [g.x + xs[k], g.y + (r + 1) * rowH, xs[k + 1] - xs[k], rowH] : null);
      return g;
    },
    code(c, d, use, s, tight) {
      const size = 32 * s;
      const lines = (d.lines || []).map(String);
      const pitch = lerp(46, 40, tight) * s;
      const f = fontM(size, 400);
      const padX = 26 * s;
      const g = { w: Math.max(0, ...lines.map((l) => tw(c, l, f))) + padX * 2, h: lines.length * pitch, size, pitch, lines, padX, s };
      g.line = (n) => (n >= 1 && n <= lines.length ? [g.x, g.y + (n - 1) * pitch, g.w, pitch] : null);
      return g;
    },
    lines(c, d, use, s, tight, maxW) {
      const size = 38 * s;
      const f = font(size, 400);
      const lead = lerp(56, 48, tight) * s;
      const gap = lerp(12, 4, tight) * s;
      // 折了行的：各行匀着折，不在最后剩一两个字
      const items = (d.items || []).map((x) => {
        let lines = wrapRich(c, x, f, maxW);
        if (lines.length > 1) {
          const whole = tw(c, rich(x).plain, f);
          for (let w = whole / lines.length + size; w < maxW; w += size * 0.6) {
            const even = wrapRich(c, x, f, w);
            if (even.length <= lines.length) {
              lines = even;
              break;
            }
          }
        }
        return lines;
      });
      const tops = [];
      let y = 0;
      for (const it of items) {
        tops.push(y);
        y += it.length * lead + gap;
      }
      const g = { w: Math.max(0, ...items.flatMap((it) => it.map((l) => tw(c, l.plain, f)))), h: Math.max(0, y - gap), size, lead, items, tops, s };
      g.item = (k) => (k >= 0 && k < items.length ? [g.x - 8 * s, g.y + tops[k], g.w + 16 * s, items[k].length * lead] : null);
      return g;
    },
  };

  /** 几样东西摞成一栏（row 为真是排成一行）。 */
  function stack(c, def, use, names, s, tight, maxW, row) {
    const gap = (row ? 56 : lerp(30, 16, tight)) * Math.min(s, 1.15);
    const gs = names.map((n) => GEOM[n](c, def[n], use, s, tight, row ? maxW / names.length : maxW));
    const w = row ? gs.reduce((a, g) => a + g.w, 0) + gap * (gs.length - 1) : Math.max(0, ...gs.map((g) => g.w));
    const h = row ? Math.max(0, ...gs.map((g) => g.h)) : gs.reduce((a, g) => a + g.h, 0) + gap * (gs.length - 1);
    return { s, tight, gs, w, h, gap, names, row, cramped: gs.some((g) => g.cramped) };
  }
  /** 一栏放进 availW × availH：有富余就放大（不超过 cap 倍），太高就收行距；收到最紧还高，只要不超过 limitH 就用最紧的；
      还放不下才整栏缩小（small：字会小于定的下限）。 */
  function fit(c, def, use, names, availW, availH, cap = 1, row = false, limitH = availH) {
    const at = (s, tight) => stack(c, def, use, names, s, tight, availW, row);
    const ok = (q) => q.h <= availH + 0.5 && q.w <= availW + 0.5 && !q.cramped;
    let q = at(1, 0);
    if (ok(q)) {
      for (let s = Math.min(cap, availH / Math.max(1, q.h), availW / Math.max(1, q.w)); s > 1.015; s -= 0.03) {
        const big = at(s, 0);
        if (ok(big)) return big;
      }
      return q;
    }
    if (q.w <= availW + 0.5 && !q.cramped) {
      const tightest = at(1, 1);
      if (ok(tightest)) {
        for (let k = clamp((q.h - availH) / Math.max(1, q.h - tightest.h)); k < 1; k += 0.05) {
          const mid = at(1, k);
          if (ok(mid)) return mid;
        }
        return tightest;
      }
      if (tightest.h <= limitH + 0.5 && tightest.w <= availW + 0.5 && !tightest.cramped) return tightest;
    }
    q = at(1, 1);
    const fits = (x) => x.h <= limitH + 0.5 && x.w <= availW + 0.5 && !x.cramped;
    let s = Math.min(1, limitH / Math.max(1, q.h), availW / Math.max(1, q.w));
    for (let n = 0; n < 12; n++) {
      q = at(s, 1);
      if (fits(q)) break;
      s *= 0.95;
    }
    q.small = true;
    return q;
  }

  /** 点的形状里面（圆，或者两头圆的长条），m 是往外放多少。 */
  function inside(q, px, py, m) {
    const dx = Math.abs(px - q.x);
    const dy = Math.abs(py - q.y);
    if (!q.pill) return Math.hypot(dx, dy) <= q.w / 2 + m;
    return Math.hypot(Math.max(dx - (q.w / 2 - q.h / 2), 0), dy) <= q.h / 2 + m;
  }
  /** 图：点在哪、每条边走哪条线（两头修到点的外沿）、权和点旁边的数各放哪。 */
  function graphGeom(c, d, use, rect) {
    const [x, y, w, h] = rect;
    let R = 38;
    // 点的位置是图那一块里的相对位置：四周留出圆圈和旁边小字的地方；这一块太扁或者太高的时候，图按 1.45 到 2.6 的宽高比收在中间，不跟着拉变形
    const padX = R + 34;
    const padY = R + 26;
    let gw = Math.max(40, w - 2 * padX);
    let gh = Math.max(40, h - 2 * padY);
    if (gw > gh * 2.6) gw = gh * 2.6;
    if (gw < gh * 1.45) gh = gw / 1.45;
    const gx = x + (w - gw) / 2;
    const gy = y + (h - gh) / 2;
    const N = new Map();
    for (const n of d.nodes || []) N.set(String(n.id), { id: String(n.id), label: String(n.label ?? n.id), pill: n.shape === "pill", x: gx + clamp(Number(n.x) || 0) * gw, y: gy + clamp(Number(n.y) || 0) * gh });
    // 点挤的时候圆圈小一点（字不小于 40）
    let near = Infinity;
    const all = [...N.values()];
    for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) if (!all[i].pill && !all[j].pill) near = Math.min(near, Math.hypot(all[i].x - all[j].x, all[i].y - all[j].y));
    if (near < 2 * R + 34) R = clamp((near - 34) / 2, 30, 38);
    for (const q of all) {
      if (q.pill) {
        q.fs = 40;
        q.h = 2 * R - 6;
        q.w = Math.max(q.h, tw(c, q.label, font(40, 600)) + 44);
      } else {
        q.w = q.h = 2 * R;
        q.fs = Math.max(40, R * 1.1);
        const lw = tw(c, q.label, font(q.fs, 600));
        if (lw > 2 * R - 14) q.fs *= (2 * R - 14) / lw;
      }
    }
    // 点和点叠在一起（框挨得比 6 像素还近）：记下来，排版提醒里报出去（bot 交的课要靠它查出来，见 study/explain.ts）
    const clash = [];
    for (let i = 0; i < all.length; i++)
      for (let j = i + 1; j < all.length; j++) {
        const p = all[i];
        const o = all[j];
        if (Math.abs(p.x - o.x) < (p.w + o.w) / 2 + 6 && Math.abs(p.y - o.y) < (p.h + o.h) / 2 + 6) clash.push(`${p.label} 和 ${o.label}`);
      }
    const E = new Map();
    for (const e of d.edges || []) {
      const A = N.get(String(e.a));
      const B = N.get(String(e.b));
      if (!A || !B) continue;
      const key = `${e.a}>${e.b}`;
      const pts = [];
      if (A === B) {
        // 自己指向自己：点上面一个小圈
        const r = 26;
        for (let n = 0; n <= 28; n++) {
          const a = Math.PI * (0.75 + (1.5 * n) / 28);
          pts.push({ x: A.x + Math.cos(a) * r, y: A.y - A.h / 2 - r * 0.6 + Math.sin(a) * r });
        }
      } else {
        const dx = B.x - A.x;
        const dy = B.y - A.y;
        const dist = Math.hypot(dx, dy) || 1;
        const bend = Number(e.bend) || 0;
        // 弯：控制点往行进方向的右手边挪 bend × 两点的距离（画面上 y 朝下）
        const cx = (A.x + B.x) / 2 + (-dy / dist) * bend * dist;
        const cy = (A.y + B.y) / 2 + (dx / dist) * bend * dist;
        const at = (k) => ({ x: (1 - k) * (1 - k) * A.x + 2 * (1 - k) * k * cx + k * k * B.x, y: (1 - k) * (1 - k) * A.y + 2 * (1 - k) * k * cy + k * k * B.y });
        let lo = 0;
        let hi = 0.5;
        for (let n = 0; n < 22; n++) {
          const m = (lo + hi) / 2;
          const p = at(m);
          if (inside(A, p.x, p.y, 5)) lo = m;
          else hi = m;
        }
        const k0 = hi;
        lo = 0.5;
        hi = 1;
        for (let n = 0; n < 22; n++) {
          const m = (lo + hi) / 2;
          const p = at(m);
          if (inside(B, p.x, p.y, d.directed ? 9 : 5)) hi = m;
          else lo = m;
        }
        for (let n = 0; n <= 28; n++) pts.push(at(lerp(k0, lo, n / 28)));
      }
      const cum = [0];
      for (let n = 1; n < pts.length; n++) cum.push(cum[n - 1] + Math.hypot(pts[n].x - pts[n - 1].x, pts[n].y - pts[n - 1].y));
      E.set(key, { key, a: String(e.a), b: String(e.b), pts, cum, len: cum[cum.length - 1], w: e.w == null || e.w === "" ? null : String(e.w), bend: Number(e.bend) || 0, mid: pts[14] });
    }
    // 边上的权和点旁边的数：各挑一处离别的线、别的点、已经放下的字最远的地方
    const samples = [];
    for (const e of E.values()) for (let n = 1; n < e.pts.length - 1; n += 2) samples.push({ x: e.pts[n].x, y: e.pts[n].y, e });
    const taken = [];
    const room = (px, py, self, own) => {
      let m = Infinity;
      for (const q of all) if (q !== own) m = Math.min(m, Math.hypot(px - q.x, py - q.y) - Math.max(q.w, q.h) / 2);
      for (const p of samples) if (p.e !== self) m = Math.min(m, Math.hypot(px - p.x, py - p.y));
      for (const p of taken) m = Math.min(m, Math.hypot(px - p.x, py - p.y) - p.r);
      return m;
    };
    const fW = fontM(32, 500);
    for (const e of E.values()) {
      if (e.w == null) continue;
      const half = tw(c, e.w, fW) / 2;
      let best = null;
      for (const frac of [0.5, 0.4, 0.6, 0.3, 0.7]) {
        const n = Math.round(frac * (e.pts.length - 1));
        const a = e.pts[Math.max(0, n - 1)];
        const b = e.pts[Math.min(e.pts.length - 1, n + 1)];
        const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
        const nx = -(b.y - a.y) / len;
        const ny = (b.x - a.x) / len;
        for (const side of [1, -1]) {
          const off = 12 + Math.abs(nx) * half + Math.abs(ny) * 15;
          const px = e.pts[n].x + nx * side * off;
          const py = e.pts[n].y + ny * side * off;
          // 离别的东西越远越好（够远就不再加分）；尽量在中段；弯的边放在鼓出去的那一侧
          const score = Math.min(90, room(px, py, e, null)) - Math.abs(frac - 0.5) * 40 + (e.bend && Math.sign(e.bend) === side ? 22 : 0);
          if (!best || score > best.score) best = { score, x: px, y: py };
        }
      }
      e.wx = best.x;
      e.wy = best.y;
      taken.push({ x: best.x, y: best.y, r: Math.max(half, 16) + 16 });
    }
    const fT = font(34, 600);
    const zero = tw(c, "0", fT);
    const tagW = (s) => [...s].reduce((a, ch) => a + (ch >= "0" && ch <= "9" ? zero : tw(c, ch, fT)), 0);
    const DIRS = [-45, -135, 45, 135, -90, 90, 0, 180];
    for (const q of all) {
      const longest = use.tags.get(q.id);
      if (longest == null) continue;
      const half = tagW(longest) / 2;
      let best = null;
      DIRS.forEach((deg, order) => {
        const a = (deg * Math.PI) / 180;
        const reach = (q.pill ? Math.abs(Math.cos(a)) * (q.w / 2) + Math.abs(Math.sin(a)) * (q.h / 2) : q.w / 2) + (use.rings.has(q.id) ? 21 : 11) + Math.abs(Math.cos(a)) * half + Math.abs(Math.sin(a)) * 16;
        const px = q.x + Math.cos(a) * reach;
        const py = q.y + Math.sin(a) * reach;
        if (px - half < x + 2 || px + half > x + w - 2 || py - 18 < y + 2 || py + 18 > y + h - 2) return;
        const score = Math.min(46, room(px, py, null, q)) - order * 1.2;
        if (!best || score > best.score) best = { score, x: px, y: py };
      });
      if (!best) best = { x: q.x, y: q.y - q.h / 2 - 28 };
      q.tx = best.x;
      q.ty = best.y;
      q.tw = half * 2;
      taken.push({ x: best.x, y: best.y, r: Math.max(half, 17) });
    }
    return { x, y, w, h, N, E, R, directed: !!d.directed, quiet: !!d.quiet, tagW, clash };
  }

  function layoutScene(c, def, rs, name) {
    const use = usage(rs);
    const zones = { top: [], left: [], right: [], bottom: [] };
    const placed = new Set();
    const lay = def.layout || {};
    for (const z of Object.keys(zones)) for (const n of lay[z] || []) if (def[n] && WIDGETS.includes(n) && !placed.has(n)) (zones[z].push(n), placed.add(n));
    // 没写 layout（或者讲到了却没写进去的）：图放左边，别的放右边
    for (const n of WIDGETS) if (def[n] && !placed.has(n) && (!def.layout || use.shown.has(n))) (n === "graph" ? zones.left : zones.right).push(n);
    const out = { name, zones, g: {}, warn: [] };
    const X0 = AREA.x0;
    const WW = AREA.x1 - AREA.x0;
    const GX = 52;
    const GY = 26;
    let y = AREA.y0;
    const take = (col, x, y0) => {
      let cx = x;
      let cy = y0;
      col.gs.forEach((g, k) => {
        g.x = cx;
        g.y = cy;
        out.g[col.names[k]] = g;
        if (col.row) cx += g.w + col.gap;
        else cy += g.h + col.gap;
      });
      if (col.small) out.warn.push(`${col.names.join("、")} 放不下，缩到了 ${col.s.toFixed(2)} 倍`);
    };
    const F = (names, w, h, cap, row, limit) => fit(c, def, use, names, w, h, cap, row, limit);
    if (zones.top.length) {
      // 竖的画幅窄，题目折的行多：最多给它三成多的高
      const col = F(zones.top, WW, TALL ? (AREA.y1 - AREA.y0) * 0.36 : 300, 1, false);
      take(col, X0, y);
      y += col.h + GY;
    }
    const HH = AREA.y1 - y;
    const hasB = zones.bottom.length > 0;
    /** 竖的画幅：从上到下排。题目已经在最上面；然后是图，图下面是原来右栏的那几样，再下面是原来 bottom 的（表、代码）。
        邻接表、矩阵窄而高：和别的并排（邻接表在左，队列、访问顺序摞在右），省下的高给图。
        各块先按原大小量一遍：地方有富余，图先长到够大，再把别的放大；不够，图先矮一点，再收行距，最后才整块缩小（照旧会报出来）。 */
    const tall = () => {
      const GXT = 44;
      const NARROW = ["adj", "matrix"];
      const center = (w) => X0 + Math.max(0, (WW - w) / 2);
      const whole = (col) => ({ h: col.h, w: col.w, s: col.s, small: !!col.small, put: (y0) => take(col, center(col.w), y0) });
      /** 一块（几样东西）放进 availH 高：返回 { h, w, s, small, put(y) }。 */
      const block = (names, availH, cap) => {
        const narrow = names.filter((n) => NARROW.includes(n));
        const rest = names.filter((n) => !NARROW.includes(n));
        const stacked = () => whole(F(names, WW, availH, cap, false));
        if (!narrow.length || (!rest.length && narrow.length < 2)) return stacked();
        if (!rest.length) {
          const row = whole(F(narrow, WW, availH, cap, true));
          if (!row.small) return row;
          const st = stacked();
          return st.s > row.s ? st : row;
        }
        const a = F(narrow, WW * 0.6, availH, 1, narrow.length > 1);
        const b = F(rest, WW - GXT - a.w, availH, 1, false);
        const pair = {
          h: Math.max(a.h, b.h),
          w: a.w + GXT + b.w,
          s: Math.min(a.s, b.s),
          small: !!(a.small || b.small),
          put: (y0) => {
            const left = center(a.w + GXT + b.w);
            take(a, left, y0);
            take(b, left + a.w + GXT, y0 + Math.max(0, a.h - b.h) * 0.3);
          },
        };
        if (!pair.small) return pair;
        const st = stacked();
        return st.s > pair.s ? st : pair;
      };
      const hasG = zones.left.includes("graph");
      const groups = [];
      if (hasG) {
        const side = [...zones.left.filter((n) => n !== "graph"), ...zones.right];
        if (side.length) groups.push(side);
      } else {
        if (zones.left.length) groups.push(zones.left);
        if (zones.right.length) groups.push(zones.right);
      }
      if (hasB) groups.push(zones.bottom);
      const nat = groups.map((g) => block(g, 1e5, 1));
      const natSum = Math.max(1, nat.reduce((a, q) => a + q.h, 0));
      const share = (total, cap) => groups.map((g, k) => block(g, (total * nat[k].h) / natSum, cap));
      if (hasG) {
        const maxG = (WW - 2 * 72) / 1.45 + 2 * 64; // 图那一块再高，图本身也不会更大了（宽高比最小 1.45）
        const wantG = 540;
        const lowG = 440;
        const minG = 380;
        const gaps = GY * groups.length;
        const room = HH - gaps - (groups.length ? natSum : 0);
        let cols = nat;
        if (groups.length && room > maxG + 40) cols = share(HH - gaps - maxG, 1.25);
        else if (groups.length && room < wantG) {
          cols = share(HH - gaps - Math.max(lowG, room), 1);
          if (cols.some((q) => q.small)) cols = share(HH - gaps - minG, 1);
        }
        let gh = HH - gaps - cols.reduce((a, q) => a + q.h, 0);
        const slack = Math.max(0, gh - maxG); // 图用不了的高：匀在上下
        gh -= slack;
        let ty = y + slack * 0.4;
        out.g.graph = graphGeom(c, def.graph, use, [X0, ty, WW, gh]);
        for (const k of out.g.graph.clash) out.warn.push(`图上的点 ${k} 叠在一起`);
        ty += gh + GY;
        for (const q of cols) {
          q.put(ty);
          ty += q.h + GY;
        }
        if (gh < minG - 1) out.warn.push(`图只剩 ${Math.round(gh)} 高`);
      } else {
        const gaps = GY * Math.max(0, groups.length - 1);
        const cols = share(HH - gaps, groups.length === 1 ? 1.4 : 1.25);
        const used = cols.reduce((a, q) => a + q.h, 0) + gaps;
        let ty = y + Math.max(0, HH - used) * 0.36;
        for (const q of cols) {
          q.put(ty);
          ty += q.h + GY;
        }
      }
    };
    if (TALL) tall();
    else if (zones.left.includes("graph")) {
      // 有图：图占左栏剩下的地方，图是主角——别的东西先按原大小排，图够大了（宽 940、高 470 以上）才轮到右栏放大；
      // 图不够高就先收表的行距。bottom 先试着收在图的下面（右栏用整个高度），放不下再改成通栏。
      const minW = 560;
      const minH = 330;
      const preferW = 940;
      const preferH = 470;
      const rest = zones.left.filter((n) => n !== "graph");
      const hasR = zones.right.length > 0;
      let colR = null;
      let colB = null;
      let tuck = false;
      const bottomW = hasB ? stack(c, def, use, zones.bottom, 1, 0, WW, true).w : 0;
      const fitRight = (h) => {
        let col = F(zones.right, WW - GX - minW, h, 1, false);
        if (!col.small) {
          const big = F(zones.right, Math.max(col.w, WW - GX - Math.max(preferW, bottomW)), h, 1.2, false);
          if (!big.small && big.s > col.s) col = big;
        }
        return col;
      };
      const fitBottom = (w) => F(zones.bottom, w, HH - GY - preferH, 1, true, HH - GY - minH);
      if (hasR && hasB) {
        const r1 = fitRight(HH);
        const b1 = fitBottom(WW - GX - r1.w);
        if (!r1.small && !b1.small) {
          colR = r1;
          colB = b1;
          tuck = true;
        } else {
          const b2 = fitBottom(WW);
          const r2 = fitRight(HH - GY - b2.h);
          if (Math.min(r2.s, b2.s) >= Math.min(r1.s, b1.s)) {
            colR = r2;
            colB = b2;
          } else {
            colR = r1;
            colB = b1;
            tuck = true;
          }
        }
      } else if (hasR) colR = fitRight(HH);
      else if (hasB) colB = fitBottom(WW);
      const leftW = colR ? WW - GX - colR.w : WW;
      const midH = colB && !tuck ? HH - GY - colB.h : HH;
      let gh = colB ? HH - GY - colB.h : HH;
      let colL = null;
      if (rest.length) {
        colL = F(rest, leftW, Math.max(80, gh - GY - minH), 1);
        gh -= colL.h + GY;
      }
      out.g.graph = graphGeom(c, def.graph, use, [X0, y, leftW, gh]);
      for (const k of out.g.graph.clash) out.warn.push(`图上的点 ${k} 叠在一起`);
      let ly = y + gh + GY;
      if (colL) {
        take(colL, X0, ly);
        ly += colL.h + GY;
      }
      if (colB) take(colB, tuck ? X0 + Math.max(0, (leftW - colB.w) / 2) : X0 + (WW - colB.w) / 2, ly);
      if (colR) take(colR, X0 + leftW + GX, y + Math.max(0, midH - colR.h) * 0.3);
      if (gh < minH - 1) out.warn.push(`图只剩 ${Math.round(gh)} 高`);
    } else {
      // 没有图：一栏的放大到看得清、摆在中间；两栏的用同一个大小并排。
      const cols = [zones.left, zones.right].filter((z) => z.length);
      const colB = hasB ? F(zones.bottom, WW, cols.length ? HH * 0.6 : HH, cols.length ? 1.12 : 1.4, true) : null;
      const midH = colB ? HH - GY - colB.h : HH;
      let bottomY = y;
      if (cols.length === 1) {
        const col = F(cols[0], WW, midH, 1.4);
        const top = y + Math.max(0, midH - col.h) * (colB ? 0.5 : 0.36);
        take(col, X0 + (WW - col.w) / 2, top);
        bottomY = top + col.h + GY;
      } else if (cols.length === 2) {
        const gap = 100;
        const half = (WW - gap) * 0.62;
        let a = F(cols[0], half, midH, 1);
        let b = F(cols[1], half, midH, 1);
        if (!a.small && !b.small && a.w + b.w + gap <= WW) {
          for (let s = Math.min(1.35, (WW - gap) / Math.max(1, a.w + b.w), midH / Math.max(1, a.h, b.h)); s > 1.015; s -= 0.03) {
            const a2 = stack(c, def, use, cols[0], s, 0, half, false);
            const b2 = stack(c, def, use, cols[1], s, 0, half, false);
            if (a2.w + b2.w + gap <= WW && Math.max(a2.h, b2.h) <= midH) {
              a = a2;
              b = b2;
              break;
            }
          }
        }
        const total = a.w + gap + b.w;
        const top = y + Math.max(0, midH - Math.max(a.h, b.h)) * (colB ? 0.5 : 0.36);
        const left = X0 + Math.max(0, (WW - total) / 2);
        take(a, left, top);
        take(b, left + a.w + gap, top);
        bottomY = top + Math.max(a.h, b.h) + GY;
      }
      if (colB) take(colB, X0 + (WW - colB.w) / 2, cols.length ? Math.max(bottomY, y + midH + GY - 0) : y + Math.max(0, HH - colB.h) * 0.36);
    }
    // 自己查一遍：有没有出画幅、有没有压在一起（有就在控制台说，渲染脚本也会报）
    const boxes = Object.entries(out.g).map(([n, g]) => [n, g.x, g.y, g.w, g.h]);
    for (const [n, bx, by, bw, bh] of boxes) if (bx < AREA.x0 - 14 || by < AREA.y0 - 2 || bx + bw > AREA.x1 + 14 || by + bh > AREA.y1 + 2) out.warn.push(`${n} 出了画面`);
    for (let i = 0; i < boxes.length; i++)
      for (let j = i + 1; j < boxes.length; j++) {
        const [na, ax, ay, aw, ah] = boxes[i];
        const [nb, bx, by, bw, bh] = boxes[j];
        if (ax < bx + bw - 1 && bx < ax + aw - 1 && ay < by + bh - 1 && by < ay + ah - 1) out.warn.push(`${na} 和 ${nb} 压在一起`);
      }
    if (out.warn.length) console.warn(`[explain-walk] 场景 ${name}：${out.warn.join("；")}`);
    return out;
  }

  // =====================================================================================
  // 一步和上一步比：哪几件事要动、各从什么时候开始、一共要多久
  // =====================================================================================
  const EMPTY = { show: new Set(), st: {} };
  const EDGE = 0.6; // 正在看的边画过去要多久
  const LEAD = 0.44; // 线快到的时候，那一头的点开始变
  const FLY = 0.8; // 一个字母飞进容器、飞到访问顺序要多久
  const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

  function diff(def, P, S) {
    const ps = P.st;
    const cs = S.st;
    const df = { lead: new Map(), edgeNow: new Map(), boxIn: new Set(), boxOut: [], outFrom: new Map(), spring: false, need: 0.55 };
    let need = 0.55;
    const coming = [...S.show].filter((n) => !P.show.has(n)).length;
    if (coming) need = Math.max(need, 0.7 + 0.07 * coming);
    if ([...P.show].some((n) => !S.show.has(n))) need = Math.max(need, 0.3);
    const had = (n) => P.show.has(n);
    if (S.show.has("graph") && def.graph) {
      const pe = had("graph") ? ps.edge || {} : {};
      const ce = cs.edge || {};
      const pn = had("graph") ? ps.node || {} : {};
      const cn = cs.node || {};
      for (const key of Object.keys(ce)) {
        if (ce[key] !== "now" || pe[key] === "now") continue;
        const [a, b] = key.split(">");
        // 无向图里声明的方向不一定是走的方向：正在处理的那个点是起点
        const rev = !def.graph.directed && cn[b] === "now" && cn[a] !== "now";
        df.edgeNow.set(key, rev);
        df.lead.set(rev ? a : b, LEAD);
        need = Math.max(need, EDGE + 0.12);
      }
      for (const id of new Set([...Object.keys(pn), ...Object.keys(cn)])) if ((pn[id] || "idle") !== (cn[id] || "idle")) need = Math.max(need, (df.lead.get(id) || 0) + 0.5);
      const pt = had("graph") ? ps.tag || {} : {};
      const ct = cs.tag || {};
      for (const id of new Set([...Object.keys(pt), ...Object.keys(ct)])) if (String(pt[id] ?? "") !== String(ct[id] ?? "")) need = Math.max(need, (df.lead.get(id) || 0) + (pt[id] != null && ct[id] != null ? MO.roll.seconds(String(pt[id]), String(ct[id])) + 0.1 : 0.55));
      if (!same(had("graph") ? ps.ring : null, cs.ring)) need = Math.max(need, 0.5);
    }
    const pb = had("box") ? ps.box || [] : [];
    const cb = S.show.has("box") ? cs.box || [] : [];
    const pid = new Set(pb.map((x) => x.id));
    const cid = new Set(cb.map((x) => x.id));
    for (const x of cb) {
      if (pid.has(x.id)) continue;
      df.boxIn.add(x.id);
      need = Math.max(need, (df.lead.get(String(x.t)) || 0) + 0.1 + FLY + 0.05);
    }
    df.boxOut = pb.filter((x) => !cid.has(x.id));
    if (pb.length || cb.length) if (!same(pb, cb)) need = Math.max(need, 0.6);
    const po = had("out") ? ps.out || [] : [];
    const co = S.show.has("out") ? cs.out || [] : [];
    const used = new Set();
    for (let k = po.length; k < co.length; k++) {
      const src = df.boxOut.find((x) => String(x.t) === String(co[k]) && !used.has(x.id));
      if (src) {
        used.add(src.id);
        df.outFrom.set(k, src);
        need = Math.max(need, 0.05 + FLY + 0.1);
      } else need = Math.max(need, (df.lead.get(String(co[k])) || 0) + 0.65);
    }
    // 表：一格一格从左到右写，靠右的列晚一点开始
    if (!same(had("table") ? ps.table : null, S.show.has("table") ? cs.table : null)) need = Math.max(need, 0.8 + 0.06 * ((def.table && def.table.cols) || []).length);
    // 几行字：新出来的一行一行写，折了行的、同时划掉的再长一点
    if (!same(had("lines") ? ps.lines : null, S.show.has("lines") ? cs.lines : null)) {
      const total = ((def.lines && def.lines.items) || []).length;
      const was = had("lines") ? clamp((ps.lines || {}).n ?? total, 0, total) : 0;
      const now = S.show.has("lines") ? clamp((cs.lines || {}).n ?? total, 0, total) : 0;
      const fresh = Math.max(0, now - was);
      need = Math.max(need, 0.75 + 0.12 * fresh + (fresh ? 0.5 : 0) + (((cs.lines || {}).cut || []).length ? 1 : 0));
    }
    if (!same(had("stem") ? ps.stem : null, S.show.has("stem") ? cs.stem : null)) need = Math.max(need, 0.7);
    for (const n of ["adj", "matrix", "code"]) {
      if (same(had(n) ? ps[n] : null, S.show.has(n) ? cs[n] : null)) continue;
      need = Math.max(need, 0.6);
      df.spring = true;
    }
    if (!same(ps.callout, cs.callout)) need = Math.max(need, cs.callout ? 1.45 : 0.3);
    df.need = need;
    return df;
  }

  /** 一课排好：每一步的状态、每个场景的排版、每一步的过渡从几秒开始、要不要加快。 */
  function plan(c, lesson, voice) {
    const T = timeline(lesson, voice);
    const scenes = lesson.scenes || {};
    const R = [];
    const by = new Map();
    lesson.steps.forEach((s, i) => {
      const def = scenes[s.scene] || {};
      const st = s.state || {};
      const all = WIDGETS.filter((n) => def[n]);
      const show = new Set((Array.isArray(st.show) ? st.show : all).filter((n) => def[n]));
      R.push({ i, scene: s.scene, def, st, show, first: i === 0 || lesson.steps[i - 1].scene !== s.scene });
      if (!by.has(s.scene)) by.set(s.scene, []);
      by.get(s.scene).push(R[i]);
    });
    const warn = [];
    // 讲完以后交给学生自己走的练习（practice）：只认「按顺序点图上的点」这一种（kind 是 order）。
    // 排版要给它留够地方：它用的场景也算进去，访问顺序最长按「原有的加上全部答案」算。
    const practice = [];
    for (const p of lesson.practice || []) {
      const def = p && scenes[p.scene];
      if (!def || !def.graph || p.kind !== "order" || !Array.isArray(p.answer) || !p.answer.length) continue;
      const ids = new Set((def.graph.nodes || []).map((n) => String(n.id)));
      if (!p.answer.every((id) => ids.has(String(id)))) {
        warn.push(`练习 ${p.id}：答案里有图上没有的点，这一道没放进来`);
        continue;
      }
      const lab = labelIn(def);
      const st = p.state || {};
      const show = new Set((Array.isArray(st.show) ? st.show : WIDGETS.filter((n) => def[n])).filter((n) => def[n]));
      const one = { id: String(p.id ?? practice.length + 1), prompt: p.prompt, hint: p.hint, scene: p.scene, def, state: st, show, answer: p.answer.map(String), labelOf: lab };
      practice.push(one);
      if (!by.has(p.scene)) by.set(p.scene, []);
      by.get(p.scene).push({ scene: p.scene, def, st: { ...st, out: [...(st.out || []), ...one.answer.map(lab)] }, show, first: true });
    }
    const L = {};
    for (const [name, rs] of by) {
      L[name] = layoutScene(c, scenes[name] || {}, rs, name);
      for (const w of L[name].warn) warn.push(`场景 ${name}：${w}`);
    }
    R.forEach((r, i) => {
      const q = T.cue[i];
      const s = lesson.steps[i];
      r.df = diff(r.def, r.first ? EMPTY : R[i - 1], r);
      const need = r.df.need + (r.first && i > 0 ? 0.25 : 0);
      const end = q.b - 0.05;
      let t0 = q.a + q.d * clamp(Number.isFinite(Number(s.at)) && s.at != null ? Number(s.at) : 0.1);
      // 至少留出半秒多给过渡；再不够就整段加快，这一步结束时画面一定到位
      if (end - t0 < Math.min(need, 0.6)) t0 = Math.max(q.a + 0.02, end - Math.min(need, 0.6));
      r.t0 = t0;
      r.z = Math.min(1, Math.max(0.05, end - t0) / need);
      // 过了这一刻，这一步的画面就不再变了（渲染脚本据此不重复出一样的帧）
      r.quiet = Math.max(q.a + 0.62, t0 + need * r.z + 0.1, r.df.spring ? t0 + 2 : 0, i > 0 && !r.first && R[i - 1].df.spring ? R[i - 1].t0 + 2 : 0);
    });
    const parts = (lesson.parts || [])
      .map((p) => ({ title: pick(p.title), i: lesson.steps.findIndex((s) => s.id === p.step) }))
      .filter((p) => p.i >= 0)
      .sort((a, b) => a.i - b.i);
    if (!parts.length || parts[0].i > 0) parts.unshift({ title: parts.length ? "" : pick(lesson.title), i: 0 });
    parts.forEach((p, k) => {
      p.a = T.cue[p.i].a;
      p.b = k + 1 < parts.length ? T.cue[parts[k + 1].i].a : T.total;
    });
    return { lesson, T, R, L, parts, warn, practice };
  }

  // =====================================================================================
  // 各样东西的画法。D：{ c, M, Lg, def, S（这一步）, P（上一步，或者空台）, u（这一步的过渡开始以后过了几秒）, i, tt, df }
  // =====================================================================================
  const nodeStyles = () => ({
    idle: { fill: COL.bgv, stroke: COL.ink, sw: 3.5, ink: COL.ink, halo: 0, scale: 1 },
    wait: { fill: mixv(COL.bgv, COL.acc, lift(0.14)), stroke: COL.acc, sw: 4.5, ink: COL.acc, halo: 0, scale: 1 },
    now: { fill: COL.acc, stroke: COL.acc, sw: 4.5, ink: COL.bgv, halo: 1, scale: 1.12 },
    done: { fill: mixv(COL.bgv, COL.grey, 0.5), stroke: mixv(COL.grey, COL.ink, 0.25), sw: 3.5, ink: mixv(COL.ink, COL.grey, 0.1), halo: 0, scale: 1 },
    off: { fill: COL.bgv, stroke: mixv(COL.bgv, COL.grey, 0.5), sw: 3, ink: mixv(COL.bgv, COL.grey, 0.7), halo: 0, scale: 1 },
  });
  const mixStyle = (A, B, k) => ({ fill: mixv(A.fill, B.fill, k), stroke: mixv(A.stroke, B.stroke, k), sw: lerp(A.sw, B.sw, k), ink: mixv(A.ink, B.ink, k), halo: lerp(A.halo, B.halo, k), scale: lerp(A.scale, B.scale, k) });
  const edgeStyles = () => ({
    idle: { rgb: COL.ink, w: 4, z: 2 },
    now: { rgb: COL.acc, w: 6.5, halo: 1, z: 5 },
    used: { rgb: COL.acc, w: 5.5, z: 3 },
    skip: { rgb: COL.grey, w: 3, dash: [11, 10], z: 1 },
    path: { rgb: COL.acc, w: 11, z: 4 },
    off: { rgb: mixv(COL.bgv, COL.grey, 0.45), w: 3, z: 0 },
  });

  function drawNode(c, q, s, ring) {
    c.save();
    c.translate(q.x, q.y);
    c.scale(s.scale, s.scale);
    const shape = (grow) => {
      c.beginPath();
      if (q.pill) c.roundRect(-q.w / 2 - grow, -q.h / 2 - grow, q.w + 2 * grow, q.h + 2 * grow, q.h / 2 + grow);
      else c.arc(0, 0, q.w / 2 + grow, 0, Math.PI * 2);
    };
    if (s.halo > 0.003) {
      shape(13);
      c.fillStyle = FA(0.22 * s.halo);
      c.fill();
    }
    if (ring > 0.003) {
      c.save();
      c.globalAlpha *= ring;
      shape(10);
      c.strokeStyle = css(s.stroke);
      c.lineWidth = 3;
      c.stroke();
      c.restore();
    }
    shape(0);
    c.fillStyle = css(s.fill);
    c.fill();
    c.strokeStyle = css(s.stroke);
    c.lineWidth = s.sw;
    c.stroke();
    c.font = font(q.fs, 600);
    c.fillStyle = css(s.ink);
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText(q.label, 0, q.fs * 0.05);
    c.restore();
  }

  /** 一条边：k 是沿方向画到几成，rev 是从 b 往 a 画，head 是箭头有几成。 */
  function drawEdge(c, g, e, sty, alpha, k = 1, rev = false, head = 1) {
    if (alpha <= 0.003 || k <= 0) return;
    const pts = e.pts;
    const n = pts.length - 1;
    const want = e.len * clamp(k);
    const at = (j) => (rev ? pts[n - j] : pts[j]);
    const cum = (j) => (rev ? e.len - e.cum[n - j] : e.cum[j]);
    const path = [at(0)];
    let j = 1;
    for (; j <= n && cum(j) <= want + 1e-6; j++) path.push(at(j));
    let tip = path[path.length - 1];
    let from = path.length > 1 ? path[path.length - 2] : at(0);
    if (j <= n) {
      const q = (want - cum(j - 1)) / Math.max(1e-6, cum(j) - cum(j - 1));
      from = at(j - 1);
      tip = { x: lerp(at(j - 1).x, at(j).x, q), y: lerp(at(j - 1).y, at(j).y, q) };
      path.push(tip);
    }
    c.save();
    c.globalAlpha *= alpha;
    c.lineCap = "round";
    c.lineJoin = "round";
    const line = () => {
      c.beginPath();
      path.forEach((p, m) => (m ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y)));
      c.stroke();
    };
    if (sty.halo) {
      c.strokeStyle = FA(0.2);
      c.lineWidth = sty.w + 13;
      line();
    }
    c.strokeStyle = css(sty.rgb);
    c.lineWidth = sty.w;
    c.setLineDash(sty.dash || []);
    line();
    if (g.directed && head > 0.003 && !rev) {
      // 箭头照老师的图：两笔张开的尖
      const angle = Math.atan2(tip.y - from.y, tip.x - from.x) || 0;
      const hs = 15 + sty.w * 1.7;
      c.setLineDash([]);
      c.globalAlpha *= head;
      c.beginPath();
      c.moveTo(tip.x - hs * Math.cos(angle - 0.46), tip.y - hs * Math.sin(angle - 0.46));
      c.lineTo(tip.x, tip.y);
      c.lineTo(tip.x - hs * Math.cos(angle + 0.46), tip.y - hs * Math.sin(angle + 0.46));
      c.stroke();
    }
    c.restore();
  }

  function drawGraph(D) {
    const { c, def, S, P, u, df } = D;
    const g = D.Lg.g.graph;
    const had = P.show.has("graph");
    const pn = had ? P.st.node || {} : {};
    const cn = S.st.node || {};
    const pe = had ? P.st.edge || {} : {};
    const ce = S.st.edge || {};
    const ES = edgeStyles();
    const NS = nodeStyles();
    const kf = ease(seg(u, 0, 0.45));
    const es = (v) => (ES[v] ? v : "idle");
    const ns = (v) => (NS[v] ? v : "idle");
    const list = [...g.E.values()].sort((a, b) => ES[es(ce[a.key])].z - ES[es(ce[b.key])].z);
    // graph.quiet：平常样子（idle）的边不画，讲到了才出现（距离表那种两两都有边的图，全画出来是一团线）
    const seen = (v) => (g.quiet && v === "idle" ? 0 : 1);
    for (const e of list) {
      const a = es(pe[e.key]);
      const b = es(ce[e.key]);
      if (a === b) drawEdge(c, g, e, ES[b], seen(b));
      else if (g.quiet && (a === "idle" || b === "idle") && !df.edgeNow.has(e.key)) {
        if (a === "idle") drawEdge(c, g, e, ES[b], kf);
        else drawEdge(c, g, e, ES[a], 1 - kf);
      } else if (df.edgeNow.has(e.key)) {
        const k = MO.ease.draw(seg(u, 0, EDGE));
        if (k < 1) drawEdge(c, g, e, ES[a], seen(a));
        drawEdge(c, g, e, ES.now, 1, k, df.edgeNow.get(e.key), seg(u, EDGE - 0.1, EDGE + 0.08));
      } else if (ES[b].w >= ES[a].w && !ES[b].dash) {
        if (kf < 1) drawEdge(c, g, e, ES[a], 1);
        drawEdge(c, g, e, ES[b], kf);
      } else {
        drawEdge(c, g, e, ES[b], 1);
        drawEdge(c, g, e, ES[a], 1 - kf);
      }
    }
    // 边上的权：等宽字（老师的图），后面垫一圈底色，线从旁边过也看得清
    for (const e of g.E.values()) {
      if (e.w == null) continue;
      const tone = (v) => (v === "now" || v === "path" ? [COL.acc, 600] : v === "off" ? [mixv(COL.bgv, COL.grey, 0.7), 500] : v === "skip" ? [COL.grey, 500] : [COL.subv, 500]);
      const A = tone(es(pe[e.key]));
      const B = tone(es(ce[e.key]));
      const vis = lerp(seen(es(pe[e.key])), seen(es(ce[e.key])), kf);
      if (vis <= 0.003) continue;
      c.save();
      c.globalAlpha *= vis;
      c.font = fontM(32, kf > 0.5 ? B[1] : A[1]);
      c.textAlign = "center";
      c.textBaseline = "middle";
      c.lineJoin = "round";
      c.strokeStyle = COL.bg;
      c.lineWidth = 9;
      c.strokeText(e.w, e.wx, e.wy);
      c.fillStyle = css(mixv(A[0], B[0], kf));
      c.fillText(e.w, e.wx, e.wy);
      c.restore();
    }
    const pr = had ? P.st.ring || [] : [];
    const cr = S.st.ring || [];
    for (const q of g.N.values()) {
      const a = ns(pn[q.id]);
      const b = ns(cn[q.id]);
      const lead = df.lead.get(q.id) || 0;
      const sty = a === b ? NS[b] : mixStyle(NS[a], NS[b], ease(seg(u, lead, lead + 0.45)));
      drawNode(c, q, sty, lerp(pr.includes(q.id) ? 1 : 0, cr.includes(q.id) ? 1 : 0, kf));
    }
    // 点旁边的数：变了就滚过去（explain-motion 的 roll）
    const pt = had ? P.st.tag || {} : {};
    const ct = S.st.tag || {};
    const f = font(34, 600);
    for (const q of g.N.values()) {
      const a = pt[q.id] == null ? null : String(pt[q.id]);
      const b = ct[q.id] == null ? null : String(ct[q.id]);
      if (a == null && b == null) continue;
      if (q.tx == null) continue;
      const lead = df.lead.get(q.id) || 0;
      const off = ns(cn[q.id]) === "off";
      const color = off ? COL.dim : COL.teal;
      c.save();
      if (a != null && b != null) {
        const wide = lerp(g.tagW(a), g.tagW(b), a === b ? 1 : ease(seg(u, lead, lead + 0.5)));
        MO.roll.draw(c, a, b, a === b ? 99 : u - lead, q.tx - wide / 2, q.ty + 12, { align: "left", font: f, size: 34, color, up: (parseFloat(b) || 0) >= (parseFloat(a) || 0) });
      } else {
        const k = b != null ? MO.ease.pop(seg(u, lead + 0.12, lead + 0.5)) : 1 - seg(u, 0, 0.25);
        if (k > 0.003) {
          const s = b ?? a;
          c.globalAlpha *= clamp(k * 1.4);
          c.translate(q.tx, q.ty);
          c.scale(0.7 + 0.3 * k, 0.7 + 0.3 * k);
          MO.roll.draw(c, s, s, 99, -g.tagW(s) / 2, 12, { align: "left", font: f, size: 34, color });
        }
      }
      c.restore();
    }
  }

  /** 带子在哪：往回找最近几步（同一个场景里连着有带子的），按各步开始变的时刻一站一站弹过去（explain-motion 的 follow，带一点惯性）。 */
  function glide(D, get) {
    const R = D.M.R;
    const stops = [];
    for (let j = D.i; j >= 0 && stops.length < 4; j--) {
      const q = get(R[j]);
      if (!q) break;
      stops.unshift([R[j].t0, q]);
      if (R[j].first) break;
    }
    if (!stops.length) return null;
    return MO.follow.at(stops, D.tt, { stiffness: 0.1 });
  }
  /** 一条带子：这一步有就滑到位，上一步有、这一步没有就在原地淡掉。get(步) 给那一步带子压在哪。 */
  function slideBand(D, name, get, paint) {
    const cur = D.S.show.has(name) ? get(D.S) : null;
    const prev = D.P.show.has(name) ? get(D.P) : null;
    if (cur) {
      const q = glide(D, (r) => (r.show.has(name) ? get(r) : null));
      if (q) paint(q, prev ? 1 : ease(seg(D.u, 0, 0.4)));
    } else if (prev) paint(prev, 1 - ease(seg(D.u, 0, 0.3)));
  }
  /** 一个框从上一步的位置挪到这一步的位置；出现和消失是淡的。 */
  function slideFrame(D, prev, cur) {
    const k = MO.ease.travel(seg(D.u, 0.03, 0.5));
    if (prev && cur) frame(D.c, mixq(prev, cur, k), 1);
    else if (cur) frame(D.c, cur, ease(seg(D.u, 0.05, 0.4)));
    else if (prev) frame(D.c, prev, 1 - ease(seg(D.u, 0, 0.25)));
  }

  function drawAdj(D) {
    const { c, def, S, P, u } = D;
    const g = D.Lg.g.adj;
    const d = def.adj;
    const pa = P.show.has("adj") ? P.st.adj || {} : {};
    const ca = S.st.adj || {};
    const kf = ease(seg(u, 0, 0.45));
    slideBand(D, "adj", (r) => (r.st.adj && r.st.adj.row != null ? g.row(r.st.adj.row) : null), (q, a) => band(c, q[0], q[1], q[2], q[3], a));
    if (d.title) put(c, d.title, g.x, g.y + g.titleH * 0.66, font(g.size, 600), COL.text);
    const rows = d.rows || [];
    const base = (k) => g.rowY(k) + g.pitch / 2 + g.size * 0.35;
    rows.forEach((row, k) => {
      const v = String(row.v);
      const dk = lerp((pa.done || []).map(String).includes(v) ? 1 : 0, (ca.done || []).map(String).includes(v) ? 1 : 0, kf);
      put(c, v, g.x + g.vW / 2, base(k), font(g.size, 600), inkGrey(GREY * dk), "center");
      (row.to || []).forEach((to, j) => {
        const key = `${v}.${j}`;
        const was = (pa.cut || []).includes(key) ? 1 : 0;
        const is = (ca.cut || []).includes(key) ? 1 : 0;
        const ck = was && is ? 1 : is ? MO.ease.draw(seg(u, 0.05, 0.45)) : was ? 1 - kf : 0;
        const s = adjText(to);
        const x = g.x + g.x0 + j * g.colW;
        put(c, s, x, base(k), font(g.size, 400), inkGrey(GREY * Math.max(dk, is ? ck : was * (1 - kf))));
        if (ck > 0.003) {
          c.save();
          c.strokeStyle = RED(0.85);
          c.lineWidth = 3.5;
          c.lineCap = "round";
          c.globalAlpha *= is ? 1 : ck;
          const wide = tw(c, s, font(g.size, 400)) + 8;
          c.beginPath();
          c.moveTo(x - 4, base(k) - g.size * 0.32);
          c.lineTo(x - 4 + wide * (is ? ck : 1), base(k) - g.size * 0.32);
          c.stroke();
          c.restore();
        }
      });
    });
    // 左边那根竖线（老师的邻接表）
    c.save();
    c.strokeStyle = COL.text;
    c.lineWidth = 3;
    c.lineCap = "round";
    c.beginPath();
    c.moveTo(g.x + g.barX, g.rowY(0) + 4);
    c.lineTo(g.x + g.barX, g.rowY(rows.length) - 4);
    c.stroke();
    c.restore();
    const cellOf = (a) => (a && a.row != null && a.at != null ? g.cell(a.row, Number(a.at)) : null);
    slideFrame(D, cellOf(pa), cellOf(ca));
  }

  function drawMatrix(D) {
    const { c, def, S, P, u } = D;
    const g = D.Lg.g.matrix;
    const d = def.matrix;
    const pm = P.show.has("matrix") ? P.st.matrix || {} : {};
    const cm = S.st.matrix || {};
    slideBand(D, "matrix", (r) => (r.st.matrix && r.st.matrix.row != null ? g.row(r.st.matrix.row) : null), (q, a) => band(c, q[0], q[1], q[2], q[3], a));
    slideBand(D, "matrix", (r) => (r.st.matrix && r.st.matrix.col != null ? g.col(r.st.matrix.col) : null), (q, a) => vband(c, q[0], q[1], q[2], q[3], a));
    const n = g.labels.length;
    const fl = font(g.size, 600);
    const fc = font(g.size, 400);
    const mid = g.ch / 2 + g.size * 0.35;
    if (d.colTitle) put(c, d.colTitle, g.cx(0) + (n * g.cw) / 2, g.y + g.colT * 0.7, font(g.size, 500), COL.sub, "center");
    if (d.rowTitle) put(c, d.rowTitle, g.x, g.cy(0) + (n * g.ch) / 2 + g.size * 0.35, font(g.size, 500), COL.sub);
    const hot = (m, a, b) => ((m.hot || []).some((h) => String(h[0]) === a && String(h[1]) === b) ? 1 : 0);
    const kf = ease(seg(u, 0, 0.4));
    g.labels.forEach((l, k) => {
      put(c, l, g.cx(k) + g.cw / 2, g.y + g.colT + mid, fl, COL.text, "center");
      put(c, l, g.x + g.rowT + g.labW / 2, g.cy(k) + mid, fl, COL.text, "center");
    });
    (d.cells || []).forEach((row, a) =>
      (row || []).forEach((cell, b) => {
        const hk = lerp(hot(pm, g.labels[a], g.labels[b]), hot(cm, g.labels[a], g.labels[b]), kf);
        put(c, String(cell), g.cx(b) + g.cw / 2, g.cy(a) + mid, hk > 0.5 ? font(g.size, 600) : fc, inkAcc(hk), "center");
        if (hk > 0.003) frame(c, g.cell(g.labels[a], g.labels[b]), hk);
      }),
    );
    // 表头下面、行标右边各一根线
    c.save();
    c.strokeStyle = COL.text;
    c.lineWidth = 3;
    c.lineCap = "round";
    c.beginPath();
    c.moveTo(g.x + g.rowT + 6, g.cy(0));
    c.lineTo(g.cx(n) - 2, g.cy(0));
    c.moveTo(g.cx(0), g.y + g.colT + 6);
    c.lineTo(g.cx(0), g.cy(n) - 2);
    c.stroke();
    c.restore();
  }

  /** 容器里的一格。sty：{ stroke, sw, fill, ink, cut }，cut 是红线划到几成。 */
  function drawCell(c, g, it, x, y, w, h, sty, scale = 1) {
    c.save();
    c.translate(x + w / 2, y + h / 2);
    c.scale(scale, scale);
    c.beginPath();
    c.roundRect(-w / 2, -h / 2, w, h, 12 * g.s);
    c.fillStyle = sty.fill;
    c.fill();
    if (sty.frame > 0.003) {
      c.save();
      c.globalAlpha *= sty.frame;
      c.strokeStyle = css(sty.stroke);
      c.lineWidth = sty.sw;
      c.stroke();
      c.restore();
    }
    const a = String(it.t ?? "");
    const b = it.s != null && it.s !== "" ? String(it.s) : "";
    const fa = font(g.size, 600);
    const fb = font(g.small, 400);
    const wa = tw(c, a, fa);
    const wb = b ? tw(c, b, fb) + 12 * g.s : 0;
    const x0 = -(wa + wb) / 2;
    const base = g.size * 0.35;
    put(c, a, x0, base, fa, css(sty.ink));
    if (b) put(c, b, x0 + wa + 12 * g.s, base - 1, fb, css(sty.ink));
    if (sty.cut > 0.003) {
      c.strokeStyle = RED(0.85);
      c.lineWidth = 3.5;
      c.lineCap = "round";
      c.beginPath();
      c.moveTo(x0 - 5, base - g.size * 0.32);
      c.lineTo(x0 - 5 + (wa + wb + 10) * sty.cut, base - g.size * 0.32);
      c.stroke();
    }
    c.restore();
  }
  const cellStyle = (m) =>
    m === "new"
      ? { stroke: COL.acc, sw: 4.5, fillv: mixv(COL.bgv, COL.acc, lift(0.12)), ink: COL.acc, cut: 0 }
      : m === "now"
        ? { stroke: COL.ink, sw: 6.5, fillv: COL.bgv, ink: COL.ink, cut: 0 }
        : m === "cut"
          ? { stroke: COL.grey, sw: 3, fillv: COL.bgv, ink: COL.grey, cut: 1 }
          : { stroke: COL.ink, sw: 3, fillv: COL.bgv, ink: COL.ink, cut: 0 };
  const mixCell = (A, B, k) => ({ stroke: mixv(A.stroke, B.stroke, k), sw: lerp(A.sw, B.sw, k), fill: css(mixv(A.fillv, B.fillv, k)), ink: mixv(A.ink, B.ink, k), cut: B.cut ? (A.cut ? 1 : MO.ease.draw(k)) : A.cut * (1 - k), frame: 1 });

  function drawBox(D) {
    const { c, def, S, P, u, df } = D;
    const g = D.Lg.g.box;
    const d = def.box;
    const pb = P.show.has("box") ? P.st.box || [] : [];
    const cb = S.st.box || [];
    const ps = g.slots(pb);
    const cs = g.slots(cb);
    const kMove = MO.ease.travel(seg(u, 0.03, 0.5));
    const kf = ease(seg(u, 0, 0.45));
    if (d.title) put(c, d.title, g.x, g.y + g.titleH * 0.68, font(38 * g.s, 600), COL.text);
    // 两头的小字：左边的不动，右边的跟着最后一格走
    const fEnd = font(g.small, 400);
    const endY = (q) => q + g.cellH / 2 + g.small * 0.35;
    if (g.ends[0]) put(c, g.ends[0], g.x, endY(g.y + g.titleH), fEnd, COL.dim);
    if (g.ends[1]) {
      const a = g.flow(pb);
      const b = g.flow(cb);
      put(c, g.ends[1], g.x + lerp(a.endX, b.endX, kMove) + 16 * g.s, endY(g.y + lerp(a.endY, b.endY, kMove)), fEnd, COL.dim);
    }
    const G = D.Lg.g.graph;
    const flying = [];
    for (const q of cs) {
      const old = ps.find((o) => o.id === q.id);
      if (old) {
        const sty = mixCell(cellStyle(old.it.m), cellStyle(q.it.m), kf);
        drawCell(c, g, q.it, lerp(old.x, q.x, kMove), lerp(old.y, q.y, kMove), lerp(old.w, q.w, kMove), q.h, sty);
        continue;
      }
      // 新进来的：图上有同名的点，就从那个点上飞进来；没有就原地移进来
      const node = G && S.show.has("graph") ? G.N.get(String(q.it.t)) : null;
      const start = (df.lead.get(String(q.it.t)) || 0) + 0.1;
      const sty = { ...mixCell(cellStyle(q.it.m), cellStyle(q.it.m), 1) };
      if (node) {
        const k = seg(u, start, start + FLY);
        if (k <= 0) continue;
        const f = MO.fly.at({ x: node.x, y: node.y, size: node.h }, { x: q.x + q.w / 2, y: q.y + q.h / 2, size: q.h }, k);
        flying.push(() => {
          c.save();
          c.globalAlpha *= clamp(k / 0.14);
          drawCell(c, g, q.it, f.x - q.w / 2, f.y - q.h / 2, q.w, q.h, { ...sty, frame: 0.35 + 0.65 * f.rest }, (f.size / q.h) * f.scale);
          c.restore();
        });
      } else {
        const m = MO.arrive(u - start, { from: "right", distance: 16, duration: 0.6 });
        if (m.alpha <= 0.003) continue;
        c.save();
        c.globalAlpha *= m.alpha;
        drawCell(c, g, q.it, q.x + m.dx, q.y, q.w, q.h, sty);
        c.restore();
      }
    }
    // 拿走的：同一步访问顺序里多了同一个字就飞过去，否则淡出
    const O = D.Lg.g.out;
    for (const old of ps) {
      if (cs.some((q) => q.id === old.id)) continue;
      const sty = { ...mixCell(cellStyle(old.it.m), cellStyle(old.it.m), 1) };
      let to = -1;
      for (const [k, src] of df.outFrom) if (src.id === old.id) to = k;
      if (to >= 0 && O && S.show.has("out")) {
        const k = seg(u, 0.05, 0.05 + FLY);
        if (k >= 1) continue;
        const slot = O.slot(to);
        const f = MO.fly.at({ x: old.x + old.w / 2, y: old.y + old.h / 2, size: old.h }, { x: slot.x, y: slot.y, size: old.h * (O.size / g.size) }, k);
        flying.push(() => drawCell(c, g, { t: old.it.t }, f.x - old.h / 2, f.y - old.h / 2, old.h, old.h, { ...sty, fill: rgba(COL.bgv, 1 - f.rest), frame: 1 - f.rest, cut: 0 }, (f.size / old.h) * f.scale));
      } else {
        const a = 1 - ease(seg(u, 0, 0.32));
        if (a <= 0.003) continue;
        c.save();
        c.globalAlpha *= a;
        drawCell(c, g, old.it, old.x, old.y - 10 * (1 - a), old.w, old.h, sty);
        c.restore();
      }
    }
    D.late.push(...flying);
  }

  function drawOut(D) {
    const { c, def, S, P, u, df } = D;
    const g = D.Lg.g.out;
    const d = def.out;
    const po = P.show.has("out") ? P.st.out || [] : [];
    const co = S.st.out || [];
    if (d.title) put(c, d.title, g.x, g.y + g.rowH / 2 + 38 * g.s * 0.35, font(38 * g.s, 600), COL.text);
    const f = font(g.size, 600);
    co.forEach((o, k) => {
      const slot = g.slot(k);
      let a = 1;
      let dy = 0;
      if (k >= po.length) {
        if (df.outFrom.has(k)) a = u >= 0.05 + FLY ? 1 : 0;
        else {
          const lead = (df.lead.get(String(o)) || 0) + 0.15;
          const m = MO.arrive(u - lead, { distance: 12, duration: 0.5 });
          a = m.alpha;
          dy = m.dy;
        }
      }
      if (a <= 0.003) return;
      c.save();
      c.globalAlpha *= a;
      put(c, String(o), slot.x, slot.y + g.size * 0.35 + dy, f, COL.text, "center");
      c.restore();
    });
  }

  function drawTable(D) {
    const { c, def, S, P, u } = D;
    const g = D.Lg.g.table;
    const had = P.show.has("table");
    const pt = had ? P.st.table || {} : {};
    const ct = S.st.table || {};
    const pr = pt.rows || [];
    const cr = ct.rows || [];
    const nc = g.cols.length;
    const kf = ease(seg(u, 0, 0.45));
    const kRow = ease(seg(u, 0, 0.35));
    const base = g.pitch / 2 + g.size * 0.35;
    const X = (k) => g.x + g.xs[k];
    const Y = (r) => g.y + (r + 1) * g.pitch;
    const hotOf = (m) => (Array.isArray(m.hot) && m.hot.length === 2 ? m.hot : null);
    const ph = hotOf(pt);
    const chh = hotOf(ct);
    // 正在讲的格：浅蓝底（带子的颜色）
    const tint = (h, a) => {
      if (!h || a <= 0.003 || h[0] < 0 || h[1] < 0 || h[1] >= nc) return;
      c.fillStyle = FA(0.1 * a);
      c.fillRect(X(h[1]) + 1, Y(h[0]) + 1, g.xs[h[1] + 1] - g.xs[h[1]] - 2, g.pitch - 2);
    };
    if (ph && chh && ph[0] === chh[0] && ph[1] === chh[1]) tint(chh, 1);
    else {
      tint(ph, 1 - kf);
      tint(chh, kf);
    }
    // 表头
    g.cols.forEach((h, k) => fitText(c, h, X(k) + (g.xs[k + 1] - g.xs[k]) / 2, g.y + base, g.xs[k + 1] - g.xs[k] - 16, { size: g.size, weight: 600, color: COL.text }));
    // 格子里的字：和上一步比，新出现的从左到右写出来；正在讲的那一行是深的，别的行退成中灰
    const tone = (h, r) => (!h ? 0 : r === h[0] ? 0 : 1);
    for (let r = 0; r < cr.length; r++) {
      const grey = GREY * lerp(r < pr.length ? tone(ph, r) : tone(chh, r), tone(chh, r), kf);
      for (let k = 0; k < nc; k++) {
        const now = rich((cr[r] || [])[k] ?? "");
        if (!now.plain) continue;
        const old = rich(r < pr.length ? ((pr[r] || [])[k] ?? "") : "");
        const hot = chh && chh[0] === r && chh[1] === k;
        let kw = 1;
        let from = 0;
        if (now.plain !== old.plain) {
          kw = MO.ease.draw(seg(u, 0.15 + 0.06 * k, 0.15 + 0.06 * k + 0.55));
          from = now.plain.startsWith(old.plain) ? old.plain.length : 0;
        }
        const cellW = g.xs[k + 1] - g.xs[k] - 16;
        const o = { size: g.size, weight: 500, color: inkGrey(hot ? 0 : grey), k: kw, from };
        // 竖的画幅里折了行的格（g.wrap 大于 1 才有）：一行一行写，整格上下居中
        const lines = g.wrap > 1 ? wrapRich(c, (cr[r] || [])[k] ?? "", font(g.size, 500), cellW - 8 * g.s) : null;
        if (!lines || lines.length < 2) fitText(c, now, X(k) + cellW / 2 + 8, Y(r) + base, cellW, o);
        else {
          const head = from + kw * (now.plain.length - from); // 写到第几个字了
          lines.forEach((line, j) => {
            const n = line.plain.length;
            const f0 = clamp(from - line.start, 0, n);
            fitText(c, line, X(k) + cellW / 2 + 8, Y(r) + base + (j - (lines.length - 1) / 2) * g.lead, cellW, { ...o, from: f0, k: kw >= 1 ? 1 : n > f0 ? clamp((head - line.start - f0) / (n - f0)) : 1 });
          });
        }
      }
    }
    // 格线（老师的表：墨色的格线）。新的一行连同它的线一起出来。
    c.save();
    c.strokeStyle = COL.text;
    c.lineWidth = 2.5;
    c.lineJoin = "round";
    const grid = (rows, a) => {
      if (a <= 0.003) return;
      c.globalAlpha = D.alpha * a;
      c.beginPath();
      for (let k = 0; k <= nc; k++) {
        c.moveTo(X(k), rows[0]);
        c.lineTo(X(k), rows[1]);
      }
      for (let yy = rows[0]; yy <= rows[1] + 0.5; yy += g.pitch) {
        c.moveTo(g.x, yy);
        c.lineTo(g.x + g.w, yy);
      }
      c.stroke();
    };
    const keep = Math.min(pr.length, cr.length);
    grid([g.y, Y(keep)], 1);
    if (cr.length > keep) grid([Y(keep), Y(cr.length)], kRow);
    if (pr.length > keep) grid([Y(keep), Y(pr.length)], 1 - kRow);
    c.restore();
  }
  /** 格子里居中的一段字；太宽就缩到放得下。 */
  function fitText(c, s, cx, y, maxW, o) {
    const rs = typeof s === "string" ? rich(s) : s;
    const wide = tw(c, rs.plain, font(o.size, o.weight));
    const size = wide > maxW && maxW > 10 ? (o.size * maxW) / wide : o.size;
    runs(c, rs, cx, y, { ...o, size, align: "center" });
  }

  function drawCode(D) {
    const { c, S, P } = D;
    const g = D.Lg.g.code;
    slideBand(D, "code", (r) => (r.st.code && r.st.code.line != null ? g.line(Number(r.st.code.line)) : null), (q, a) => band(c, q[0], q[1], q[2], q[3], a));
    const was = P.show.has("code") && P.st.code ? Number(P.st.code.line) : 0;
    const is = S.st.code ? Number(S.st.code.line) : 0;
    const kf = ease(seg(D.u, 0, 0.45));
    const f = fontM(g.size, 400);
    g.lines.forEach((l, k) => {
      const a = was ? (was === k + 1 ? 0 : 1) : 0;
      const b = is ? (is === k + 1 ? 0 : 1) : 0;
      put(c, l, g.x + g.padX, g.y + k * g.pitch + g.pitch / 2 + g.size * 0.34, f, inkGrey(0.5 * lerp(a, b, kf)));
    });
  }

  function drawLines(D) {
    const { c, S, P, u } = D;
    const g = D.Lg.g.lines;
    const had = P.show.has("lines");
    const pl = had ? P.st.lines || {} : {};
    const cl = S.st.lines || {};
    const total = g.items.length;
    const pn = had ? clamp(pl.n ?? total, 0, total) : 0;
    const cn = clamp(cl.n ?? total, 0, total);
    const kf = ease(seg(u, 0, 0.45));
    const tone = (m, k) => (m.hot == null ? 0 : m.hot === k ? 0 : 1);
    for (let k = 0; k < Math.max(pn, cn); k++) {
      const isNew = k >= pn;
      const gone = k >= cn;
      const start = 0.05 + 0.12 * Math.max(0, k - pn);
      const cutA = (pl.cut || []).includes(k) && !isNew ? 1 : 0;
      const cutB = (cl.cut || []).includes(k) ? 1 : 0;
      const ck = cutA && cutB ? 1 : cutB ? MO.ease.draw(seg(u, isNew ? start + 0.5 : 0.05, (isNew ? start + 0.5 : 0.05) + 0.45)) : cutA * (1 - kf);
      const grey = Math.max(GREY * lerp(isNew ? tone(cl, k) : tone(pl, k), tone(cl, k), kf), GREY * (cutB ? ck : cutA * (1 - kf)));
      c.save();
      if (gone) c.globalAlpha *= 1 - ease(seg(u, 0, 0.3));
      g.items[k].forEach((line, n) => {
        const y = g.y + g.tops[k] + n * g.lead + g.lead / 2 + g.size * 0.35;
        const kw = isNew ? MO.ease.draw(seg(u, start + 0.25 * n, start + 0.25 * n + 0.6)) : 1;
        const wide = runs(c, line, g.x, y, { size: g.size, weight: 400, color: inkGrey(grey), k: kw });
        if (ck > 0.003 && kw > 0) {
          c.strokeStyle = RED(0.85);
          c.lineWidth = 3.5;
          c.lineCap = "round";
          c.beginPath();
          c.moveTo(g.x - 4, y - g.size * 0.32);
          c.lineTo(g.x - 4 + (wide + 8) * ck, y - g.size * 0.32);
          c.stroke();
        }
      });
      c.restore();
    }
  }

  function drawStem(D) {
    const { c, S, P, u } = D;
    const g = D.Lg.g.stem;
    const ranges = (st) => {
      const out = [];
      for (const h of (st && st.hot) || []) {
        const at = g.plain.indexOf(String(h));
        if (at >= 0 && h) out.push([at, at + String(h).length]);
      }
      return out;
    };
    const pr = P.show.has("stem") ? ranges(P.st.stem) : [];
    const cr = ranges(S.st.stem);
    const kf = MO.ease.draw(seg(u, 0.05, 0.6));
    const inR = (rs, n) => rs.some(([a, b]) => n >= a && n < b);
    const paint = (k) => (k === 3 ? COL.teal : k === 4 ? inkAcc(kf) : k === 5 ? inkAcc(1 - kf) : k === 1 ? COL.teal : k === 2 ? COL.dim : null);
    g.lines.forEach((line, n) => {
      // 这一行按「上一步是不是蓝的、这一步是不是蓝的」切开：一直蓝、刚变蓝、刚退回去、一直是平常的
      const cut = [];
      let at = line.start;
      for (const r of line) {
        let piece = "";
        let kind = -1;
        for (let j = 0; j < r.t.length; j++) {
          const was = inR(pr, at + j);
          const is = inR(cr, at + j);
          const kk = r.k === 2 ? 2 : was && is ? 3 : is ? 4 : was ? 5 : r.k;
          if (kk !== kind && piece) {
            cut.push({ t: piece, k: kind });
            piece = "";
          }
          kind = kk;
          piece += r.t[j];
        }
        if (piece) cut.push({ t: piece, k: kind });
        at += r.t.length;
      }
      cut.plain = line.plain;
      runs(c, cut, g.x, g.y + n * g.lead + g.lead / 2 + g.size * 0.35, { size: g.size, weight: 400, color: COL.text, paint });
    });
  }

  /** 标注指着的那样东西现在在哪（画幅里的矩形）。 */
  function anchor(Lg, r, at) {
    const s = String(at || "");
    const cut = s.indexOf(":");
    const kind = cut < 0 ? s : s.slice(0, cut);
    const arg = cut < 0 ? "" : s.slice(cut + 1);
    const g = Lg.g;
    const whole = (q) => (q ? [q.x, q.y, q.w, q.h] : null);
    if (!r.show.has(kind === "node" || kind === "edge" ? "graph" : kind)) return null;
    if (kind === "node") {
      const q = g.graph && g.graph.N.get(arg);
      return q ? [q.x - q.w / 2, q.y - q.h / 2, q.w, q.h] : null;
    }
    if (kind === "edge") {
      const e = g.graph && g.graph.E.get(arg);
      return e ? [e.mid.x - 6, e.mid.y - 6, 12, 12] : null;
    }
    if (kind === "adj" && g.adj) {
      if (!arg) return whole(g.adj);
      const dot = arg.lastIndexOf(".");
      return dot > 0 && /^\d+$/.test(arg.slice(dot + 1)) ? g.adj.cell(arg.slice(0, dot), Number(arg.slice(dot + 1))) : g.adj.row(arg);
    }
    if (kind === "box" && g.box) {
      const slots = g.box.slots(r.st.box || []);
      if (arg) {
        const one = slots.find((q) => String(q.id) === arg);
        return one ? [one.x, one.y, one.w, one.h] : null;
      }
      const end = slots.length ? Math.max(...slots.map((q) => q.x + q.w)) : g.box.x + g.box.lead + g.box.cellH;
      return [g.box.x, g.box.y + g.box.titleH, end - g.box.x, g.box.h - g.box.titleH];
    }
    if (kind === "out" && g.out) return whole(g.out);
    if (kind === "table" && g.table) {
      const [a, b] = arg.split(",").map(Number);
      return arg ? g.table.cell(a, b) : whole(g.table);
    }
    if (kind === "matrix" && g.matrix) {
      const [a, b] = arg.split(",");
      return arg ? g.matrix.cell(a, b) : whole(g.matrix);
    }
    if (kind === "code" && g.code) return arg ? g.code.line(Number(arg)) : whole(g.code);
    if (kind === "lines" && g.lines) return arg ? g.lines.item(Number(arg)) : whole(g.lines);
    if (kind === "stem" && g.stem) return whole(g.stem);
    return null;
  }
  /** 标注的字摆在哪：围着那样东西找一处不压别的东西、不出画面的地方。 */
  function calloutAt(c, Lg, r) {
    const co = r.st.callout;
    if (!co || !co.text) return null;
    if (r.co !== undefined) return r.co;
    const target = anchor(Lg, r, co.at);
    if (!target) return (r.co = null);
    const text = String(co.text);
    const f = font(36, 600);
    const bw = tw(c, text, f) + 32;
    const bh = 56;
    const [tx, ty, tw0, th] = target;
    const cx = tx + tw0 / 2;
    const cy = ty + th / 2;
    const kind = String(co.at).split(":")[0];
    const inGraph = kind === "node" || kind === "edge";
    const walls = [];
    for (const [n, g] of Object.entries(Lg.g)) {
      if (!r.show.has(n)) continue;
      if (n === "graph") {
        for (const q of g.N.values()) {
          walls.push([q.x - q.w / 2 - 6, q.y - q.h / 2 - 6, q.w + 12, q.h + 12, 3]);
          if (q.tx != null && (r.st.tag || {})[q.id] != null) walls.push([q.tx - q.tw / 2 - 4, q.ty - 20, q.tw + 8, 40, 3]);
        }
        for (const e of g.E.values()) {
          for (let k = 2; k < e.pts.length - 1; k += 3) walls.push([e.pts[k].x - 9, e.pts[k].y - 9, 18, 18, 1]);
          if (e.w != null) walls.push([e.wx - 30, e.wy - 18, 60, 36, 2]);
        }
      } else walls.push([g.x - 6, g.y - 6, g.w + 12, g.h + 12, 2]);
    }
    const home = inGraph ? null : Lg.g[kind];
    const gap = inGraph ? 34 : 40;
    const spots = [
      [cx - bw / 2, ty - gap - bh],
      [cx - bw / 2, ty + th + gap],
      [tx + tw0 + gap, cy - bh / 2],
      [tx - gap - bw, cy - bh / 2],
      [tx + tw0 + gap * 0.6, ty - gap * 0.8 - bh],
      [tx - gap * 0.6 - bw, ty - gap * 0.8 - bh],
      [tx + tw0 + gap * 0.6, ty + th + gap * 0.8],
      [tx - gap * 0.6 - bw, ty + th + gap * 0.8],
      [cx - bw / 2, ty - gap * 2.6 - bh],
      [cx - bw / 2, ty + th + gap * 2.6],
      [tx + tw0 + gap * 3, cy - bh / 2],
      [tx - gap * 3 - bw, cy - bh / 2],
    ];
    if (home)
      spots.push(
        [home.x + home.w + gap, cy - bh / 2],
        [home.x - gap - bw, cy - bh / 2],
        [clamp(cx - bw / 2, home.x, Math.max(home.x, home.x + home.w - bw)), home.y - gap - bh],
        [clamp(cx - bw / 2, home.x, Math.max(home.x, home.x + home.w - bw)), home.y + home.h + gap],
      );
    let best = null;
    spots.forEach(([bx, by], order) => {
      let score = order * 40;
      if (bx < 24 || by < 16 || bx + bw > W - 24 || by + bh > AREA.y1 + 6) score += 1e7;
      for (const [wx, wy, ww, wh, weight] of walls) {
        const ox = Math.min(bx + bw, wx + ww) - Math.max(bx, wx);
        const oy = Math.min(by + bh, wy + wh) - Math.max(by, wy);
        if (ox > 0 && oy > 0) score += ox * oy * weight;
      }
      if (!best || score < best.score) best = { score, x: bx, y: by };
    });
    // 细线：从字的边上到那样东西的边上
    const bcx = best.x + bw / 2;
    const bcy = best.y + bh / 2;
    const edge = (rx, ry, rw, rh, px, py, pad) => {
      const dx = px - (rx + rw / 2);
      const dy = py - (ry + rh / 2);
      const k = 1 / Math.max(Math.abs(dx) / (rw / 2 + pad), Math.abs(dy) / (rh / 2 + pad), 1e-6);
      return { x: rx + rw / 2 + dx * Math.min(1, k), y: ry + rh / 2 + dy * Math.min(1, k) };
    };
    const from = edge(best.x, best.y, bw, bh, cx, cy, 2);
    let to = edge(tx, ty, tw0, th, bcx, bcy, 6);
    if (kind === "node") {
      const d = Math.hypot(bcx - cx, bcy - cy) || 1;
      to = { x: cx + ((bcx - cx) / d) * (Math.max(tw0, th) / 2 + 8), y: cy + ((bcy - cy) / d) * (th / 2 + 8) };
    }
    return (r.co = { text, x: best.x, y: best.y, w: bw, h: bh, route: MO.connect.route(from, to, { kind: "straight" }) });
  }
  function drawCallout(D) {
    const { c, S, P, u } = D;
    const cur = calloutAt(c, D.Lg, S);
    const prev = P !== EMPTY && P.st.callout ? calloutAt(c, D.Lg, P) : null;
    const keep = cur && prev && cur.text === prev.text && same(S.st.callout, P.st.callout);
    const one = (q, kIn, kLine, a) => {
      if (!q || a <= 0.003 || kIn <= 0.003) return;
      c.save();
      c.globalAlpha *= a * clamp(kIn * 1.3);
      c.translate(0, 8 * (1 - kIn));
      c.fillStyle = rgba(COL.bgv, 0.94);
      c.beginPath();
      c.roundRect(q.x, q.y, q.w, q.h, 12);
      c.fill();
      put(c, q.text, q.x + q.w / 2, q.y + q.h / 2 + 36 * 0.35, font(36, 600), COL.teal, "center");
      c.restore();
      if (kLine > 0) {
        c.save();
        c.globalAlpha *= a;
        MO.connect.draw(c, q.route, kLine, { color: COL.teal, width: 2.5, rim: COL.bg, duration: 0.5, dotRadius: 5 });
        c.restore();
      }
    };
    if (keep) return one(cur, 1, 99, 1);
    if (prev) one(prev, 1, 99, 1 - ease(seg(u, 0, 0.25)));
    if (cur) one(cur, MO.ease.arrive(seg(u, 0.2, 0.65)), u - 0.55, 1);
  }

  const DRAW = { stem: drawStem, graph: drawGraph, adj: drawAdj, matrix: drawMatrix, box: drawBox, out: drawOut, table: drawTable, code: drawCode, lines: drawLines };
  const ORDER = ["stem", "table", "code", "lines", "matrix", "adj", "out", "graph", "box"];

  /** 一个场景在某一步的样子：S 是这一步，P 是上一步（或者空台），u 是过渡开始以后过了几秒。 */
  function drawScene(c, M, S, P, u, i, tt) {
    const Lg = M.L[S.scene];
    if (!Lg) return;
    const D = { c, M, Lg, def: S.def, S, P, u, i, tt, df: S.df, late: [], alpha: c.globalAlpha };
    let arriving = 0;
    for (const n of ORDER) {
      if (!Lg.g[n]) continue;
      const inS = S.show.has(n);
      const inP = P.show.has(n);
      if (!inS && !inP) continue;
      let k = 1;
      let rise = 0;
      if (inS && !inP) {
        k = MO.ease.arrive(seg(u, 0.04 + 0.07 * arriving, 0.64 + 0.07 * arriving));
        rise = 12 * (1 - k);
        arriving++;
      } else if (!inS) k = 1 - ease(seg(u, 0, 0.25));
      if (k <= 0.003) continue;
      c.save();
      c.globalAlpha *= k;
      D.alpha = c.globalAlpha;
      if (rise) c.translate(0, rise);
      // 这一步撤下去的：照上一步的样子淡出
      if (inS) DRAW[n](D);
      else DRAW[n]({ ...D, S: P, P, u: 99, i: i - 1, df: P.df || S.df });
      c.restore();
    }
    D.alpha = c.globalAlpha;
    drawCallout(D);
    for (const fn of D.late) fn(); // 飞着的字母在最上面
  }

  /** 整个画面：第 tt 秒。过渡开始以前就是上一步讲完的样子；换场景时上一个场景先淡出。 */
  function scene(c, M, tt) {
    const { R, T } = M;
    const i = T.idx(tt);
    const r = R[i];
    const u = (tt - r.t0) / r.z;
    const before = (j) => (R[j].first ? EMPTY : R[j - 1]);
    if (u <= 0) {
      if (i > 0) drawScene(c, M, R[i - 1], before(i - 1), 99, i - 1, tt);
      return;
    }
    if (r.first && i > 0) {
      const k = 1 - ease(seg(u, 0, 0.28));
      if (k > 0.003) {
        c.save();
        c.globalAlpha *= k;
        drawScene(c, M, R[i - 1], before(i - 1), 99, i - 1, tt);
        c.restore();
      }
      return drawScene(c, M, r, EMPTY, u - 0.25, i, tt);
    }
    drawScene(c, M, r, before(i), u, i, tt);
  }

  const labelIn = (def) => {
    const map = new Map(((def.graph && def.graph.nodes) || []).map((n) => [String(n.id), String(n.label ?? n.id)]));
    return (id) => map.get(String(id)) ?? String(id);
  };

  function open(canvas, lesson, portrait) {
    setFormat(portrait ? 1320 : 0);
    // The course page draws its captions below the canvas.
    const height = portrait ? 1120 : 940;
    AREA.y1 = height - 36;
    canvas.width = W;
    canvas.height = height;
    const context = canvas.getContext("2d");
    const model = plan(context, lesson, null);
    return {
      cues: model.T.cue,
      warnings: model.warn,
      draw(index, elapsed = Infinity) {
        const cue = model.T.cue[index];
        const at = Math.min(cue.b - 0.001, model.R[index].t0 + elapsed);
        context.clearRect(0, 0, W, height);
        scene(context, model, at);
      }
    };
  }
  window.StudyGraph = {open};
})();
