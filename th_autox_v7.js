"auto";

auto.waitFor();

(function stopOldInstances() {
  try {
    let me = engines.myEngine();
    let myId = typeof me.getId === "function" ? me.getId() : me.id;
    let mySrc = String(me.getSource() || "");
    let all = engines.all();
    let stopped = false;
    for (let i = 0; i < all.length; i++) {
      let eng = all[i];
      if (!eng) continue;
      let engId = typeof eng.getId === "function" ? eng.getId() : eng.id;
      let isOther = (myId != null && engId != null) ? (engId !== myId) : !eng.equals(me);
      let src = String(eng.getSource() || "");
      if (isOther && (src === mySrc || src.indexOf("th.js") !== -1)) {
        eng.forceStop();
        stopped = true;
      }
    }
    if (stopped) sleep(350);
  } catch (e) {}
})();

function hypot(a, b) { return Math.sqrt(a * a + b * b); }
function sgn(v) { return v > 0 ? 1 : (v < 0 ? -1 : 0); }

const STORAGE = storages.create("th_autox_v8");
const OLD_STORAGE = storages.create("th_autox_v7");
const REF_W = 720;
const REF_H = 1280;

const RAW_TMPLS = {
  "0": [".###.", "#...#", "#..##", "#.#.#", "##..#", "#...#", ".###."],
  "1": [".#.", "##.", ".#.", ".#.", ".#.", ".#.", "###"],
  "2": [".###.", "#...#", "....#", "...#.", "..#..", ".#...", "#####"],
  "3": [".###.", "#...#", "....#", "..##.", "....#", "#...#", ".###."],
  "4": ["...#.", "..##.", ".#.#.", "#..#.", "#..#.", "#####", "...#."],
  "5": ["#####", "#....", "#....", "####.", "....#", "#...#", ".###."],
  "6": ["..##.", ".#...", "#....", "#....", "####.", "#...#", ".###."],
  "7": ["#####", "#...#", "....#", "...#.", "..#..", "..#..", "..#.."],
  "8": [".###.", "#...#", "#...#", ".###.", "#...#", "#...#", ".###."],
  "9": [".###.", "#...#", "#...#", ".####", "....#", "....#", ".###."]
};

const GLYPHS = [];
for (let ch in RAW_TMPLS) {
  let tmpl = RAW_TMPLS[ch];
  let th = tmpl.length;
  let tw = tmpl[0].length;
  let widths = ch === "1" ? [5, 6, 7] : [9, 10];
  for (let wi = 0; wi < widths.length; wi++) {
    let gw = widths[wi];
    let gh = 14;
    let arr = [];
    for (let r = 0; r < th; r++) {
      let ry0 = Math.floor((r * gh) / th);
      let ry1 = Math.max(ry0 + 1, Math.floor(((r + 1) * gh) / th));
      for (let c = 0; c < tw; c++) {
        let cx0 = Math.floor((c * gw) / tw);
        let cx1 = Math.max(cx0 + 1, Math.floor(((c + 1) * gw) / tw));
        let val = tmpl[r][c] === "#" ? 1 : -1;
        for (let yy = ry0; yy < ry1; yy++) {
          for (let xx = cx0; xx < cx1; xx++) {
            arr[yy * gw + xx] = val;
          }
        }
      }
    }
    GLYPHS.push({ ch: ch, gw: gw, gh: gh, arr: arr });
  }
}
(function () {
  let gw = 6, gh = 14, arr = [];
  for (let i = 0; i < gh * gw; i++) arr[i] = -1;
  for (let yy = 7; yy < 10; yy++) for (let xx = 0; xx < gw; xx++) arr[yy * gw + xx] = 1;
  GLYPHS.push({ ch: "-", gw: gw, gh: gh, arr: arr });
  let cws = [3, 4];
  for (let ci = 0; ci < cws.length; ci++) {
    let cw = cws[ci], cgh = 16, carr = [];
    for (let i = 0; i < cgh * cw; i++) carr[i] = -1;
    for (let yy = 10; yy < 16; yy++) for (let xx = 0; xx < cw; xx++) carr[yy * cw + xx] = 1;
    GLYPHS.push({ ch: ",", gw: cw, gh: cgh, arr: carr });
  }
})();

let state = {
  alive: true,
  running: false,
  minimized: false,
  joyRel: STORAGE.get("joyRel", { x: 0.50, y: 0.71 }),
  waypointsText: STORAGE.get("waypointsText", OLD_STORAGE.get("waypointsText", "5,-2; 12,-2; 12,5")),
  waitSec: Number(STORAGE.get("waitSec", OLD_STORAGE.get("waitSec", 8))) || 8,
  tol: Number(STORAGE.get("tol", 0)) || 0,
  centerTile: STORAGE.get("centerTile", true),
  huntMobs: STORAGE.get("huntMobs", true),
  curPos: null,
  prevPos: null,
  jumpCand: null,
  jumpCount: 0,
  lastGoodAt: 0,
  wpIdx: 0,
  phase: "idle",
  waitUntil: 0,
  centeredKey: "",
  lastMovePos: null,
  lastMoveChangeAt: 0,
  lastMobScanAt: 0,
  huntStartedAt: 0,
  huntCooldownUntil: 0,
  capReady: false
};

