/* one blue pencil.

   1. the paper and the lead   what happens where they touch, grain by grain
   2. the hand                 how a finger or a mouse becomes a hand holding a pencil
   3. the page                 when a drag is a mark and when it is not, and where the marks stay   */

(function () {
'use strict';

/* 1 ------------------------------------------------------------------------------------------------
   the paper has a tooth: a height for every pixel, which never moves. the point of the pencil has a
   shape, worn a little flat and held at a slant. where it presses harder than the tooth is deep,
   wax stays behind. the grain, the streaks, the ragged edge and what a second pass does follow from that. */

function dice(a) {                                    // chance, but the same chance every time
  return function () {
    a = a + 0x6D2B79F5 | 0;
    var t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

function Lead(px, big, fine) {                        // px: real pixels in one css pixel. big: large type, larger tooth. fine: of a coarse screen, how much finer the sheet is

  var g = px * (big ? 1.4 : 1) * Math.min(1.5, (1 + fine) / 2), NA = 512, NB = 379, A, B, points = [], table = new Float32Array(1024), todo = [];   // made in small steps, in idle moments

  function blur(a, n, f) {                            // two box blurs each way, wrapping round; f may be a fraction
    var r = Math.max(1, Math.round(f)), w = 2 * r + 1, b = new Float32Array(n * n), was = f < 1 && a.slice(), p, x, y, i, s;
    for (p = 0; p < 2; p++) {
      for (y = 0; y < n; y++) {
        for (s = 0, i = -r; i <= r; i++) s += a[y * n + (i + n) % n];
        for (x = 0; x < n; x++) { b[y * n + x] = s / w; s += a[y * n + (x + r + 1) % n] - a[y * n + (x - r + n) % n]; }
      }
      for (x = 0; x < n; x++) {
        for (s = 0, i = -r; i <= r; i++) s += b[((i + n) % n) * n + x];
        for (y = 0; y < n; y++) { a[y * n + x] = s / w; s += b[((y + r + 1) % n) * n + x] - b[((y - r + n) % n) * n + x]; }
      }
    }
    if (was) for (i = 0; i < a.length; i++) a[i] = was[i] * (1 - f) + a[i] * f;
    return a;
  }

  function level(a) {                                 // spread evenly between 0 and 1, so that a pressure of .6 covers .6
    var N = a.length, H = 2048, c = new Float32Array(H), o = new Float32Array(N), v = 0, i, k;
    for (i = 0; i < N; i++) v += a[i] * a[i];
    v = 1 / Math.sqrt(v / N);
    for (i = 0; i < N; i++) { k = (a[i] * v * .125 + .5) * H | 0; o[i] = k = k < 0 ? 0 : k >= H ? H - 1 : k; c[k]++; }
    for (i = 1; i < H; i++) c[i] += c[i - 1];
    for (i = 0; i < N; i++) o[i] = c[o[i]] / N;
    return o;
  }

  function tooth(n, seed, fine, wide, fibre, done) {
    var N = n * n, w = new Float32Array(N), T = Math.PI * 2 / n, a, b, row = 0;
    todo.push(function () {
      for (var r = dice(seed), i = 0; i < N; i++) w[i] = r() - .5;
      a = blur(w.slice(), n, fine);
    }, function () {
      b = blur(w.slice(), n, wide);
      for (var v = 0, i = 0; i < N; i++) { a[i] -= b[i]; v += a[i] * a[i]; }
      for (v = 1 / Math.sqrt(v / N), i = 0; i < N; i++) a[i] *= v;
    });
    function fibres() {                               // short fibres, lying every which way
      var L = Math.max(2, Math.round(1.4 * g)), f = 3.4 * fibre / Math.sqrt(2 * L + 1), end = row + n / 4, x, k, t, dx, dy, s;
      for (; row < end; row++) for (x = 0; x < n; x++) {
        t = 2.4 * Math.sin(T * (3 * x + 2 * row) + 1) + 2.1 * Math.sin(T * (5 * row - 2 * x) + 4) + 1.7 * Math.sin(T * (7 * x + 4 * row)) + 1.3 * Math.sin(T * (6 * x - 9 * row) + 2);
        dx = Math.cos(t); dy = Math.sin(t);
        for (s = 0, k = -L; k <= L; k++) s += w[(row + dy * k + n + .5 | 0) % n * n + (x + dx * k + n + .5 | 0) % n];
        a[row * n + x] += s * f;
      }
    }
    if (fibre) todo.push(fibres, fibres, fibres, fibres);
    todo.push(function () { done(level(a)); });
  }

  tooth(NA, 7, .34 * g, 2 * g, .3, function (a) { A = a; });
  tooth(NB, 11, .2 * g, .9 * g, 0, function (b) { B = b; });

  var Q = 64;
  [3, 5, 8].forEach(function (seed) { todo.push(function () {   // the worn point, seen from below. there are three
    var r = dice(seed), m = new Float32Array(Q * Q), g = [], i, x, y, u, v, a, b, d, q;
    for (i = 0; i < 26; i++) g.push([r() * 2 - 1, r() * 2 - 1, .1 + r() * .22, (r() - .5) * .95]);
    for (y = 0; y < Q; y++) for (x = 0; x < Q; x++) {
      u = (x + .5) / Q * 2 - 1; v = (y + .5) / Q * 2 - 1;
      a = u * .765 + v * .644; b = v * .765 - u * .644;
      d = Math.sqrt(a * a * 1.02 + b * b * 1.5);
      if (d >= 1) continue;
      for (q = 1, i = 0; i < g.length; i++) q += g[i][3] * Math.exp(-((u - g[i][0]) * (u - g[i][0]) + (v - g[i][1]) * (v - g[i][1])) / (g[i][2] * g[i][2]));
      m[y * Q + x] = Math.pow(1 - Math.pow(d, 3.2), .62) * q;
    }
    points.push(m);
  }); });

  var FULL = 48000;                                   // the paper holds no more wax than this

  function stamp(S, x, y, P, R, tip, ox, oy, rate) {  // press the point on one sheet {d,w,h,x0,y0}, once
    var x0 = Math.max(0, Math.ceil(x - R - S.x0)), x1 = Math.min(S.w - 1, Math.floor(x + R - S.x0)),
        y0 = Math.max(0, Math.ceil(y - R - S.y0)), y1 = Math.min(S.h - 1, Math.floor(y + R - S.y0)),
        D = S.d, q = Q / 2 / R, i, j, k, m, c, ay, by, row;
    if (x0 > x1 || y0 > y1) return;
    for (j = y0; j <= y1; j++) {
      ay = (j + S.y0) % NA * NA; by = (j + S.y0 + oy) % NB * NB;
      row = ((j + S.y0 - y) * q + Q / 2 | 0) * Q;
      for (i = x0; i <= x1; i++) {
        m = tip[row + ((i + S.x0 - x) * q + Q / 2 | 0)] * P;
        if (m <= 0) continue;
        c = m - 1 + .84 * A[ay + (i + S.x0) % NA] + .16 * B[by + (i + S.x0 + ox) % NB];
        k = j * S.w + i;
        if (c > 0) D[k] += rate * (.35 + .65 * m) * Math.pow(c, .35) * (FULL - D[k]);
        else if (c > -.35) D[k] += rate * .04 * m * (1 + c / .35) * (FULL - D[k]);
      }
    }
    if (x0 < S.a) S.a = x0; if (x1 > S.c) S.c = x1; if (y0 < S.b) S.b = y0; if (y1 > S.e) S.e = y1;
  }

  function rub(S, x, y, U, R, k, from, to) {          // a soft eraser, 2U wide and 2R high, never outside from and to. the wax on the high tooth goes first, and in the valleys a trace stays
    var x0 = Math.max(0, Math.ceil(Math.max(from, x - U) - S.x0)), x1 = Math.min(S.w - 1, Math.floor(Math.min(to, x + U) - S.x0)),
        y0 = Math.max(0, Math.ceil(y - R - S.y0)), y1 = Math.min(S.h - 1, Math.floor(y + R - S.y0)), i, j, n, a;
    if (x0 > x1 || y0 > y1) return;
    for (j = y0; j <= y1; j++) for (a = (j + S.y0) % NA * NA, i = x0; i <= x1; i++) {
      n = j * S.w + i;
      if (!S.d[n]) continue;
      S.d[n] *= 1 - k * (.4 + .6 * A[a + (i + S.x0) % NA]) * Math.min(1, 1.6 * (1 - Math.abs(i + S.x0 - x) / U));
      if (S.d[n] < 300) S.d[n] = 0;
    }
    if (x0 < S.a) S.a = x0; if (x1 > S.c) S.c = x1; if (y0 < S.b) S.b = y0; if (y1 > S.e) S.e = y1;
  }

  // what is left of the daylight in red, green and blue after passing through so much wax
  for (var i = 0, e, red, green, blue; i < 256; i++) {
    e = Math.pow(i / 255 * 1.6, .9); red = .10 + .90 * Math.exp(-2.1 * e); green = .19 + .81 * Math.exp(-1.42 * e); blue = .58 + .42 * Math.exp(-.8 * e);
    table[i * 4 + 1] = 245 * (green - red); table[i * 4 + 2] = 241 * (blue - red); table[i * 4 + 3] = 1 - red;
  }

  /* wax on paper lies under the type and is seen in full. where it crosses the ink it lies on top, and only
     a thin broken film of it holds on: that is the second picture, `over` */
  function colour(S, img, over, x0, y0, fine) {       // x0,y0 and the pictures in real pixels, the sheet `fine` times finer
    var d = img.data, f = over && over.data, o = 0, x, y, i, j, D, k, s, X, Y, r, g, b, a, c, n = 1 / fine / fine;
    for (y = 0; y < img.height; y++) for (x = 0; x < img.width; x++, o += 4) {
      r = g = b = a = c = 0;
      for (j = 0; j < fine; j++) for (i = 0; i < fine; i++) {
        X = (x + x0) * fine + i; Y = (y + y0) * fine + j; D = S.d[Y * S.w + X];
        if (D < 180) continue;
        k = (D * 255 / FULL | 0) * 4; g += table[k + 1]; b += table[k + 2]; a += table[k + 3];
        X += S.x0; Y += S.y0;
        s = (D / FULL - .3) * 1.7;
        if (s > 0) c += Math.min(1, s) * (.13 + .46 * A[Y % NA * NA + X % NA]);
        if (D > .6 * FULL) {                          // enough wax to shine, where a slope faces the light
          s = Math.min(1, (D / FULL - .6) * 3.6) * (.10 + .75 * Math.max(0, A[Y % NA * NA + X % NA] - A[(Y + NA - 1) % NA * NA + (X + NA - 1) % NA])) * table[k + 3];
          r += 150 * s; g += 150 * s; b += 120 * s;
        }
      }
      if (!a) continue;
      d[o] = r / a; d[o + 1] = g / a; d[o + 2] = b / a; d[o + 3] = 255 * a * n;
      if (c && f) { f[o] = 52; f[o + 1] = 98; f[o + 2] = 188; f[o + 3] = 255 * c * n; }
    }
  }

  function sharpen(once) { while (todo.length) { todo.shift()(); if (once) break; } return !todo.length; }

  return {sharpen: sharpen, points: points, stamp: stamp, rub: rub, colour: colour};
}

/* 2 ------------------------------------------------------------------------------------------------
   the slower, the heavier and wider. it lands a little dark, it carries on a little after letting go,
   and it is never quite even. */

function soft(a, b, v) { v = (v - a) / (b - a); v = v < 0 ? 0 : v > 1 ? 1 : v; return v * v * (3 - 2 * v); }

function Walk(em, seed, put) {                        // put(x, y, pressure, radius, amount, how far) for every touch of the point
  var r = dice(seed), hash = [], i, X, Y, P, s = 0, rest = 0, gap = Math.max(.34, em * .022);
  for (i = 0; i < 256; i++) hash.push(r() * 2 - 1);
  function wave(v) { var a = Math.floor(v), f = v - a; f = f * f * (3 - 2 * f); return hash[a & 255] * (1 - f) + hash[a + 1 & 255] * f; }
  return function (x, y, p1, grow) {
    if (X == null) { X = x; Y = y; P = p1; return; }
    var ex = x - X, ey = y - Y, d = Math.hypot(ex, ey), u, p, h;
    if (!d) return;
    for (u = gap - rest; u <= d; u += gap) {
      p = P + (p1 - P) * u / d; s += gap; h = s / em;
      p *= 1 + .08 * wave(h / 1.4) + .05 * wave(h * 3 + 77);
      p -= .22 * soft(.4, .8, 1 - p) * Math.max(0, wave(h * 1.7 + 31));
      p *= 1 + .3 * Math.exp(-h * 9);
      put(X + ex * u / d, Y + ey * u / d, p, em * .18 * (.55 + .6 * p) * (.8 + .2 * soft(0, .12, h)) * grow, (1 + Math.exp(-h * 9)) * gap / em * 5.4, h);
    }
    rest = d - (u - gap); X = x; Y = y; P = p1;
  };
}

function Hand(em, walk) {
  var n = 0, x, y, t, P, dx, dy, cx, cy, v = 0, turn = 0, path = [];
  function go(x, y, p, grow) { path.push([x, y, p, grow]); walk(x, y, p, grow); }
  return {
    path: path,
    move: function (x1, y1, t1, pen) {
      if (!n++) { x = x1; y = y1; t = t1; return; }
      var ex = x1 - x, ey = y1 - y, d = Math.hypot(ex, ey), i, k, u, to;
      if (d < 1) return;
      ex /= d; ey /= d;
      var now = d / Math.max(1, t1 - t) / em, first = P == null, corner = first || dx * ex + dy * ey < .2, ax = corner ? ex : dx, ay = corner ? ey : dy, bx = ex, by = ey;
      v = first ? now * .7 : v + (now - v) * (1 - Math.exp(-d / em / .55));
      to = pen ? .25 + .75 * pen : .94 - .21 * soft(.002, .062, v);
      if (first) { P = to; go(x, y, P, 1); }
      if (!corner) { bx += .5 * (ex - cx); by += .5 * (ey - cy); k = Math.hypot(bx, by) || 1; bx /= k; by /= k; }
      turn = corner ? 0 : turn * .6 + .4 * Math.asin(Math.max(-1, Math.min(1, cx * ey - cy * ex))) / d;
      for (k = Math.max(1, Math.ceil(d / 1.5)), i = 1; i <= k; i++) {  // a smooth way there, right up to the finger
        u = i / k;
        var a = u * u * (3 - 2 * u), b = u * (1 - u) * (1 - u) * d, c = u * u * (u - 1) * d;
        go(x + (x1 - x) * a + ax * b + bx * c, y + (y1 - y) * a + ay * b + by * c, P + (to - P) * u, 1);
      }
      x = x1; y = y1; t = t1; dx = bx; dy = by; cx = ex; cy = ey; P = to;
    },
    lift: function (t1) {
      if (P == null) return;
      if (t1 - t > 45) v *= Math.exp((t + 45 - t1) / 40);
      var L = Math.min(.85, v * 12) * em, k = Math.ceil(L / 1.2), a = Math.atan2(dy, dx), w = Math.max(-.02, Math.min(.02, turn)), i, u;
      if (L < em * .07) return;
      for (i = 1; i <= k; i++) { u = i / k; a += w * L / k; x += Math.cos(a) * L / k; y += Math.sin(a) * L / k; go(x, y, P * Math.pow(1 - u, .8), 1 - .5 * u); }
    }
  };
}

/* 3 ------------------------------------------------------------------------------------------------
   a letter first. a finger scrolls it, and only what can be nothing else becomes a mark. a mouse is the pencil: it
   draws where it is dragged. a mark belongs to the words it crosses and moves with them when the page is turned or
   made wider. nothing is kept: whoever opens it anew finds the letter clean. */

var doc = document, root = doc.documentElement, main = doc.querySelector('main'), layer = doc.createElement('div');
layer.className = 'marks'; layer.setAttribute('aria-hidden', 'true');
doc.body.insertBefore(layer, doc.body.firstChild);

var base = 1.25, dpr, big, fine, px, lead, N, sheets = {}, em, words = [], lines = [], blocks = [], tried = [], scribble = null, left, right, laid = '', broken = [], ops = [], dots = {}, mine = [], thanks = [], known = 0, ruler = doc.createElement('canvas').getContext('2d'),
    still = window.matchMedia && matchMedia('(prefers-reduced-motion:reduce)'), later = window.requestIdleCallback || function (f) { setTimeout(f, 50); };

/* somebody who writes here may forget to close a mark. then it ends where it ought to, and the words after it are his again */

function mend() {
  function out(e, last) { while (last ? last.nextSibling : e.firstChild) e.after(e.lastChild); }                            // whatever stands in e after its last part goes behind it
  function whole(e, i) { if (i && i.parentNode === e) out(e, i); else e.className = ''; }
  main.querySelectorAll('del').forEach(function (d) {
    var i = d.nextElementSibling, b;
    if (!i || i.nodeName !== 'INS' || d.closest('.fix')) return;
    b = doc.createElement('b'); b.className = 'fix'; d.before(b); while (i.parentNode !== b) b.append(b.nextSibling);
  });
  main.querySelectorAll('.fix').forEach(function (e, n) { var i = e.querySelector('del') && e.querySelector('ins'); whole(e, i); if (n && e.className) e.replaceWith(i.textContent); });       // (he corrects himself once. a second time the right word simply stands there)
  main.querySelectorAll('.lake').forEach(function (e) { whole(e, e.querySelector('i')); });
  main.querySelectorAll('.fan').forEach(function (e, n) { out(e); if (n) e.remove(); });
  main.querySelectorAll('.ring').forEach(function (e, n) { if (n) e.className = ''; });
  doc.querySelectorAll('body > b, body > i').forEach(function (e) { if (!e.textContent.trim()) e.remove(); });              // the browser opens it once more after the letter, with nothing in it
  var me = main.querySelector('p .me'); if (me) me.closest('p').after(me);
}

/* a word of one letter does not end a line, a bracket of two words stays in one piece, and no paragraph ends with a short
   word alone on a line. (the spaces are only kept from breaking; copied, they are ordinary spaces again) */

function bind() {
  if (root.clientWidth < 240) return;
  var walk = doc.createTreeWalker(main, 4), n;
  while (n = walk.nextNode()) {
    var is = n.data, end = n.parentNode.closest('p'), to = is.replace(/\([^\s()]+ [^\s()]+\)/g, tie).replace(/(^|[\s(])([ia]) (?=\S)/g, '$1$2\u00a0');
    while (end && end.lastChild) end = end.lastChild;
    if (n === end) to = to.replace(/ (\S{1,14})$/, '\u00a0$1');
    if (to !== is) n.data = to;
  }
}
function inone(e) { e.style.whiteSpace = ''; if (e.getBoundingClientRect().width > e.parentNode.clientWidth) e.style.whiteSpace = 'normal'; }   // the lake stays with the last two words before it, if one line has room for all of it
function tie(t) { return t.replace(/ /g, '\u00a0'); }

/* where the words are */

function breaks() {                                   // where every line ends. (what is typed over a line does not count)
  var range = doc.createRange(), out = [], walk = doc.createTreeWalker(main, 4), n;
  while (n = walk.nextNode()) if (!n.parentNode.closest('ins')) { range.selectNodeContents(n); [].forEach.call(range.getClientRects(), function (q) { out.push(q.right, q.top + window.pageYOffset); }); }
  return out;
}
function same(a, b) { return a.length === b.length && a.every(function (v, i) { return Math.abs(v - b[i]) < 1.2; }); }
function measures() {                                 // what every layout depends on
  var ins = main.querySelector('ins');
  return [root.clientWidth, main.offsetHeight, main.offsetTop, main.offsetLeft, main.textContent.length - (ins ? ins.textContent.length : 0)].join();
}
function lay(sure) {                                  // sure: the same number of lines may still break elsewhere, once the typeface has arrived
  if (laid && (!root.clientWidth || root.classList.contains('close') || measures() === laid && (!sure || same(breaks(), broken)))) return false;      // (nothing moves while the page is hidden, or somebody looks at it from close by)
  main.querySelectorAll('.lake').forEach(inone);
  laid = measures(); broken = breaks(); words = []; lines = []; blocks = []; left = 1e9; right = 0;
  em = parseFloat(getComputedStyle(root).fontSize);
  ruler.font = '100px ' + getComputedStyle(doc.body).fontFamily; base = ruler.measureText('x').fontBoundingBoxAscent / 100 || base;   // how high the type stands in its line: it may be another one, if his has not come
  var sx = window.pageXOffset, sy = window.pageYOffset, walk = doc.createTreeWalker(main, 4), range = doc.createRange(), node, m, re = /[^\s—–-]+[—–-]*|[—–-]+/g, b, line = null, w;   // a line may break after a dash, so a word ends there
  while (node = walk.nextNode()) if (!node.parentNode.closest('ins')) while (m = re.exec(node.data)) {
    range.setStart(node, m.index); range.setEnd(node, m.index + m[0].length);
    b = [].filter.call(range.getClientRects(), function (q) { return q.width > .5; })[0];      // (the first real one: safari also counts the empty end of the line before, when a line begins right after a dash)
    if (!b) continue;
    w = {l: b.left + sx, r: b.right + sx, y: b.top + sy + base * em, is: m[0], of: node.parentNode, node: node, from: m.index};
    if (!line || Math.abs(line.y - w.y) > em * .5) lines.push(line = {y: w.y, first: words.length});
    line.last = words.length; w.line = line; words.push(w);
    if (w.l < left) left = w.l; if (w.r > right && !w.of.closest('nav')) right = w.r;
  }
  main.querySelectorAll('h1,p,nav').forEach(function (e) {   // the column of text, with everything between its lines: from the first letters to the end of the longest line
    var q = e.getBoundingClientRect(), z = blocks[blocks.length - 1], t = q.top + sy, u = q.bottom + sy;
    if (z && t - z.b < 1.9 * em) z.b = u; else blocks.push({t: t, b: u});
  });
  invite(sx, sy); over();
  if (words.length !== known) { if (known && strokes) clean(); known = words.length; names(); }
  main.querySelectorAll('p span').forEach(function (e) {   // the line in the margin begins level with his words and ends with them, in every browser. (only where it is not drawn)
    var own = words.filter(function (w) { return w.of === e; }), w = own[0], p = e.parentNode;
    if (!w) return;
    e.style.setProperty('--level', w.y - sy - .4125 * em - parseFloat(getComputedStyle(p).lineHeight) / 2 - p.getBoundingClientRect().top + 'px');
    e.style.setProperty('--high', own[own.length - 1].y - w.y + 1.3 * em + 'px');
  });
  return true;
}
function over() {                                     // the word that he types hangs over the middle of the one that he crossed out, whatever the two are, and never off the paper
  var ins = main.querySelector('.fix ins'), q = ins && ins.wide && main.querySelector('.fix del').getBoundingClientRect(), W;
  if (!q) return;
  W = ins.wide * em; ins.style.left = (Math.max(.3 * em, Math.min(root.clientWidth - .3 * em - W, (q.left + q.right - W) / 2)) - q.right) / em + 'rem';
}
function names() {                                    // which words the pencil has to know. looked up again when there are other ones, for instance because a browser has translated the page
  mine = []; thanks = [];
  words.forEach(function (w, k) { if (w.of.closest('.ps') && (w.is === 'deeply' || w.is === 'grateful')) mine.push(k); });
  margin.concat(ops).forEach(function (s) { if (s.where) { s.k = s.where(); s.parts = null; s.at = s.all = 0; } });
  if (!mine.length) return;
  var a = mine[0], b = mine[mine.length - 1], of = words[a].of;                              // his thanks: from the dash before those two words to the end of what he says there
  while (a && words[a - 1].of === of && !/[—–.!?,;:]$/.test(words[a - 1].is)) a--;
  while (words[b + 1] && words[b + 1].of === of && !/[.!?]$/.test(words[b].is)) b++;
  for (; a <= b; a++) thanks.push(a);
}
function clean() {                                    // these are not the words that somebody has drawn on. what he drew goes, and he can begin again
  age++; clearTimeout(timer); turn = []; acting = busy = false; done = {}; asked = [];
  ops = ops.filter(function (q) { return q.where; });
  typed.forEach(function (e) { layer.removeChild(e); }); typed = [];
  for (var k in dots) dots[k].forEach(function (d) { if (d.parentNode) layer.removeChild(d); });
  dots = {};
}
function invite(sx, sy) {                             // where anybody would try the pencil: around the scribble that is there, and from his first words
  var say = main.querySelector('h1'), hi = say && say.nextElementSibling, q = main.getBoundingClientRect(), c = getComputedStyle(main, '::after'), x = q.left + sx + parseFloat(c.left), y = q.top + sy + parseFloat(c.top);
  tried = []; scribble = null;
  if (x) {
    scribble = {l: x, r: x + parseFloat(c.width), t: y, b: y + parseFloat(c.height)};
    tried.push({l: x - .5 * em, r: scribble.r, t: y - .4 * em, b: scribble.b + .4 * em});
  }
  if (!hi) return;
  var first = words.filter(function (w) { return hi.contains(w.of); });
  if (first[0]) tried.push({l: left - em, r: first.slice(0, 4).filter(function (w) { return w.line === first[0].line; }).pop().r + .2 * em, t: say.getBoundingClientRect().bottom + sy, b: first[0].y + .5 * em});
}
function inviting(x, y) {
  return tried.some(function (q) { return x > q.l && x < q.r && y > q.t && y < q.b; }) &&
    !words.some(function (w) { return w.y < tried[tried.length - 1].t && x > w.l - .3 * em && x < w.r + .3 * em && y > w.y - .9 * em && y < w.y + .4 * em; });   // but not on his name
}
function level(y) {                                   // the line that a point is level with
  for (var i = 0; i < lines.length; i++) if (y > lines[i].y - 1.2 * em && y < lines[i].y + .65 * em) return lines[i];
}
function post(x, y) {                                 // his address, and a little on both sides: whoever drags the mouse there wants to copy it
  var l = level(y);
  return !!l && !!words[l.first].of.closest('.write') && x > words[l.first].l - 3 * em && x < words[l.last].r + 3 * em;
}
function white(x, y) {                                // the margins, and the space above and below the letter. never between two lines, nor beside a short one
  return x < left - .7 * em || x > right + .7 * em || !blocks.some(function (q) { return y > q.t - 2 && y < q.b + 2; });
}

/* the paper is as long as the letter, so it is kept in small sheets, and only where something was drawn */

function tools() {
  var p = Math.min(4, window.devicePixelRatio || 1);
  if (p !== dpr) { dpr = p; fine = p < 1.2 ? 3 : p < 1.9 ? 2 : 1; px = p * fine; N = Math.round(256 * p) * fine; lead = null; layer.textContent = ''; sheets = {}; for (var k in dots) dots[k].forEach(function (d) { layer.appendChild(d); }); typed.forEach(function (e) { layer.appendChild(e); }); }
  if (!lead || big !== em > 22.5) { big = em > 22.5; lead = Lead(px, big, fine); }
}
function idle() { if (!lead.sharpen(true)) later(idle); }
function canvas(i, j, name) {
  var c = doc.createElement('canvas'), m = N / px;
  c.width = c.height = N / fine; c.className = name;
  c.style.cssText = 'left:' + i * m + 'px;top:' + j * m + 'px;width:' + m + 'px;height:' + m + 'px';
  layer.appendChild(c);
  return c.getContext('2d', {willReadFrequently: true});   // kept in ordinary memory: a sheet on the graphics card can go blank when the card is busy
}
function under(x, y, R, f) {                          // every sheet that a touch at x,y reaches
  for (var j = Math.max(0, Math.floor((y - R) / N)); j * N <= y + R; j++) for (var i = Math.max(0, Math.floor((x - R) / N)); i * N <= x + R; i++) {
    var S = sheets[i + ',' + j];
    if (!S) {
      S = sheets[i + ',' + j] = {g: canvas(i, j, ''), over: canvas(i, j, 'over'), d: new Uint16Array(N * N), w: N, h: N, x0: i * N, y0: j * N, a: N, b: N, c: -1, e: -1, A: N, B: N, C: -1, E: -1};       // a to e: what has to be shown. A to E: where anything ever was
    }
    f(S);
  }
}
function show() {
  for (var k in sheets) {
    var S = sheets[k], x = S.a / fine | 0, y = S.b / fine | 0, w = (S.c / fine | 0) - x + 1, h = (S.e / fine | 0) - y + 1;
    if (S.c < S.a) continue;
    var im = S.g.createImageData(w, h), on = S.g.createImageData(w, h);
    lead.colour(S, im, on, x, y, fine); S.g.putImageData(im, x, y); S.over.putImageData(on, x, y);
    S.A = Math.min(S.A, S.a); S.B = Math.min(S.B, S.b); S.C = Math.max(S.C, S.c); S.E = Math.max(S.E, S.e);
    S.a = S.b = N; S.c = S.e = -1;
  }
}
function pencil(seed) {
  var r = dice(seed * 77 + 1), off = [], tip = lead.points[seed % 3], i;
  for (i = 0; i < 64; i++) off.push(r() * 999 | 0);
  return Walk(em, seed, function (x, y, p, R, amount, h) {
    var o = (h / 1.1 & 31) * 2;
    x *= px; y *= px; R *= px;
    under(x, y, R, function (S) { lead.stamp(S, x, y, p, R, tip, off[o], off[o + 1], amount); });
  });
}

/* every mark is remembered by the words it crosses, in the size of the type.
   what lies beyond the edge of the text belongs to the margin, level with its line, and what is drawn on the scribble
   to the scribble */

function near(x, y) {                                 // [which word, 0 word 1 left margin 2 right margin 3 scribble]
  if (scribble && x > scribble.l && y > scribble.t && y < scribble.b) return [0, 3];
  var best = 1e18, k = 0, i, w, dx, dy;
  for (i = 0; i < words.length; i++) {
    w = words[i]; dx = x < w.l ? w.l - x : x > w.r ? x - w.r : 0; dy = (y - w.y + .3 * em) * 1.6; dx = dx * dx + dy * dy;
    if (dx < best) { best = dx; k = i; }
  }
  return x < left - .4 * em ? [words[k].line.first, 1] : x > right + .2 * em ? [words[k].line.first, 2] : [k, 0];
}
/* a stroke on a word that the typewriter has set over a line belongs to that one. they are counted from SLIP on */
var typed = [], slips = [], SLIP = 1e5;
function home(p) {
  var x = p[0], y = p[1], e = typed.filter(function (e) { return x > e.x - .4 * em && x < e.x + (e.wide + .4) * em && y > e.y - .62 * em && y < e.y + .16 * em; })[0];
  return e ? [SLIP + slips.indexOf(e), 0] : near(x, y);
}
function on(k) { return k < SLIP ? words[k] : slips[k - SLIP]; }
function edge(a) { var w = on(a[0]); return a[1] === 1 ? left : a[1] === 2 ? right : a[1] === 3 ? scribble.l : a[0] < SLIP ? w.l : w.x; }
function foot(a) { return a[1] === 3 ? scribble.t : on(a[0]).y; }

function keep(path) {                                 // a path becomes numbers: word, side, x, y, pressure, width
  var out = [], run = [], at = null, i, a, homes = path.map(home);
  function tidy(i, d) {                               // a hand sets out a little before a word and stops a little after it. those crumbs stay with the word, or they would stand alone at the end of a line one day
    var j = i, n = i;
    while (homes[n] && homes[n].join() === homes[i].join()) n += d;
    if (homes[n] && Math.hypot(path[n][0] - path[i][0], path[n][1] - path[i][1]) < .5 * em) for (; j !== n; j += d) homes[j] = homes[n];
  }
  function thin(q) {                                  // drop every point that a straight line can do without
    if (q.length < 3) return q;
    var a = q[0], b = q[q.length - 1], L = (b[0] - a[0]) * (b[0] - a[0]) + (b[1] - a[1]) * (b[1] - a[1]), far = 0, k = 0, i, u, d;
    for (i = 1; i < q.length - 1; i++) {
      u = L ? Math.max(0, Math.min(1, ((q[i][0] - a[0]) * (b[0] - a[0]) + (q[i][1] - a[1]) * (b[1] - a[1])) / L)) : 0;
      d = Math.max(Math.hypot(a[0] + (b[0] - a[0]) * u - q[i][0], a[1] + (b[1] - a[1]) * u - q[i][1]) / em * 50, Math.abs(a[2] + (b[2] - a[2]) * u - q[i][2]) * 16, Math.abs(a[3] + (b[3] - a[3]) * u - q[i][3]) * 8);
      if (d > far) { far = d; k = i; }
    }
    return far < 1 ? [a, b] : thin(q.slice(0, k + 1)).slice(0, -1).concat(thin(q.slice(k)));
  }
  function flush() {
    thin(run).forEach(function (p) { out.push(at[0] * 4 + at[1], Math.round((p[0] - edge(at)) / em * 200), Math.round((p[1] - foot(at)) / em * 200), Math.round(p[2] * 100), Math.round(p[3] * 20)); });
    run = [];
  }
  tidy(0, 1); tidy(path.length - 1, -1);
  for (i = 0; i < path.length; i++) {
    a = homes[i];
    if (at && (a[0] !== at[0] || a[1] !== at[1])) flush();
    at = a; run.push(path[i]);
  }
  if (at) flush();
  return out;
}
function find(m) {                                    // and back again, wherever the words are now
  var parts = [], p = null, i, a, x, y, q;
  for (i = 0; i < m.length; i += 5) {
    a = [m[i] >> 2, m[i] & 3];
    if (!on(a[0]) || a[1] === 3 && !scribble) return [];
    x = edge(a) + m[i + 1] / 200 * em; y = foot(a) + m[i + 2] / 200 * em;
    if (!p || m[i] !== q && Math.hypot(x - p[0], y - p[1]) > .5 * em) parts.push([]);
    parts[parts.length - 1].push(p = [x, y, m[i + 3] / 100, m[i + 4] / 20]); q = m[i];
  }
  return parts;
}

var laps = 0, cost = 0, calm = 0;                     // how many times everything was drawn again, and how long that took

function again() {                                    // draw everything there is, from the beginning
  var k, S, t;
  laps++; tools(); lead.sharpen(); t = performance.now();
  for (k in sheets) { S = sheets[k]; S.d.fill(0); S.a = Math.min(S.a, S.A); S.b = Math.min(S.b, S.B); S.c = Math.max(S.c, S.C); S.e = Math.max(S.e, S.E); }
  margin.forEach(function (s) { if (s.parts) anew(s); });
  ops.forEach(function (q) {
    if (q.make) anew(q);
    else if (q.m) find(q.m).forEach(function (part) { var go = pencil(q.s); part.forEach(function (p) { go(p[0], p[1], p[2], p[3]); }); });
    else eraser(q)(1);
  });
  show(); cost = performance.now() - t;
}

/* a drawing: which word it belongs to (k), how it is made there (make(k): its strokes, [x, y, pressure, width] and so on),
   and how many of its points are on the paper already (at). so it can be made anew wherever its word has gone, and always
   stays in one piece. one that cannot be made is left out, and takes none of the others along. how far it had come (part)
   is remembered until there is room for it again */

function shape(s) { try { s.parts = s.make(s.k) || []; } catch (e) { s.parts = []; } s.all = s.parts.reduce(function (n, p) { return n + p.length; }, 0); }
function upto(s, to) {                                // go on with one drawing until so many of its points are there
  while (s.at < to) {
    var n = s.at, j = 0;
    while (n >= s.parts[j].length) n -= s.parts[j++].length;
    if (!n) s.go = pencil(s.s + j);
    var q = s.parts[j][n]; s.go(q[0], q[1], q[2], q[3]); s.at++;
  }
}
function anew(s) { if (s.all) s.part = s.at / s.all; shape(s); s.at = 0; upto(s, Math.round((s.part || 0) * s.all)); }

/* he is easy to edit, except in one place: whoever cuts his thanks gets all of them back */

var timer = 0, busy = false;
var strokes = 0, by = 0, age = 0;                     // every stroke of a visitor gets a number: the last one given, the one that is being answered, and a number that changes when a stroke is taken back

function soon(f, ms) { var a = age; setTimeout(function () { if (a === age) f(); }, ms); }
function frame(f) { var a = age; requestAnimationFrame(function (t) { if (a === age) f(t); }); }

function along(m, f) {                                // f(x, y, is it the start of a line?) at every tenth of an em
  find(m).forEach(function (part) {
    for (var i = 0; i < part.length; i++) {
      var q = part[i], p = part[i - 1] || q, n = Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / em * 10) || 1, j;
      for (j = 1; j <= n; j++) f(p[0] + (q[0] - p[0]) * j / n, p[1] + (q[1] - p[1]) * j / n, !i);
    }
  });
}
function touches(m, which) {                          // does this mark go into one of his two words, or through it?
  return (which || mine).some(function (k) {
    var w = words[k], a = 1e9, b = -1e9, side = 0, through = false;
    along(m, function (x, y, first) {
      var v = (y - w.y) / em, s = v < -.7 ? -1 : v > .08 ? 1 : 0, u = x - w.l;
      if (first) side = 0;
      if (!s && x > w.l && x < w.r) { a = Math.min(a, u); b = Math.max(b, u); }
      if (s) { if (side && side !== s && x > w.l && x < w.r) through = true; side = s; }
    });
    return b - a > .3 * em || through;
  });
}
function stet() {                                     // is there something for him to put back? then: which lines of his thanks, and how far along each there is blue
  var list = [], hit = 0, rows = [], i;
  for (i = ops.length - 1; i >= 0 && !ops[i].r; i--) if (ops[i].m) { hit = hit || touches(ops[i].m) && ops[i].by; list.push(ops[i].m); }
  if (!hit) return null;
  thanks.forEach(function (k) {
    var w = words[k], z = rows[rows.length - 1];
    if (!z || z.line !== w.line) rows.push(z = {line: w.line, k: k, a: w, l: 1e9, r: -1e9});
    z.b = w;
  });
  rows.forEach(function (z) {
    var open = z.line.first === z.k, early = 1e9;     // does the line begin with his thanks, or do other words stand before them?
    list.forEach(function (m) {                       // a mark that is on his thanks at all goes from the whole line, with what it left in the margins
      var l = 1e9, r = -1e9, before = 1e9;
      along(m, function (x, y) {
        if (y < z.a.y - 1.5 * em || y > z.a.y + .9 * em) return;
        if (x < z.a.l && !open) before = Math.min(before, x); else { l = Math.min(l, x); r = Math.max(r, x); }
      });
      if (l < z.b.r + .3 * em && r > z.a.l - .3 * em) { z.l = Math.min(z.l, l); z.r = Math.max(z.r, r); early = Math.min(early, before); }
    });
    /* a cut that runs through the words before stays there, and ends where his thanks begin. a hand that only
       started a little early leaves nothing behind */
    z.from = open ? -1e6 : early > z.a.l - 2.6 * em && early < 1e9 ? early - .3 * em : z.a.l - .06 * em;
  });
  function short(v) { return Math.round(v / em * 200); }
  return {by: hit, r: rows.filter(function (z) { return z.r > z.l; }).map(function (z) { return [z.k, short(Math.max(z.from, z.l - .3 * em) - z.a.l), short(z.r + .3 * em - z.a.l)]; })};
}
function eraser(op) {                                 // along each line once, as fast as a hand that is sure. e(0..1) goes on from where it was
  var U = .9 * em, last = 0, L = 0, rows = op.r.filter(function (q) { return words[q[0]]; }).map(function (q) {
    var w = words[q[0]], z = {y: w.y - .3 * em, l: w.l + q[1] / 200 * em, r: w.l + q[2] / 200 * em, at: L};
    L += z.r - z.l + 2 * U; return z;
  }), step = .15 * em, total = Math.ceil(L / step);
  function e(u) {
    for (var k = Math.ceil(last * total); k <= u * total; k++) rows.forEach(function (z) {
      var x = z.l - U + k * step - z.at;
      if (x < z.l - U || x > z.r + U) return;
      var X = x * px, Y = (z.y + .06 * em * Math.sin(k * .7)) * px, W = U * px, R = 1.2 * em * px;
      under(X, Y, Math.max(W, R), function (S) { lead.rub(S, X, Y, W, R, .42, z.l * px, z.r * px); });
    });
    last = u + 1e-9;
  }
  e.time = Math.min(700, 340 + 9 * L / em);
  return e;
}
function dot(k, n, quick) {                           // small dots under the word: let it stand
  if (dots[k]) return 0;
  var w = words[k], many = w.is.length, r = dice(k), list = dots[k] = [], i, d;
  list.by = n;
  for (i = 0; i < many; i++) {
    d = doc.createElement('i');
    d.at = [(i + .5) / many + (r() - .5) * .02, .56 + (r() - .5) * .05, .14 + r() * .035, r() * 90];
    list.push(d); if (quick) layer.appendChild(d);
  }
  put(k);
  return many;
}
function put(k) {
  if (!words[k]) return;
  var w = words[k], fair = dpr >= 1.5, one = Math.round(.15 * em * dpr) / dpr;
  function whole(v) { return Math.round(v * dpr) / dpr; }
  dots[k].forEach(function (d) {                      // a hand never makes two alike. a coarse screen can only show that as a mistake, so there they are all the same
    var x = w.l + (w.r - w.l) * d.at[0], y = w.y + d.at[1] * em, a = d.at[2] * em, b = a * .94;
    if (!fair) { a = b = one; x = whole(x - a / 2) + a / 2; y = whole(w.y + .56 * em - b / 2) + b / 2; }
    d.style.cssText = 'left:' + (x - a / 2) + 'px;top:' + (y - b / 2) + 'px;width:' + a + 'px;height:' + b + 'px;transform:rotate(' + (fair ? d.at[3] : 0) + 'deg)';
  });
}
function restore() {
  var op, e, t0, lap;
  settle(); op = stet();
  if (!op) return;
  tools(); lead.sharpen(); lap = laps;
  ops.push(op); e = eraser(op);
  if (quiet()) { e(1); show(); mine.forEach(function (k) { dot(k, op.by, true); }); return; }
  busy = true;
  frame(function step(t) {
    if (gone(op)) { busy = false; if (stet()) wait(); return; }
    if (!t0) t0 = t;
    var u = Math.min(1, (t - t0) / e.time);
    if (lap === laps) { e(u); show(); if (u < 1) return frame(step); }                       // (drawn again meanwhile: then all of it is gone already)
    busy = false;
    soon(function () {
      var all = [];
      if (gone(op)) return;
      mine.forEach(function (k) { if (dot(k, op.by)) all = all.concat(dots[k]); });
      (function next() { if (all.length) { layer.appendChild(all.shift()); soon(next, 16 + Math.random() * 14); } })();
    }, 90);
    if (stet()) wait();
  });
}
function wait() { clearTimeout(timer); timer = setTimeout(restore, 300); }

function settle() {                                   // the words have moved
  var p = Math.min(4, window.devicePixelRatio || 1);
  if (!lay(true) && p === dpr) return;
  if (live && live.hand) { live = null; root.classList.remove('drawing'); }                 // nobody goes on with a line when the paper has gone from under it
  if (!Object.keys(sheets).length) { margin.forEach(function (s) { s.parts = null; }); if (p !== dpr) { tools(); later(idle); } return follow(); }
  slips.forEach(place); again();
  for (var k in dots) put(k);
  follow();
}

function resized() {                                  // a phone that only hides its address line comes by here as well
  if (measures() === laid && Math.min(4, window.devicePixelRatio || 1) === dpr && same(breaks(), broken)) return follow();
  if (cost < 24) return settle();
  layer.style.visibility = 'hidden'; clearTimeout(calm);                                    // too much on the paper to draw all of it at every step: when the hand rests
  calm = setTimeout(function () { calm = 0; layer.style.visibility = ''; settle(); follow(); }, 120);
}

/* when is it a mark?
   a mouse: as soon as it is dragged, wherever that is. but whoever goes from one of his words into another line, without
   hurry and without detours, wants to take the words along: the pencil line goes, and they are selected, as on any page.
   (two clicks still take a word, three a paragraph, and shift and a drag whatever one likes. all that is `pen`, a class on
   <html>. without it a mouse draws only from the margins, from the scribble and from his first four words, where everybody
   begins. anywhere else in the text it selects, unless it goes there, back and there again over the same place without a
   pause, as nobody selects and everybody crosses out)
   a finger: when it has gone sideways along a line, more or less level, for 24 pixels. until then nothing is drawn, and a
   finger from the edge of the screen, on a link, on the photo or resting on a word never draws.
   a tap or a click on the scribble puts one more stroke into it, and on a line of one's own rubs that one out */

var live = null, thumb = null, scrolled = -1e9, rubbing = 0, clicked = null, gliding = null, halted = null, ours = -1e9, missed = 0, pressed = null;
var apple = window.CSS && CSS.supports && CSS.supports('-webkit-touch-callout', 'none');       // an iphone or an ipad

function pen() { return root.classList.contains('pen') && !plain(); }
function plain() { return window.matchMedia && matchMedia('(forced-colors:active)').matches; }                             // somebody reads in colours of their own: no pencil, and the mouse selects as on any page

function begin(e) {
  halted = gliding; gliding = pressed = null; clearTimeout(missed);                                   // whoever touches a page that glides stops it, and opens no link with that
  if (live) { if (e.pointerType === 'touch') drop(); thumb = null; return; }   // a second finger: it was a pinch
  thumb = e.pointerType === 'touch' && !root.classList.contains('close') ? {id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp, on: false, path: []} : null;
  if (e.button || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey || e.target.closest(e.pointerType === 'mouse' ? 'a:not(.write),img' : 'a,img') || e.clientX >= root.clientWidth || plain()) return;      // (and not on the scroll bar)
  var finger = e.pointerType !== 'mouse', x = e.clientX, here, on, side, his;
  settle(); side = finger && (x < Math.min(24, left - .7 * em) || x > root.clientWidth - Math.min(24, root.clientWidth - right - .5 * em));       // (on a very small phone his words begin close to the edge)
  his = !finger && (!!e.target.closest('.write') || post(e.pageX, e.pageY)); if (his) pressed = x;
  here = inviting(e.pageX, e.pageY); on = here && e.pageX > tried[0].l && e.pageY < tried[0].b && !!scribble;
  if (finger && (side && !on || root.classList.contains('close') || !getSelection().isCollapsed || !here && !level(e.pageY))) return;
  live = {id: e.pointerId, how: e.pointerType, had: !getSelection().isCollapsed, x: x, y: e.clientY, t: e.timeStamp, back: [e], turns: [], far: e, hand: null, finger: finger, pick: his, free: !finger && (his || pen() || here || white(e.pageX, e.pageY)), here: here, on: on, side: side,
    sway: [{at: x, way: 1, turns: []}, {at: e.clientY, way: 1, turns: []}], from: [e.pageX, e.pageY], at: [x, e.clientY], mark: [x, e.clientY], way: 0, steps: [[e.timeStamp, 0]], text: !on && (finger || letters(e.pageX, e.pageY))};
  pull();
}
function letters(x, y) {                              // the line, if there are letters right here
  var q = lines.filter(function (l) { return y > l.y - .85 * em && y < l.y + .25 * em; })[0];
  return q && x > words[q.first].l - .7 * em && x < words[q.last].r + .7 * em ? q : null;
}
function scrubbed(e) {                                // three times over the same place, or four turns of any kind in a second
  var u = live.turns, x = e.clientX, far = live.far.clientX, from = u.length ? u[u.length - 1].clientX : live.x, way = far < from ? -1 : 1;
  if ((x - far) * way >= 0 || Math.abs(far - from) < .6 * em && Math.abs(x - from) > Math.abs(far - from)) live.far = e;
  else if ((far - x) * way > .6 * em && Math.abs(far - from) >= .6 * em) { u.push(live.far); live.far = e; }
  if (u.length === 2) {
    var first = Math.abs(u[0].clientX - live.x), least = Math.max(.9 * em, .6 * first);
    if (Math.abs(u[1].clientX - u[0].clientX) >= least && Math.abs(x - u[1].clientX) >= least && u[0].timeStamp - live.t < 1100 && e.timeStamp - u[0].timeStamp < 950 &&
      [u[0], u[1], e].every(function (q) { return Math.abs(q.clientY - live.y) < .6 * em; })) return true;
  }
  return live.sway.some(function (a, k) {
    var v = k ? e.clientY : x, d = (v - a.at) * a.way;
    if (d >= 0) a.at = v; else if (d < -em * (k ? .45 : .7)) { a.way = -a.way; a.at = v; a.turns.push(e.timeStamp); }
    return a.turns.length > 3 && e.timeStamp - a.turns[a.turns.length - 4] < 1000;
  });
}
function meant(e, list) {                             // is it one by now? null: no, and it will not be
  var dx = Math.abs(e.clientX - live.x), dy = Math.abs(e.clientY - live.y);
  if (!live.finger) return live.free ? dx + dy > (live.text ? .4 * em : 5) : list.some(scrubbed);         // (a click on a word is never quite still)
  if (dy > Math.max(7, dx * .5) || e.timeStamp - live.t > (dx < 8 ? 350 : 1400)) return null;
  return live.side ? dx > 7 ? null : false : dx >= 24;
}
function start() {
  clearTimeout(timer);
  tools(); lead.sharpen();
  live.seed = Math.random() * 1e6 | 0;
  live.hand = Hand(em, pencil(live.seed));
  root.classList.add('drawing');
  getSelection().removeAllRanges();
  try { root.setPointerCapture(live.id); } catch (e) {}
}
function feed(e) { live.hand.move(e.pageX, e.pageY, e.timeStamp, live.how === 'pen' ? e.pressure : 0); }
/* so that a finger can draw sideways, the browser only scrolls by itself when a finger sets out more or less upright. a
   thumb that sets out sideways and then goes up, as thumbs do, would find a page that does not move: so it is taken along,
   as soon as it is certain that the browser will not do it. (from the moment it does, it keeps the finger to itself) */
function carried(e) {
  if (!thumb || thumb.id !== e.pointerId) return false;
  thumb.path.push([e.timeStamp, e.clientY]);
  var dx = Math.abs(e.clientX - thumb.x), dy = Math.abs(e.clientY - thumb.y);
  if (!thumb.far && dx + dy > 9) { thumb.far = dx > dy ? 30 : 90; thumb.since = e.timeStamp; }
  if (live) return false;
  if (thumb.on) { window.scrollBy(0, thumb.y - e.clientY); thumb.y = e.clientY; }
  else if (dy > (e.timeStamp - thumb.since > 120 ? 30 : thumb.far) && getSelection().isCollapsed) { thumb.on = true; thumb.y = e.clientY; }
  return true;
}
function flick(e) {                                   // when that thumb lets go the page glides on for a while, as after any other flick. a thumb that had come to rest leaves it where it is
  var p = thumb.path, i = p.length - 1, z = p[i], v, y = window.pageYOffset, was = y, t0, me = {};
  while (i && z[0] - p[i - 1][0] < 80) i--;
  if (!z || e.timeStamp - z[0] > 60 || z[0] - p[i][0] < 8) return;
  v = (p[i][1] - z[1]) / (z[0] - p[i][0]); gliding = me;
  requestAnimationFrame(function step(t) {
    if (gliding !== me) return;
    if (Math.abs(window.pageYOffset - was) > 2) return gliding = null;                     // (a wheel or a key has moved it meanwhile, and has the last word)
    var d = Math.min(50, t - (t0 || t)); t0 = t;
    y += v * d; v *= Math.exp(-d / (apple ? 500 : 325)); window.scrollTo(0, y); was = window.pageYOffset;            // (an iphone lets a page run further than others do)
    if (Math.abs(v) > .03 && y > 0 && y < root.scrollHeight - window.innerHeight) requestAnimationFrame(step); else gliding = null;
  });
}
/* after a finger that the browser has left to the page (a line, or a thumb that set out sideways) chrome believes for a second
   or two that the page still glides, takes the next tap for one that stops it, and sends no click. his links open all the same */
function swallowed(e) {
  var a = e.target.closest && e.target.closest('a[href]');
  if (thumb.far) ours = e.type === 'pointerup' ? e.timeStamp : -1e9;
  else if (a && !apple && !halted && e.type === 'pointerup' && e.timeStamp - ours < 4000 && e.timeStamp - thumb.t < 400) missed = setTimeout(function () { a.click(); }, 300);
}
/* the first few words decide what a drag is */
function taken(e) {                                   // a mouse: does it take the words along?
  var x = e.pageX - live.from[0], y = e.pageY - live.from[1], d = Math.hypot(x, y), q = letters(e.pageX, e.pageY), i = live.steps.length - 1, now = live.steps[i];
  if (!q || q === live.text) return false;
  while (i && now[0] - live.steps[i][0] < 28) i--;
  if (live.way > 1.45 * d || now[1] - live.steps[i][1] > .036 * em * (now[0] - live.steps[i][0])) { live.text = null; return false; }      // there and back, around something, or quick as a stroke
  return Math.abs(y) > Math.min(1.6 * em, .14 * Math.abs(x)) || x < 0 && y > 0;             // (a long stroke along one line may end a little lower, though not by a whole line. but from the end of one line back to the beginning of the next goes only somebody who reads on)
}
function round() {                                    // is it back where it began, with something inside?
  var b = live.back, z = b[b.length - 1], area = 0, i;
  if (live.way < 8 * em || live.way < 3 * Math.hypot(z.clientX - live.x, z.clientY - live.y)) return false;
  for (i = 1; i < b.length; i++) area += (b[i - 1].clientX - live.x) * (b[i].clientY - live.y) - (b[i].clientX - live.x) * (b[i - 1].clientY - live.y);
  return Math.abs(area) / 2 > .035 * live.way * live.way;
}
function upright(e) {                                 // a finger: is it a thumb after all, that set out sideways and wants to scroll? it soon turns up or down, or it goes across the lines at a slant, quick and straight
  var x = Math.abs(e.clientX - live.x), y = Math.abs(e.clientY - live.y);
  if (e.timeStamp - live.t > 900) live.text = null;
  return live.text && y > 2 * em && (x < 3.4 * em ? live.way < x + y + .8 * em : y > .2 * x && live.way < 1.08 * Math.hypot(x, y));
}
function caret(x, y) {                               // the place between two letters that is closest: first the line, then the letter in it
  if (!lines.length) return null;
  var q = lines.reduce(function (a, b) { return Math.abs(b.y - .3 * em - y) < Math.abs(a.y - .3 * em - y) ? b : a; }), a = words[q.first].l + 1, b = words[q.last].r - 1, c;
  x = Math.max(a, Math.min(b, x)) - window.pageXOffset; y = q.y - .3 * em - window.pageYOffset;
  if (doc.caretPositionFromPoint) return (c = doc.caretPositionFromPoint(x, y)) && [c.offsetNode, c.offset];
  return (c = doc.caretRangeFromPoint(x, y)) && [c.startContainer, c.startOffset];
}
function pick() {                                     // select from where the mouse went down to where it is now
  var a = live.first = live.first || caret(live.from[0], live.from[1]), b = caret(live.at[0] + window.pageXOffset, live.at[1] + window.pageYOffset);
  if (a && b) getSelection().setBaseAndExtent(a[0], a[1], b[0], b[1]);
}
function pull() {                                     // at the edge of the window the page comes along
  if (!live || !live.pick) return;
  var y = live.at[1], d = y < 10 ? y - 10 : Math.max(0, y - window.innerHeight + 10);
  if (d) { window.scrollBy(0, Math.max(-20, Math.min(20, d / 2))); pick(); }
  requestAnimationFrame(pull);
}
function move(e) {
  if (carried(e)) return;
  if (live && live.id === e.pointerId && live.how === 'mouse' && !e.buttons) return end(e);                                   // the button came up where the page could not see it
  if (!live) { if (e.pointerType === 'mouse' && !e.buttons && !plain()) { if (!pen()) settle(); var w = !post(e.pageX, e.pageY) && (pen() || inviting(e.pageX, e.pageY) || white(e.pageX, e.pageY)); root.classList.toggle('white', w); root.classList.toggle('type', !w); } return; }
  if (e.pointerId !== live.id) return;
  var list = e.getCoalescedEvents ? e.getCoalescedEvents() : [], yes;
  if (!list.length) list = [e];
  list.forEach(function (q) {
    var s = live.steps, d = Math.hypot(q.clientX - live.mark[0], q.clientY - live.mark[1]);
    s.push([q.timeStamp, s[s.length - 1][1] + Math.hypot(q.clientX - live.at[0], q.clientY - live.at[1])]);
    live.at = [q.clientX, q.clientY]; live.back.push(q);
    if (live.finger || d > .2 * em) { live.way += d; live.mark = live.at; }                 // (a slow hand that trembles by a pixel has made no detour)
  });
  if (live.pick) {
    if (!list.some(scrubbed) && !round()) return pick();
    live.pick = false; live.text = null; root.classList.remove('type');                       // no: it went round something, or there and back. a line after all
    start(); list = live.back;
  } else if (!live.hand) {
    yes = meant(e, list);
    if (yes === null) live = null;
    if (!yes) return;
    start(); list = live.back;
    if (live.finger) live.t = Math.max(live.t, e.timeStamp - 250);                          // (a thumb that hesitated before it set out has as long to turn as any other)
  }
  if (live.text && live.how === 'mouse' && taken(e)) {
    live.hand = null; live.pick = true; root.classList.remove('drawing', 'white'); root.classList.add('type');
    again(); if (!busy && stet()) wait();
    pick(); return pull();
  }
  if (live.text && live.how === 'touch' && upright(e)) { drop(); if (thumb) { thumb.on = true; thumb.y = e.clientY; } return; }
  list.forEach(feed); show();
}
function end(e) {
  if (thumb && thumb.id === e.pointerId) { if (thumb.on && e.type === 'pointerup') flick(e); swallowed(e); thumb = null; }
  if (!live || e.pointerId !== live.id) return;
  if (e.type === 'pointercancel') return drop();      // it was a scroll after all
  var l = live, q; live = null;
  if (l.pick && (Math.abs(e.clientX - l.x) + Math.abs(e.clientY - l.y) > .4 * em || e.target.closest && e.target.closest('a'))) return;
  if (!l.hand) { if (l.on) { if (!l.finger || e.timeStamp - l.t < 600 && l.t - scrolled > 250) dab(e.pageX, e.pageY); } else tap(e, l); return; }
  root.classList.remove('drawing');
  q = l.hand.path; q = q.length ? said(q[0], q[q.length - 1]) : null;
  l.hand.lift(e.timeStamp); show();
  ops.push({s: l.seed, m: keep(l.hand.path), by: ++strokes, own: q});
  if (!busy && stet()) wait();
  answer(ops[ops.length - 1].m);
}
function said(p, q) {                                 // the words from where a line began to where the hand let go. one that it has only just touched does not count
  var a = near(p[0], p[1]), b = near(q[0], q[1]), t;
  function bit(w) { return Math.min(.4 * em, (w.r - w.l) / 3); }
  if (a[1] === 3 || b[1] === 3) return null;
  if (a[0] > b[0] || words[a[0]].line === words[b[0]].line && p[0] > q[0]) { t = a; a = b; b = t; t = p; p = q; q = t; }
  t = near((p[0] + q[0]) / 2, (p[1] + q[1]) / 2)[0];
  a = a[1] === 2 ? words[a[0]].line.last : a[0]; b = b[1] === 2 ? words[b[0]].line.last : b[0];
  if (a < words[a].line.last && p[0] > words[a].r - bit(words[a])) a++;
  if (b > words[b].line.first && q[0] < words[b].l + bit(words[b])) b--;
  return a > b ? [t, t] : [a, b];
}
function tap(e, l) {                                  // on a line of one's own? then it goes, with everything that it set off. (not on his thanks, which have come back already, and not when the click only ends a selection)
  var x = e.pageX, y = e.pageY, n = 0, R = (l.finger ? .6 : .4) * em;
  if (l.had || e.timeStamp - l.t > 500 || l.t - scrolled < 250 || dots[mine[0]] && thanks.indexOf(near(x, y)[0]) >= 0) return;
  ops.forEach(function (q) { if (q.m) along(q.m, function (a, b) { var d = Math.hypot(a - x, b - y); if (d <= R) { R = d; n = q.by; } }); });
  if (n) rubbing = setTimeout(function () { undo(n); }, l.finger ? 0 : 280);                 // (a mouse may be about to click twice, because it wants the word)
}
function dab(x, y) {                                  // one quick stroke, up to the right and a little steeper than the others, its middle where the finger was
  var seed = Math.random() * 1e6 | 0, r = dice(seed), hand, a = -.74 - .26 * r(), L = (1.4 + .3 * r()) * em, bow = (r() - .5) * .3 * em, i, u, v;
  tools(); lead.sharpen();
  y = Math.min(y, scribble.b + Math.sin(a) * L);      // clear of his words
  hand = Hand(em, pencil(seed));
  for (i = 0; i <= 14; i++) {
    u = i / 7 - 1; v = bow * (1 - u * u);
    hand.move(x + Math.cos(a) * L * u - Math.sin(a) * v, y + Math.sin(a) * L * u + Math.cos(a) * v, i * 13);
  }
  hand.lift(14 * 13); show();
  ops.push({s: seed, m: keep(hand.path), by: ++strokes});
}

/* he goes first. a moment after you arrive he crosses out one word of his own and types the right one over it. from
   whoever scrolls on at once he takes nothing away: he waits until they can see the word again */
function first() {
  var fix = root.classList.contains('edit') && main.querySelector('.fix'), ins = fix && fix.querySelector('ins'), s = {where: inside('.fix del'), make: strike, s: 4021, at: 0}, said, n = 0, quick = quiet(), late, t0;
  if (!ins || s.where() < 0) return;
  late = getComputedStyle(ins).visibility === 'visible';                               // did all this come so late that his correction stands there already?
  if (late) { quick = true; ins.className = 'said'; }
  root.classList.add('ready');
  function begin() {
    var range = doc.createRange();
    settle(); s.k = s.where(); if (s.k < 0) return;
    since = performance.now();
    said = ins.textContent; range.selectNodeContents(ins); ins.wide = range.getBoundingClientRect().width / em; over();
    tools(); lead.sharpen(); shape(s); ops.unshift(s);
    if (quick) { upto(s, s.all); s.part = 1; show(); ins.className = 'said'; return; }
    requestAnimationFrame(function go(t) {
      if (!t0) t0 = t;
      var u = Math.min(1, (t - t0) / 430);
      upto(s, Math.round(u * u * (3 - 2 * u) * s.all)); show();
      if (u < 1) requestAnimationFrame(go); else { s.part = 1; setTimeout(type, 380); }
    });
  }
  function type() {                                   // letter by letter, not quite evenly, as a person types
    ins.className = 'said'; n++; ins.textContent = said.slice(0, n);
    if (n < said.length) setTimeout(type, 45 + Math.random() * 55 + (n === 7 ? 120 : 0));
  }
  if (late) begin(); else if (quick) setTimeout(begin, 60); else seen(fix.querySelector('del'), begin);
}
function seen(e, f) {                                 // a second and a half after it is there to be seen. if it was gone by then: half a second after it is back
  var t, ms = 1500, o;
  if (!window.IntersectionObserver) return setTimeout(f, ms);
  o = new IntersectionObserver(function (list) {
    clearTimeout(t);
    if (list[list.length - 1].isIntersecting) t = setTimeout(function () { o.disconnect(); f(); }, ms);
    ms = 500;
  }, {threshold: .5});
  o.observe(e);
}
function strike(k) {
  var w = words[k], hand = Hand(em, function () {}), i, u, r = w.r;
  words.forEach(function (v) { if (v.of === w.of && v.line === w.line) r = v.r; });
  for (i = 0; i <= 24; i++) { u = i / 24; hand.move(w.l - .16 * em + u * (r - w.l + .1 * em), w.y - (.29 + .05 * u - .05 * Math.sin(u * 3.1)) * em, i * 18); }
  hand.lift(24 * 18);
  return [hand.path];
}

/* some of his other words answer back. nothing shows until somebody cuts one, and then the pencil answers with a mark or a
   drawing, or the typewriter with one of his own words. the cut always stays: only his thanks undo it. a class on <html>
   turns them on: flower for "badly", eggs for the rest. to lose one of them, take its line out of answer() */

var turn = [], acting = false, done = {}, asked = [];

function act(f) {                                     // one at a time, however much a single stroke went through
  turn.push([f, strokes]); if (!acting) next();
}
function next() { var q = turn.shift(); acting = !!q; if (q) { by = q[1]; q[0](next); } }
function quiet() { return still && still.matches; }
function where(f) { var k = -1; words.forEach(function (v, i) { if (f(v.is)) k = i; }); return k; }   // the last word that fits
function bare(t) { return t.replace(/^\(+|[^a-z]+$/gi, ''); }

function answer(m) {
  var on = root.classList, k, n;
  function once(name, k, f) { if (k >= 0 && !done[name] && touches(m, [k])) { done[name] = strokes; act(function (then) { f(k, then); }); } }
  function is(name) { return where(function (t) { return bare(t) === name; }); }
  if (on.contains('flower')) once('badly', is('badly'), function (k, then) { draw(flower, k, 77, [1.1, 1.2, 2.1, 1.3], 520, then); });
  if (!on.contains('eggs')) return;
  once('allergic', is('allergic'), function (k, then) { hop(sneeze, k, 900, 1e9, then); });
  once('lake', is('lake'), function (k, then) { water(function () { draw(boat, k, 310, [.8, .9, 1], 480, then); }); });
  k = where(function (t) { return t.indexOf('now?') === 0; });
  n = asked.concat(0).indexOf(0);                     // one more every time, on the first place that is free
  if (k >= 0 && n < 6 && touches(m, [k])) { asked[n] = strokes; act(draw.bind(null, question.bind(null, n), k, 510 + n * 3, [1.6, 1], n ? 260 : 480)); }
  back(m);
  once('disappointed', is('disappointed'), function (k, then) { draw(play, k, 640, [2, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, .8], 420, then); });
  once('walk', is('walk'), function (k, then) { hop(steps, k, 1200, 4, then); });       // (he is not waited for)
  k = is('people');
  if (k > 0) once('people', touches(m, [k]) ? k : k - 1, function (at, then) { me(k, [k - 1, k].filter(function (k) { return !touches(m, [k]); })[0], then); });
}

/* the typewriter: small type in the space over a line. it belongs to a word, and moves with it */
function type(k, u, v, text, then) {
  var e = doc.createElement('b'), n = 0;
  e.at = [k, u, v]; e.by = by; e.textContent = text; layer.appendChild(e); e.wide = e.offsetWidth / em; typed.push(e); slips.push(e); place(e);
  if (quiet()) return then();
  e.textContent = '';
  (function key() { e.textContent = text.slice(0, ++n); if (n < text.length) soon(key, 45 + Math.random() * 50); else soon(then, 90); })();
}
function place(e) {                                   // (where that is off the paper by now, or on another one: in the nearest free place)
  var w = words[e.at[0]], W = e.wide * em, before = typed.slice(0, Math.max(0, typed.indexOf(e))), q;
  if (!w) return;
  e.x = w.l + e.at[1] * em; e.y = w.y + e.at[2] * em;
  if (e.is && (e.x < left - .3 * em || e.x + W > right + .35 * em || full(e.x, e.y, W, before)) && (q = room(w, W, before))) { e.x = q.x; e.y = q.y; }
  e.style.left = e.x + 'px'; e.style.top = e.y - .75 * em + 'px';
}
function wide(text) { var e = doc.createElement('b'), n; e.textContent = text; layer.appendChild(e); n = e.offsetWidth; layer.removeChild(e); return n; }
var OVER = -.98;

/* misinfo comes back. cut it, and it is typed again over the line. cut that, and there are two more */
function back(m) {
  words.forEach(function (w, k) {
    var is = bare(w.is);
    if (!/^(election|misinfo|pandemic|conspiracies)$/.test(is) || done[is] || !touches(m, [k])) return;
    done[is] = strokes; act(function (then) { soon(function () { spread(k, is, 1, then); }, quiet() ? 0 : 420); });
  });
  typed.slice().forEach(function (e) {
    if (!e.is || e.cut) return;
    var a = 1e9, b = -1e9;
    along(m, function (x, y) { if (y > e.y - .62 * em && y < e.y + .16 * em && x > e.x && x < e.x + e.wide * em) { a = Math.min(a, x); b = Math.max(b, x); } });
    if (b - a < .3 * em) return;
    e.cut = strokes; act(function (then) { soon(function () { spread(e.at[0], e.is, 2, then); }, quiet() ? 0 : 300); });
  });
}
function full(x, y, W, list) { return list.some(function (e) { return Math.abs(e.y - y) < .5 * em && x < e.x + e.wide * em + .45 * em && x + W > e.x - .45 * em; }); }
function room(w, W, list) {                           // the nearest free place for something typed, clear of what is on the list: over the word first, then along that line, then over the next lines
  var mid = (w.l + w.r - W) / 2, at = lines.indexOf(w.line), best = null, r, i, x, y, cost, ln;
  for (r = -2; r <= 3; r++) {
    ln = lines[at + r]; if (!ln || Math.abs(ln.y - w.y - r * (w.line.y - (lines[at - 1] || w.line).y)) > .6 * em) continue;
    y = ln.y + OVER * em;
    for (i = 0; i < 240; i++) {
      x = left + i * .15 * em; if (x + W > right + .3 * em) break;
      if (full(x, y, W, list)) continue;
      cost = Math.abs(x - mid) + Math.abs(r) * 6 * em + (r < 0 ? 2 * em : 0);
      if (!best || cost < best.cost) best = {cost: cost, x: x, y: y};
    }
  }
  if (best && Math.abs(best.y - w.y - OVER * em) < 2 && Math.abs(best.x - mid) < .3 * em) best.x = mid;
  return best;
}
function spread(k, is, n, then) {
  var w = words[k], best = n && typed.filter(function (e) { return e.is; }).length < 14 && room(w, wide(is), typed);
  if (!best) return then();
  type(k, (best.x - w.l) / em, (best.y - w.y) / em, is, function () { typed[typed.length - 1].is = is; spread(k, is, n - 1, then); });
}

/* he has no people */
function me(k, other, then) {                         // whoever cut only one of the two words gets the other one cut too
  function say() {
    soon(function () { var w = words[k], v = words[k - 1]; type(k, (((v.line === w.line ? v.l : w.l) + w.r - wide('me')) / 2 - w.l) / em, OVER, 'me', then); }, quiet() ? 0 : 380);
  }
  if (other === undefined) say(); else draw(function () {
    var v = words[other], p = [], i;
    for (i = 0; i <= 14; i++) p.push([v.l - .12 * em + i / 14 * (v.r - v.l + .3 * em), v.y - (.27 + .03 * Math.sin(i / 3)) * em, .86, 1]);
    return [p];
  }, k, 730, [1], 420, say);
}
/* how a drawing comes: draw() goes along one stroke after the other, hop() sets every stroke down whole, at its own time (t) */
function fresh(make, k, seed) {
  settle(); tools(); lead.sharpen();
  var s = {k: k, make: make, s: seed, by: by, at: 0}; shape(s); ops.push(s); return s;
}
function gone(s) { return ops.indexOf(s) < 0; }       // taken back meanwhile
function draw(make, k, seed, speed, wait, then) {
  var s = fresh(make, k, seed), t0 = 0;
  if (quiet()) { upto(s, s.all); show(); return then(); }
  function step(t) {
    if (gone(s)) return;
    var n = s.at, j = 0, some = t0 ? Math.min(40, t - t0) : 16; t0 = t;
    while (s.parts[j] && n >= s.parts[j].length) n -= s.parts[j++].length;
    if (!s.parts[j]) { s.part = 1; return then(); }                                         // no room for it on this paper
    some = Math.min(s.parts[j].length - n, Math.max(1, Math.round(some / 16 * speed[j % speed.length])));
    upto(s, s.at + some); show();
    if (n + some < s.parts[j].length) requestAnimationFrame(step);
    else if (j + 1 === s.parts.length) then();
    else { t0 = 0; setTimeout(function () { requestAnimationFrame(step); }, 120); }
  }
  setTimeout(function () { requestAnimationFrame(step); }, wait);
}
function hop(make, k, seed, early, then) {            // early: after so many strokes the next answer may begin
  var s = fresh(make, k, seed), t0 = 0;
  if (quiet()) { upto(s, s.all); show(); return then(); }
  requestAnimationFrame(function step(t) {
    if (gone(s)) return;
    var j = 0, to = 0, f = then; t0 = t0 || t;
    for (; s.parts[j] && t - t0 >= s.parts[j].t; j++) to += s.parts[j].length;
    if (to > s.at) { upto(s, to); show(); }
    if (j < s.parts.length) requestAnimationFrame(step); else s.part = 1;
    if (f && (j >= early || j === s.parts.length)) { then = null; f(); }
  });
}

/* the answers keep clear of what the scroll draws, or is going to draw */
function around(f) {                                  // f(left, top, right, bottom) for every stroke of it
  margin.forEach(function (s) {
    if (!s.parts) shape(s);
    s.parts.forEach(function (p) { var x = p.map(function (q) { return q[0]; }), y = p.map(function (q) { return q[1]; }); f(Math.min.apply(0, x), Math.min.apply(0, y), Math.max.apply(0, x), Math.max.apply(0, y)); });
  });
}
function wall(x, a, b) {                              // how far the paper is empty to the right of x, between these two heights
  var at = 1e9; around(function (l, t, r, d) { if (r > x && t < b && d > a) at = Math.min(at, Math.max(x, l)); }); return at;
}
function behind(x, y) {
  var is = false; around(function (l, t, r, b) { if (x > l - .3 * em && x < r + .3 * em && y > t - .2 * em && y < b + .2 * em) is = true; }); return is;
}

/* "allergic": the pencil sneezes. twice nearly, and then. everything flies away from the end of the word, large close by and
   small further on, over the line and under it, and nothing lands on a letter or on a drawing */
function sneeze(k) {
  var w = words[k], r = dice(90), list = [], x0 = w.r - .1 * em, y0 = w.y - .28 * em;
  function drop(a, d, s, g, t) {                      // a short stroke, in the direction in which it flies
    var c = Math.cos(a), n = Math.sin(a), p = [0, .5, 1].map(function (u) { return [x0 + (d + s * u) * c * em, y0 + (d + s * u) * n * em, 1 - .1 * u, g * (1 - .35 * u)]; });
    p.t = t; if (p[2][0] < root.clientWidth - .4 * em && free(p) && !list.some(function (q) { return Math.hypot(q[1][0] - p[1][0], q[1][1] - p[1][1]) < (.26 + .07 * d) * em; })) list.push(p);
  }
  function free(p) {                                  // is the paper empty there?
    return !words.some(function (v) { return p.some(function (q) { return q[0] > v.l - .1 * em && q[0] < v.r + .1 * em && q[1] > v.y - .84 * em && q[1] < v.y + .3 * em; }); }) && !behind(p[1][0], p[1][1]);
  }
  [-1.0, -.62].forEach(function (a) { drop(a, .86, .16, .5, 520); });
  [-1.25, -.8, .95].forEach(function (a) { drop(a, 1.0, .2, .52, 980); });
  for (var i = 0; i < 260; i++) { var u = r(), d = .85 + 6 * Math.pow(u, 1.5), a = (r() - .5) * 2.4; drop(a, d, .3 - .03 * d, .66 - .04 * d, 1680 + d * 22); }
  return list.sort(function (a, b) { return a.t - b.t; });
}

/* "lake": there is a boat on it: on the lake that is drawn already, two lines up. where there is none, under the word */
function water(then) {                                // whoever was quicker than the pencil gets the hills and the water first
  var s = margin.filter(function (q) { return q.make === lake; })[0];
  if (s && !s.parts) shape(s);
  if (s && s.at < s.all) soon(function () { s.now = started = true; follow(); }, quiet() ? 0 : 300);
  (function wait() { if (s && s.at < s.all) soon(wait, 60); else then(); })();
}
function boat(k) {
  var w = words[k], q = root.classList.contains('scroll') && kept('.lake i', 8.4, -.27), x0 = q ? q[0] + 2.2 * em * q[2] : (w.l + w.r) / 2, y0 = q ? q[1] + .1 * em : w.y + .84 * em;
  function to(g) { return function (p) { return [x0 + p[0] * em, y0 + p[1] * em, .92, g]; }; }
  return [
    curve([[-.78, .0], [-.5, .27], [0, .33], [.48, .27], [.84, -.05]], .04).concat(curve([[.84, -.05], [0, .05], [-.8, .01]], .04)).map(to(.54)),      // the hull
    curve([[.0, .0], [.02, -1.12]], .04).concat(curve([[.02, -1.12], [.4, -.68], [.66, -.2]], .04), curve([[.66, -.2], [.1, -.2]], .04)).map(to(.5)),   // the mast, and down the sail
    curve([[.1, -.32], [.18, -.8], [.24, -.32], [.32, -.66], [.38, -.32], [.48, -.44]], .04).map(to(.5))];                                            // which is full
}

/* "now???": one question more, every time */
function question(n, k) {
  var w = words[k], x = w.r - .55 * em + n * .52 * em, y = w.y - .95 * em, p = [], i, u, a, big = .92 + .1 * Math.sin(n * 2.3 + 1);
  if (x > root.clientWidth - .5 * em) return [];
  for (i = 0; i <= 22; i++) { u = i / 22; a = -2.75 + u * 4.0; p.push([x + big * (.19 * Math.cos(a) + .01) * em, y + big * (-.46 + .17 * Math.sin(a)) * em, .9, .56]); }
  for (i = 1; i <= 8; i++) { u = i / 8; p.push([x + big * (.07 - .07 * u) * em, y + big * (-.3 + .16 * u) * em, .88, .54]); }
  return [p, [[x, y - .005 * em, .97, .62], [x + .03 * em, y + .02 * em, .97, .62]]];
}

/* "disappointed": the one time he need not have been. a play as a coach draws it: a ring, five men in the way (a phone has
   room for three), and one line past every one of them */
function play(k) {
  var w = words[k], few = right - left < 20 * em, L = few ? 9.5 : 11.4, y0 = w.y + (few ? .7 : .72) * em, end = Math.min(right + 1.6 * em, root.clientWidth - .6 * em, wall(w.l, y0 - .25 * em, y0 + .55 * em) - .4 * em),
      x0 = Math.max(left, Math.min(w.l + .3 * em, end - L * em)), S = Math.min(1, (end - x0) / (L * em)), men = few ? [[2.05, .1], [4.5, -.11], [6.9, .11]] : [[1.75, .1], [3.35, -.09], [4.75, .11], [6.55, -.1], [8.05, .1]], parts;
  function at(g) { return function (q) { return [x0 + q[0] * em * S, y0 + q[1] * em, .88, g]; }; }
  parts = [curve([[.36, -.17], [.14, -.1], [.05, .08], [.2, .22], [.4, .12], [.42, -.06], [.28, -.18]], .04)];
  men.forEach(function (m, i) { var a = (few ? .155 : .13) + .02 * (i % 2); parts.push(curve([[m[0] - a, m[1] - a], [m[0] + a, m[1] + a * .9]], .04), curve([[m[0] + a, m[1] - a * .9], [m[0] - a * .9, m[1] + a]], .04)); });
  parts.push(curve(few ? [[.62, .1], [1.3, -.12], [2.05, -.22], [3.2, .0], [4.5, .21], [5.7, .01], [6.9, -.19], [7.8, .02], [8.6, .08], [9.3, -.02]] :
    [[.62, .1], [1.2, -.1], [1.75, -.24], [2.5, .02], [3.35, .27], [4.05, .04], [4.75, -.24], [5.6, .04], [6.55, .27], [7.3, .02], [8.05, -.22], [9.2, .06], [10.2, .1], [11.2, -.02]], .06));
  parts = parts.map(function (p, j) { return p.map(at(j ? j === parts.length - 1 ? .54 : .5 : .52)); });
  return parts.concat([[[-.42, -.22], [-.19, -.11], [0, 0], [-.2, .13], [-.38, .28]].map(function (q) { return [L - .18 + q[0], q[1] - .02]; }).map(at(.52))]);
}

/* "walk": and off he goes, heel and sole, the toes a little outwards, as far as the margin. nobody has to follow him there */
function steps(k) {
  var w = words[k], x0 = w.l + .3 * em, far = Math.min(right + .2 * em, root.clientWidth - .9 * em) - x0, many = Math.max(3, Math.min(8, Math.round(far / em / 1.8) + 1)), parts = [], n, r = dice(12);
  for (n = 0; n < many; n++) {
    var up = n % 2 ? -1 : 1, x = x0 + (n + (n && n < many - 1 ? .3 * (r() - .5) : 0)) * far / (many - 1), y = w.y + (.72 + up * .18 + .03 * (r() - .5)) * em, a = up * (.12 + .14 * r()), c = Math.cos(a) * em, s = Math.sin(a) * em;
    if (behind(x, y)) continue;
    [curve([[-.36, -.03], [-.24, -.07], [-.17, 0], [-.24, .07], [-.36, .04], [-.35, 0], [-.22, 0]], .03), curve([[.02, -.03], [.14, -.085], [.29, -.105], [.42, -.04], [.4, .055], [.27, .1], [.12, .065], [.02, .03], [.12, -.01], [.34, .01], [.22, .03]], .04)].forEach(function (q, j) {
      q = q.map(function (v) { return [x + v[0] * c - v[1] * up * s, y + v[0] * s + v[1] * up * c, .92, .5]; }); q.t = 420 + n * 290 + 60 * j; parts.push(q);
    });
  }
  return parts;
}

/* "badly": a flower, badly. where the room is small it has a short stem and no leaf, and the bloom stays big enough to be one */
function flower(k) {
  var z = words[k].of, end, room, S, small, P, x0, y0, bx, R;
  end = words.filter(function (v) { return v.of === z; }).pop();
  room = Math.min(root.clientWidth - .5 * em, right + 5 * em, wall(end.r, end.y - 1.7 * em, end.y + .4 * em) - .3 * em) - end.r - .2 * em; S = Math.min(1.2, room / (5.35 * em)); if (S < .42) return [];
  small = S < .85; x0 = end.r + .5 * em; y0 = end.y - .12 * em; R = small ? .82 : 1.12 * S; bx = room / em - .3 - R; if (!small) bx = Math.min(bx, 3.75 * S);
  function to(p, g) { return p.map(function (q) { return [x0 + q[0] * em, y0 + q[1] * em, .86, g]; }); }
  P = [to(curve([[0, .02], [bx * .3, .26], [bx * .62, .24], [bx - .32 * R, -.12]], .06), .54)];
  if (!small) P.push(to(curve([[bx * .34, .28], [bx * .4, -.12], [bx * .62, -.42], [bx * .58, -.02], [bx * .38, .26]], .06), .5));
  P.push(to(petals(bx, -.3, R, .5), .52)); P.push(to(eye(bx, -.3, .17 * Math.max(.8, R)), .56));
  return P;
}

/* ctrl or cmd and z, as everywhere: the last stroke is gone, with everything that it set off. and whoever dragged along
   a sentence because he wanted to copy it can do that too: ctrl or cmd and c, or a right click, takes the words from where
   the line began to where it ended. where the word that he has corrected himself is part of it, only the right one is copied */
function last() { return ops.reduce(function (n, q) { return q.m ? q.by : n; }, 0); }
function undo(n) {
  if (live && live.hand) { setTimeout(undo, 100, n); return; }
  var k, i, stays, all = [n], elsewhere;
  function goes(n) { return all.indexOf(n) >= 0; }
  function other(q) { return !goes(q.by); }
  function lost(m) {                                  // a stroke on nothing but typed words that go now goes with them
    for (var i = 0, some = false, e; i < m.length; i += 5) {
      if (m[i] & 3) return false;                     // (it also runs through a margin: that is a drawing, and stays)
      if (e = slips[(m[i] >> 2) - SLIP]) { if (!goes(e.by)) return false; some = true; }
    }
    return some && !words.some(function (w, k) { return touches(m, [k]); });
  }
  for (i = 0; i < all.length; i++) ops.forEach(function (q) { if (q.m && other(q) && lost(q.m)) all.push(q.by); });
  elsewhere = acting && !goes(by);                   // is the pencil still busy with another stroke? it goes on with that
  turn = turn.filter(function (q) { return !goes(q[1]); });
  clearTimeout(timer); if (!elsewhere) { age++; busy = false; }
  ops = ops.filter(other); asked = asked.map(function (q) { return goes(q) ? 0 : q; });
  typed = typed.filter(function (e) { if (goes(e.cut)) e.cut = 0; if (other(e)) return true; layer.removeChild(e); });
  for (k in done) if (goes(done[k])) delete done[k];
  for (k in dots) if (!other(dots[k])) { dots[k].forEach(function (d) { if (d.parentNode) layer.removeChild(d); }); delete dots[k]; }
  again();
  stays = ops.filter(function (q) { return q.r; }).pop();
  if (stays && !busy) mine.forEach(function (k) { dot(k, stays.by); dots[k].forEach(function (d) { layer.appendChild(d); }); });
  if (!busy && stet()) wait();
  if (!elsewhere) next();
}
addEventListener('keydown', function (e) {
  if (!strokes || !(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 'z') return;
  e.preventDefault(); if (live && live.hand) drop(); else if (last()) undo(last());
});
function wanted() { var n = getSelection().isCollapsed && last(); return n && ops.filter(function (q) { return q.own && q.by === n; })[0]; }
function take(q) {                                    // select the words that a line has gone along
  var s = getSelection(), range = doc.createRange(), a = words[q.own[0]], b = words[q.own[1]];
  if (!a || !b) return;
  range.setStart(a.node, a.from); range.setEnd(b.node, b.from + b.is.length);
  s.removeAllRanges(); s.addRange(range);
}
addEventListener('mousedown', function (e) {          // a right click on them: then the menu offers to copy
  var q = (e.button === 2 || !e.button && e.ctrlKey) && wanted(), k = q && near(e.pageX, e.pageY);
  if (q && !k[1] && k[0] >= q.own[0] && k[0] <= q.own[1]) take(q);
});
addEventListener('beforecopy', function (e) { if (wanted()) e.preventDefault(); });         // (safari asks first whether there is anything to copy)
addEventListener('copy', function (e) {
  var s = getSelection(), q = wanted(), wrong = main.querySelector('.fix del'), me = main.querySelector('.me');
  if (q) take(q);
  else if (s.isCollapsed || !(wrong && s.containsNode(wrong, true) || me && s.containsNode(me, true))) return;      // the browser does it by itself. (with the photo in the middle it would write what alt= says among his words)
  q = String(s).replace(/\u00a0/g, ' ').replace(/\n{3,}/g, '\n\n').trim(); if (wrong) q = q.replace(wrong.textContent + ' ' + wrong.nextElementSibling.textContent, wrong.nextElementSibling.textContent);
  e.clipboardData.setData('text/plain', q); e.preventDefault();
});

/* what the letter is about, drawn in the margin while somebody reads. the scroll moves the pencil: a drawing begins when
   its line comes up from below and is finished by the middle of the screen, or as soon as the scroll rests.
   going back up undoes nothing. it goes where the paper is empty: the end of a short line, or else a margin. a class on
   <html> turns it on: scroll */

var margin = [], going = false, started = false, rested = false, resting = 0, since = 0;

function sketches() {                                 // each with the word it belongs to
  function word(name) { return function () { return where(function (t) { return bare(t) === name; }); }; }
  if (root.classList.contains('scroll')) margin = [[lake, word('lake')], [fan, inside('.ring')], [line, inside('span')], [bunch, word('flowers')]].map(function (q, i) { return {make: q[0], where: q[1], k: q[1](), at: 0, parts: null, s: 1500 + 40 * i}; });
  if (margin[1] && margin[1].k < 0) main.querySelectorAll('.fan').forEach(function (e) { e.style.display = 'none'; });       // no ring, no sad fan, and no hole where he would have been
}
function inside(name) { return function () { return words.findIndex(function (w) { return w.of.closest(name); }); }; }          // the first word between these two marks

function spot(k, wide, high, from, to) {               // room for a drawing: at the end of a short line close by (so many lines on, from and to), or in the right margin. [middle x, middle y, scale, and in the margin where it begins], or nothing
  var w = words[k], me = main.querySelector('.me'), n = lines.indexOf(w.line), t = -1e9, b = -1e9, l = 0, i, y, x, end, S;
  if (me) { me = me.getBoundingClientRect(); t = me.top + window.pageYOffset; b = me.bottom + window.pageYOffset; l = me.left + window.pageXOffset; }
  x = l > right ? l : right + 1.5 * em;               // the right margin begins with the photo, if that is where it stands
  y = w.y - .27 * em; end = b + (high / 2 + .45) * em;
  if (l > right && y + high * em / 2 > t && y < end) y = end;                       // beside the photo there is none: right below it, if that is not too far from the word
  if (from === 1 && y < w.y + 5.5 * em && (S = Math.min(1.25, (root.clientWidth - .7 * em - x) / (wide * em))) > .95) return [x + S * wide * em / 2, y, S, x];
  function edge(y) { return Math.min(root.clientWidth - .7 * em, y + high * em / 2 > t && y - high * em / 2 < b ? l - em : 1e9); }
  for (i = from; i <= to; i++) {
    var q = lines[n + i]; if (!q || words[q.last].is === 'kitchen' || words[q.last].of !== words[k].of && !words[q.last].of.closest('p')) continue;
    y = q.y - .27 * em; x = words[q.last].r + .9 * em; end = Math.min(edge(y), right + 3 * em);
    S = Math.min(1, (end - x) / (wide * em)); if (S > .78) return [x + S * wide * em / 2 + Math.min(1.2 * em, (end - x - S * wide * em) / 2), y, S];
  }
  y = w.y - .27 * em; x = l > right ? l : right + 1.5 * em; S = Math.min(1.25, (edge(y) - x) / (wide * em));
  return S > .8 ? [x + S * wide * em / 2, y, S, x] : null;
}
function kept(name, wide, down) {                      // the room that the letter keeps free for a drawing: [middle x, middle y, scale], or nothing
  var e = main.querySelector(name), q = e && e.getBoundingClientRect();
  return q && q.width ? [q.left + window.pageXOffset + q.width / 2, q.top + window.pageYOffset + q.height / 2 + down * em, Math.min(1, q.width / em / wide)] : null;
}
function curve(pts, step) {                           // through these points, the way a hand goes through them
  var out = [], i, j, n, a, b, c, d, u;
  for (i = 0; i < pts.length - 1; i++) {
    a = pts[i - 1] || pts[i]; b = pts[i]; c = pts[i + 1]; d = pts[i + 2] || c; n = Math.max(2, Math.ceil(Math.hypot(c[0] - b[0], c[1] - b[1]) / (step || .09)));
    for (j = i ? 1 : 0; j <= n; j++) { u = j / n; out.push([0, 1].map(function (z) { return .5 * (2 * b[z] + (c[z] - a[z]) * u + (2 * a[z] - 5 * b[z] + 4 * c[z] - d[z]) * u * u + (3 * b[z] - a[z] - 3 * c[z] + d[z]) * u * u * u); })); }
  }
  return out;
}
function petals(x, y, R, turn, n) {                   // all of them in one line, no two alike, and the last does not quite meet the first
  var p = [], i, u, a, r;
  n = n || 5;
  for (i = 0; i <= 30 * n; i++) { u = i / 30 / n; a = u * 6.42 + turn; r = Math.abs(Math.sin((u * 6.42 + .2) * n / 2)); r = R * (.22 + [.92, .72, 1.0, .66, .88, .8, .95][Math.floor((u * 6.42 + .2) * n / 2 / Math.PI) % 7] * .82 * Math.pow(r, .62)); p.push([x + r * Math.cos(a), y + r * Math.sin(a) * .95]); }
  return p;
}
function eye(x, y, r) { var p = [], i, u; for (i = 0; i <= 22; i++) { u = i / 22; p.push([x + r * (1 - u * .7) * Math.cos(u * 12), y + r * .85 * (1 - u * .7) * Math.sin(u * 12)]); } return p; }
function onto(q, list, g, turn) {                     // from its own measure onto the page, a little unsteady. a long line lands, runs lighter and lifts, as from a hand
  var r = dice(q[1] | 0), f = r() * 6, c = Math.cos(turn || 0), n = Math.sin(turn || 0);
  return list.map(function (p, j) {
    var z = p[p.length - 1], long = p.length > 40 && Math.hypot(p[0][0] - z[0], p[0][1] - z[1]) > 1.2;
    return p.map(function (v, i) {
      var x = v[0] + .022 * Math.sin(i * .37 + f + j), y = v[1] + .022 * Math.sin(i * .29 + f * 2 + j * 1.7), u = i / p.length, e = Math.max(0, u * 5 - 4);
      return [q[0] + (x * c - y * n) * q[2] * em, q[1] + (x * n + y * c) * q[2] * em, (long ? .9 - .1 * Math.sin(Math.PI * u) - .22 * e * e : .87) + .05 * Math.sin(i * .11 + j), g * (long ? 1.16 - .2 * u - .2 * e * e : 1)];
    });
  });
}
function lake(k) {                                    // the hills, and the water under them
  var q = main.querySelector('.lake') && (kept('.lake i', 8.4, -.27) || spot(k, 8.4, 2.2, -2, -1) || spot(k, 8.4, 2.2, -3, -3)); if (!q) return [];
  function wave(a, b, y, f) { var p = [], n = Math.ceil((b - a) * 11), i, u; for (i = 0; i <= n; i++) { u = a + (b - a) * i / n; p.push([u, y + .085 * Math.sin(u * 5.4 + f) + .02 * Math.sin(u * 1.3)]); } return p; }
  q[1] -= .12 * em;
  return onto(q, [curve([[-4.1, .06], [-3.3, -.12], [-2.5, -.52], [-2.05, -.45], [-1.2, -1.02], [-.75, -.88], [.1, -.3], [.8, -.42], [1.7, -.2], [2.8, -.16], [4.1, .05]])], .56).concat(onto(q, [wave(-3.2, .9, .3, 0), wave(-1.1, 3.2, .62, 1.5), wave(-2.3, .1, .94, 3)], .47));
}
function fan(k) {                                     // the pencil circles his "cal", and beside it is how that feels: a long face, and peace anyway
  var q = kept('.fan', 4.3, .1) || spot(k, 4.3, 3.1, 1, 2), c = words[k], m, S;
  m = ((c.r - c.l) / 2 / em + .19) / .93;             // the ring goes down in the middle of the spaces before and after the word, and touches neither neighbour
  var ring = onto([(c.l + c.r) / 2, c.y - .27 * em, 1], [curve([[.56, -.5], [.05, -.68], [-.64, -.5], [-.92, -.02], [-.64, .48], [.1, .61], [.78, .43], [.95, -.06], [.66, -.57], [.12, -.76]].map(function (v) { return [v[0] * m, v[1]]; }))], .5);
  if (!q) return ring;
  S = Math.min(1.12, q[2]); q = [q[3] ? q[3] + (2.2 * S + .09) * em : q[0], q[1], S];
  m = [
    curve([[-1.86, 1.36], [-1.92, .92], [-2.1, .5], [-2.06, .1], [-2.2, -.6], [-2.3, -1.08], [-2.12, -1.26], [-1.92, -1.08], [-1.66, -.2], [-1.58, -.12], [-1.5, -.24], [-1.3, -1.1], [-1.1, -1.3], [-.92, -1.12], [-1.0, -.6], [-1.12, .0]]),       // two fingers up
    curve([[-1.5, .02], [-1.3, -.12], [-1.1, .0], [-1.08, .34]]), curve([[-1.1, .06], [-.88, -.02], [-.74, .16], [-.78, .56], [-.98, .94], [-1.02, 1.38]]),   // two folded
    curve([[-2.04, .3], [-1.7, .16], [-1.22, .3], [-1.12, .46], [-1.26, .6], [-1.66, .54]]),   // the thumb over them
    curve([[1.84, -1.08], [1.14, -1.2], [.46, -.98], [-.02, -.4], [-.07, .32], [.35, .92], [1.05, 1.14], [1.75, .87], [2.13, .24], [2.06, -.44], [1.66, -.84], [1.12, -.98]]),                                              // the face, round and a little further
    curve([[.64, -.45], [.65, -.09]]), curve([[1.33, -.37], [1.39, -.14]]),
    curve([[.4, .75], [.6, .46], [.94, .31], [1.3, .36], [1.57, .56]])];
  return ring.concat(onto(q, m, .53));
}
function line(k) {                                    // the one that was always there: somebody has marked the walking, the writing and the flowers. a phone has only a narrow margin, and that belongs to the flower
  if (root.clientWidth < 1000) return [];
  var w = words[k], H = 1.2, i;                         // as high as the lines that his words are on, and no higher
  for (i = k; words[i] && words[i].of === w.of; i++) H = 1.2 + (words[i].y - w.y) / em;
  return onto([left - 1.32 * em, w.y - .9 * em, 1], [curve([[.02, 0], [.05, H * .35], [.02, H * .7], [-.03, H]])], .68);
}
function bunch(k) {                                   // they grow from below while you scroll. on a phone, and in a narrow window, there is room for one
  var w = words[k], q = spot(k, 5.1, 4.6, 2, 1), me = main.querySelector('.me');
  if (q && me && (me = me.getBoundingClientRect()).left + window.pageXOffset < right && me.right + window.pageXOffset > q[3]) q = null;
  if (!q) return onto([left / 2 + .04 * em, w.y - .1 * em, 1], [curve([[.12, 2.1], [.0, 1.2], [.1, .3], [-.02, -.75]]), curve([[.02, 1.05], [.42, .7], [.5, .32], [.14, .72], [.04, 1.0]]), petals(-.04, -1.3, .66, .6), eye(-.04, -1.3, .13)], .5);
  q[1] += 1.5 * em; q[2] = Math.min(1.1, q[2]); q[0] = q[3] + (2.92 * q[2] + .09) * em;
  margin.forEach(function (s) { if (s.make === fan) (s.parts || fan(s.k)).slice(1).forEach(function (p) { p.forEach(function (v) { q[1] = Math.max(q[1], v[1] + (3.2 * q[2] + .4) * em); }); }); });   // never into the sad fan above them
  return onto(q, [                                    // in a jar, badly: one stands, one leans, one has given up
    curve([[-.92, .98], [-.86, 1.28], [-1.06, 1.6], [-1.06, 2.72], [-.86, 3.0], [.86, 3.02], [1.08, 2.72], [1.06, 1.6], [.86, 1.28], [.94, .96]]),
    curve([[-.96, 1.0], [0, 1.1], [.98, .94]]),
    curve([[.42, 2.62], [.12, 1.7], [-.06, .6], [.0, -.5], [.04, -1.3]]), curve([[-.45, 2.6], [.1, 1.6], [.62, .6], [1.2, -.32]]),
    curve([[-.02, 2.66], [-.42, 1.5], [-.82, .52], [-1.36, .0], [-1.86, .3], [-2.02, .86]]),
    petals(.05, -2.1, .98, .5), eye(.05, -2.1, .19), petals(-2.08, 1.62, .84, 1.75), eye(-2.08, 1.62, .15),
    curve([[1.24, -.34], [.86, -.72], [.98, -1.5], [1.24, -1.08], [1.56, -1.54], [1.68, -1.0], [2.04, -1.24], [1.88, -.62], [1.28, -.32]])], .54);
}
function far(s) {                                     // 0..1: how far the reading has come. (the hills stand above the words they belong to, so they wait until his lake is in the middle of the screen, or until somebody has had the time to read as far as that. and what stands near the end of the page is there a little before the end)
  var H = window.innerHeight, y = window.pageYOffset, most = root.scrollHeight - H, up = s.make === lake, from = !up ? .72 : performance.now() - since > 200 * s.k ? .95 : .52, long = up ? .2 : .3;
  if (most - y < 4 || rested && s.at || s.now || quiet()) return 1;
  return Math.max(0, Math.min(1, (y + H * from - Math.min(beside(s), most + H * (from - long) - 2.5 * em)) / (H * long)));
}
function beside(s) {                                  // how far down the page the words are that a drawing belongs to
  var q = s.make === lake && kept('.lake i', 8.4, 0);
  return q ? q[1] + 3.8 * em : (words[s.k] || lines[0]).y;
}
function follow() {
  if (going || !started || !margin.length || calm) return;
  going = true; settle(); tools(); lead.sharpen();
  requestAnimationFrame(function step() {
    var s = null, to;
    function next(seen) {                              // there is only one pencil: one drawing after the other, and first what somebody can see
      return margin.some(function (q) {
        if (!q.parts) shape(q);
        var y = beside(q) - window.pageYOffset, n = Math.round(far(q) * q.all);
        if ((y > 0 && y < window.innerHeight) !== seen || !n || q.at >= q.all) return false;
        if (n > q.at) { s = q; to = n; }
        return true;                                  // (one that waits for the reading to go on keeps the pencil)
      });
    }
    if (!next(true)) next(false);
    if (!s) { going = false; return; }
    upto(s, quiet() ? to : Math.min(to, s.at + Math.max(1, Math.min(s.now ? 6 : 11, Math.ceil((to - s.at) * .2)))));    // never faster than a hand
    show(); requestAnimationFrame(step);
  });
}
function rest() { rested = true; follow(); }

function drop() {                                     // as if it had never been
  var drawn = live && live.hand; live = null;
  root.classList.remove('drawing');
  if (drawn) { again(); if (!busy && stet()) wait(); }
}
addEventListener('pointerdown', begin);
addEventListener('pointermove', move);
addEventListener('pointerup', end);
addEventListener('pointercancel', end);
addEventListener('contextmenu', function () { if (live && !live.hand) live = null; });
addEventListener('scroll', function (e) { scrolled = e.timeStamp; }, {passive: true});
addEventListener('mousedown', function (e) {
  if (e.detail > 1) clearTimeout(rubbing);
  if (!live || !live.free) return;
  if (live.text && e.detail > 1) { live = null; return; }                                    // twice on a word still takes the word, and dragging on from there more of them
  e.preventDefault(); getSelection().removeAllRanges();
});
addEventListener('click', function (e) {              // shift and a click takes everything from the last click to here, as on any page
  var s = getSelection(), c = caret(e.pageX, e.pageY);
  clearTimeout(missed);
  if (e.detail && (halted || pressed !== null && Math.abs(e.clientX - pressed) > .6 * em)) e.preventDefault();       // (that was no click: somebody has marked his address)
  if (!e.shiftKey) clicked = c;
  else if (c && clicked && s.isCollapsed && !e.target.closest('a')) s.setBaseAndExtent(clicked[0], clicked[1], c[0], c[1]);
});
if (apple) addEventListener('touchmove', function (e) { if (live && live.hand && e.cancelable) e.preventDefault(); }, {passive: false});
if (window.visualViewport) visualViewport.addEventListener('resize', function () { root.classList.toggle('close', visualViewport.scale > 1.05); if (visualViewport.scale <= 1.05) resized(); });

function open() {
  mend();
  if (!root.classList.contains('proof')) bind();
  lay();
  var mail = main.querySelector('.write:not([href])'), to = mail && mail.textContent.replace(/^[\s[]*(placeholder:)?\s*|[\s\]]*$/g, '');       // an address without a link is one all the same, and the brackets go if he has left them there
  if (/^\S+@\S+$/.test(to)) { mail.textContent = to; mail.href = 'mailto:' + to; }
  addEventListener('resize', resized);
  if (doc.fonts && doc.fonts.ready) doc.fonts.ready.then(settle);
  if (doc.fonts && doc.fonts.addEventListener) doc.fonts.addEventListener('loadingdone', settle);
  tools(); later(idle);                               // have the pencil sharp before it is needed
  since = performance.now();
  first();
  sketches();
  settle();
  if (still && still.matches) { started = true; tools(); lead.sharpen(); margin.forEach(function (s) { shape(s); upto(s, s.all); s.part = 1; }); show(); addEventListener('scroll', follow, {passive: true}); }
  else {
    addEventListener('scroll', function () {
      started = started || window.pageYOffset > 3; rested = false; follow();
      clearTimeout(resting); resting = setTimeout(rest, 700);
    }, {passive: true});
    setTimeout(function () { started = true; rest(); }, 3800);
  }
}
(doc.fonts && doc.fonts.load ? doc.fonts.load('1em Besley', 'hi').then(open, open) : open());
})();
