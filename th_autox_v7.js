"auto";

auto.waitFor();

function hypot(a, b) { return Math.sqrt(a * a + b * b); }
function sgn(v) { return v > 0 ? 1 : (v < 0 ? -1 : 0); }
const STORAGE = storages.create("th_autox_v7");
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
  running: false,
  minimized: false,
  joyRel: STORAGE.get("joyRel", { x: 0.535, y: 0.615 }),
  waypointsText: STORAGE.get("waypointsText", "5,-2; 12,-2; 12,5"),
  waitSec: Number(STORAGE.get("waitSec", 8)) || 8,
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

  // Normalize onto 108x28 grid if device resolution differs from 720x1280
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

  // Sample region y=190..990, x=70..650 at 2x downsample (360x640 equivalent)
  let W = 360, H = 640;
  let rx0 = Math.round((35 / W) * vw);
  let ry0 = Math.round((95 / H) * vh);
  let rwFull = Math.round(((325 - 35) / W) * vw);
  let rhFull = Math.round(((495 - 95) / H) * vh);
  let pixels = java.lang.reflect.Array.newInstance(java.lang.Integer.TYPE, rwFull * rhFull);
  bmp.getPixels(pixels, 0, rwFull, rx0, ry0, rwFull, rhFull);

  let sw = 290, sh = 400; // x: 35..324, y: 95..494 in 360x640
  let R = new Array(sw * sh);
  let G = new Array(sw * sh);
  let B = new Array(sw * sh);
  let red = new Array(sw * sh);
  for (let y = 0; y < sh; y++) {
    let py = Math.min(rhFull - 1, Math.floor((y * rhFull) / sh));
    for (let x = 0; x < sw; x++) {
      let px = Math.min(rwFull - 1, Math.floor((x * rwFull) / sw));
      let c = pixels[py * rwFull + px];
      let r = (c >> 16) & 0xff;
      let g = (c >> 8) & 0xff;
      let b = c & 0xff;
      let idx = y * sw + x;
      R[idx] = r;
      G[idx] = g;
      B[idx] = b;
      if (r >= 88 && r <= 215 && g <= 48 && b <= 52 && r > g * 2.2 && r > b * 2.1) {
        red[idx] = 1;
      }
    }
  }

  let visited = new Array(sw * sh);
  let best = null, bestDist = 1e9;
  let cx = 180, cy = 315;

  for (let y = 0; y < sh; y++) {
    let absY = y + 95;
    let x = 0;
    while (x < sw) {
      let absX = x + 35;
      if (absY < 225 && absX > 255) break;
      if (absY > 385 && absX > 290) break;
      if (absX < 60 && absY > 260 && absY < 335) { x++; continue; }
      if (absX < 68 && absY > 435) { x++; continue; }
      let p = y * sw + x;
      if (!visited[p] && red[p]) {
        let x0 = x;
        while (x < sw && red[y * sw + x]) x++;
        let x1 = x - 1;
        let runW = x1 - x0 + 1;
        if (runW >= 10 && runW <= 28) {
          let y1 = y;
          while (y1 + 1 < sh) {
            let cnt = 0;
            for (let xx = x0; xx <= x1; xx++) if (red[(y1 + 1) * sw + xx]) cnt++;
            if (cnt >= runW * 0.6) y1++;
            else break;
          }
          let bh = y1 - y + 1;
          for (let yy = y; yy <= y1; yy++) for (let xx = x0; xx <= x1; xx++) visited[yy * sw + xx] = 1;
          if (bh >= 2 && bh <= 5) {
            let shield = 0;
            let lx0 = Math.max(0, x0 - 10);
            for (let yy = Math.max(0, y - 4); yy <= Math.min(sh - 1, y1 + 4); yy++) {
              for (let xx = lx0; xx <= x0; xx++) {
                let ii = yy * sw + xx;
                if (B[ii] > 110 && B[ii] > R[ii] + 25) shield++;
              }
            }
            let whitePx = 0;
            for (let yy = Math.max(0, y - 13); yy < Math.max(0, y - 3); yy++) {
              for (let xx = x0; xx <= x1; xx++) {
                let ii = yy * sw + xx;
                if (R[ii] > 155 && G[ii] > 155 && B[ii] > 155) whitePx++;
              }
            }
            let darkAbv = 0, darkTot = 0;
            for (let yy = Math.max(0, y - 2); yy < y; yy++) {
              for (let xx = x0; xx <= x1; xx++) {
                let ii = yy * sw + xx;
                darkTot++;
                if (R[ii] < 65 && G[ii] < 65) darkAbv++;
              }
            }
            if (shield < 3 && whitePx >= 4 && darkTot > 0 && darkAbv / darkTot >= 0.35) {
              let mx = (x0 + x1) * 0.5 + 35;
              let my = (y + y1) * 0.5 + 95 + 15;
              let dist = hypot(mx - cx, my - cy);
              if (dist < bestDist) {
                bestDist = dist;
                best = { mx: mx, my: my, dist: dist };
              }
            }
          }
        }
      } else {
        x++;
      }
    }
  }
  return best;
}