function saveCfg() {
  STORAGE.put("joyRel", state.joyRel);
  STORAGE.put("waypointsText", state.waypointsText);
  STORAGE.put("waitSec", state.waitSec);
  STORAGE.put("tol", state.tol);
  STORAGE.put("centerTile", state.centerTile);
  STORAGE.put("huntMobs", state.huntMobs);
}

function parseWaypoints(txt) {
  let parts = String(txt || "").split(/[;\n]+/);
  let res = [];
  for (let i = 0; i < parts.length; i++) {
    let s = parts[i].trim();
    if (!s) continue;
    let m = /^(-?\d+)\s*,\s*(-?\d+)$/.exec(s);
    if (m) res.push({ x: parseInt(m[1], 10), y: parseInt(m[2], 10) });
  }
  return res;
}

function readXYFromImage(img) {
  if (!img) return null;
  let bmp = img.getBitmap();
  let vw = bmp.getWidth();
  let vh = bmp.getHeight();
  if (vw < 200 || vh < 200) return null;
  let sx = Math.round((602 / REF_W) * vw);
  let sy = Math.round((198 / REF_H) * vh);
  let w = Math.round((108 / REF_W) * vw);
  let h = Math.round((28 / REF_H) * vh);
  if (sx + w > vw || sy + h > vh) return null;

  let pixels = java.lang.reflect.Array.newInstance(java.lang.Integer.TYPE, w * h);
  bmp.getPixels(pixels, 0, w, sx, sy, w, h);

  let gw = 108, gh = 28;
  let mask = new Array(gw * gh);
  let rowSums = new Array(gh);
  for (let y = 0; y < gh; y++) {
    let rs = 0;
    let py = Math.min(h - 1, Math.floor((y * h) / gh));
    for (let x = 0; x < gw; x++) {
      let px = Math.min(w - 1, Math.floor((x * w) / gw));
      let c = pixels[py * w + px];
      let r = (c >> 16) & 0xff;
      let g = (c >> 8) & 0xff;
      let b = c & 0xff;
      if (r > 175 && g > 175 && b > 135) {
        mask[y * gw + x] = 1;
        rs++;
      } else {
        mask[y * gw + x] = 0;
      }
    }
    rowSums[y] = rs;
  }

  let bestY = 0, bestS = -1;
  for (let y = 0; y <= gh - 14; y++) {
    let s = 0;
    for (let k = 0; k < 14; k++) s += rowSums[y + k];
    if (s > bestS) {
      bestS = s;
      bestY = y;
    }
  }
  if (bestS < 10) return null;
  while (bestY < gh - 14 && rowSums[bestY] < 2) bestY++;
  let topY = bestY;

  let minX = gw, maxX = -1;
  let maxRow = Math.min(gh, topY + 16);
  for (let x = 0; x < gw; x++) {
    for (let y = topY; y < maxRow; y++) {
      if (mask[y * gw + x]) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        break;
      }
    }
  }
  if (maxX < minX) return null;
  let xStart = Math.max(0, minX - 1);
  let xEnd = Math.min(gw, maxX + 2);
  let n = xEnd - xStart;

  let colLit = new Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let y = topY; y < maxRow; y++) s += mask[y * gw + xStart + i];
    colLit[i] = s;
  }

  let dp = new Array(n + 1);
  let backIdx = new Array(n + 1);
  let backCh = new Array(n + 1);
  for (let i = 0; i <= n; i++) {
    dp[i] = -1e9;
    backIdx[i] = -1;
    backCh[i] = "";
  }
  dp[0] = 0;

  for (let i = 0; i < n; i++) {
    if (dp[i] < -1e8) continue;
    let scSkip = dp[i] - 2.2 * colLit[i];
    if (scSkip > dp[i + 1]) {
      dp[i + 1] = scSkip;
      backIdx[i + 1] = i;
      backCh[i + 1] = "";
    }
    let ax = xStart + i;
    for (let gi = 0; gi < GLYPHS.length; gi++) {
      let gl = GLYPHS[gi];
      let gwidth = gl.gw;
      if (i + gwidth > n) continue;
      let gheight = gl.gh;
      let arr = gl.arr;
      let sc = 0;
      if (gl.ch === "-") {
        let mid = 0, top = 0, bot = 0, other = 0;
        for (let yy = 0; yy < 14; yy++) {
          let py = topY + yy;
          if (py >= gh) continue;
          for (let xx = 0; xx < gwidth; xx++) {
            if (mask[py * gw + ax + xx]) {
              if (yy >= 7 && yy <= 9) mid++;
              else {
                other++;
                if (yy < 6) top++;
                if (yy >= 11) bot++;
              }
            }
          }
        }
        if (mid < 8 || top > 1 || bot > 1) continue;
        sc = mid * 1.8 + (11 * gwidth - other) * 0.45 - other * 2.0;
      } else {
        if (gl.ch !== ",") {
          let topLit = 0, botLit = 0;
          for (let yy = 0; yy < 5; yy++) {
            let py = topY + yy;
            if (py < gh) for (let xx = 0; xx < gwidth; xx++) topLit += mask[py * gw + ax + xx];
          }
          for (let yy = 10; yy < 14; yy++) {
            let py = topY + yy;
            if (py < gh) for (let xx = 0; xx < gwidth; xx++) botLit += mask[py * gw + ax + xx];
          }
          if (topLit < 2 || botLit < 2) continue;
        }
        for (let yy = 0; yy < gheight; yy++) {
          let py = topY + yy;
          let rowOff = yy * gwidth;
          for (let xx = 0; xx < gwidth; xx++) {
            let lit = py < gh ? mask[py * gw + ax + xx] : 0;
            let exp = arr[rowOff + xx] > 0;
            if (lit) {
              if (gl.ch === "," && yy < 9) sc -= 2.4;
              else sc += exp ? 1.6 : -1.8;
            } else {
              sc += exp ? -1.1 : 0.4;
            }
          }
        }
        if (gl.ch === "," && sc < gwidth * 1.2) continue;
      }
      let cand = dp[i] + sc;
      if (cand > dp[i + gwidth]) {
        dp[i + gwidth] = cand;
        backIdx[i + gwidth] = i;
        backCh[i + gwidth] = gl.ch;
      }
    }
  }

  let out = "", cur = n;
  while (cur > 0) {
    if (backCh[cur]) out = backCh[cur] + out;
    cur = backIdx[cur];
    if (cur < 0) return null;
  }
  let m = /^(-?\d+),(-?\d+)$/.exec(out);
  if (!m) return null;
  return { x: parseInt(m[1], 10), y: parseInt(m[2], 10), raw: out };
}

