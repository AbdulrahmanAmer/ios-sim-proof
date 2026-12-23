(function () {
  var D = {"big":168,"still":136,"centre":[498.8,494.2],"bounds":{"top":[314,58,685,307],"right":[693,315,943,673],"bottom":[308,681,688,940],"left":[56,315,307,673]},"armFill":{"top":"#f7641c","right":"#f7641c","bottom":"#26ae9b","left":"#26ae9b"},"orange":"#f7641c","teal":"#26ae9b"};
  var root = document.getElementById("boot");
  if (!root) return;
  var doc = document;
  var nodes = {};
  Array.prototype.forEach.call(root.querySelectorAll("[data-b]"), function (n) { nodes[n.getAttribute("data-b")] = n; });
  var reduce = !!(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches);
  var canAnimate = typeof root.animate === "function";
  var STARTED_KEY = "aleef_start_film";
  var isStill = reduce || !canAnimate || hasStarted(), openedUnseen = !!doc.hidden;
  var FPS = 60, BIG = D.big, STILL = D.still, APART = 92;
  var CROSS = 0.07, PIECE_STEP = 0.012, REDUCED_FADE = 0.15, GIVE_UP_AFTER = 10, SPLASH_FRAMES = 12, STILL_BETWEEN = 0.05, ANIMALS_ARE_IN = 1.13, ARMS_HAVE_MET = 0.73;
  var ACTS = ["pointerdown", "keydown", "wheel"], LIFTS = ["pointerup", "pointercancel"];
  var ARM_AXIS = { top: [0, -1], right: [1, 0], bottom: [0, 1], left: [-1, 0] };
  var ARM_KEYS = ["top", "right", "bottom", "left"];
  var CARD_DEPTH = ["left", "bottom", "top", "right"];
  var ARM_FAMILY = { top: "warm", right: "warm", bottom: "teal", left: "teal" };

  function hasStarted() { try { return window.sessionStorage.getItem(STARTED_KEY) !== null; } catch (error) { return false; } }
  function keepStarted() { try { window.sessionStorage.setItem(STARTED_KEY, "1"); } catch (error) { return; } }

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
  var DECEL = bez(0.05, 0.7, 0.1, 1), ACCEL = bez(0.3, 0, 0.8, 0.15), STD = bez(0.2, 0, 0, 1), INOUT = bez(0.4, 0, 0.2, 1), FLY = bez(0.4, 0, 0.4, 1);
  var spring = function (t, dur, zeta) {
    if (zeta === undefined) zeta = 0.72;
    if (t <= 0) return 0;
    var w = 9.5 / dur, wd = w * Math.sqrt(1 - zeta * zeta);
    return 1 - Math.exp(-zeta * w * t) * (Math.cos(wd * t) + (zeta * w / wd) * Math.sin(wd * t));
  };
  var seg = function (t, s, d, e) { return (e || STD)(clamp((t - s) / d)); };
  var beat = function (p, start, up, hold, amp, zeta) { if (zeta === undefined) zeta = 0.62; return amp * (spring(p - start, up, zeta) - spring(p - start - up - hold, up * 1.15, zeta)); };

  function pose() {
    return { size: BIG, x: 0, y: 0, o: 1, sqx: 1, sqy: 1, armsOn: 1,
      arms: { top: 0, right: 0, bottom: 0, left: 0 }, reveal: { dog: 1, cat: 1, bird: 1 },
      a: { dogHead: 0, dogEar: 0, catHead: 0, catSquash: 1, birdWing: 0, birdBody: 0 } };
  }
  function parted(st, by) {
    ARM_KEYS.forEach(function (k) { st.arms[k] = by; });
    return st;
  }
  function hidden(st, by) {
    ["dog", "cat", "bird"].forEach(function (k) { st.reveal[k] = 1 - by; });
    return st;
  }
  var REST = function () { return pose(); };
  var APART_POSE = function () { return hidden(parted(pose(), APART), 1); };

  var OPEN = { name: "open", length: 0.46, ends: APART_POSE, at: function (t) {
    var st = pose();
    st.size = lerp(STILL, BIG, seg(t, 0, 0.4));
    ["bird", "cat", "dog"].forEach(function (k, i) { st.reveal[k] = 1 - seg(t, i * 0.025, 0.14, INOUT); });
    return parted(st, t < 0.18 ? -10 * Math.sin(Math.PI * clamp((t - 0.05) / 0.13)) : APART * seg(t, 0.18, 0.28, INOUT));
  } };
  var GATHER = { name: "gather", length: 0.72, ends: REST, at: function (t) {
    var lock = clamp((t - 0.22) / 0.22), sq = Math.sin(Math.PI * lock) * (1 - lock * 0.4);
    var st = parted(pose(), Math.max(-3, APART * (1 - spring(t, 0.34, 0.8))));
    st.sqx = 1 + 0.035 * sq; st.sqy = 1 - 0.035 * sq;
    ["dog", "cat", "bird"].forEach(function (k, i) { st.reveal[k] = seg(t, 0.26 + i * 0.07, 0.3, INOUT); });
    return st;
  } };
  var ACT = 0.72;
  var LIFE = [
    { name: "dog", length: ACT, ends: REST, at: function (t) { var st = pose(); st.a.dogHead = beat(t, 0, 0.24, 0.16, -7); st.a.dogEar = beat(t, 0.06, 0.2, 0.18, 14, 0.5); return st; } },
    { name: "cat", length: ACT, ends: REST, at: function (t) { var st = pose(); st.a.catHead = beat(t, 0, 0.24, 0.16, 5); st.a.catSquash = 1 - 0.01 * beat(t, 0.02, 0.24, 0.16, 7); return st; } },
    { name: "bird", length: ACT, ends: REST, at: function (t) { var st = pose(); st.a.birdWing = beat(t, 0, 0.16, 0.06, 20, 0.5) + beat(t, 0.24, 0.14, 0.04, 9, 0.5); st.a.birdBody = beat(t, 0, 0.24, 0.16, -5); return st; } },
  ];

  function look(st) {
    var k = st.size / BIG, out = {};
    out.mark = { transform: "translate(" + st.x.toFixed(2) + "px," + st.y.toFixed(2) + "px) scale(" + (k * st.sqx).toFixed(5) + "," + (k * st.sqy).toFixed(5) + ")", opacity: st.o };
    var closing = Math.max(st.arms.top, st.arms.right, st.arms.bottom, st.arms.left);
    out.under = { opacity: (1 - clamp((closing - 2) / 22)) * st.armsOn };
    ARM_KEYS.forEach(function (key) { var ax = ARM_AXIS[key], d = st.arms[key]; out["arm-" + key] = { transform: "translate(" + (ax[0] * d / 10).toFixed(3) + "%," + (ax[1] * d / 10).toFixed(3) + "%)", opacity: st.armsOn }; });
    ["dog", "cat", "bird"].forEach(function (key) { var rv = st.reveal[key]; out["a-" + key] = { transform: "scale(" + (0.62 + 0.38 * DECEL(rv)).toFixed(5) + ")", opacity: rv <= 0.001 ? 0 : clamp(rv / 0.35) }; });
    out["dog-head"] = { transform: "rotate(" + st.a.dogHead.toFixed(3) + "deg)" };
    out["dog-ear"] = { transform: "rotate(" + st.a.dogEar.toFixed(3) + "deg)" };
    out["cat-head"] = { transform: "rotate(" + st.a.catHead.toFixed(3) + "deg) scale(" + st.a.catSquash.toFixed(5) + ",1)" };
    out["bird-body"] = { transform: "rotate(" + st.a.birdBody.toFixed(3) + "deg)" };
    out["bird-wing"] = { transform: "rotate(" + st.a.birdWing.toFixed(3) + "deg)" };
    return out;
  }
  function settled(st, goal, k) {
    if (k <= 0) return st;
    var out = pose();
    ["size", "x", "y", "o", "sqx", "sqy", "armsOn"].forEach(function (f) { out[f] = lerp(st[f], goal[f], k); });
    ["arms", "reveal", "a"].forEach(function (g) { Object.keys(out[g]).forEach(function (f) { out[g][f] = lerp(st[g][f], goal[g][f], k); }); });
    return out;
  }

  var running = [];
  function sample(frameAt, length) {
    var n = Math.max(2, Math.round(length * FPS)), tracks = {};
    for (var i = 0; i <= n; i++) {
      var frame = frameAt((length * i) / n);
      Object.keys(frame).forEach(function (key) { var f = frame[key]; f.at = (length * i) / n; (tracks[key] = tracks[key] || []).push(f); });
    }
    return tracks;
  }
  function framesOf(list, length) {
    var same = function (a, b) { return a.transform === b.transform && a.opacity === b.opacity; };
    return list.filter(function (f, i) { return i === 0 || i === list.length - 1 || !(same(f, list[i - 1]) && same(f, list[i + 1])); }).map(function (f) {
      var out = { offset: Math.min(1, f.at / length) };
      if (f.transform !== undefined) out.transform = f.transform;
      if (f.opacity !== undefined) out.opacity = f.opacity;
      return out;
    });
  }
  function stopAll(list) { list.forEach(function (animation) { animation.cancel(); }); }
  function run(tracks, length, over) {
    var before = over ? [] : running;
    var now = Object.keys(tracks).filter(function (key) { return nodes[key]; }).map(function (key) {
      return nodes[key].animate(framesOf(tracks[key], length), { duration: length * 1000, fill: "both", easing: "linear" });
    });
    running = (over ? running : []).concat(now);
    stopAll(before);
    return now[0];
  }
  function play(length, frameAt, over, then) { run(sample(frameAt, length), length, over).onfinish = then; }

  var rgbOf = function (text) {
    var seen = (text || "").match(/rgba?\([^)]*\)/g) || [];
    for (var i = 0; i < seen.length; i++) {
      var parts = seen[i].match(/[\d.]+/g).map(Number);
      if (parts[3] !== 0) return parts.slice(0, 3);
    }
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

  var ask = null, ending = null, finish = null, begun = false, shown = false, film = null;
  var tellStarted = null;
  var api = { state: "playing", end: end, started: new Promise(function (resolve) { tellStarted = resolve; }) };
  var emit = function (name) { try { doc.dispatchEvent(new Event(name)); } catch (error) { var e = doc.createEvent("Event"); e.initEvent(name, false, false); doc.dispatchEvent(e); } };
  var uncover = function () { doc.documentElement.classList.remove("boot-on"); };
  var show = function () {
    if (shown) return;
    shown = true;
    uncover();
    root.style.pointerEvents = "none";
    emit("aleef:boot-release");
  };
  function done() {
    if (api.state === "done") return;
    api.state = "done";
    stopAll(running);
    doc.documentElement.classList.remove("boot-film", "boot-short");
    ACTS.forEach(function (name) { window.removeEventListener(name, done, { capture: true }); });
    if (root.parentNode) root.parentNode.removeChild(root);
    show();
    emit("aleef:boot-done");
    if (finish) finish();
  }

  function flying(from, r) {
    var tx = (r[0] + r[2]) / 2 - window.innerWidth / 2, ty = (r[1] + r[3]) / 2 - window.innerHeight / 2, size = r[2] - r[0], start = from(0);
    return { length: 0.46, at: function (t) {
      var st = from(t), e = FLY(clamp(t / 0.46));
      parted(st, st.arms.top * (1 - seg(t, 0, 0.26, INOUT)));
      ["dog", "cat", "bird"].forEach(function (k, i) { st.reveal[k] = Math.max(st.reveal[k], lerp(start.reveal[k], 1, seg(t, 0.12 + i * 0.04, 0.24, INOUT))); });
      st.x = tx * e; st.y = ty * e; st.size = lerp(st.size, size, e);
      return look(st);
    } };
  }
  function leaving(from) {
    var isApart = from(0).arms.top > APART / 2;
    return { length: 0.32, at: function (t) {
      var st = from(t), gone = seg(t, 0, 0.32, INOUT);
      parted(st, st.arms.top * (1 + gone));
      st.size *= 1 - (isApart ? 0 : 0.4) * gone;
      st.o = 1 - gone;
      return look(st);
    } };
  }
  function armRect(st, k) {
    var s = st.size / 1000, b = D.bounds[k], ax = ARM_AXIS[k], d = st.arms[k];
    var x = function (at) { return window.innerWidth / 2 + (ax[0] * d + at - 500) * s * st.sqx; }, y = function (at) { return window.innerHeight / 2 + (ax[1] * d + at - 500) * s * st.sqy; };
    return [x(b[0]), y(b[1]), x(b[2]), y(b[3])];
  }
  function layPiece(k, target) {
    var node = doc.createElement("div"), tint = doc.createElement("i");
    node.className = "cd";
    node.style.width = target.rect[2] - target.rect[0] + "px";
    node.style.height = target.rect[3] - target.rect[1] + "px";
    node.style.borderRadius = target.radius + "px";
    node.style.transformOrigin = "0 0";
    node.style.background = D.armFill[k];
    node.style.opacity = "0";
    tint.style.cssText = "position:absolute;inset:0;border-radius:inherit;opacity:0";
    tint.style.background = target.colour || D.armFill[k];
    node.appendChild(tint);
    nodes["card-" + k] = node;
    nodes["tint-" + k] = tint;
  }
  function pieceAt(from, to, e) {
    var a = centreOf(from), b = centreOf(to), w = to[2] - to[0], h = to[3] - to[1];
    var sx = lerp((from[2] - from[0]) / w, 1, e), sy = lerp((from[3] - from[1]) / h, 1, e);
    return "translate(" + (lerp(a[0], b[0], e) - w * sx / 2).toFixed(2) + "px," + (lerp(a[1], b[1], e) - h * sy / 2).toFixed(2) + "px) scale(" + sx.toFixed(5) + "," + sy.toFixed(5) + ")";
  }
  function parting(from, cards) {
    var start = from(0), pick = assign(ARM_KEYS.map(function (k) { return armRect(start, k); }), cards);
    var flights = ARM_KEYS.map(function (k, i) { return { key: k, target: cards[pick[i]], at: i * PIECE_STEP }; }).filter(function (flight) { return flight.target; });
    flights.forEach(function (flight) { layPiece(flight.key, flight.target); });
    CARD_DEPTH.forEach(function (k) { if (nodes["card-" + k]) root.appendChild(nodes["card-" + k]); });
    return { length: 0.46, at: function (t) {
      var st = from(t);
      st.armsOn = 1 - clamp((t - CROSS / 2) / CROSS);
      ["bird", "cat", "dog"].forEach(function (k, i) { st.reveal[k] = start.reveal[k] * (1 - seg(t, i * 0.01, 0.12, INOUT)); });
      var out = look(st);
      flights.forEach(function (flight) {
        var e = FLY(clamp((t - flight.at) / (0.46 - flight.at)));
        out["card-" + flight.key] = { transform: pieceAt(armRect(st, flight.key), flight.target.rect, e), opacity: clamp(t / CROSS) };
        out["tint-" + flight.key] = { opacity: e };
      });
      return out;
    } };
  }
  function pageIn(landed) {
    return { length: 0.18, at: function (t) {
      var out = { ground: { opacity: 1 - clamp(t / 0.09) } };
      landed.forEach(function (key) { out[key] = { opacity: 1 - clamp((t - 0.09) / 0.09) }; });
      return out;
    } };
  }
  var onScreen = function (c) { return c && c.rect && c.rect[2] > c.rect[0] && c.rect[3] > c.rect[1] && c.rect[3] > 0 && c.rect[1] < window.innerHeight; };

  var isLanding = false;
  function land(from) {
    if (isLanding) return;
    isLanding = true;
    window.removeEventListener("pointerdown", hurry, { capture: true });
    if (doc.documentElement.scrollHeight <= window.innerHeight) doc.documentElement.classList.add("boot-short");
    var plan = ask() || {}, cards = plan.kind === "cards" ? plan.cards.filter(onScreen).slice(0, ARM_KEYS.length) : [];
    var movement = cards.length ? parting(from, cards) : plan.kind === "mark" ? flying(from, plan.rect) : leaving(from);
    var landed = cards.length ? ARM_KEYS.map(function (k) { return "card-" + k; }).filter(function (key) { return nodes[key]; }) : plan.kind === "mark" ? ["mark"] : [];
    root.style.pointerEvents = "none";
    ACTS.forEach(function (name) { window.addEventListener(name, done, { capture: true, passive: true }); });
    play(movement.length, movement.at, false, function () {
      if (api.state === "done") return;
      show();
      var page = pageIn(landed);
      play(page.length, page.at, true, done);
    });
  }
  function poseIn(movement, t) { return settled(movement.at(t), movement.ends(), clamp(1 - (movement.length - t) / 0.08)); }
  function tracksOf(movement) { return sample(function (t) { return look(poseIn(movement, t)); }, movement.length); }
  function chain() {
    var known = {}, tracks = {}, parts = [], begins = 0;
    for (var i = 0; begins < GIVE_UP_AFTER; i++) {
      var movement = i === 0 ? OPEN : i === 1 ? GATHER : LIFE[(i - 2) % LIFE.length], part = known[movement.name] = known[movement.name] || tracksOf(movement);
      Object.keys(part).forEach(function (key) {
        tracks[key] = (tracks[key] || []).concat(part[key].map(function (f) { return { transform: f.transform, opacity: f.opacity, at: begins + f.at }; }));
      });
      parts.push({ begins: begins, movement: movement });
      begins += movement.length + STILL_BETWEEN;
    }
    return { tracks: tracks, parts: parts, length: begins - STILL_BETWEEN };
  }
  function partAt(at) { return film.parts.filter(function (part) { return part.begins <= at; }).pop(); }
  function goingOnFrom(at) {
    var part = partAt(at);
    return function (t) { return poseIn(part.movement, Math.min(part.movement.length, at - part.begins + t)); };
  }
  function wait() {
    film = chain();
    film.shown = run(film.tracks, film.length);
    film.stop = film.length;
    film.shown.onfinish = function () {
      if (!ask) end(function () { return null; });
      land(goingOnFrom(film.stop));
    };
    if (ask) leave();
  }
  function leaveFrom(earliest) {
    if (!film || isLanding || film.shown.playState === "finished") return;
    var now = Number(film.shown.currentTime) / 1000, at = earliest(now);
    if (at <= now) { land(goingOnFrom(now)); return; }
    film.stop = at;
    running.forEach(function (animation) { animation.effect.updateTiming({ iterations: film.stop / film.length }); });
    window.addEventListener("pointerdown", hurry, { capture: true, passive: true });
  }
  function leave() { leaveFrom(function (now) { return Math.max(now, ANIMALS_ARE_IN); }); }
  function hurry() {
    window.removeEventListener("pointerdown", hurry, { capture: true });
    if (isLanding) return;
    keepFromPage();
    leaveFrom(function (now) { return now <= OPEN.length ? OPEN.length : Math.max(now, ARMS_HAVE_MET); });
  }
  function keepFromPage() {
    var swallow = function (event) { event.preventDefault(); event.stopImmediatePropagation(); };
    var lifted = function () {
      LIFTS.forEach(function (name) { window.removeEventListener(name, lifted, { capture: true }); });
      frames(2, function () { window.removeEventListener("click", swallow, { capture: true }); });
    };
    window.addEventListener("click", swallow, { capture: true });
    LIFTS.forEach(function (name) { window.addEventListener(name, lifted, { capture: true, passive: true }); });
  }

  function end(measure) {
    if (ending) return ending;
    ending = new Promise(function (resolve) { finish = resolve; });
    api.state = "ending";
    ask = measure;
    if (openedUnseen && !begun) isStill = true;
    if (!isStill) {
      nodes.ground.style.opacity = "0.999";
      frames(1, function () { uncover(); frames(1, leave); });
      return ending;
    }
    show();
    if (canAnimate) root.animate([{ opacity: 1 }, { opacity: 0 }], { duration: REDUCED_FADE * 1000, fill: "both" }).onfinish = done;
    else done();
    return ending;
  }

  function frames(n, then) { requestAnimationFrame(function () { if (n > 1) frames(n - 1, then); else then(); }); }
  function hideSplash(then) {
    var cap = window.Capacitor;
    if (!cap || typeof cap.isNativePlatform !== "function" || !cap.isNativePlatform()) { then(); return; }
    var plugin = cap.Plugins && cap.Plugins.SplashScreen;
    var answer = plugin && typeof plugin.hide === "function" ? plugin.hide({ fadeOutDuration: 0 }) : typeof cap.nativePromise === "function" ? cap.nativePromise("SplashScreen", "hide", { fadeOutDuration: 0 }) : null;
    if (answer && typeof answer.then === "function") answer.then(then, then);
    frames(SPLASH_FRAMES, then);
  }
  function begin() {
    if (begun) return;
    begun = true;
    keepStarted();
    if (!isStill) wait();
    else if (canAnimate && !ending) root.animate([{ opacity: 1 }, { opacity: 1 }], { duration: GIVE_UP_AFTER * 1000 }).onfinish = function () { end(function () { return null; }); };
    frames(1, tellStarted);
  }
  if (openedUnseen) tellStarted();
  frames(2, function () { hideSplash(function () { frames(2, begin); }); });

  doc.documentElement.classList.add("boot-film");
  window.aleefBoot = api;
})();
