(function () {
  var D = {"big":168,"still":136,"centre":[498.8,494.2],"bounds":{"top":[314,58,685,307],"right":[693,315,943,673],"bottom":[308,681,688,940],"left":[56,315,307,673]},"armFill":{"top":"#f7641c","right":"#f7641c","bottom":"#26ae9b","left":"#26ae9b"},"orange":"#f7641c","teal":"#26ae9b"};
  var root = document.getElementById("boot");
  if (!root) return;
  var doc = document;
  var nodes = {};
  Array.prototype.forEach.call(root.querySelectorAll("[data-b]"), function (n) { nodes[n.getAttribute("data-b")] = n; });
  var reduce = !!(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches);
  var canAnimate = typeof root.animate === "function";
  var LIVE_AT_MS = 1200, SAFETY_MS = 10000, STILL_MS = 350, FPS = 60;
  var BIG = D.big, STILL = D.still;
  var BUILD = 1.55, ALIVE = 2.4, T_GROW = 0.45, T_HOME = 0.24;
  var HAND = { cards: 0.8, mark: 0.55, general: 0.55 };
  var LANDS = { cards: 0.78, mark: 0.72, general: 0 };
  var FAST_TOTAL = 0.3, GROUND_FADE = 0.12, LAST_FADE = 0.18, REDUCED_FADE = 0.15;
  var ACTS = ["pointerdown", "keydown", "wheel"];
  var ARM_AXIS = { top: [0, -1], right: [1, 0], bottom: [0, 1], left: [-1, 0] };
  var ARM_KEYS = ["top", "right", "bottom", "left"];
  var CARD_DEPTH = ["left", "bottom", "top", "right"];
  var ARM_FAMILY = { top: "warm", right: "warm", bottom: "teal", left: "teal" };

  var clamp = function (v, a, b) { a = a === undefined ? 0 : a; b = b === undefined ? 1 : b; return Math.min(b, Math.max(a, v)); };
  var lerp = function (a, b, k) { return a + (b - a) * k; };
  var bez = function (x1, y1, x2, y2) {
    return function (t) {
      if (t <= 0) return 0; if (t >= 1) return 1;
      var lo = 0, hi = 1, u = t;
      for (var i = 0; i < 24; i++) {
        var v = 1 - u, off = 3 * v * v * u * x1 + 3 * v * u * u * x2 + u * u * u - t;
        if (off < 1e-7 && off > -1e-7) break;
        if (off < 0) lo = u; else hi = u;
        u -= off / (3 * v * v * x1 + 6 * v * u * (x2 - x1) + 3 * u * u * (1 - x2));
        if (!(u > lo && u < hi)) u = (lo + hi) / 2;
      }
      return 3 * (1 - u) * (1 - u) * u * y1 + 3 * (1 - u) * u * u * y2 + u * u * u;
    };
  };
  var DECEL = bez(0.05, 0.7, 0.1, 1), ACCEL = bez(0.3, 0, 0.8, 0.15), STD = bez(0.2, 0, 0, 1), INOUT = bez(0.4, 0, 0.2, 1);
  var spring = function (t, dur, zeta) {
    if (zeta === undefined) zeta = 0.72;
    if (t <= 0) return 0;
    var w = 9.5 / dur, wd = w * Math.sqrt(1 - zeta * zeta);
    return 1 - Math.exp(-zeta * w * t) * (Math.cos(wd * t) + (zeta * w / wd) * Math.sin(wd * t));
  };
  var seg = function (t, s, d, e) { return (e || STD)(clamp((t - s) / d)); };
  var beat = function (p, start, up, hold, amp, zeta) { if (zeta === undefined) zeta = 0.62; return amp * (spring(p - start, up, zeta) - spring(p - start - up - hold, up * 1.15, zeta)); };

  function rest() {
    return { size: BIG, x: 0, y: 0, o: 1, sqx: 1, sqy: 1, armsOn: 1, sq: 0,
      arms: { top: 0, right: 0, bottom: 0, left: 0 }, reveal: { dog: 1, cat: 1, bird: 1 },
      a: { dogHead: 0, dogEar: 0, catHead: 0, catSquash: 1, birdWing: 0, birdBody: 0 } };
  }
  function build(t, st) {
    var out = 92 * seg(t, 0.26, 0.32, INOUT), inward = -10 * Math.sin(Math.PI * clamp((t - 0.08) / 0.18));
    var home = 92 * spring(t - 0.58, 0.34, 0.8);
    var d = t < 0.26 ? (t < 0.08 ? 0 : inward) : t < 0.58 ? out : Math.max(-3, 92 - home);
    ARM_KEYS.forEach(function (k) { st.arms[k] = d; });
    var lock = clamp((t - 0.8) / 0.22), sq = Math.sin(Math.PI * lock) * (1 - lock * 0.4);
    st.sqx = 1 + 0.035 * sq; st.sqy = 1 - 0.035 * sq;
    var hide = function (at) { return 1 - seg(t, at, 0.16, INOUT); };
    st.reveal.bird = hide(0.0); st.reveal.cat = hide(0.03); st.reveal.dog = hide(0.06);
    [["dog", 0.92], ["cat", 1.06], ["bird", 1.2]].forEach(function (e) { if (t >= e[1]) st.reveal[e[0]] = seg(t, e[1], 0.36, INOUT); });
    st.a.dogEar = beat(t, 1.22, 0.16, 0.05, 14, 0.45);
    st.a.catHead = beat(t, 1.36, 0.2, 0.08, 6, 0.5);
    st.a.birdWing = beat(t, 1.5, 0.16, 0.06, 22, 0.5);
    return st;
  }
  function alive(p, st) {
    var q = 0.62, Dd = 0.05, Cc = 0.75 * q, Bd = 1.45 * q;
    st.a.dogHead = beat(p, Dd, 0.4, 0.5, -7);
    st.a.dogEar = beat(p, Dd + 0.12, 0.3, 0.5, 14, 0.42);
    st.a.catHead = beat(p, Cc, 0.42, 0.55, 5);
    st.a.catSquash = 1 - 0.07 * (spring(p - Cc, 0.42) - spring(p - Cc - 0.97, 0.48));
    st.a.birdWing = beat(p, Bd, 0.24, 0.3, 6, 0.5) + beat(p, Bd + 0.62, 0.18, 0.04, 3, 0.5);
    st.a.birdBody = beat(p, Bd - 0.06, 0.3, 0.34, -5);
    return st;
  }
  function stillState() { var st = rest(); st.size = STILL; return st; }
  function waitState(t) {
    if (t < 0) return stillState();
    var st = rest();
    st.size = lerp(STILL, BIG, seg(t, 0, T_GROW, STD));
    return t < BUILD ? build(t, st) : alive((t - BUILD) % ALIVE, st);
  }
  function blend(a, b, k) {
    var o = rest();
    ["size", "x", "y", "o", "sqx", "sqy", "armsOn", "sq"].forEach(function (f) { o[f] = lerp(a[f], b[f], k); });
    ["arms", "reveal", "a"].forEach(function (g) { Object.keys(o[g]).forEach(function (f) { o[g][f] = lerp(a[g][f], b[g][f], k); }); });
    return o;
  }

  function look(st) {
    var k = st.size / BIG, out = {};
    out.mark = { transform: "translate(" + st.x.toFixed(2) + "px," + st.y.toFixed(2) + "px) scale(" + (k * st.sqx).toFixed(5) + "," + (k * st.sqy).toFixed(5) + ")", opacity: st.o };
    var closing = Math.max(st.arms.top, st.arms.right, st.arms.bottom, st.arms.left);
    out.under = { opacity: (1 - clamp((closing - 2) / 22)) * st.armsOn };
    ARM_KEYS.forEach(function (key) { var ax = ARM_AXIS[key], d = st.arms[key]; out["arm-" + key] = { transform: "translate(" + (ax[0] * d / 10).toFixed(3) + "%," + (ax[1] * d / 10).toFixed(3) + "%)", opacity: st.armsOn }; });
    out.sq = { opacity: st.sq };
    ["dog", "cat", "bird"].forEach(function (key) { var rv = st.reveal[key]; out["a-" + key] = { transform: "scale(" + (0.62 + 0.38 * DECEL(rv)).toFixed(5) + ")", opacity: rv <= 0.001 ? 0 : clamp(rv / 0.35) }; });
    out["dog-head"] = { transform: "rotate(" + st.a.dogHead.toFixed(3) + "deg)" };
    out["dog-ear"] = { transform: "rotate(" + st.a.dogEar.toFixed(3) + "deg)" };
    out["cat-head"] = { transform: "rotate(" + st.a.catHead.toFixed(3) + "deg) scale(" + st.a.catSquash.toFixed(5) + ",1)" };
    out["bird-body"] = { transform: "rotate(" + st.a.birdBody.toFixed(3) + "deg)" };
    out["bird-wing"] = { transform: "rotate(" + st.a.birdWing.toFixed(3) + "deg)" };
    return out;
  }

  var running = [];
  function sample(fn, from, dur) {
    var n = Math.max(2, Math.round(dur * FPS)), tracks = {};
    for (var i = 0; i <= n; i++) {
      var frame = fn(from + (dur * i) / n);
      Object.keys(frame).forEach(function (key) { var f = frame[key]; f.offset = i / n; (tracks[key] = tracks[key] || []).push(f); });
    }
    Object.keys(tracks).forEach(function (key) {
      var list = tracks[key], same = function (a, b) { return a.transform === b.transform && a.opacity === b.opacity && a.width === b.width && a.borderRadius === b.borderRadius; };
      tracks[key] = list.filter(function (f, i) { return i === 0 || i === list.length - 1 || !(same(f, list[i - 1]) && same(f, list[i + 1])); });
    });
    return tracks;
  }
  function play(tracks, dur, options) {
    Object.keys(tracks).forEach(function (key) {
      var node = nodes[key] || options.extra && options.extra[key];
      if (!node) return;
      running.push(node.animate(tracks[key], { duration: dur * 1000, delay: options.delay || 0, iterations: options.iterations || 1, fill: options.fill || "both", easing: "linear" }));
    });
  }
  function freeze() { running.forEach(function (a) { a.pause(); }); }
  function stopAll() { running.forEach(function (a) { a.cancel(); }); running = []; }

  var tick = doc.createElement("i");
  tick.style.cssText = "position:absolute;width:0;height:0;opacity:0";
  root.appendChild(tick);
  var clock = null;
  if (!reduce && canAnimate) {
    clock = tick.animate([{ opacity: 0 }, { opacity: 0 }], { duration: 1e9 });
    play(sample(function (t) { return look(waitState(t)); }, 0, BUILD), BUILD, { delay: STILL_MS });
  }
  function live() {
    if (api.state !== "playing") return;
    play(sample(function (p) { return look(alive(p, rest())); }, 0, ALIVE), ALIVE, { delay: STILL_MS + BUILD * 1000 - Number(clock.currentTime), iterations: Infinity, fill: "none" });
  }

  function hideNative() {
    var cap = window.Capacitor;
    if (!cap || typeof cap.isNativePlatform !== "function" || !cap.isNativePlatform()) return;
    var plugin = cap.Plugins && cap.Plugins.SplashScreen;
    var call = plugin && typeof plugin.hide === "function" ? plugin.hide({ fadeOutDuration: 0 }) : typeof cap.nativePromise === "function" ? cap.nativePromise("SplashScreen", "hide", { fadeOutDuration: 0 }) : null;
    if (call && typeof call.then === "function") call.then(null, function () {});
  }
  requestAnimationFrame(function () { requestAnimationFrame(hideNative); });

  var rgbOf = function (text) {
    var m = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/.exec(text || "");
    if (m) return [+m[1], +m[2], +m[3]];
    var h = /#([0-9a-f]{6})/i.exec(text || "");
    return h ? [parseInt(h[1].slice(0, 2), 16), parseInt(h[1].slice(2, 4), 16), parseInt(h[1].slice(4, 6), 16)] : null;
  };
  var familyOf = function (text) { var c = rgbOf(text); return c ? (c[1] > c[0] ? "teal" : "warm") : null; };
  var centreOf = function (r) { return [(r[0] + r[2]) / 2, (r[1] + r[3]) / 2]; };
  var crosses = function (a, b, c, d) {
    var o = function (p, q, r) { return Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])); };
    return o(a, b, c) !== o(a, b, d) && o(c, d, a) !== o(c, d, b);
  };
  function assign(starts, targets) {
    var slots = targets.map(function (_, i) { return i; });
    while (slots.length < ARM_KEYS.length) slots.push(-1);
    var best = null, bestCost = Infinity;
    var walk = function (left, picked) {
      if (!left.length) {
        var cost = 0, segs = [];
        picked.forEach(function (ti, ai) {
          if (ti < 0) return;
          var a = centreOf(starts[ai]), b = centreOf(targets[ti].rect);
          cost += Math.hypot(a[0] - b[0], a[1] - b[1]);
          var fam = familyOf(targets[ti].colour);
          if (fam && fam !== ARM_FAMILY[ARM_KEYS[ai]]) cost += 2000;
          segs.push([a, b]);
        });
        for (var i = 0; i < segs.length; i++) for (var j = i + 1; j < segs.length; j++) if (crosses(segs[i][0], segs[i][1], segs[j][0], segs[j][1])) cost += 900;
        if (cost < bestCost) { bestCost = cost; best = picked.slice(); }
        return;
      }
      var seen = {};
      left.forEach(function (v, i) { if (seen[v]) return; seen[v] = true; walk(left.slice(0, i).concat(left.slice(i + 1)), picked.concat([v])); });
    };
    walk(slots, []);
    return best;
  }

  var api = { state: "playing", end: end };
  var finish = null, ending = null;
  var after = function (ms, fn) {
    if (!canAnimate) { var id = setTimeout(fn, ms); return { cancel: function () { clearTimeout(id); }, onfinish: fn }; }
    var clock = tick.animate([{ opacity: 0 }, { opacity: 0 }], { duration: Math.max(1, ms) }); clock.onfinish = fn; return clock;
  };
  if (clock) after(LIVE_AT_MS, live);
  var safety = after(SAFETY_MS, function () { end({ kind: "general" }); });
  var emit = function (name) { try { doc.dispatchEvent(new Event(name)); } catch (error) { var e = doc.createEvent("Event"); e.initEvent(name, false, false); doc.dispatchEvent(e); } };
  var released = false, landed = false, reveal = null;
  var release = function () {
    if (released) return;
    released = true;
    root.style.pointerEvents = "none";
    doc.documentElement.classList.remove("boot-on");
    ACTS.forEach(function (name) { window.addEventListener(name, done, { capture: true, passive: true }); });
    if (canAnimate) nodes.ground.animate([{ opacity: 1 }, { opacity: 0 }], { duration: GROUND_FADE * 1000, fill: "both", easing: "linear" });
    emit("aleef:boot-release");
  };
  var land = function () { if (landed) return; landed = true; emit("aleef:boot-landing"); if (reveal) reveal(); };
  function done() {
    if (api.state === "done") return;
    api.state = "done";
    stopAll();
    reveal = null;
    ACTS.forEach(function (name) { window.removeEventListener(name, done, { capture: true }); });
    if (root.parentNode) root.parentNode.removeChild(root);
    land();
    emit("aleef:boot-done");
    if (finish) finish();
  }
  function fade(target, at, dur) {
    running.push(target.animate([{ opacity: 1 }, { opacity: 0 }], { duration: dur * 1000, delay: at * 1000, fill: "both", easing: "linear" }));
  }
  function end(plan) {
    if (ending) return ending;
    ending = new Promise(function (resolve) { finish = resolve; });
    api.state = "ending";
    safety.onfinish = null; safety.cancel();
    var tau = clock && clock.currentTime !== null ? (Number(clock.currentTime) - STILL_MS) / 1000 : -1;
    var vw = window.innerWidth, vh = window.innerHeight;
    var cards = plan && plan.kind === "cards" ? (plan.cards || []).filter(function (c) { return c && c.rect && c.rect[2] > c.rect[0] && c.rect[3] > c.rect[1] && c.rect[3] > 0 && c.rect[1] < vh; }).slice(0, ARM_KEYS.length) : [];
    var kind = plan && plan.kind === "cards" ? (cards.length ? "cards" : "general") : plan && plan.kind === "mark" && plan.rect ? "mark" : "general";
    if (reduce || !canAnimate) {
      stopAll();
      release();
      land();
      if (!canAnimate) { done(); return ending; }
      fade(root, 0, REDUCED_FADE);
      after(REDUCED_FADE * 1000 + 30, done);
      return ending;
    }
    freeze();
    release();
    var fly = function () {
      if (api.state !== "ending") return;
      stopAll();
      var fast = tau < 0;
      var from = waitState(tau);
      var tHome = fast ? 0 : T_HOME;
      var tHand = fast ? Math.min(FAST_TOTAL, HAND[kind]) : HAND[kind];
      var base = fast ? from : rest();
      var at = function (t) { return t < tHome ? blend(from, rest(), DECEL(t / tHome)) : blend(base, base, 0); };
      var hOf = function (t) { return clamp((t - tHome) / tHand); };
      var landAt = tHome + LANDS[kind] * tHand;
      var fn, extra = {};
      if (kind === "general") {
        fn = function (t) {
          var st = at(t), h = hOf(t);
          if (t >= tHome) {
            var tuck = function (s) { return 1 - seg(h, s, 0.4, ACCEL); };
            st.reveal.bird = tuck(0); st.reveal.cat = tuck(0.08); st.reveal.dog = tuck(0.16);
            var g = seg(h, 0.25, 0.5, ACCEL);
            st.size = st.size * (1 - 0.4 * g); st.o = 1 - g;
          }
          return look(st);
        };
        reveal = function () { after((tHome + tHand) * 1000 + 30, done); };
      } else if (kind === "mark") {
        var r = plan.rect, tx = (r[0] + r[2]) / 2 - vw / 2, ty = (r[1] + r[3]) / 2 - vh / 2, size = r[2] - r[0];
        fn = function (t) {
          var st = at(t), e = STD(clamp(hOf(t) / 0.7));
          if (t >= tHome) { st.x = lerp(base.x, tx, e); st.y = lerp(base.y, ty, e); st.size = lerp(base.size, size, e); }
          return look(st);
        };
        reveal = function () { fade(nodes.mark, 0, LAST_FADE); after(LAST_FADE * 1000 + 30, done); };
      } else {
        var s = base.size / 1000, ox = vw / 2 + base.x - base.size / 2, oy = vh / 2 + base.y - base.size / 2;
        var starts = ARM_KEYS.map(function (k) { var b = D.bounds[k]; return [ox + b[0] * s, oy + b[1] * s, ox + b[2] * s, oy + b[3] * s]; });
        var pick = assign(starts, cards);
        var mid = [vw / 2 + base.x, vh / 2 + base.y];
        var cardNodes = {};
        ARM_KEYS.forEach(function (k, i) {
          var node = doc.createElement("div");
          node.className = "cd";
          var size = pick[i] >= 0 ? cards[pick[i]].rect : starts[i];
          node.style.width = Math.max(1, size[2] - size[0]) + "px";
          node.style.height = Math.max(1, size[3] - size[1]) + "px";
          node.style.transformOrigin = "0 0";
          node.style.background = D.armFill[k];
          node.style.opacity = "0";
          var target = pick[i] >= 0 ? cards[pick[i]] : null;
          if (target && target.colour) {
            var tint = doc.createElement("i");
            tint.style.cssText = "position:absolute;inset:0;border-radius:inherit;opacity:0";
            tint.style.background = target.colour;
            node.appendChild(tint);
            extra["tint-" + k] = tint;
          }
          cardNodes["card-" + k] = node;
          extra["card-" + k] = node;
        });
        CARD_DEPTH.forEach(function (k) { root.appendChild(cardNodes["card-" + k]); });
        fn = function (t) {
          var st = at(t), h = hOf(t), handOn = t >= tHome;
          if (handOn) {
            var pinch = ACCEL(clamp(h / 0.34));
            st.armsOn = 0; st.sq = pinch < 0.999 ? 1 : 0;
            st.size = base.size * (1 - 0.85 * pinch);
            st.reveal.bird = 1 - seg(h, 0, 0.2, ACCEL); st.reveal.cat = 1 - seg(h, 0.05, 0.2, ACCEL); st.reveal.dog = 1 - seg(h, 0.1, 0.2, ACCEL);
            st.arms = { top: 0, right: 0, bottom: 0, left: 0 };
          }
          var out = look(st);
          ARM_KEYS.forEach(function (k, i) {
            var sr = starts[i], ti = pick[i], target = ti >= 0 ? cards[ti] : null;
            var tr = target ? target.rect : [mid[0], mid[1], mid[0], mid[1]];
            var e = STD(clamp((h - 0.14 - i * 0.035) / 0.5)), ax = ARM_AXIS[k];
            var c0 = centreOf(sr), c2 = centreOf(tr), c1 = [c0[0] + ax[0] * 75, c0[1] + ax[1] * 75], u = 1 - e;
            var cx = u * u * c0[0] + 2 * u * e * c1[0] + e * e * c2[0], cy = u * u * c0[1] + 2 * u * e * c1[1] + e * e * c2[1];
            var w = lerp(sr[2] - sr[0], tr[2] - tr[0], e), hh = lerp(sr[3] - sr[1], tr[3] - tr[1], e);
            var radius = Math.max(0, Math.min(lerp(97.5 * s, target ? target.radius : 0, e), w / 2, hh / 2));
            var box = target ? target.rect : sr, bw = Math.max(1, box[2] - box[0]), bh = Math.max(1, box[3] - box[1]);
            var sx = Math.max(0.0001, w / bw), sy = Math.max(0.0001, hh / bh);
            out["card-" + k] = {
              transform: "translate(" + (cx - w / 2).toFixed(2) + "px," + (cy - hh / 2).toFixed(2) + "px) scale(" + sx.toFixed(5) + "," + sy.toFixed(5) + ")",
              borderRadius: (radius / sx).toFixed(2) + "px / " + (radius / sy).toFixed(2) + "px",
              opacity: handOn ? (target ? 1 : 1 - e) : 0,
            };
            if (extra["tint-" + k]) out["tint-" + k] = { opacity: STD(e) };
          });
          return out;
        };
        reveal = function () {
          Object.keys(cardNodes).forEach(function (key) { fade(cardNodes[key], 0, LAST_FADE); });
          after(LAST_FADE * 1000 + 30, done);
        };
      }
      play(sample(fn, 0, Math.max(tHome + tHand, 0.05)), Math.max(tHome + tHand, 0.05), { extra: extra });
      if (kind === "general") land(); else after(landAt * 1000, land);
    };
    requestAnimationFrame(fly);
    return ending;
  }

  window.aleefBoot = api;
})();