function detectMobOnImage(img) {
  if (!img) return null;
  let bmp = img.getBitmap();
  let vw = bmp.getWidth();
  let vh = bmp.getHeight();
  if (vw < 200 || vh < 200) return null;

  let W = 360, H = 640;
  let rx0 = Math.round((35 / W) * vw);
  let ry0 = Math.round((95 / H) * vh);
  let rwFull = Math.round(((325 - 35) / W) * vw);
  let rhFull = Math.round(((495 - 95) / H) * vh);
  let pixels = java.lang.reflect.Array.newInstance(java.lang.Integer.TYPE, rwFull * rhFull);
  bmp.getPixels(pixels, 0, rwFull, rx0, ry0, rwFull, rhFull);

  let sw = 290, sh = 400;
  let stepX = rwFull / sw;
  let stepY = rhFull / sh;
  function pxAt(y, x) {
    let py = Math.min(rhFull - 1, Math.floor(y * stepY));
    let px = Math.min(rwFull - 1, Math.floor(x * stepX));
    return pixels[py * rwFull + px];
  }
  function isRedVal(c) {
    let r = (c >> 16) & 0xff;
    let g = (c >> 8) & 0xff;
    let b = c & 0xff;
    return r >= 88 && r <= 215 && g <= 48 && b <= 52 && r > g * 2.2 && r > b * 2.1;
  }

  let best = null, bestDist = 1e9;
  let cx = 180, cy = 315;
  // Scan every 2nd row first for speed in Rhino, then refine exact band
  for (let y = 0; y < sh; y += 2) {
    let absY = y + 95;
    let x = 0;
    while (x < sw) {
      let absX = x + 35;
      if (absY < 225 && absX > 255) break;
      if (absY > 385 && absX > 290) break;
      if (absX < 60 && absY > 260 && absY < 335) { x += 2; continue; }
      if (absX < 68 && absY > 435) { x += 2; continue; }
      if (isRedVal(pxAt(y, x))) {
        let x0 = x;
        while (x0 > 0 && isRedVal(pxAt(y, x0 - 1))) x0--;
        while (x < sw && isRedVal(pxAt(y, x))) x++;
        let x1 = x - 1;
        let runW = x1 - x0 + 1;
        if (runW >= 10 && runW <= 28) {
          let y0 = y;
          while (y0 > 0 && isRedVal(pxAt(y0 - 1, Math.floor((x0 + x1) / 2)))) y0--;
          let y1 = y;
          while (y1 + 1 < sh && isRedVal(pxAt(y1 + 1, Math.floor((x0 + x1) / 2)))) y1++;
          let bh = y1 - y0 + 1;
          if (bh >= 2 && bh <= 5) {
            let shield = 0;
            let lx0 = Math.max(0, x0 - 10);
            for (let yy = Math.max(0, y0 - 4); yy <= Math.min(sh - 1, y1 + 4); yy++) {
              for (let xx = lx0; xx <= x0; xx++) {
                let c = pxAt(yy, xx);
                let r = (c >> 16) & 0xff, b = c & 0xff;
                if (b > 110 && b > r + 25) shield++;
              }
            }
            let whitePx = 0;
            for (let yy = Math.max(0, y0 - 13); yy < Math.max(0, y0 - 3); yy += 2) {
              for (let xx = x0; xx <= x1; xx += 2) {
                let c = pxAt(yy, xx);
                let r = (c >> 16) & 0xff, g = (c >> 8) & 0xff, b = c & 0xff;
                if (r > 155 && g > 155 && b > 155) whitePx++;
              }
            }
            let darkAbv = 0, darkTot = 0;
            for (let yy = Math.max(0, y0 - 2); yy < y0; yy++) {
              for (let xx = x0; xx <= x1; xx += 2) {
                let c = pxAt(yy, xx);
                let r = (c >> 16) & 0xff, g = (c >> 8) & 0xff;
                darkTot++;
                if (r < 65 && g < 65) darkAbv++;
              }
            }
            if (shield < 3 && whitePx >= 2 && darkTot > 0 && darkAbv / darkTot >= 0.35) {
              let mx = (x0 + x1) * 0.5 + 35;
              let my = (y0 + y1) * 0.5 + 95 + 15;
              let dist = hypot(mx - cx, my - cy);
              if (dist < bestDist) {
                bestDist = dist;
                best = { mx: mx, my: my, dist: dist };
              }
            }
          }
        }
      } else {
        x += 2;
      }
    }
  }
  return best;
}

