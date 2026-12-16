// ==UserScript==
// @name         Treasure Hunter Auto XY + Hunt (UmoCloud)
// @namespace    https://app.umocloud.com/
// @version      7.0
// @description  Auto move by X,Y coordinates and hunt Green Zone mobs on UmoCloud H5
// @match        https://app.umocloud.com/h5app/*
// @grant        none
// @run-at       document-idle
// ==/UserScript==

(function () {
  'use strict';
  let manualClosed = false;
  setInterval(() => {
    const v = document.getElementById('remoteVideo');
    const tc = document.getElementById('touchCanvas');
    const ready = !!(v && tc && v.videoWidth > 0);
    if (ready && !window.__umoAuto && !manualClosed) {
      mountUmoAuto();
      if (window.__umoAuto) {
        const origDestroy = window.__umoAuto.destroy;
        window.__umoAuto.destroy = () => {
          manualClosed = true;
          origDestroy();
        };
      }
    } else if (!ready && window.__umoAuto) {
      window.__umoAuto.destroy();
      manualClosed = false;
    } else if (!ready) {
      manualClosed = false;
    }
  }, 1500);

  function mountUmoAuto() {

(function () {
  if (window.__umoAuto) {
    window.__umoAuto.destroy();
    return;
  }

  const STORAGE_KEY = 'umo_th_xy_cfg_v7';
  const OLD_KEYS = ['umo_th_xy_cfg_v6', 'umo_th_xy_cfg_v5', 'umo_th_xy_cfg_v4', 'umo_th_xy_cfg_v3', 'umo_th_xy_cfg_v1'];
  const RAW_TMPLS = {
    '0': ['.###.', '#...#', '#..##', '#.#.#', '##..#', '#...#', '.###.'],
    '1': ['.#.', '##.', '.#.', '.#.', '.#.', '.#.', '###'],
    '2': ['.###.', '#...#', '....#', '...#.', '..#..', '.#...', '#####'],
    '3': ['.###.', '#...#', '....#', '..##.', '....#', '#...#', '.###.'],
    '4': ['...#.', '..##.', '.#.#.', '#..#.', '#..#.', '#####', '...#.'],
    '5': ['#####', '#....', '#....', '####.', '....#', '#...#', '.###.'],
    '6': ['..##.', '.#...', '#....', '#....', '####.', '#...#', '.###.'],
    '7': ['#####', '#...#', '....#', '...#.', '..#..', '..#..', '..#..'],
    '8': ['.###.', '#...#', '#...#', '.###.', '#...#', '#...#', '.###.'],
    '9': ['.###.', '#...#', '#...#', '.####', '....#', '....#', '.###.'],
  };

  const GLYPHS = [];
  for (const ch in RAW_TMPLS) {
    const tmpl = RAW_TMPLS[ch];
    const th = tmpl.length;
    const tw = tmpl[0].length;
    const widths = ch === '1' ? [5, 6, 7] : [9, 10];
    for (const gw of widths) {
      const gh = 14;
      const arr = new Int8Array(gh * gw);
      for (let r = 0; r < th; r++) {
        const ry0 = Math.floor((r * gh) / th);
        const ry1 = Math.max(ry0 + 1, Math.floor(((r + 1) * gh) / th));
        for (let c = 0; c < tw; c++) {
          const cx0 = Math.floor((c * gw) / tw);
          const cx1 = Math.max(cx0 + 1, Math.floor(((c + 1) * gw) / tw));
          const val = tmpl[r][c] === '#' ? 1 : -1;
          for (let yy = ry0; yy < ry1; yy++) {
            for (let xx = cx0; xx < cx1; xx++) arr[yy * gw + xx] = val;
          }
        }
      }
      GLYPHS.push({ ch, gw, gh, arr });
    }
  }
  {
    const gw = 6, gh = 14;
    const arr = new Int8Array(gh * gw).fill(-1);
    for (let yy = 7; yy < 10; yy++) for (let xx = 0; xx < gw; xx++) arr[yy * gw + xx] = 1;
    GLYPHS.push({ ch: '-', gw, gh, arr });
  }
  for (const cw of [3, 4]) {
    const gh = 16;
    const arr = new Int8Array(gh * cw).fill(-1);
    for (let yy = 10; yy < 16; yy++) for (let xx = 0; xx < cw; xx++) arr[yy * cw + xx] = 1;
    GLYPHS.push({ ch: ',', gw: cw, gh, arr });
  }

  const loadCfg = () => {
    try {
      const v7 = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
      if (v7) return v7;
      for (const k of OLD_KEYS) {
        const old = JSON.parse(localStorage.getItem(k) || 'null');
        if (old) return { joyRel: old.joyRel, waypointsText: old.waypointsText, waitSec: old.waitSec, tol: 0, centerTile: true, huntMobs: true };
      }
    } catch (_) {}
    return {};
  };
  const saved = loadCfg();
  const state = {
    running: false,
    joyRel: saved.joyRel || { x: 0.535, y: 0.615 },
    waypointsText: saved.waypointsText || '5,-2; 12,-2; 12,5',
    waitSec: Number(saved.waitSec) > 0 ? Number(saved.waitSec) : 8,
    tol: Number.isFinite(Number(saved.tol)) && Number(saved.tol) >= 0 ? Number(saved.tol) : 0,
    centerTile: saved.centerTile !== false,
    huntMobs: saved.huntMobs !== false,
    curPos: null,
    prevPos: null,
    jumpCand: null,
    jumpCount: 0,
    lastGoodAt: 0,
    wpIdx: 0,
    phase: 'idle',
    waitUntil: 0,
    settleUntil: 0,
    pulseSeq: 0,
    centeredKey: '',
    isDragging: false,
    lastMovePos: null,
    lastMoveChangeAt: 0,
    nudgeUntil: 0,
    lastMobScanAt: 0,
    mobTarget: null,
    huntStartedAt: 0,
    huntCooldownUntil: 0,
    ocrTimer: null,
    loopTimer: null,
  };

  const saveCfg = () => {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          joyRel: state.joyRel,
          waypointsText: state.waypointsText,
          waitSec: state.waitSec,
          tol: state.tol,
          centerTile: state.centerTile,
          huntMobs: state.huntMobs,
        })
      );
    } catch (_) {}
  };

  const getElems = () => ({
    video: document.getElementById('remoteVideo') || document.querySelector('video'),
    touch: document.getElementById('touchCanvas') || document.querySelector('canvas'),
  });

  const capCanvas = document.createElement('canvas');
  const capCtx = capCanvas.getContext('2d', { willReadFrequently: true });
  const mobCanvas = document.createElement('canvas');
  mobCanvas.width = 360;
  mobCanvas.height = 640;
  const mobCtx = mobCanvas.getContext('2d', { willReadFrequently: true });

  function detectMobOnScreen(video) {
    if (!video || !video.videoWidth || !video.videoHeight) return null;
    const W = 360;
    const H = 640;
    mobCtx.drawImage(video, 0, 0, W, H);
    const d = mobCtx.getImageData(0, 0, W, H).data;
    const isRed = (idx) => {
      const r = d[idx], g = d[idx + 1], b = d[idx + 2];
      return r >= 88 && r <= 215 && g <= 48 && b <= 52 && r > g * 2.2 && r > b * 2.1;
    };
    const visited = new Uint8Array(W * H);
    let best = null;
    let bestDist = 1e9;
    const cx = 180;
    const cy = 315;

    for (let y = 95; y < 495; y++) {
      let x = 35;
      while (x < 325) {
        if (y < 225 && x > 255) break;
        if (y > 385 && x > 290) break;
        if (x < 60 && y > 260 && y < 335) { x++; continue; }
        if (x < 68 && y > 435) { x++; continue; }
        const p = y * W + x;
        if (!visited[p] && isRed(p * 4)) {
          const x0 = x;
          while (x < 325 && isRed((y * W + x) * 4)) x++;
          const x1 = x - 1;
          const rw = x1 - x0 + 1;
          if (rw >= 10 && rw <= 28) {
            let y1 = y;
            while (y1 + 1 < 500) {
              let cnt = 0;
              for (let xx = x0; xx <= x1; xx++) if (isRed(((y1 + 1) * W + xx) * 4)) cnt++;
              if (cnt >= rw * 0.6) y1++;
              else break;
            }
            const bh = y1 - y + 1;
            for (let yy = y; yy <= y1; yy++) for (let xx = x0; xx <= x1; xx++) visited[yy * W + xx] = 1;
            if (bh >= 2 && bh <= 5) {
              let shield = 0;
              const lx0 = Math.max(0, x0 - 10);
              for (let yy = Math.max(0, y - 4); yy <= Math.min(H - 1, y1 + 4); yy++) {
                for (let xx = lx0; xx <= x0; xx++) {
                  const ii = (yy * W + xx) * 4;
                  if (d[ii + 2] > 110 && d[ii + 2] > d[ii] + 25) shield++;
                }
              }
              let whitePx = 0;
              for (let yy = Math.max(0, y - 13); yy < Math.max(0, y - 3); yy++) {
                for (let xx = x0; xx <= x1; xx++) {
                  const ii = (yy * W + xx) * 4;
                  if (d[ii] > 155 && d[ii + 1] > 155 && d[ii + 2] > 155) whitePx++;
                }
              }
              let darkAbv = 0, darkTot = 0;
              for (let yy = Math.max(0, y - 2); yy < y; yy++) {
                for (let xx = x0; xx <= x1; xx++) {
                  const ii = (yy * W + xx) * 4;
                  darkTot++;
                  if (d[ii] < 65 && d[ii + 1] < 65) darkAbv++;
                }
              }
              if (shield < 3 && whitePx >= 4 && darkTot > 0 && darkAbv / darkTot >= 0.35) {
                const mx = (x0 + x1) * 0.5;
                const my = (y + y1) * 0.5 + 15;
                const dist = Math.hypot(mx - cx, my - cy);
                if (dist < bestDist) {
                  bestDist = dist;
                  best = { mx, my, dist };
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

  function readXYFromVideo(video) {
    if (!video || !video.videoWidth || !video.videoHeight) return null;
    const vw = video.videoWidth;
    const vh = video.videoHeight;
    const sx = Math.round((602 / 720) * vw);
    const sy = Math.round((198 / 1280) * vh);
    const sw = Math.round((108 / 720) * vw);
    const sh = Math.round((28 / 1280) * vh);
    const w = 108;
    const h = 28;
    if (capCanvas.width !== w || capCanvas.height !== h) {
      capCanvas.width = w;
      capCanvas.height = h;
    }
    capCtx.drawImage(video, sx, sy, sw, sh, 0, 0, w, h);
    const data = capCtx.getImageData(0, 0, w, h).data;
    const mask = new Uint8Array(w * h);
    const rowSums = new Int32Array(h);
    for (let y = 0; y < h; y++) {
      let rs = 0;
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        if (data[i] > 175 && data[i + 1] > 175 && data[i + 2] > 135) {
          mask[y * w + x] = 1;
          rs++;
        }
      }
      rowSums[y] = rs;
    }

    let bestY = 0;
    let bestS = -1;
    for (let y = 0; y <= h - 14; y++) {
      let s = 0;
      for (let k = 0; k < 14; k++) s += rowSums[y + k];
      if (s > bestS) {
        bestS = s;
        bestY = y;
      }
    }
    if (bestS < 10) return null;
    while (bestY < h - 14 && rowSums[bestY] < 2) bestY++;
    const topY = bestY;

    let minX = w;
    let maxX = -1;
    const maxRow = Math.min(h, topY + 16);
    for (let x = 0; x < w; x++) {
      for (let y = topY; y < maxRow; y++) {
        if (mask[y * w + x]) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          break;
        }
      }
    }
    if (maxX < minX) return null;
    const xStart = Math.max(0, minX - 1);
    const xEnd = Math.min(w, maxX + 2);
    const n = xEnd - xStart;

    const colLit = new Int32Array(n);
    for (let i = 0; i < n; i++) {
      let s = 0;
      for (let y = topY; y < maxRow; y++) s += mask[y * w + xStart + i];
      colLit[i] = s;
    }

    const dp = new Float64Array(n + 1).fill(-1e9);
    const backIdx = new Int32Array(n + 1).fill(-1);
    const backCh = new Array(n + 1).fill('');
    dp[0] = 0;

    for (let i = 0; i < n; i++) {
      if (dp[i] < -1e8) continue;
      const scSkip = dp[i] - 2.2 * colLit[i];
      if (scSkip > dp[i + 1]) {
        dp[i + 1] = scSkip;
        backIdx[i + 1] = i;
        backCh[i + 1] = '';
      }
      const ax = xStart + i;
      for (let g = 0; g < GLYPHS.length; g++) {
        const gl = GLYPHS[g];
        const gw = gl.gw;
        if (i + gw > n) continue;
        const gh = gl.gh;
        const arr = gl.arr;
        let sc = 0;
        if (gl.ch === '-') {
          let mid = 0, top = 0, bot = 0, other = 0;
          for (let yy = 0; yy < 14; yy++) {
            const py = topY + yy;
            if (py >= h) continue;
            for (let xx = 0; xx < gw; xx++) {
              if (mask[py * w + ax + xx]) {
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
          sc = mid * 1.8 + (11 * gw - other) * 0.45 - other * 2.0;
        } else {
          if (gl.ch !== ',') {
            let topLit = 0, botLit = 0;
            for (let yy = 0; yy < 5; yy++) {
              const py = topY + yy;
              if (py < h) for (let xx = 0; xx < gw; xx++) topLit += mask[py * w + ax + xx];
            }
            for (let yy = 10; yy < 14; yy++) {
              const py = topY + yy;
              if (py < h) for (let xx = 0; xx < gw; xx++) botLit += mask[py * w + ax + xx];
            }
            if (topLit < 2 || botLit < 2) continue;
          }
          for (let yy = 0; yy < gh; yy++) {
            const py = topY + yy;
            const rowOff = yy * gw;
            for (let xx = 0; xx < gw; xx++) {
              const lit = py < h ? mask[py * w + ax + xx] : 0;
              const exp = arr[rowOff + xx] > 0;
              if (lit) {
                if (gl.ch === ',' && yy < 9) sc -= 2.4;
                else sc += exp ? 1.6 : -1.8;
              } else {
                sc += exp ? -1.1 : 0.4;
              }
            }
          }
          if (gl.ch === ',' && sc < gw * 1.2) continue;
        }
        const cand = dp[i] + sc;
        if (cand > dp[i + gw]) {
          dp[i + gw] = cand;
          backIdx[i + gw] = i;
          backCh[i + gw] = gl.ch;
        }
      }
    }

    let out = '';
    let cur = n;
    while (cur > 0) {
      if (backCh[cur]) out = backCh[cur] + out;
      cur = backIdx[cur];
      if (cur < 0) return null;
    }

    const m = /^(-?\d+),(-?\d+)$/.exec(out);
    if (!m) return null;
    return { x: parseInt(m[1], 10), y: parseInt(m[2], 10), raw: out };
  }

  function fireTouch(tc, type, clientX, clientY, buttons) {
    if (!tc) return;
    try {
      tc.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          pointerId: 1,
          pointerType: 'touch',
          isPrimary: true,
          clientX,
          clientY,
          buttons,
        })
      );
    } catch (_) {}
    try {
      const tMap = { pointerdown: 'touchstart', pointermove: 'touchmove', pointerup: 'touchend' };
      const t = new Touch({
        identifier: 1,
        target: tc,
        clientX,
        clientY,
        pageX: clientX + window.scrollX,
        pageY: clientY + window.scrollY,
      });
      const touches = type === 'pointerup' ? [] : [t];
      tc.dispatchEvent(
        new TouchEvent(tMap[type], {
          bubbles: true,
          cancelable: true,
          touches,
          targetTouches: touches,
          changedTouches: [t],
        })
      );
    } catch (_) {}
    try {
      const mMap = { pointerdown: 'mousedown', pointermove: 'mousemove', pointerup: 'mouseup' };
      tc.dispatchEvent(
        new MouseEvent(mMap[type], {
          bubbles: true,
          cancelable: true,
          clientX,
          clientY,
          buttons,
        })
      );
    } catch (_) {}
  }

  function releaseJoy() {
    state.pulseSeq++;
    if (!state.isDragging) return;
    const { touch } = getElems();
    if (touch) {
      const tr = touch.getBoundingClientRect();
      fireTouch(touch, 'pointerup', tr.left + tr.width * state.joyRel.x, tr.top + tr.height * state.joyRel.y, 0);
    }
    state.isDragging = false;
  }

  function steerJoy(dx, dy, radius) {
    const { touch } = getElems();
    if (!touch) return;
    const tr = touch.getBoundingClientRect();
    const cx = tr.left + tr.width * state.joyRel.x;
    const cy = tr.top + tr.height * state.joyRel.y;
    const dist = Math.hypot(dx, dy) || 1;
    const tx = cx + (dx / dist) * radius;
    const ty = cy - (dy / dist) * radius;
    if (!state.isDragging) {
      fireTouch(touch, 'pointerdown', cx, cy, 1);
      state.isDragging = true;
    }
    fireTouch(touch, 'pointermove', tx, ty, 1);
  }

  async function pulseJoy(dx, dy, radius, holdMs, settleMs) {
    const { touch } = getElems();
    if (!touch) return;
    releaseJoy();
    const seq = ++state.pulseSeq;
    state.settleUntil = Date.now() + 20 + holdMs + settleMs;
    const tr = touch.getBoundingClientRect();
    const cx = tr.left + tr.width * state.joyRel.x;
    const cy = tr.top + tr.height * state.joyRel.y;
    const dist = Math.hypot(dx, dy) || 1;
    const tx = cx + (dx / dist) * radius;
    const ty = cy - (dy / dist) * radius;
    fireTouch(touch, 'pointerdown', cx, cy, 1);
    state.isDragging = true;
    await new Promise((r) => setTimeout(r, 20));
    if (seq !== state.pulseSeq || !state.running) return;
    const steps = Math.max(2, Math.round(holdMs / 30));
    for (let s = 0; s < steps; s++) {
      if (seq !== state.pulseSeq || !state.running) return;
      fireTouch(touch, 'pointermove', tx, ty, 1);
      await new Promise((r) => setTimeout(r, holdMs / steps));
    }
    if (seq !== state.pulseSeq) return;
    fireTouch(touch, 'pointerup', tx, ty, 0);
    state.isDragging = false;
  }

  function parseWaypoints(txt) {
    return txt
      .split(/[;\n]+/)
      .map((s) => s.trim())
      .filter(Boolean)
      .map((s) => {
        const m = /^(-?\d+)\s*,\s*(-?\d+)$/.exec(s);
        return m ? { x: parseInt(m[1], 10), y: parseInt(m[2], 10) } : null;
      })
      .filter(Boolean);
  }

  const panel = document.createElement('div');
  Object.assign(panel.style, {
    position: 'fixed',
    top: '56px',
    left: '8px',
    zIndex: '2147483647',
    background: 'rgba(15, 23, 42, 0.93)',
    color: '#f8fafc',
    padding: '10px',
    borderRadius: '10px',
    font: '12px/1.35 system-ui, sans-serif',
    width: '250px',
    boxShadow: '0 6px 20px rgba(0,0,0,0.5)',
    border: '1px solid rgba(148,163,184,0.3)',
  });
  panel.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
      <b style="color:#4ade80">TH Auto XY v7 (+Săn quái)</b>
      <div>
        <button id="umoMin" style="background:#334155;color:#fff;border:0;border-radius:4px;padding:2px 6px;margin-right:4px">_</button>
        <button id="umoClose" style="background:#ef4444;color:#fff;border:0;border-radius:4px;padding:2px 6px">X</button>
      </div>
    </div>
    <div id="umoBody">
      <div style="margin-bottom:6px">Tọa độ: <b id="umoXY" style="color:#fde047">--,--</b></div>
      <div style="margin-bottom:4px">Bãi đá (cách nhau dấu <code>;</code>):</div>
      <textarea id="umoWps" rows="2" style="width:100%;box-sizing:border-box;background:#1e293b;color:#fff;border:1px solid #475569;border-radius:6px;padding:4px;font-size:12px"></textarea>
      <div style="display:flex;gap:4px;margin:6px 0">
        <button id="umoAddCur" style="flex:1;background:#0ea5e9;color:#fff;border:0;border-radius:6px;padding:5px;font-weight:600">+ Lấy tọa độ này</button>
        <button id="umoPickJoy" style="background:#64748b;color:#fff;border:0;border-radius:6px;padding:5px">Tâm Joy</button>
      </div>
      <div style="display:flex;gap:6px;margin-bottom:6px;align-items:center">
        <label>Đứng(s): <input id="umoWait" type="number" min="1" max="120" style="width:40px;background:#1e293b;color:#fff;border:1px solid #475569;border-radius:4px;padding:2px"></label>
        <label>Lệch(ô): <input id="umoTol" type="number" min="0" max="5" style="width:34px;background:#1e293b;color:#fff;border:1px solid #475569;border-radius:4px;padding:2px"></label>
      </div>
      <label style="display:flex;align-items:center;gap:6px;margin-bottom:4px;cursor:pointer">
        <input id="umoCenter" type="checkbox"> Canh tâm nhanh (1 nhịp)
      </label>
      <label style="display:flex;align-items:center;gap:6px;margin-bottom:8px;cursor:pointer">
        <input id="umoHunt" type="checkbox"> Săn 7 quái vùng xanh quanh đây
      </label>
      <button id="umoToggle" style="width:100%;background:#22c55e;color:#000;border:0;border-radius:6px;padding:7px;font-weight:700;font-size:13px">BẮT ĐẦU</button>
      <div id="umoStatus" style="margin-top:6px;color:#93c5fd;min-height:16px">Sẵn sàng (v7).</div>
    </div>
  `;
  document.body.appendChild(panel);

  const $ = (id) => panel.querySelector(id);
  $('#umoWps').value = state.waypointsText;
  $('#umoWait').value = String(state.waitSec);
  $('#umoTol').value = String(state.tol);
  $('#umoCenter').checked = state.centerTile;
  $('#umoHunt').checked = state.huntMobs;

  const setStatus = (msg) => {
    $('#umoStatus').textContent = msg;
  };

  $('#umoMin').onclick = () => {
    const b = $('#umoBody');
    b.style.display = b.style.display === 'none' ? 'block' : 'none';
  };

  $('#umoClose').onclick = () => window.__umoAuto.destroy();

  $('#umoAddCur').onclick = () => {
    const pos = readXYFromVideo(getElems().video) || state.curPos;
    if (!pos) return setStatus('Chưa đọc được tọa độ hiện tại.');
    const cur = `${pos.x},${pos.y}`;
    const v = $('#umoWps').value.trim();
    $('#umoWps').value = v ? `${v}; ${cur}` : cur;
    state.waypointsText = $('#umoWps').value;
    saveCfg();
    setStatus(`Đã thêm (${cur})`);
  };

  $('#umoPickJoy').onclick = () => {
    const { touch } = getElems();
    if (!touch) return setStatus('Không thấy touchCanvas.');
    setStatus('Chạm 1 cái vào TÂM JOYSTICK...');
    const pick = (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      window.removeEventListener('pointerdown', pick, true);
      const tr = touch.getBoundingClientRect();
      state.joyRel = {
        x: Math.max(0.05, Math.min(0.95, (ev.clientX - tr.left) / tr.width)),
        y: Math.max(0.05, Math.min(0.95, (ev.clientY - tr.top) / tr.height)),
      };
      saveCfg();
      setStatus(`Đã lưu tâm Joy (${Math.round(state.joyRel.x * 100)}%, ${Math.round(state.joyRel.y * 100)}%)`);
    };
    window.addEventListener('pointerdown', pick, true);
  };

  const stopRun = (msg) => {
    state.running = false;
    state.phase = 'idle';
    state.settleUntil = 0;
    state.centeredKey = '';
    state.mobTarget = null;
    releaseJoy();
    $('#umoToggle').textContent = 'BẮT ĐẦU';
    $('#umoToggle').style.background = '#22c55e';
    $('#umoToggle').style.color = '#000';
    if (msg) setStatus(msg);
  };

  $('#umoToggle').onclick = () => {
    if (state.running) {
      stopRun('Đã dừng.');
      return;
    }
    state.waypointsText = $('#umoWps').value;
    state.waitSec = Math.max(1, Number($('#umoWait').value) || 8);
    const tolVal = Number($('#umoTol').value);
    state.tol = Number.isFinite(tolVal) && tolVal >= 0 ? tolVal : 0;
    state.centerTile = $('#umoCenter').checked;
    state.huntMobs = $('#umoHunt').checked;
    saveCfg();
    const wps = parseWaypoints(state.waypointsText);
    if (!wps.length) return setStatus('Danh sách tọa độ trống hoặc sai định dạng!');
    state.running = true;
    state.wpIdx = 0;
    state.phase = 'move';
    state.settleUntil = 0;
    state.centeredKey = '';
    state.mobTarget = null;
    state.huntCooldownUntil = 0;
    state.prevPos = null;
    state.jumpCand = null;
    state.jumpCount = 0;
    state.lastMovePos = null;
    state.lastMoveChangeAt = Date.now();
    $('#umoToggle').textContent = 'DỪNG LẠI';
    $('#umoToggle').style.background = '#f59e0b';
    $('#umoToggle').style.color = '#000';
    setStatus(`Bắt đầu đi tới (${wps[0].x},${wps[0].y})...`);
  };

  function acceptReading(fresh, now) {
    if (!fresh) return;
    if (state.curPos && (Math.abs(fresh.x - state.curPos.x) > 12 || Math.abs(fresh.y - state.curPos.y) > 12)) {
      if (state.jumpCand && state.jumpCand.x === fresh.x && state.jumpCand.y === fresh.y) {
        state.jumpCount++;
      } else {
        state.jumpCand = { x: fresh.x, y: fresh.y };
        state.jumpCount = 1;
      }
      if (state.jumpCount < 3) return;
    }
    state.jumpCand = null;
    state.jumpCount = 0;
    if (!state.curPos || state.curPos.x !== fresh.x || state.curPos.y !== fresh.y) {
      if (state.curPos) state.prevPos = { x: state.curPos.x, y: state.curPos.y };
    }
    state.curPos = fresh;
    state.lastGoodAt = now;
    $('#umoXY').textContent = `${fresh.x},${fresh.y}`;
  }

  state.ocrTimer = setInterval(() => {
    if (state.running) return;
    acceptReading(readXYFromVideo(getElems().video), Date.now());
  }, 250);

  state.loopTimer = setInterval(() => {
    if (!state.running) return;
    const now = Date.now();
    const { video } = getElems();
    acceptReading(readXYFromVideo(video), now);

    if (!state.curPos || now - state.lastGoodAt > 5000) {
      releaseJoy();
      setStatus('Mất đọc tọa độ >5s (đang chờ hiện lại...)');
      return;
    }

    const wps = parseWaypoints(state.waypointsText);
    if (!wps.length) {
      stopRun('Không có tọa độ hợp lệ.');
      return;
    }
    if (state.wpIdx >= wps.length) state.wpIdx = 0;
    const target = wps[state.wpIdx];

    if (now < state.nudgeUntil || now < state.settleUntil) return;

    if (state.huntMobs && now - state.lastMobScanAt >= 260) {
      state.lastMobScanAt = now;
      if (state.phase === 'hunt') {
        const mob = detectMobOnScreen(video);
        if (!mob) {
          releaseJoy();
          state.phase = 'move';
          state.mobTarget = null;
          state.centeredKey = '';
          state.lastMovePos = null;
          state.lastMoveChangeAt = now;
          setStatus(`Đã xử xong quái, về bãi (${target.x},${target.y})`);
          return;
        }
        if (now - state.huntStartedAt > 5500) {
          releaseJoy();
          state.phase = 'move';
          state.mobTarget = null;
          state.huntCooldownUntil = now + 2500;
          state.lastMovePos = null;
          state.lastMoveChangeAt = now;
          setStatus(`Hết giờ đuổi quái, quay lại bãi (${target.x},${target.y})`);
          return;
        }
        if (mob.dist <= 46) {
          releaseJoy();
          setStatus('Đang đánh quái gần...');
        } else {
          steerJoy(mob.mx - 180, 315 - mob.my, 38);
          setStatus('Đang lao tới quái...');
        }
        return;
      } else if (now > state.huntCooldownUntil) {
        const mob = detectMobOnScreen(video);
        if (mob) {
          state.phase = 'hunt';
          state.mobTarget = mob;
          state.huntStartedAt = now;
          state.centeredKey = '';
          if (mob.dist <= 46) {
            releaseJoy();
            setStatus('Thấy quái ngay cạnh, đứng đánh...');
          } else {
            steerJoy(mob.mx - 180, 315 - mob.my, 38);
            setStatus('Phát hiện quái vùng xanh, đang tới...');
          }
          return;
        }
      }
    } else if (state.phase === 'hunt') {
      return;
    }

    if (state.phase === 'wait') {
      releaseJoy();
      if (Math.abs(target.x - state.curPos.x) > state.tol || Math.abs(target.y - state.curPos.y) > state.tol) {
        state.phase = 'move';
        state.centeredKey = '';
        state.lastMovePos = null;
        state.lastMoveChangeAt = now;
        setStatus(`Lệch khỏi (${target.x},${target.y}), về lại...`);
        return;
      }
      const rem = Math.ceil((state.waitUntil - now) / 1000);
      if (rem <= 0) {
        state.wpIdx = (state.wpIdx + 1) % wps.length;
        state.phase = 'move';
        state.lastMovePos = null;
        state.lastMoveChangeAt = now;
        const nxt = wps[state.wpIdx];
        setStatus(`Đi tới bãi ${state.wpIdx + 1}/${wps.length}: (${nxt.x},${nxt.y})`);
      } else {
        setStatus(`Đang farm bãi ${state.wpIdx + 1}/${wps.length} (${rem}s)`);
      }
      return;
    }

    const dx = target.x - state.curPos.x;
    const dy = target.y - state.curPos.y;
    if (Math.abs(dx) <= state.tol && Math.abs(dy) <= state.tol) {
      releaseJoy();
      const key = `${target.x},${target.y}`;
      if (state.centerTile && state.tol === 0 && state.centeredKey !== key) {
        state.centeredKey = key;
        if (state.prevPos && (state.prevPos.x !== state.curPos.x || state.prevPos.y !== state.curPos.y)) {
          const ex = Math.sign(state.curPos.x - state.prevPos.x);
          const ey = Math.sign(state.curPos.y - state.prevPos.y);
          if (ex !== 0 || ey !== 0) {
            pulseJoy(ex, ey, 26, 55, 190);
            state.phase = 'wait';
            state.waitUntil = Date.now() + 265 + state.waitSec * 1000;
            setStatus(`Canh tâm (${target.x},${target.y}), farm ${state.waitSec}s`);
            return;
          }
        }
      }
      state.phase = 'wait';
      state.waitUntil = now + state.waitSec * 1000;
      setStatus(`Đã tới (${state.curPos.x},${state.curPos.y}), farm ${state.waitSec}s`);
      return;
    }

    state.centeredKey = '';
    if (
      !state.lastMovePos ||
      state.lastMovePos.x !== state.curPos.x ||
      state.lastMovePos.y !== state.curPos.y
    ) {
      state.lastMovePos = { x: state.curPos.x, y: state.curPos.y };
      state.lastMoveChangeAt = now;
    } else if (now - state.lastMoveChangeAt > 3000) {
      releaseJoy();
      state.nudgeUntil = now + 420;
      pulseJoy(-dy, dx, 34, 220, 170);
      state.lastMoveChangeAt = now;
      setStatus(`Có vật cản gần (${state.curPos.x},${state.curPos.y}), lách nhanh...`);
      return;
    }

    const maxDiff = Math.max(Math.abs(dx), Math.abs(dy));
    if (maxDiff <= 2) {
      const holdMs = maxDiff === 1 ? 60 : 95;
      pulseJoy(dx, dy, 30, holdMs, 170);
      setStatus(`Áp sát ${state.wpIdx + 1}: (${target.x},${target.y}) | Hiện: (${state.curPos.x},${state.curPos.y})`);
      return;
    }

    const rad = maxDiff <= 4 ? 34 : 44;
    steerJoy(dx, dy, rad);
    setStatus(`Chạy tới bãi ${state.wpIdx + 1}: (${target.x},${target.y}) | Hiện: (${state.curPos.x},${state.curPos.y})`);
  }, 85);

  window.__umoAuto = {
    readNow: () => readXYFromVideo(getElems().video),
    scanMob: () => detectMobOnScreen(getElems().video),
    destroy: () => {
      stopRun();
      clearInterval(state.ocrTimer);
      clearInterval(state.loopTimer);
      panel.remove();
      delete window.__umoAuto;
    },
  };
})();

  }
})();
