// 讲解页公用的动效零件：window.EXPLAIN_MOTION（下面记作 M）。排在 GSAP 之后、各讲解页之前加载，不认识任何一页。
// 做法和数值出自 Stageshow（https://github.com/benjitaylor/skills 的 stageshow/，MIT，Copyright (c) 2026 Benji Taylor）：
// 它的零件是 React + CSS 的，这里把同样的曲线、时长和先后顺序写成两种用法：
//   canvas 页用「时间的函数」：给它时间或进度，它告诉你这一刻每样东西画在哪、画成什么样；不自己跑，所以任何时刻跳过去画面都是对的。
//   DOM 页用挂到元素上的做法（CSS 过渡和 Web Animations；要用 GSAP 的话，gsap.to(el, { ease: M.ease.travel }) 直接收这里的函数）。
//
// 1 缓动 M.ease.<名字>(k) → 0..1；M.ease.<名字>.css 是同一条曲线的 CSS 写法。交错：M.stagger(i, gap) 秒。
//     house through settle enter trip camera：kit/ease.ts（镜头里的移动、切入切出、鼠标、推近）。
//     travel：从一处到另一处，cubic-bezier(0.45, 0, 0.1, 1)；arrive：从无到有，cubic-bezier(0.25, 0.8, 0.25, 1)，0.8 到 1 秒
//       （references/motion.md，Pace and easing）。一步里几样东西按阅读顺序错开 40 到 80ms（同一节；M.STAGGER）。
//     count flyX flyY flyLift draw pop：Count.css、Fly.tsx、Fly.css、Connector.css 里各零件自己的曲线。
// 2 数字滚过去 M.roll（kit/motion/Count.tsx；motion.md，Changing text and values）：变了的数位从旧数字滚到新数字，末位先动、
//     一位晚 45ms；没变的数位和标点不动；滚的是一格一格的数字，不是把数值插值出一串中间数；位置按等宽数字留死；到了就停住。
//     up 是往上滚还是往下滚：数变大往上。负数（−290,000 到 −295,000）按绝对值给，不然十位以上会多转大半圈。
//     canvas：M.roll.draw(c, 旧字串, 新字串, 过了几秒, 右边 x, 基线 y, { size, up, font, color, alpha, duration }) 画这一刻的样子，返回宽
//             （先设好 c.font 或者给 font；左对齐的数给 align: "left"，x 就是左边，位数变了后面的数位连续让开；差得多的数给长一点的 duration）；
//             M.roll.at(旧, 新, 秒, { up }) 只要数据：每一格画哪几个字、各偏多少格、多透明；M.roll.seconds(旧, 新) 一共滚多久。
//     DOM：const r = M.roll.mount(el, 数值, { format, duration, stagger }); r.set(新数值)（r.set(数, true) 不滚直接换）；r.value 是现在的数。
//          样式在 explain-motion.css（.xm-roll）。还没滚完又 set，每一位从此刻的位置接着走。位数变了宽度是一下子变的：旁边有东西的话给它留一个固定宽的槽。
// 3 飞过去 M.fly（kit/motion/Fly.tsx；motion.md，Things that appear, travel and leave）：横向和纵向各走一条曲线，合起来是一道浅弧；
//     路上略微抬起、落地前回到原大小，软着陆不回弹；两头在起飞时定死；最后三分之一换成落点的样子，到了和落点那样东西在同一个几何上交接。
//     canvas：M.fly.at(起点 {x,y,size}, 落点 {x,y,size}, k) → { x, y, size, scale, lift, rest }，k 是这一趟过了几成（匀速）；
//             M.fly.bud(离起飞几秒) 是数字片从原数上长出来的那 0.2 秒；M.fly.seconds(距离, 是否变大) 建议飞多久（变大着走用长的收尾）。
//     DOM：M.fly.el(源元素, 落点元素, { duration, onLand }) → Promise；落地那一帧调 onLand，在那里把真的那样东西显示出来。
// 4 画线 M.connect（kit/motion/Connector.tsx；references/annotations.md）：两头都放好以后再画，约 1 秒；平出、平进，拐角是圆的，
//     不从别的东西上压过去；线到了，落点上才长出一个点（或箭头）。
//     canvas：const r = M.connect.between(矩形A, 矩形B, { gap, radius, avoid }) 或 M.connect.route(点A, 点B, { kind, radius })；
//             M.connect.draw(c, r, 开始画以后几秒, { color, width, dot, arrow })。
//     DOM：M.connect.el(svg, 点A, 点B, { kind, color }) → { remove }。
// 5 推近 M.camera（kit/motion/Camera.tsx；motion.md，Scrolling and the camera）：先把全景站住，再推到正在讲的那一块，用 camera 曲线、
//     1.1 秒；一段讲解推一次、进去再出来；推近的时候四边羽化。只给变换，页面自己套。
//     M.camera.fit(那一块 [x,y,w,h], { w, h }, { pad, max }) → { s, x, y }；M.camera.shot(此刻, { tIn, tOut }) → 推近了几成；
//     M.camera.mix(M.camera.NONE, 变换, 几成)；M.camera.apply(c, 变换)；M.camera.rect(变换, [x,y,w,h]) 把画面里的位置换成屏幕上的
//     （点选用的区域要过这一下）；M.camera.feather(c, { w, h }, 几成, 底色)。
// 6 出现和离开 M.arrive / M.leave（motion.md，Things that appear, travel and leave：nothing pops、whole arrivals）：新东西整块移进来，
//     淡入跟着位移走、不先淡完再动；实心的东西（卡片、窗口）几乎不透明地移进来（solid）；内容在容器之后到（M.after(i)）；
//     新来的要占地方时邻居在同一段时间里连续挪开（M.makeRoom）。
//     canvas：M.arrive(入场以后几秒, { from: "below"|"above"|"left"|"right", distance, solid }) → { alpha, dx, dy, k }。
//     DOM：M.arrive.el(el, 同样的参数)、M.leave.el(el)。
// 7 跟着走的高亮 M.follow（kit/motion/Follow.tsx；motion.md，Every change moves）：带子、选中框从一处换到另一处是带着惯性弹过去的，
//     不是每次从静止重新起步。M.follow.at([[时间, [x,y,w,h]], …], 此刻) → [x,y,w,h]。
(() => {
  "use strict";
  const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
  const lerp = (a, b, k) => a + (b - a) * k;
  const seg = (t, a, b) => (b > a ? clamp((t - a) / (b - a)) : t >= b ? 1 : 0);

  // ---------- 1 缓动 ----------
  /** cubic-bezier(x1, y1, x2, y2) 写成时间 0..1 的函数，算法和 CSS 一样（kit/ease.ts 的 bezier）。 */
  function bezier(x1, y1, x2, y2) {
    const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx;
    const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
    const X = (u) => ((ax * u + bx) * u + cx) * u;
    const dX = (u) => (3 * ax * u + 2 * bx) * u + cx;
    return (t) => {
      if (t <= 0) return 0;
      if (t >= 1) return 1;
      let u = t;
      for (let i = 0; i < 8; i++) {
        const d = dX(u);
        if (Math.abs(d) < 1e-6) break;
        const next = u - (X(u) - t) / d;
        if (next < 0 || next > 1) break;
        u = next;
      }
      if (Math.abs(X(u) - t) > 1e-6) {
        let lo = 0, hi = 1;
        for (let i = 0; i < 40; i++) {
          u = (lo + hi) / 2;
          if (X(u) < t) lo = u;
          else hi = u;
        }
      }
      return ((ay * u + by) * u + cy) * u;
    };
  }
  const CURVES = {
    house: [0.65, 0, 0.1, 1],
    through: [0.8, 0, 0.1, 1],
    settle: [0.05, 0.85, 0.3, 1],
    enter: [0.1, 0.8, 0.3, 0.95],
    trip: [0.78, 0, 0.17, 1],
    camera: [0.45, 0, 0.1, 1],
    travel: [0.45, 0, 0.1, 1],
    arrive: [0.25, 0.8, 0.25, 1],
    count: [0.3, 0.75, 0.1, 1],
    flyX: [0.35, 0, 0.2, 1],
    flyY: [0.3, 0.6, 0.15, 1],
    flyLift: [0.33, 1, 0.68, 1],
    draw: [0.65, 0, 0.35, 1],
    pop: [0.22, 1, 0.36, 1],
  };
  const ease = {};
  for (const [name, curve] of Object.entries(CURVES)) {
    const fn = bezier(...curve);
    fn.curve = curve;
    fn.css = `cubic-bezier(${curve.join(", ")})`;
    ease[name] = fn;
  }
  const STAGGER = { min: 0.04, max: 0.08, gap: 0.06, tiles: 0.1 };
  /** 一组里第 i 样东西比第一样晚多少秒（组内 40 到 80ms）。 */
  const stagger = (i, gap = STAGGER.gap) => i * clamp(gap, STAGGER.min, STAGGER.max);
  const reduced = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

  // ---------- 6 出现和离开 ----------
  const SIDE = { below: [0, 1], above: [0, -1], left: [-1, 0], right: [1, 0] };
  /** 入场：t 是入场开始以后过了几秒。整块移进来；淡入占位移的前一半，实心的东西（solid）只占开头一小段。 */
  function arrive(t, o = {}) {
    const dur = o.duration ?? 0.9;
    const k = ease.arrive(seg(t, 0, dur));
    const [sx, sy] = SIDE[o.from ?? "below"];
    const off = (o.distance ?? 14) * (1 - k);
    const fade = seg(t, 0, dur * (o.solid ? 0.18 : 0.5));
    return { k, alpha: t <= 0 ? 0 : fade * fade * (3 - 2 * fade), dx: sx * off, dy: sy * off, done: t >= dur };
  }
  /** 离场：t 是开始离开以后过了几秒。先动起来再淡掉，比入场快。 */
  function leave(t, o = {}) {
    const dur = o.duration ?? 0.4;
    const k = ease.travel(seg(t, 0, dur));
    const [sx, sy] = SIDE[o.to ?? "below"];
    const off = (o.distance ?? 10) * k;
    return { k: 1 - k, alpha: 1 - seg(t, dur * 0.25, dur), dx: sx * off, dy: sy * off, done: t >= dur };
  }
  /** 内容在容器之后到：第 i 样内容比容器晚多少秒开始入场。 */
  const after = (i = 0, o = {}) => (o.lead ?? 0.12) + stagger(i, o.gap);
  /** 邻居让位：新来的东西要占 size 这么大，邻居此刻该挪开多少（和新东西入场同一段时间，连续地挪）。 */
  const makeRoom = (t, size, o = {}) => size * ease.travel(seg(t, 0, o.duration ?? 0.46));
  const shift = (o, k) => {
    const [sx, sy] = SIDE[o.from ?? o.to ?? "below"];
    const d = (o.distance ?? 14) * k;
    return `translate(${sx * d}px, ${sy * d}px)`;
  };
  arrive.el = (el, o = {}) => {
    const dur = (o.duration ?? 0.9) * 1000;
    if (reduced()) return null;
    const half = o.solid ? 0.18 : 0.5;
    return el.animate(
      [
        { opacity: 0, transform: shift(o, 1), offset: 0 },
        { opacity: 1, offset: half },
        { opacity: 1, transform: "none", offset: 1 },
      ],
      { duration: dur, delay: (o.delay ?? 0) * 1000, easing: ease.arrive.css, fill: "backwards" },
    );
  };
  leave.el = (el, o = {}) => {
    if (reduced()) return null;
    return el.animate([{ opacity: 1, transform: "none" }, { opacity: 1, offset: 0.25 }, { opacity: 0, transform: shift({ distance: 10, ...o }, 1) }], { duration: (o.duration ?? 0.4) * 1000, easing: ease.travel.css, fill: "forwards" });
  };

  // ---------- 2 数字滚过去 ----------
  const isDigit = (ch) => ch !== undefined && ch >= "0" && ch <= "9";
  /** 旧字串和新字串从右边对齐，一格一格比：两边都是数字就滚（steps 是滚几格，正的往上），一样的不动，其余的一出一进。 */
  function rollPlan(from, to, up) {
    const cells = [];
    let col = 0;
    for (let k = 0; k < Math.max(from.length, to.length); k++) {
      const a = from[from.length - 1 - k];
      const b = to[to.length - 1 - k];
      if (isDigit(a) && isDigit(b)) {
        const steps = a === b ? 0 : up ? (Number(b) - Number(a) + 10) % 10 : -((Number(a) - Number(b) + 10) % 10);
        cells.push({ kind: "digit", from: Number(a), to: Number(b), steps, col: col++ });
      } else if (a === b) cells.push({ kind: "same", ch: a, col });
      else cells.push({ kind: "swap", out: a ?? "", in: b ?? "", col: isDigit(a) || isDigit(b) ? col++ : col });
    }
    return cells;
  }
  const rollOpts = (o) => ({ duration: o.duration ?? 0.7, gap: o.stagger ?? 0.045 });
  /** 一共滚多久（秒）：一位 0.7 秒，从末位起一位晚 45ms。 */
  function rollSeconds(from, to, o = {}) {
    const { duration, gap } = rollOpts(o);
    const moving = rollPlan(from, to, true).filter((cell) => cell.kind === "swap" || cell.steps);
    return moving.length ? duration + gap * Math.max(...moving.map((cell) => cell.col)) : 0;
  }
  /** 这一刻每一格画什么（从右往左）：{ w: 宽度按哪个字算, glyphs: [{ ch, dy: 偏几格（正的在下面）, alpha }] }。 */
  function rollAt(from, to, t, o = {}) {
    const { duration, gap } = rollOpts(o);
    const near = (dy) => 1 - clamp((Math.abs(dy) - 0.3) / 0.62);
    return rollPlan(from, to, o.up ?? true).map((cell) => {
      const p = ease.count(seg(t, cell.col * gap, cell.col * gap + duration));
      if (cell.kind === "same") return { w: cell.ch, digit: isDigit(cell.ch), glyphs: [{ ch: cell.ch, dy: 0, alpha: 1 }] };
      if (cell.kind === "digit") {
        const pos = cell.steps * p;
        const base = Math.floor(pos);
        const f = pos - base;
        const digit = (n) => String((((cell.from + n) % 10) + 10) % 10);
        const glyphs = [{ ch: digit(base), dy: -f, alpha: near(f) }];
        if (f > 0.001) glyphs.push({ ch: digit(base + 1), dy: 1 - f, alpha: near(1 - f) });
        return { w: "0", digit: true, moving: cell.steps !== 0 && p > 0 && p < 1, glyphs };
      }
      const dir = (o.up ?? true) ? 1 : -1;
      const pin = seg(p, 0.3, 1);
      const pout = seg(p, 0, 0.5);
      const glyphs = [];
      if (cell.out && pout < 1) glyphs.push({ ch: cell.out, dy: -0.35 * dir * pout, alpha: 1 - pout });
      if (cell.in && pin > 0) glyphs.push({ ch: cell.in, dy: 0.35 * dir * (1 - pin), alpha: pin });
      return { w: p < 0.5 ? cell.out || cell.in : cell.in || cell.out, grow: cell.out ? 1 : p, shrink: cell.in ? 1 : 1 - p, digit: isDigit(cell.in || cell.out), moving: p > 0 && p < 1, glyphs };
    });
  }
  /** canvas：把这一刻的数画出来，右边对齐在 xr、基线在 y。数字一格一样宽。返回画了多宽。t 给负数或很大都行（没开始、滚完了）。 */
  function rollDraw(c, from, to, t, xr, y, o = {}) {
    c.save();
    if (o.font) c.font = o.font;
    if (o.color) c.fillStyle = o.color;
    const size = o.size ?? (parseFloat((/([\d.]+)px/.exec(c.font) || [0, 16])[1]) || 16);
    const base = c.globalAlpha * (o.alpha ?? 1);
    const pitch = size * 1.16;
    c.textAlign = "center";
    c.textBaseline = "alphabetic";
    const cellW = c.measureText("0").width;
    const cells = rollAt(from, to, t, o);
    for (const cell of cells) cell.width = (cell.digit ? cellW : c.measureText(cell.w).width) * (cell.grow ?? 1) * (cell.shrink ?? 1);
    const total = cells.reduce((sum, cell) => sum + cell.width, 0);
    // align: "left"：xr 给的是左边。位数变了的时候（2 到 21）左边不动，新的高位长出来，后面的数位连续地让开。
    let x = o.align === "left" ? xr + total : xr;
    for (const cell of cells) {
      const w = cell.width;
      if (cell.moving) {
        // 正在滚的这一格：一格高的窗口，上下两边是软的，数字不会被齐刷刷切掉
        c.save();
        c.beginPath();
        c.rect(x - w - 1, y - size * 0.9, w + 2, pitch);
        c.clip();
      }
      for (const g of cell.glyphs) {
        if (g.alpha <= 0.003) continue;
        c.globalAlpha = base * g.alpha;
        c.fillText(g.ch, x - w / 2, y + g.dy * pitch);
      }
      if (cell.moving) c.restore();
      x -= w;
    }
    c.restore();
    return total;
  }
  const STRIP = "012345678901234567890123456789";
  /** DOM：挂到一个元素上。r.set(新数值) 滚过去；r.value 是现在的数。 */
  function rollMount(el, value, o = {}) {
    const format = o.format ?? ((n) => Math.round(n).toLocaleString("en-US"));
    const { duration, gap } = rollOpts(o);
    const span = (cls, text) => {
      const s = document.createElement("span");
      s.className = cls;
      if (text != null) s.textContent = text;
      return s;
    };
    let shown = { value, text: format(value) };
    function paint(text, old, up, animate) {
      // 上一次还没滚完又换数：每一位从它此刻滚到的地方接着走，不跳回去重来（从右数第几位，停在带子的第几格，可以是小数）
      const live = animate
        ? [...el.querySelectorAll(".xm-roll-strip")].reverse().map((strip) => {
            const cs = getComputedStyle(strip);
            return -new DOMMatrixReadOnly(cs.transform).m42 / (parseFloat(cs.fontSize) || 16);
          })
        : [];
      el.setAttribute("aria-label", text);
      el.replaceChildren();
      const moves = [];
      for (const cell of rollPlan(old, text, up).reverse()) {
        if (cell.kind === "digit") {
          const win = span("xm-roll-digit");
          const strip = span("xm-roll-strip");
          for (const d of STRIP) strip.appendChild(span("", d));
          // 带子是三轮 0 到 9：从中间那一轮起步，往上最多走到第三轮、往下最多走到第一轮
          const at = live[cell.col];
          const start = animate ? 10 + (at === undefined || !Number.isFinite(at) ? cell.from : ((at % 10) + 10) % 10) : 10 + cell.to;
          const gap = up ? (((cell.to - start) % 10) + 10) % 10 : -((((start - cell.to) % 10) + 10) % 10);
          const end = Math.round(start + gap);
          strip.style.transform = `translateY(${-start}em)`;
          win.appendChild(strip);
          win.setAttribute("aria-hidden", "true");
          el.appendChild(win);
          if (animate && Math.abs(end - start) > 0.01) moves.push([strip, end, cell.col]);
        } else {
          const ch = cell.kind === "same" ? cell.ch : cell.in;
          if (!ch) continue;
          const s = span("xm-roll-char", ch);
          s.setAttribute("aria-hidden", "true");
          el.appendChild(s);
          if (animate && cell.kind === "swap") s.animate([{ opacity: 0 }, { opacity: 1 }], { duration: duration * 700, delay: cell.col * gap * 1000 + duration * 300, fill: "backwards" });
        }
      }
      if (!moves.length) return;
      void el.offsetWidth; // 先让旧位置落定，新的位置才会过渡
      for (const [strip, at, col] of moves) {
        strip.style.transition = `transform ${duration}s ${ease.count.css} ${col * gap}s`;
        strip.style.transform = `translateY(${-at}em)`;
      }
    }
    el.classList.add("xm-roll");
    paint(shown.text, shown.text, true, false);
    return {
      get value() {
        return shown.value;
      },
      set(next, instant) {
        const text = format(next);
        if (text === shown.text) return void (shown.value = next);
        // 往上滚还是往下滚：按绝对值（负数变得更负，数位也是往上数的）；要别的规矩给 o.up(新, 旧)
        const up = o.up ? o.up(next, shown.value) : Math.abs(next) >= Math.abs(shown.value);
        paint(text, shown.text, up, !instant && !reduced() && el.isConnected);
        shown = { value: next, text };
      },
    };
  }

  // ---------- 3 飞过去 ----------
  /** 一样东西从 from 到 to 的这一刻：k 是这一趟过了几成（匀速，0 到 1）。from、to：{ x, y, size }，size 可以不给。 */
  function flyAt(from, to, k, o = {}) {
    k = clamp(k);
    const kx = ease.flyX(k);
    const ky = ease.flyY(k);
    // 路上略微抬起：三成的地方最高，落地前（八成五）已经放下
    const lift = k < 0.3 ? ease.flyLift(k / 0.3) : k < 0.85 ? 1 - ease.flyLift((k - 0.3) / 0.55) : 0;
    const s0 = from.size ?? 1;
    const s1 = to.size ?? s0;
    return {
      x: lerp(from.x, to.x, kx),
      y: lerp(from.y, to.y, ky),
      size: lerp(s0, s1, ky),
      lift,
      scale: 1 + (o.lift ?? 0.12) * lift,
      rest: seg(k, 0.62, 0.95), // 最后三分之一换成落点的样子
      landed: k >= 1,
    };
  }
  /** 起飞以前，那样东西从它离开的地方长出来：t 是离起飞还有几秒（负数），返回 0 到 1。 */
  const flyBud = (t, lead = 0.2) => {
    const k = seg(t, -lead, 0);
    return 1 - (1 - k) * (1 - k);
  };
  /** 建议飞多久（秒）：按距离；变大着走的用长的收尾，不短于 0.75。 */
  const flySeconds = (distance, grows) => clamp(0.6 + distance / 1600, grows ? 0.75 : 0.6, 1.1);
  /** DOM：把 source 的一个影子从它那里飞到 target 的位置。落地那一帧调 onLand（在那里显示真的那样东西），影子同时拿掉。 */
  function flyEl(source, target, o = {}) {
    const a = source.getBoundingClientRect();
    const b = target.getBoundingClientRect();
    const done = () => {
      if (o.onLand) o.onLand();
    };
    if (reduced() || !a.width) return Promise.resolve(done());
    const ms = (o.duration ?? flySeconds(Math.hypot(b.left - a.left, b.top - a.top), b.width > a.width * 1.05)) * 1000;
    const outer = document.createElement("div");
    const inner = document.createElement("div");
    const node = o.node ?? source.cloneNode(true);
    outer.className = "xm-fly";
    outer.style.cssText = `left:${a.left}px;top:${a.top}px;width:${a.width}px;height:${a.height}px`;
    inner.style.transformOrigin = "0 0";
    inner.appendChild(node);
    outer.appendChild(inner);
    document.body.appendChild(outer);
    const opts = { duration: ms, fill: "forwards" };
    outer.animate([{ transform: "translateX(0)" }, { transform: `translateX(${b.left - a.left}px)` }], { ...opts, easing: ease.flyX.css });
    node.animate([{ transform: "none", offset: 0 }, { transform: "scale(1.12)", filter: "drop-shadow(0 6px 10px rgba(0,0,0,.18))", offset: 0.3 }, { transform: "none", filter: "none", offset: 0.85 }, { transform: "none", offset: 1 }], { ...opts, easing: ease.flyLift.css });
    const flight = inner.animate([{ transform: "translateY(0) scale(1)" }, { transform: `translateY(${b.top - a.top}px) scale(${b.width / a.width})` }], { ...opts, easing: ease.flyY.css });
    return flight.finished.then(
      () => {
        done();
        outer.remove();
      },
      () => outer.remove(),
    );
  }

  // ---------- 4 画线 ----------
  const P = (p) => (Array.isArray(p) ? { x: p[0], y: p[1] } : p);
  /** 把折线的拐角磨圆，拆成一小段一小段的点。 */
  function rounded(corners, radius) {
    const pts = [corners[0]];
    for (let i = 1; i < corners.length - 1; i++) {
      const a = corners[i - 1], p = corners[i], b = corners[i + 1];
      const la = Math.hypot(p.x - a.x, p.y - a.y), lb = Math.hypot(b.x - p.x, b.y - p.y);
      const r = Math.min(radius, la / 2, lb / 2);
      if (r < 0.5) {
        pts.push(p);
        continue;
      }
      const p0 = { x: p.x + ((a.x - p.x) / la) * r, y: p.y + ((a.y - p.y) / la) * r };
      const p1 = { x: p.x + ((b.x - p.x) / lb) * r, y: p.y + ((b.y - p.y) / lb) * r };
      for (let n = 0; n <= 6; n++) {
        const u = n / 6;
        pts.push({ x: (1 - u) * (1 - u) * p0.x + 2 * u * (1 - u) * p.x + u * u * p1.x, y: (1 - u) * (1 - u) * p0.y + 2 * u * (1 - u) * p.y + u * u * p1.y });
      }
    }
    pts.push(corners[corners.length - 1]);
    let length = 0;
    for (let i = 1; i < pts.length; i++) length += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    return { pts, length };
  }
  const hits = (x, y0, y1, rects, clear) => (rects || []).some(([rx, ry, rw, rh]) => x > rx - clear && x < rx + rw + clear && Math.max(y0, y1) > ry - clear && Math.min(y0, y1) < ry + rh + clear);
  /** 两个点之间的路线。kind：straight；h 先横后竖；v 先竖后横；step 横、竖、再横（平出平进）；curve 一道软的 S。
      step 竖着的那一段默认在正中，mid 可以指定；avoid 里的矩形挡着就往两边挪到不挡的地方。 */
  function connectRoute(from, to, o = {}) {
    const a = P(from), b = P(to);
    const kind = o.kind ?? "step";
    const radius = o.radius ?? 8;
    if (kind === "straight") return rounded([a, b], 0);
    if (kind === "h") return rounded([a, { x: b.x, y: a.y }, b], radius);
    if (kind === "v") return rounded([a, { x: a.x, y: b.y }, b], radius);
    if (kind === "curve") {
      const m = (a.x + b.x) / 2;
      const pts = [];
      for (let n = 0; n <= 24; n++) {
        const u = n / 24, v = 1 - u;
        pts.push({ x: v * v * v * a.x + 3 * v * v * u * m + 3 * v * u * u * m + u * u * u * b.x, y: v * v * v * a.y + 3 * v * v * u * a.y + 3 * v * u * u * b.y + u * u * u * b.y });
      }
      return rounded(pts, 0);
    }
    let m = o.mid ?? (a.x + b.x) / 2;
    const clear = o.clear ?? 6;
    if (hits(m, a.y, b.y, o.avoid, clear)) {
      const lo = Math.min(a.x, b.x) + radius, hi = Math.max(a.x, b.x) - radius;
      for (let d = 4; d <= hi - lo; d += 4) {
        const free = [m - d, m + d].find((x) => x >= lo && x <= hi && !hits(x, a.y, b.y, o.avoid, clear));
        if (free !== undefined) {
          m = free;
          break;
        }
      }
    }
    return rounded([a, { x: m, y: a.y }, { x: m, y: b.y }, b], radius);
  }
  /** 两个矩形 [x, y, w, h] 之间：并排的从中间的空当走；上下叠着（同一栏）的从左边绕出去再回来。两头各离开矩形 gap。 */
  function connectBetween(ra, rb, o = {}) {
    // gap：一个数，或者 [起点离开多少, 落点离开多少]（落点上要长一个点的时候，给它留出地方）
    const [g0, g1] = Array.isArray(o.gap) ? o.gap : [o.gap ?? 0, o.gap ?? 0];
    const ay = ra[1] + ra[3] / 2, by = rb[1] + rb[3] / 2;
    if (ra[0] + ra[2] < rb[0]) return connectRoute({ x: ra[0] + ra[2] + g0, y: ay }, { x: rb[0] - g1, y: by }, { ...o, kind: "step" });
    if (rb[0] + rb[2] < ra[0]) return connectRoute({ x: ra[0] - g0, y: ay }, { x: rb[0] + rb[2] + g1, y: by }, { ...o, kind: "step" });
    const out = Math.max(o.margin ?? 2, Math.min(ra[0], rb[0]) - (o.reach ?? 14));
    return rounded([{ x: ra[0] - g0, y: ay }, { x: out, y: ay }, { x: out, y: by }, { x: rb[0] - g1, y: by }], o.radius ?? 8);
  }
  /** 路线画到第 k 成：{ pts, x, y, angle }。 */
  function connectAt(route, k) {
    const want = route.length * clamp(k);
    const pts = [route.pts[0]];
    let acc = 0;
    let tip = { ...route.pts[0], angle: 0 };
    for (let i = 1; i < route.pts.length; i++) {
      const a = route.pts[i - 1], b = route.pts[i];
      const l = Math.hypot(b.x - a.x, b.y - a.y);
      const angle = l ? Math.atan2(b.y - a.y, b.x - a.x) : tip.angle;
      if (acc + l >= want) {
        const q = l ? (want - acc) / l : 0;
        tip = { x: lerp(a.x, b.x, q), y: lerp(a.y, b.y, q), angle };
        pts.push(tip);
        break;
      }
      pts.push(b);
      tip = { ...b, angle };
      acc += l;
    }
    return { pts, ...tip };
  }
  /** canvas：t 是开始画以后过了几秒（两头都放好以后才开始）。约 1 秒画完；到了，落点上长出一个点（dot）或箭头（arrow）。 */
  function connectDraw(c, route, t, o = {}) {
    const dur = o.duration ?? 1;
    const k = ease.draw(seg(t, 0, dur));
    const out = { k, arrived: t >= dur, ...route.pts[0] };
    if (k <= 0) return out;
    const part = connectAt(route, k);
    const width = o.width ?? 1.5;
    const color = o.color ?? "#2a44a8";
    c.save();
    c.strokeStyle = c.fillStyle = color;
    c.lineWidth = width;
    c.lineCap = "round";
    c.lineJoin = "round";
    c.beginPath();
    part.pts.forEach((p, i) => (i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y)));
    c.stroke();
    const base = c.globalAlpha;
    const mark = (p, since) => {
      const pop = ease.pop(seg(since, 0, 0.3));
      const r = (o.dotRadius ?? width * 2) * (0.4 + 0.6 * pop);
      c.globalAlpha = base * seg(since, 0, 0.2);
      c.fillStyle = o.rim ?? "#ffffff";
      c.beginPath();
      c.arc(p.x, p.y, r + width * 1.2, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = color;
      c.beginPath();
      c.arc(p.x, p.y, r, 0, Math.PI * 2);
      c.fill();
    };
    if (o.startDot) mark(route.pts[0], t);
    const since = t - dur;
    if (since > 0 && o.arrow) {
      const hs = o.head ?? width * 4;
      const { x, y, angle } = part;
      c.globalAlpha = base * seg(since, 0, 0.2);
      c.beginPath();
      c.moveTo(x - hs * Math.cos(angle) + hs * 0.66 * Math.sin(angle), y - hs * Math.sin(angle) - hs * 0.66 * Math.cos(angle));
      c.lineTo(x, y);
      c.lineTo(x - hs * Math.cos(angle) - hs * 0.66 * Math.sin(angle), y - hs * Math.sin(angle) + hs * 0.66 * Math.cos(angle));
      c.stroke();
    } else if (since > 0 && o.dot !== false) mark(part, since);
    c.restore();
    return { ...out, x: part.x, y: part.y, angle: part.angle };
  }
  /** DOM：在一个铺满的 svg 里画一条线，画完落点上长出一个点。返回 { path, dot, remove }；remove 先淡掉再拿走。 */
  function connectEl(svg, from, to, o = {}) {
    const NS = "http://www.w3.org/2000/svg";
    const route = connectRoute(from, to, o);
    const end = route.pts[route.pts.length - 1];
    const path = document.createElementNS(NS, "path");
    const dot = document.createElementNS(NS, "circle");
    path.setAttribute("d", route.pts.map((p, i) => `${i ? "L" : "M"}${p.x} ${p.y}`).join(""));
    path.setAttribute("pathLength", "1");
    path.setAttribute("class", "xm-connector-line");
    dot.setAttribute("cx", end.x);
    dot.setAttribute("cy", end.y);
    dot.setAttribute("r", o.dotRadius ?? 3);
    dot.setAttribute("class", "xm-connector-dot");
    if (o.color) path.style.stroke = dot.style.fill = o.color;
    svg.append(path, dot);
    void path.getBoundingClientRect();
    path.setAttribute("data-show", "");
    const timer = setTimeout(() => dot.setAttribute("data-show", ""), reduced() ? 0 : (o.duration ?? 1) * 1000);
    return {
      path,
      dot,
      remove() {
        clearTimeout(timer);
        path.removeAttribute("data-show");
        path.setAttribute("data-leave", "");
        dot.removeAttribute("data-show");
        setTimeout(() => (path.remove(), dot.remove()), 260);
      },
    };
  }

  // ---------- 5 推近 ----------
  const NONE = { s: 1, x: 0, y: 0 };
  /** 把 focus [x, y, w, h] 这一块推到 view { w, h } 里尽量大（四周留 pad，最多放大 max 倍），画面不会移出边界。 */
  function cameraFit(focus, view, o = {}) {
    if (!focus) return NONE;
    const pad = o.pad ?? 32;
    const s = Math.max(1, Math.min(o.max ?? 2, view.w / (focus[2] + pad * 2), view.h / (focus[3] + pad * 2)));
    const x = Math.min(0, Math.max(view.w - view.w * s, view.w / 2 - (focus[0] + focus[2] / 2) * s));
    const y = Math.min(0, Math.max(view.h - view.h * s, view.h / 2 - (focus[1] + focus[3] / 2) * s));
    return { s, x, y };
  }
  const cameraMix = (a, b, k) => ({ s: lerp(a.s, b.s, k), x: lerp(a.x, b.x, k), y: lerp(a.y, b.y, k) });
  /** 一次推近：tIn 开始推，tOut 开始拉回（不给就一直留着）。返回此刻推近了几成（0 到 1）。duration 推多久，out 拉回多久（不给就一样）。 */
  function cameraShot(tt, shot, o = {}) {
    const dur = o.duration ?? 1.1;
    const k = ease.camera(seg(tt, shot.tIn, shot.tIn + dur));
    return shot.tOut == null ? k : k * (1 - ease.camera(seg(tt, shot.tOut, shot.tOut + (o.out ?? dur))));
  }
  const cameraApply = (c, T) => {
    c.translate(T.x, T.y);
    c.scale(T.s, T.s);
  };
  const cameraRect = (T, q) => [q[0] * T.s + T.x, q[1] * T.s + T.y, q[2] * T.s, q[3] * T.s];
  const cameraPoint = (T, x, y) => [x * T.s + T.x, y * T.s + T.y];
  const cameraInvert = (T, x, y) => [(x - T.x) / T.s, (y - T.y) / T.s];
  /** 推近的时候四边羽化：画面从一道软边底下穿过去，不是硬生生撞在边上。z 是推近了几成，color 是底色。 */
  function cameraFeather(c, view, z, color = "#ffffff", size = 28) {
    const f = size * clamp(z);
    if (f < 0.5) return;
    const band = (x0, y0, x1, y1, x, y, w, h) => {
      const g = c.createLinearGradient(x0, y0, x1, y1);
      g.addColorStop(0, color);
      g.addColorStop(1, /^#[0-9a-f]{6}$/i.test(color) ? `${color}00` : "rgba(255,255,255,0)");
      c.fillStyle = g;
      c.fillRect(x, y, w, h);
    };
    c.save();
    band(0, 0, f, 0, 0, 0, f, view.h);
    band(view.w, 0, view.w - f, 0, view.w - f, 0, f, view.h);
    band(0, 0, 0, f, 0, 0, view.w, f);
    band(0, view.h, 0, view.h - f, 0, view.h - f, view.w, f);
    c.restore();
  }

  // ---------- 7 跟着走的高亮 ----------
  /** stops = [[时间, [x, y, w, h]], …]。到了一站的时间就朝那一站弹过去，带着上一段剩下的速度（kit/motion/Follow.tsx 的那根弹簧，
      一秒 60 步）。是时间的纯函数：同一个时间永远得到同一个位置。stiffness 越大越干脆：0.25 是跟手的选中框（头一帧就走掉四分之一的路），
      讲解用的游标给 0.1 左右，一段路看得清是滑过去的。 */
  function followAt(stops, tt, o = {}) {
    if (!stops.length) return null;
    const k = o.stiffness ?? 0.25;
    const damp = 2 * Math.sqrt(k) * 0.95;
    let j = 0;
    while (j + 1 < stops.length && stops[j + 1][0] <= tt) j++;
    if (tt <= stops[0][0] || j === 0) return [...stops[0][1]];
    // 从前两站开始算就够了：站和站隔半秒以上，再往前的早就停稳了
    const start = Math.max(1, j - 2);
    const cur = [...stops[start - 1][1]];
    const vel = [0, 0, 0, 0];
    for (let i = start; i <= j; i++) {
      const target = stops[i][1];
      const until = i < j ? stops[i + 1][0] : tt;
      const frames = Math.min(600, (until - stops[i][0]) * 60);
      const whole = Math.floor(frames);
      const step = (c, v) => {
        for (let n = 0; n < 4; n++) {
          v[n] += (target[n] - c[n]) * k - v[n] * damp;
          c[n] += v[n];
        }
      };
      for (let f = 0; f < whole; f++) step(cur, vel);
      if (i === j) {
        const next = [...cur], nv = [...vel];
        step(next, nv);
        const part = frames - whole;
        return cur.map((v, n) => (Math.abs(target[n] - v) < 0.05 && Math.abs(vel[n]) < 0.05 ? target[n] : v + (next[n] - v) * part));
      }
    }
    return cur;
  }

  window.EXPLAIN_MOTION = {
    source: "Stageshow by Benji Taylor, MIT — https://github.com/benjitaylor/skills/tree/main/stageshow",
    clamp,
    lerp,
    seg,
    bezier,
    ease,
    CURVES,
    STAGGER,
    stagger,
    reduced,
    arrive,
    leave,
    after,
    makeRoom,
    roll: { plan: rollPlan, at: rollAt, draw: rollDraw, seconds: rollSeconds, mount: rollMount },
    fly: { at: flyAt, bud: flyBud, seconds: flySeconds, el: flyEl },
    connect: { route: connectRoute, between: connectBetween, at: connectAt, draw: connectDraw, el: connectEl },
    camera: { NONE, fit: cameraFit, mix: cameraMix, shot: cameraShot, apply: cameraApply, rect: cameraRect, point: cameraPoint, invert: cameraInvert, feather: cameraFeather },
    follow: { at: followAt },
  };
})();