function dispatchTwoStageGesture(cx, cy, tx, ty, holdMs) {
  try {
    let svc = auto.service;
    if (!svc) return false;
    let Path = android.graphics.Path;
    let GD = android.accessibilityservice.GestureDescription;
    let SD = GD.StrokeDescription;
    let Latch = java.util.concurrent.CountDownLatch;
    let TimeUnit = java.util.concurrent.TimeUnit;

    if (android.os.Build.VERSION.SDK_INT >= 26) {
      let p1 = new Path();
      p1.moveTo(cx, cy);
      p1.lineTo(tx, ty);
      let s1 = new SD(p1, 0, 45, true);
      let b1 = new GD.Builder();
      b1.addStroke(s1);

      let doneLatch = new Latch(1);
      let okFlag = [false];
      let cb1 = new android.accessibilityservice.AccessibilityService.GestureResultCallback({
        onCompleted: function () {
          try {
            let p2 = new Path();
            p2.moveTo(tx, ty);
            p2.lineTo(tx + 1, ty + 1);
            let s2 = s1.continueStroke(p2, 0, Math.max(80, holdMs), false);
            let b2 = new GD.Builder();
            b2.addStroke(s2);
            let cb2 = new android.accessibilityservice.AccessibilityService.GestureResultCallback({
              onCompleted: function () { okFlag[0] = true; doneLatch.countDown(); },
              onCancelled: function () { doneLatch.countDown(); }
            });
            if (!svc.dispatchGesture(b2.build(), cb2, null)) doneLatch.countDown();
          } catch (e2) {
            doneLatch.countDown();
          }
        },
        onCancelled: function () {
          doneLatch.countDown();
        }
      });
      if (svc.dispatchGesture(b1.build(), cb1, null)) {
        doneLatch.await(holdMs + 600, TimeUnit.MILLISECONDS);
        if (okFlag[0]) return true;
      }
    }
  } catch (e) {
    let em = String(e || "");
    if (em.indexOf("InterruptedException") !== -1) throw e;
    console.warn("2-stage gesture err: " + em);
  }
  return false;
}

let joyHold = {
  stroke: null,
  inflight: false,
  latch: null,
  ok: false,
  curX: 0,
  curY: 0,
  startedAt: 0,
  lastUpdateAt: 0,
  wiggle: 1
};

function awaitJoyInflight(timeoutMs) {
  if (!joyHold.inflight || !joyHold.latch) return true;
  try {
    joyHold.latch.await(timeoutMs, java.util.concurrent.TimeUnit.MILLISECONDS);
  } catch (e) {
    let em = String(e || "");
    if (em.indexOf("InterruptedException") !== -1) throw e;
  }
  return !joyHold.inflight;
}

function releaseJoystick() {
  try {
    awaitJoyInflight(500);
    if (!joyHold.stroke) return;
    let svc = auto.service;
    if (svc && android.os.Build.VERSION.SDK_INT >= 26) {
      let Path = android.graphics.Path;
      let GD = android.accessibilityservice.GestureDescription;
      let Latch = java.util.concurrent.CountDownLatch;
      let TimeUnit = java.util.concurrent.TimeUnit;
      let pEnd = new Path();
      pEnd.moveTo(joyHold.curX, joyHold.curY);
      pEnd.lineTo(joyHold.curX + 1, joyHold.curY + 1);
      let sEnd = joyHold.stroke.continueStroke(pEnd, 0, 25, false);
      let bEnd = new GD.Builder();
      bEnd.addStroke(sEnd);
      let endLatch = new Latch(1);
      let cbEnd = new android.accessibilityservice.AccessibilityService.GestureResultCallback({
        onCompleted: function () { endLatch.countDown(); },
        onCancelled: function () { endLatch.countDown(); }
      });
      if (svc.dispatchGesture(bEnd.build(), cbEnd, null)) {
        endLatch.await(300, TimeUnit.MILLISECONDS);
      }
    }
  } catch (e) {
    let em = String(e || "");
    if (em.indexOf("InterruptedException") !== -1) throw e;
  } finally {
    joyHold.stroke = null;
    joyHold.inflight = false;
    joyHold.latch = null;
    joyHold.ok = false;
  }
}