function dragJoystick(dx, dy, radiusPx, holdMs) {
  let W = device.width;
  let H = device.height;
  let cx = Math.round(state.joyRel.x * W);
  let cy = Math.round(state.joyRel.y * H);
  let dist = hypot(dx, dy) || 1;
  let ux = dx / dist;
  let uy = -dy / dist;
  let tx = Math.max(10, Math.min(W - 10, Math.round(cx + ux * radiusPx)));
  let ty = Math.max(10, Math.min(H - 10, Math.round(cy + uy * radiusPx)));

  // Build hold oscillation around target so Android PathMeasure keeps joystick pinned at max deflection
  let pts = [[cx, cy], [tx, ty]];
  let laps = Math.max(2, Math.round(holdMs / 35));
  let px = Math.round(-uy * 4);
  let py = Math.round(ux * 4);
  for (let i = 0; i < laps; i++) {
    let s = (i % 2 === 0) ? 1 : -1;
    pts.push([tx + px * s, ty + py * s]);
  }
  pts.push([tx, ty]);
  gesture.apply(null, [holdMs + 30].concat(pts));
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

// Floating UI
let win = floaty.window(
  <vertical bg="#E60F172A" padding="8" w="230">
    <horizontal gravity="center_vertical">
      <text id="title" text="TH Auto XY (Cloud)" textColor="#4ADE80" textSize="13sp" textStyle="bold" layout_weight="1" />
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
  ui.run(function () { win.txtXY.setText(t); });
}
function setStatus(msg) {
  ui.run(function () { win.txtStatus.setText(msg); });
}
function refreshLabels() {
  ui.run(function () {
    win.txtWps.setText("Bãi: " + state.waypointsText);
    win.btnHunt.setText("Săn quái: " + (state.huntMobs ? "BẬT" : "TẮT"));
    win.btnToggle.setText(state.running ? "DỪNG LẠI" : "BẮT ĐẦU");
    win.btnToggle.setBackgroundColor(colors.parseColor(state.running ? "#F59E0B" : "#22C55E"));
  });
}
refreshLabels();

win.btnMin.click(function () {
  state.minimized = !state.minimized;
  ui.run(function () {
    win.body.setVisibility(state.minimized ? 8 : 0);
  });
});

win.btnExit.click(function () {
  state.running = false;
  exit();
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
    state.centerTile = dialogs.confirm("Bật canh tâm nhanh?", "Tự nhích nhẹ vào giữa ô đất khi tới nơi?");
    saveCfg();
    refreshLabels();
    setStatus("Đã lưu: Đứng " + state.waitSec + "s | Lệch " + state.tol);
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

// Request MediaProjection & run main loop on background thread
threads.start(function () {
  if (!requestScreenCapture(false)) {
    toast("Chưa cấp quyền chụp màn hình!");
    setStatus("Thiếu quyền chụp màn hình!");
    return;
  }
  state.capReady = true;
  setStatus("Sẵn sàng! Bấm BẮT ĐẦU để chạy.");

  while (true) {
    let now = Date.now();
    let img = captureScreen();
    acceptReading(readXYFromImage(img), now);

    if (!state.running) {
      sleep(300);
      continue;
    }

    if (!state.curPos || now - state.lastGoodAt > 5000) {
      setStatus("Mất đọc tọa độ >5s (đang chờ...)");
      sleep(350);
      continue;
    }

    let wps = parseWaypoints(state.waypointsText);
    if (!wps.length) {
      state.running = false;
      refreshLabels();
      continue;
    }
    if (state.wpIdx >= wps.length) state.wpIdx = 0;
    let target = wps[state.wpIdx];

    if (state.huntMobs && now - state.lastMobScanAt >= 260) {
      state.lastMobScanAt = now;
      if (state.phase === "hunt") {
        let mob = detectMobOnImage(img);
        if (!mob) {
          state.phase = "move";
          state.centeredKey = "";
          state.lastMovePos = null;
          state.lastMoveChangeAt = now;
          setStatus("Xong quái, về bãi (" + target.x + "," + target.y + ")");
          sleep(120);
          continue;
        }
        if (now - state.huntStartedAt > 5500) {
          state.phase = "move";
          state.huntCooldownUntil = now + 2500;
          state.lastMovePos = null;
          state.lastMoveChangeAt = now;
          setStatus("Hết giờ đuổi quái, về bãi (" + target.x + "," + target.y + ")");
          sleep(120);
          continue;
        }
        if (mob.dist <= 46) {
          setStatus("Đang đánh quái gần...");
          sleep(300);
        } else {
          setStatus("Đang lao tới quái...");
          dragJoystick(mob.mx - 180, 315 - mob.my, 76, 260);
          sleep(120);
        }
        continue;
      } else if (now > state.huntCooldownUntil) {
        let mob = detectMobOnImage(img);
        if (mob) {
          state.phase = "hunt";
          state.huntStartedAt = now;
          state.centeredKey = "";
          if (mob.dist <= 46) {
            setStatus("Thấy quái ngay cạnh, đứng đánh...");
            sleep(300);
          } else {
            setStatus("Phát hiện quái, đang tới...");
            dragJoystick(mob.mx - 180, 315 - mob.my, 76, 260);
            sleep(120);
          }
          continue;
        }
      }
    }

    if (state.phase === "wait") {
      if (Math.abs(target.x - state.curPos.x) > state.tol || Math.abs(target.y - state.curPos.y) > state.tol) {
        state.phase = "move";
        state.centeredKey = "";
        state.lastMovePos = null;
        state.lastMoveChangeAt = now;
        setStatus("Lệch khỏi (" + target.x + "," + target.y + "), về lại...");
        sleep(120);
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
      let key = target.x + "," + target.y;
      if (state.centerTile && state.tol === 0 && state.centeredKey !== key) {
        state.centeredKey = key;
        if (state.prevPos && (state.prevPos.x !== state.curPos.x || state.prevPos.y !== state.curPos.y)) {
          let ex = sgn(state.curPos.x - state.prevPos.x);
          let ey = sgn(state.curPos.y - state.prevPos.y);
          if (ex !== 0 || ey !== 0) {
            setStatus("Canh tâm (" + target.x + "," + target.y + ")...");
            dragJoystick(ex, ey, 54, 65);
            sleep(180);
          }
        }
      }
      state.phase = "wait";
      state.waitUntil = Date.now() + state.waitSec * 1000;
      setStatus("Đã tới (" + target.x + "," + target.y + "), farm " + state.waitSec + "s");
      sleep(200);
      continue;
    }

    state.centeredKey = "";
    if (!state.lastMovePos || state.lastMovePos.x !== state.curPos.x || state.lastMovePos.y !== state.curPos.y) {
      state.lastMovePos = { x: state.curPos.x, y: state.curPos.y };
      state.lastMoveChangeAt = now;
    } else if (now - state.lastMoveChangeAt > 3000) {
      setStatus("Vướng vật cản (" + state.curPos.x + "," + state.curPos.y + "), lách...");
      dragJoystick(-dy, dx, 68, 220);
      state.lastMoveChangeAt = Date.now();
      sleep(180);
      continue;
    }

    let maxDiff = Math.max(Math.abs(dx), Math.abs(dy));
    if (maxDiff <= 2) {
      let holdMs = maxDiff === 1 ? 65 : 100;
      setStatus("Áp sát (" + target.x + "," + target.y + ") | Hiện: (" + state.curPos.x + "," + state.curPos.y + ")");
      dragJoystick(dx, dy, 60, holdMs);
      sleep(170);
    } else {
      let rad = maxDiff <= 4 ? 68 : 88;
      let runMs = maxDiff <= 4 ? 220 : 380;
      setStatus("Chạy tới (" + target.x + "," + target.y + ") | Hiện: (" + state.curPos.x + "," + state.curPos.y + ")");
      dragJoystick(dx, dy, rad, runMs);
      sleep(110);
    }
  }
});