function holdJoystick(dx, dy, radiusPx, segMs) {
  if (!state.alive) return false;
  try {
    let svc = auto.service;
    if (!svc || android.os.Build.VERSION.SDK_INT < 26) {
      return dragJoystick(dx, dy, radiusPx, segMs);
    }
    let W = device.width;
    let H = device.height;
    let cx = Math.round(state.joyRel.x * W);
    let cy = Math.round(state.joyRel.y * H);
    let dist = hypot(dx, dy) || 1;
    let ux = dx / dist;
    let uy = -dy / dist;
    let nx = Math.max(15, Math.min(W - 15, Math.round(cx + ux * radiusPx)));
    let ny = Math.max(15, Math.min(H - 15, Math.round(cy + uy * radiusPx)));

    awaitJoyInflight(segMs + 450);

    let now = Date.now();
    if (joyHold.stroke && (!joyHold.ok || now - joyHold.startedAt > 45000 || now - joyHold.lastUpdateAt > 2000)) {
      releaseJoystick();
    }

    let Path = android.graphics.Path;
    let GD = android.accessibilityservice.GestureDescription;
    let SD = GD.StrokeDescription;
    let Latch = java.util.concurrent.CountDownLatch;

    let tx = nx;
    let ty = ny;
    let s;
    let isFirst = !joyHold.stroke;
    let dur = isFirst ? 95 : Math.max(110, segMs);
    if (isFirst) {
      let p1 = new Path();
      p1.moveTo(cx, cy);
      p1.lineTo(tx, ty);
      s = new SD(p1, 0, dur, true);
      joyHold.startedAt = now;
    } else {
      if (tx === joyHold.curX && ty === joyHold.curY) {
        tx = Math.max(15, Math.min(W - 15, tx + joyHold.wiggle));
        joyHold.wiggle = -joyHold.wiggle;
      }
      let pNext = new Path();
      pNext.moveTo(joyHold.curX, joyHold.curY);
      pNext.lineTo(tx, ty);
      s = joyHold.stroke.continueStroke(pNext, 0, dur, true);
    }

    let b = new GD.Builder();
    b.addStroke(s);
    let curLatch = new Latch(1);
    let curStroke = s;
    let endX = tx;
    let endY = ty;
    joyHold.latch = curLatch;
    joyHold.ok = false;
    joyHold.inflight = true;
    joyHold.lastUpdateAt = now;

    let cb = new android.accessibilityservice.AccessibilityService.GestureResultCallback({
      onCompleted: function () {
        joyHold.ok = true;
        joyHold.curX = endX;
        joyHold.curY = endY;
        joyHold.stroke = curStroke;
        joyHold.inflight = false;
        curLatch.countDown();
      },
      onCancelled: function () {
        joyHold.ok = false;
        joyHold.stroke = null;
        joyHold.inflight = false;
        curLatch.countDown();
      }
    });

    if (svc.dispatchGesture(b.build(), cb, null)) {
      return true;
    }
    joyHold.inflight = false;
    joyHold.stroke = null;
    if (!isFirst) {
      // Retry cleanly as a fresh stroke if continueStroke was rejected
      return holdJoystick(dx, dy, radiusPx, segMs);
    }
  } catch (e) {
    let em = String(e || "");
    if (em.indexOf("InterruptedException") !== -1) throw e;
    console.warn("holdJoystick err: " + em);
    joyHold.inflight = false;
    joyHold.stroke = null;
  }
  return false;
}

function dragJoystick(dx, dy, radiusPx, holdMs) {
  if (!state.alive) return false;
  releaseJoystick();
  let W = device.width;
  let H = device.height;
  let cx = Math.round(state.joyRel.x * W);
  let cy = Math.round(state.joyRel.y * H);
  let dist = hypot(dx, dy) || 1;
  let ux = dx / dist;
  let uy = -dy / dist;
  let tx = Math.max(15, Math.min(W - 15, Math.round(cx + ux * radiusPx)));
  let ty = Math.max(15, Math.min(H - 15, Math.round(cy + uy * radiusPx)));

  if (dispatchTwoStageGesture(cx, cy, tx, ty, holdMs)) return true;

  // Fallback: standard swipe (duration >= 120ms so Unity treats as drag, not tap)
  let ok = false;
  try {
    ok = swipe(cx, cy, tx, ty, Math.max(120, holdMs));
  } catch (e) {
    let em = String(e || "");
    if (em.indexOf("InterruptedException") !== -1) throw e;
    console.error("swipe err: " + em);
  }
  return ok;
}

function acceptReading(fresh, now) {
  if (!fresh) return;
  if (state.curPos && (Math.abs(fresh.x - state.curPos.x) > 12 || Math.abs(fresh.y - state.curPos.y) > 12)) {
    if (state.jumpCand && state.jumpCand.x === fresh.x && state.jumpCand.y === fresh.y) state.jumpCount++;
    else { state.jumpCand = { x: fresh.x, y: fresh.y }; state.jumpCount = 1; }
    if (state.jumpCount < 3) return;
  }
  state.jumpCand = null;
  state.jumpCount = 0;
  if (!state.curPos || state.curPos.x !== fresh.x || state.curPos.y !== fresh.y) {
    if (state.curPos) state.prevPos = { x: state.curPos.x, y: state.curPos.y };
  }
  state.curPos = fresh;
  state.lastGoodAt = now;
  setXYText(fresh.x + "," + fresh.y);
}

let win = floaty.window(
  <vertical bg="#E60F172A" padding="8" w="230">
    <horizontal gravity="center_vertical">
      <text id="title" text="TH Auto XY v9 (Cloud)" textColor="#4ADE80" textSize="13sp" textStyle="bold" layout_weight="1" />
      <button id="btnMin" text="_" w="34" h="30" textSize="11sp" marginRight="4" />
      <button id="btnExit" text="X" w="34" h="30" textSize="11sp" />
    </horizontal>
    <vertical id="body" marginTop="4">
      <horizontal>
        <text text="Tọa độ: " textColor="#CBD5E1" textSize="12sp" />
        <text id="txtXY" text="--,--" textColor="#FDE047" textSize="12sp" textStyle="bold" />
      </horizontal>
      <text id="txtWps" text="" textColor="#94A3B8" textSize="11sp" maxLines="2" ellipsize="end" marginTop="2" />
      <horizontal marginTop="4">
        <button id="btnAdd" text="+ Lấy ô này" layout_weight="1" h="34" textSize="11sp" />
        <button id="btnEdit" text="Sửa bãi" w="68" h="34" textSize="11sp" />
      </horizontal>
      <horizontal marginTop="2">
        <button id="btnCfg" text="Cài đặt" layout_weight="1" h="32" textSize="11sp" />
        <button id="btnHunt" text="Săn quái: BẬT" layout_weight="1" h="32" textSize="11sp" />
      </horizontal>
      <button id="btnToggle" text="BẮT ĐẦU" bg="#22C55E" textColor="#000000" textStyle="bold" h="38" marginTop="4" />
      <text id="txtStatus" text="Đang xin quyền chụp màn hình..." textColor="#93C5FD" textSize="11sp" marginTop="4" />
    </vertical>
  </vertical>
);
win.setPosition(16, 120);
(function () {
  var wx = 0, wy = 0, tx = 0, ty = 0;
  win.title.setOnTouchListener(function (v, ev) {
    switch (ev.getAction()) {
      case ev.ACTION_DOWN:
        tx = ev.getRawX(); ty = ev.getRawY();
        wx = win.getX(); wy = win.getY();
        return true;
      case ev.ACTION_MOVE:
        win.setPosition(Math.round(wx + (ev.getRawX() - tx)), Math.round(wy + (ev.getRawY() - ty)));
        return true;
    }
    return false;
  });
})();

function setXYText(t) {
  if (!state.alive) return;
  try { ui.run(function () { if (state.alive) win.txtXY.setText(t); }); } catch (e) {}
}
function setStatus(msg) {
  if (!state.alive) return;
  try { ui.run(function () { if (state.alive) win.txtStatus.setText(msg); }); } catch (e) {}
}
function refreshLabels() {
  if (!state.alive) return;
  try {
    ui.run(function () {
      if (!state.alive) return;
      win.txtWps.setText("Bãi: " + state.waypointsText);
      win.btnHunt.setText("Săn quái: " + (state.huntMobs ? "BẬT" : "TẮT"));
      win.btnToggle.setText(state.running ? "DỪNG LẠI" : "BẮT ĐẦU");
      win.btnToggle.setBackgroundColor(colors.parseColor(state.running ? "#F59E0B" : "#22C55E"));
    });
  } catch (e) {}
}
refreshLabels();

function shutdownScript() {
  if (!state.alive) return;
  state.alive = false;
  state.running = false;
  try { releaseJoystick(); } catch (e) {}
  try { ui.run(function () { try { win.close(); } catch (e) {} }); } catch (e) {}
  threads.start(function () {
    sleep(80);
    try { engines.myEngine().forceStop(); } catch (e) { exit(); }
  });
}

try {
  events.on("exit", function () {
    state.alive = false;
    state.running = false;
    try { releaseJoystick(); } catch (e) {}
    try { win.close(); } catch (e) {}
  });
} catch (e) {}

win.btnMin.click(function () {
  state.minimized = !state.minimized;
  ui.run(function () {
    win.body.setVisibility(state.minimized ? 8 : 0);
  });
});

win.btnExit.click(function () {
  shutdownScript();
});

win.btnAdd.click(function () {
  if (!state.curPos) return setStatus("Chưa đọc được tọa độ!");
  let cur = state.curPos.x + "," + state.curPos.y;
  state.waypointsText = state.waypointsText.trim() ? state.waypointsText.trim() + "; " + cur : cur;
  saveCfg();
  refreshLabels();
  setStatus("Đã thêm (" + cur + ")");
});

win.btnEdit.click(function () {
  threads.start(function () {
    let ans = dialogs.rawInput("Nhập bãi đá (cách nhau dấu ;)", state.waypointsText);
    if (ans !== null) {
      state.waypointsText = String(ans);
      saveCfg();
      refreshLabels();
      setStatus("Đã lưu danh sách bãi.");
    }
  });
});

win.btnCfg.click(function () {
  threads.start(function () {
    let w = dialogs.rawInput("Thời gian đứng farm mỗi bãi (giây):", String(state.waitSec));
    if (w !== null && Number(w) > 0) state.waitSec = Number(w);
    let t = dialogs.rawInput("Lệch tối đa (ô, nên để 0):", String(state.tol));
    if (t !== null && Number(t) >= 0) state.tol = Number(t);
    let j = dialogs.rawInput("Tâm Joystick (x,y từ 0..1):", state.joyRel.x + "," + state.joyRel.y);
    if (j !== null) {
      let jm = /^([0-9.]+)\s*,\s*([0-9.]+)$/.exec(j.trim());
      if (jm) state.joyRel = { x: Math.max(0.1, Math.min(0.9, Number(jm[1]))), y: Math.max(0.2, Math.min(0.9, Number(jm[2]))) };
    }
    state.centerTile = dialogs.confirm("Bật canh tâm nhanh?", "Tự nhích nhẹ vào giữa ô đất khi tới nơi?");
    saveCfg();
    refreshLabels();
    setStatus("Đã lưu: Đứng " + state.waitSec + "s | Joy " + state.joyRel.x + "," + state.joyRel.y);
  });
});

win.btnHunt.click(function () {
  state.huntMobs = !state.huntMobs;
  saveCfg();
  refreshLabels();
});

win.btnToggle.click(function () {
  if (!state.capReady) return setStatus("Hãy bấm 'Bắt đầu ngay' cấp quyền chụp màn hình trước!");
  state.running = !state.running;
  if (state.running) {
    let wps = parseWaypoints(state.waypointsText);
    if (!wps.length) {
      state.running = false;
      return setStatus("Danh sách tọa độ trống hoặc sai!");
    }
    state.wpIdx = 0;
    state.phase = "move";
    state.centeredKey = "";
    state.huntCooldownUntil = 0;
    state.lastMovePos = null;
    state.lastMoveChangeAt = Date.now();
    setStatus("Bắt đầu tới (" + wps[0].x + "," + wps[0].y + ")...");
  } else {
    state.phase = "idle";
    setStatus("Đã dừng.");
  }
  refreshLabels();
});

threads.start(function () {
  try {
    if (!requestScreenCapture(false)) {
      toast("Chưa cấp quyền chụp màn hình!");
      setStatus("Thiếu quyền chụp màn hình!");
      return;
    }
  } catch (eCap) {
    let capMsg = String(eCap || "");
    if (capMsg.indexOf("ScriptInterruptedException") === -1) {
      console.error("ScreenCap err: " + capMsg);
      setStatus("Lỗi cấp quyền chụp màn hình!");
    }
    return;
  }
  state.capReady = true;
  setStatus("Sẵn sàng! Bấm BẮT ĐẦU để chạy.");

  while (state.alive) {
    try {
      let now = Date.now();
      let img = captureScreen();
      if (!img) {
        sleep(150);
        continue;
      }
      acceptReading(readXYFromImage(img), now);

      if (!state.running) {
        releaseJoystick();
        sleep(250);
        continue;
      }

      if (!state.curPos || now - state.lastGoodAt > 5000) {
        releaseJoystick();
        setStatus("Mất đọc tọa độ >5s (đang chờ...)");
        sleep(300);
        continue;
      }

      let wps = parseWaypoints(state.waypointsText);
      if (!wps.length) {
        releaseJoystick();
        state.running = false;
        refreshLabels();
        continue;
      }
      if (state.wpIdx >= wps.length) state.wpIdx = 0;
      let target = wps[state.wpIdx];

      if (state.huntMobs) {
        if (state.phase === "hunt") {
          let mob = detectMobOnImage(img);
          if (!mob) {
            state.phase = "move";
            state.centeredKey = "";
            state.lastMovePos = null;
            state.lastMoveChangeAt = now;
            setStatus("Xong quái, về bãi (" + target.x + "," + target.y + ")");
            sleep(40);
            continue;
          }
          if (now - state.huntStartedAt > 5500) {
            releaseJoystick();
            state.phase = "move";
            state.huntCooldownUntil = now + 2500;
            state.lastMovePos = null;
            state.lastMoveChangeAt = now;
            setStatus("Hết giờ đuổi quái, về bãi (" + target.x + "," + target.y + ")");
            sleep(60);
            continue;
          }
          if (mob.dist <= 46) {
            releaseJoystick();
            setStatus("Đang đánh quái gần...");
            sleep(260);
          } else {
            setStatus("Đang lao tới quái...");
            if (!holdJoystick(mob.mx - 180, 315 - mob.my, 86, 125)) {
              setStatus("Lỗi cử chỉ! Hãy bật lại Trợ năng.");
              sleep(500);
            } else {
              sleep(15);
            }
          }
          continue;
        } else if (now > state.huntCooldownUntil && now - state.lastMobScanAt >= 280) {
          state.lastMobScanAt = now;
          let mob = detectMobOnImage(img);
          if (mob) {
            state.phase = "hunt";
            state.huntStartedAt = now;
            state.centeredKey = "";
            if (mob.dist <= 46) {
              releaseJoystick();
              setStatus("Thấy quái ngay cạnh, đứng đánh...");
              sleep(260);
            } else {
              setStatus("Phát hiện quái, đang tới...");
              holdJoystick(mob.mx - 180, 315 - mob.my, 86, 125);
              sleep(15);
            }
            continue;
          }
        }
      }

      if (state.phase === "wait") {
        releaseJoystick();
        if (Math.abs(target.x - state.curPos.x) > state.tol || Math.abs(target.y - state.curPos.y) > state.tol) {
          state.phase = "move";
          state.centeredKey = "";
          state.lastMovePos = null;
          state.lastMoveChangeAt = now;
          setStatus("Lệch khỏi (" + target.x + "," + target.y + "), về lại...");
          sleep(60);
          continue;
        }
        let rem = Math.ceil((state.waitUntil - now) / 1000);
        if (rem <= 0) {
          state.wpIdx = (state.wpIdx + 1) % wps.length;
          state.phase = "move";
          state.lastMovePos = null;
          state.lastMoveChangeAt = now;
          let nxt = wps[state.wpIdx];
          setStatus("Đi tới bãi " + (state.wpIdx + 1) + "/" + wps.length + ": (" + nxt.x + "," + nxt.y + ")");
        } else {
          setStatus("Đang farm bãi " + (state.wpIdx + 1) + "/" + wps.length + " (" + rem + "s)");
        }
        sleep(250);
        continue;
      }

      let dx = target.x - state.curPos.x;
      let dy = target.y - state.curPos.y;
      if (Math.abs(dx) <= state.tol && Math.abs(dy) <= state.tol) {
        releaseJoystick();
        let key = target.x + "," + target.y;
        if (state.centerTile && state.tol === 0 && state.centeredKey !== key) {
          state.centeredKey = key;
          if (state.prevPos && (state.prevPos.x !== state.curPos.x || state.prevPos.y !== state.curPos.y)) {
            let ex = sgn(state.curPos.x - state.prevPos.x);
            let ey = sgn(state.curPos.y - state.prevPos.y);
            if (ex !== 0 || ey !== 0) {
              setStatus("Canh tâm (" + target.x + "," + target.y + ")...");
              dragJoystick(ex, ey, 64, 80);
              sleep(150);
            }
          }
        }
        state.phase = "wait";
        state.waitUntil = Date.now() + state.waitSec * 1000;
        setStatus("Đã tới (" + target.x + "," + target.y + "), farm " + state.waitSec + "s");
        sleep(180);
        continue;
      }

      state.centeredKey = "";
      if (!state.lastMovePos || state.lastMovePos.x !== state.curPos.x || state.lastMovePos.y !== state.curPos.y) {
        state.lastMovePos = { x: state.curPos.x, y: state.curPos.y };
        state.lastMoveChangeAt = now;
      } else if (now - state.lastMoveChangeAt > 3000) {
        setStatus("Vướng vật cản (" + state.curPos.x + "," + state.curPos.y + "), lách...");
        dragJoystick(-dy, dx, 76, 220);
        state.lastMoveChangeAt = Date.now();
        sleep(100);
        continue;
      }

      let maxDiff = Math.max(Math.abs(dx), Math.abs(dy));
      let okMove = false;
      if (maxDiff <= 1) {
        setStatus("Áp sát (" + target.x + "," + target.y + ") | (" + state.curPos.x + "," + state.curPos.y + ")");
        okMove = dragJoystick(dx, dy, 62, 75);
        sleep(135);
      } else if (maxDiff === 2) {
        setStatus("Giảm tốc tới (" + target.x + "," + target.y + ") | (" + state.curPos.x + "," + state.curPos.y + ")");
        okMove = holdJoystick(dx, dy, 54, 110);
        sleep(15);
      } else {
        let rad = maxDiff <= 4 ? 72 : 92;
        setStatus("Lướt mượt tới (" + target.x + "," + target.y + ") | (" + state.curPos.x + "," + state.curPos.y + ")");
        okMove = holdJoystick(dx, dy, rad, 135);
        sleep(15);
      }
      if (!okMove) {
        releaseJoystick();
        setStatus("Lỗi không kéo được (kiểm tra Trợ năng)!");
        sleep(600);
      }
    } catch (err) {
      let errMsg = String(err || "");
      if (!state.alive || errMsg.indexOf("ScriptInterruptedException") !== -1 || errMsg.indexOf("InterruptedException") !== -1) {
        break;
      }
      console.error("Loop err: " + errMsg);
      setStatus("Lỗi: " + errMsg);
      sleep(800);
    }
  }
});
