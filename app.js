// ติดตามความแล้งเชิงพื้นที่ (จังหวัด / ลุ่มน้ำหลัก / ลุ่มน้ำย่อย)
// - แผนที่ Windy (iframe embed, ชั้นความแล้ง CzechGlobe) + เส้นขอบเขตวาดทับด้วย SVG
// - ลิงก์ Zoom Earth ที่ตำแหน่งเดียวกัน (Zoom Earth ห้ามฝัง iframe)
// - ดัชนีความแล้งจาก NASA POWER รายวัน (ฝน + ความชื้นในดิน) เฉลี่ยถ่วงพื้นที่ช่องกริดในขอบเขต
(function () {
  'use strict';
  const B = window.BOUNDARIES;
  const $ = (id) => document.getElementById(id);
  const KIND_LABEL = { province: 'จังหวัด', main: 'ลุ่มน้ำหลัก', sub: 'ลุ่มน้ำย่อย' };
  const PALETTE = ['#e03131', '#1c7ed6', '#f08c00', '#2f9e44', '#ae3ec9', '#0ca678', '#d6336c', '#5c7cfa', '#e8590c', '#66a80f'];
  const fmt = (v, d = 1) => (v == null || !isFinite(v) ? '–' : v.toLocaleString('th-TH', { minimumFractionDigits: d, maximumFractionDigits: d }));
  const fmtS = (v, d = 2) => (v == null || !isFinite(v) ? '–' : (v > 0 ? '+' : '') + fmt(v, d));
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  // ---------- วันที่ ----------
  const DAY = 864e5;
  const today = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
  const dnum = (d) => Math.round(Date.parse(d + 'T00:00:00Z') / DAY); // วันนับจาก 1970-01-01
  const dstr = (n) => new Date(n * DAY).toISOString().slice(0, 10);
  const thDate = (d, long) => new Date(d + 'T00:00:00Z').toLocaleDateString('th-TH', long ? { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' } : { day: 'numeric', month: 'short', timeZone: 'UTC' });
  const isLeap = (y) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  // วันเดียวกัน (เดือน-วัน) ในปี y — 29 ก.พ. ในปีปกติใช้ 28 ก.พ.
  const sameDay = (d, y) => { let md = d.slice(5); if (md === '02-29' && !isLeap(y)) md = '02-28'; return dnum(`${y}-${md}`); };

  // ---------- เตรียมข้อมูลขอบเขต ----------
  function ringArea(r) { let s = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) s += (r[j][0] - r[i][0]) * (r[j][1] + r[i][1]); return s / 2; }
  const AREAS = [];
  const byId = new Map();
  for (const kind of ['province', 'main', 'sub']) {
    for (const f of B[kind]) {
      let x0 = 180, y0 = 90, x1 = -180, y1 = -90, big = null, bigA = 0, aDeg = 0;
      for (const poly of f.polys) {
        poly.forEach((ring, k) => {
          for (const [x, y] of ring) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
          const A = Math.abs(ringArea(ring));
          aDeg += k ? -A : A;
          if (!k && A > bigA) { bigA = A; big = ring; }
        });
      }
      const latc = (y0 + y1) / 2;
      const km2 = f.km2 || aDeg * 111.32 * 111.32 * Math.cos((latc * Math.PI) / 180);
      const a = { ...f, kind, km2, bbox: [x0, y0, x1, y1], label: labelPoint(big) };
      a.search = [a.name, a.en, a.code, a.parent, KIND_LABEL[kind]].filter(Boolean).join(' ').toLowerCase();
      AREAS.push(a); byId.set(a.id, a);
    }
  }
  function labelPoint(ring) {
    let y0 = 90, y1 = -90; for (const [, y] of ring) { if (y < y0) y0 = y; if (y > y1) y1 = y; }
    const y = (y0 + y1) / 2, xs = [];
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i], [xj, yj] = ring[j];
      if ((yi > y) !== (yj > y)) xs.push(xi + ((y - yi) / (yj - yi)) * (xj - xi));
    }
    xs.sort((a, b) => a - b);
    let best = 0, bx = ring[0][0];
    for (let i = 0; i + 1 < xs.length; i += 2) if (xs[i + 1] - xs[i] > best) { best = xs[i + 1] - xs[i]; bx = (xs[i] + xs[i + 1]) / 2; }
    return [bx, y];
  }
  function inside(a, x, y) {
    const [x0, y0, x1, y1] = a.bbox;
    if (x < x0 || x > x1 || y < y0 || y > y1) return false;
    let c = false;
    for (const poly of a.polys) for (const r of poly) {
      for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
        const [xi, yi] = r[i], [xj, yj] = r[j];
        if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
      }
    }
    return c;
  }
  // ช่องกริด NASA POWER (MERRA-2/GEOS-IT 0.5° × 0.625°, จุดกลางช่องอยู่ที่ผลคูณของระยะกริด)
  // น้ำหนัก = สัดส่วนพื้นที่ขอบเขตที่ตกในช่องนั้น (นับจากจุดตัวอย่างละเอียดภายในขอบเขต)
  const DX = 0.625, DY = 0.5;
  function cellsOf(a) {
    if (a.cells) return a.cells;
    const [x0, y0, x1, y1] = a.bbox;
    const aDeg = a.km2 / (111.32 * 111.32 * Math.cos((((y0 + y1) / 2) * Math.PI) / 180));
    const s = Math.min(DY / 5, Math.max(0.004, Math.sqrt(aDeg / 6000)));
    const cnt = new Map(); let n = 0;
    const key = (x, y) => `${(Math.round(y / DY) * DY).toFixed(3)},${(Math.round(x / DX) * DX).toFixed(3)}`;
    for (let x = x0 + s / 2; x < x1; x += s) for (let y = y0 + s / 2; y < y1; y += s) {
      if (!inside(a, x, y)) continue;
      const k = key(x, y); cnt.set(k, (cnt.get(k) || 0) + 1); n++;
    }
    if (!n) { cnt.set(key(a.label[0], a.label[1]), 1); n = 1; }
    return (a.cells = [...cnt].map(([k, c]) => { const [lat, lon] = k.split(',').map(Number); return { k, lat, lon, w: c / n }; }));
  }

  // ---------- ระดับความแล้ง ----------
  const IDX = {
    spi: {
      name: 'SPI', d: 2, sign: true,
      cls: [[-2, '#7f0000', 'แล้งรุนแรงมาก'], [-1.5, '#d9480f', 'แล้งรุนแรง'], [-1, '#f59f00', 'แล้งปานกลาง'], [-0.5, '#ffd43b', 'แล้งเล็กน้อย'],
        [0.5, '#dee2e6', 'ใกล้เคียงปกติ'], [1, '#a5d8ff', 'ชื้นเล็กน้อย'], [1.5, '#4dabf7', 'ชื้นปานกลาง'], [2, '#1971c2', 'ชื้นมาก'], [Infinity, '#0b3d91', 'ชื้นมากที่สุด']],
    },
    pct: {
      name: 'เปอร์เซ็นไทล์', d: 0, unit: '',
      cls: [[2, '#730000', 'D4 แล้งรุนแรงพิเศษ'], [5, '#e60000', 'D3 แล้งรุนแรงมาก'], [10, '#ff8c00', 'D2 แล้งรุนแรง'], [20, '#fcc419', 'D1 แล้งปานกลาง'], [30, '#ffec99', 'D0 แห้งผิดปกติ'],
        [70, '#dee2e6', 'ปกติ'], [90, '#74c0fc', 'ชื้นกว่าปกติ'], [Infinity, '#1971c2', 'ชื้นมาก']],
    },
    pon: {
      name: '% ของค่าปกติ', d: 0, unit: '%',
      cls: [[25, '#7f0000', 'ฝนน้อยมากที่สุด'], [50, '#d9480f', 'ฝนน้อยมาก'], [75, '#f59f00', 'ฝนน้อย'], [90, '#ffd43b', 'ฝนต่ำกว่าปกติเล็กน้อย'],
        [110, '#dee2e6', 'ใกล้เคียงปกติ'], [150, '#74c0fc', 'ฝนมากกว่าปกติ'], [Infinity, '#1971c2', 'ฝนมากกว่าปกติมาก']],
    },
  };
  // ขอบเขตใช้ "≤" สำหรับฝั่งแห้ง และ "<" สำหรับฝั่งชื้น
  function classOf(type, v) {
    if (v == null || !isFinite(v)) return null;
    const c = IDX[type].cls;
    for (let i = 0; i < c.length; i++) {
      const lim = c[i][0], wetSide = type === 'spi' ? lim > 0 : type === 'pct' ? lim > 50 : lim > 100;
      if (wetSide ? v < lim : v <= lim) return { color: c[i][1], name: c[i][2] };
    }
    return { color: c[c.length - 1][1], name: c[c.length - 1][2] };
  }
  const MAP_IDX = { om40: ['pct', 'p40'], om100: ['pct', 'p100'], spi: ['spi', 'spi'], pctRoot: ['pct', 'pctRoot'], pctTop: ['pct', 'pctTop'], pon: ['pon', 'pon'] };
  const mapIdx = () => MAP_IDX[$('map-idx').value];
  const mapVal = (r) => (r ? r[mapIdx()[1]] : null);
  const badge = (type, v, unit) => { const c = classOf(type, v); return c ? `<span class="badge" style="--c:${c.color}" title="${esc(c.name)}">${type === 'spi' ? fmtS(v) : fmt(v, IDX[type].d) + (unit ?? IDX[type].unit ?? '')}</span>` : '<span class="badge none">–</span>'; };

  // ---------- สถานะ ----------
  const state = { kind: 'province', q: '', selected: [], active: null, view: null };
  const colorOf = (id) => PALETTE[state.selected.indexOf(id) % PALETTE.length];
  const results = new Map(); // id -> ผลประเมิน ณ วันที่เลือก

  // ---------- แผนที่ Windy ----------
  const TILE = 256;
  const wrap = $('vt-wrap'), frame = $('vt-frame'), svg = $('vt-boundary'), shield = $('vt-shield'), tip = $('vt-tip');
  const layerSel = $('wd-layer'), lockBtn = $('wd-lock');
  const PRODUCT = (ov) => (/^(drought|moistureAnom|soilMoisture)/.test(ov) ? 'drought' : /^(fwi|dfm)/.test(ov) ? 'fireDanger' : 'ecmwf');

  function project(lon, lat, z) {
    const s = TILE * 2 ** z, sin = Math.sin((lat * Math.PI) / 180);
    return [((lon + 180) / 360) * s, (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * s];
  }
  function unproject(x, y, z) {
    const s = TILE * 2 ** z;
    return [(x / s) * 360 - 180, (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / s))) * 180) / Math.PI];
  }
  // เว้นขอบ: โลโก้/ปุ่ม Windy (บน) แถบวันที่และแถบสี (ล่าง)
  const VIEW_PAD = { l: 20, r: 50, t: 40, b: 125 };
  function fitView(bbox, pad = VIEW_PAD) {
    const w = wrap.clientWidth || 900, h = wrap.clientHeight || 560;
    const aw = w - pad.l - pad.r, ah = h - pad.t - pad.b;
    let z = 3;
    for (let t = 11; t >= 3; t--) {
      const [ax, ay] = project(bbox[0], bbox[3], t), [bx, by] = project(bbox[2], bbox[1], t);
      if (bx - ax <= aw && by - ay <= ah) { z = t; break; }
    }
    const [ax, ay] = project(bbox[0], bbox[3], z), [bx, by] = project(bbox[2], bbox[1], z);
    const offX = (pad.l + w - pad.r) / 2 - w / 2, offY = (pad.t + h - pad.b) / 2 - h / 2;
    const [lon, lat] = unproject((ax + bx) / 2 - offX, (ay + by) / 2 - offY, z);
    return { lat: +lat.toFixed(4), lon: +lon.toFixed(4), zoom: z };
  }
  const unionBBox = (ids) => ids.map((id) => byId.get(id).bbox).reduce((u, b) => [Math.min(u[0], b[0]), Math.min(u[1], b[1]), Math.max(u[2], b[2]), Math.max(u[3], b[3])]);
  const THAILAND = [97.35, 5.6, 105.64, 20.47];

  function frameSrc() {
    const v = state.view, ov = layerSel.value;
    const q = new URLSearchParams({
      type: 'map', location: 'coordinates', metricRain: 'mm', metricTemp: '°C', metricWind: 'km/h',
      zoom: v.zoom, overlay: ov, product: PRODUCT(ov), level: 'surface', lat: v.lat, lon: v.lon,
      width: wrap.clientWidth, height: wrap.clientHeight, message: 'true', calendar: 'now', radarRange: '-1',
    });
    return `https://embed.windy.com/embed2.html?${q}`;
  }
  function updateLinks() {
    const v = state.view; if (!v) return;
    $('wd-open').href = `https://www.windy.com/?${layerSel.value},${v.lat},${v.lon},${v.zoom}`;
    const ov = $('ze-fires').checked ? '/overlays=fires' : '';
    $('ze-open').href = `https://zoom.earth/maps/${$('ze-layer').value}/#view=${v.lat},${v.lon},${v.zoom}z${ov}`;
  }
  const reload = () => { frame.src = frameSrc(); updateLinks(); };
  function setView(bbox) {
    const v = fitView(bbox);
    const same = state.view && v.lat === state.view.lat && v.lon === state.view.lon && v.zoom === state.view.zoom;
    state.view = v; pathCache.clear();
    if (!same || !frame.src) reload();
    draw();
  }
  const fitSelection = () => setView(state.selected.length ? unionBBox(state.selected) : THAILAND);

  const pathCache = new Map();
  function toPx(lon, lat) {
    const w = wrap.clientWidth, h = wrap.clientHeight, v = state.view;
    const [cx, cy] = project(v.lon, v.lat, v.zoom), [x, y] = project(lon, lat, v.zoom);
    return [x - cx + w / 2, y - cy + h / 2];
  }
  function pathOf(a) {
    let d = pathCache.get(a.id);
    if (d) return d;
    const w = wrap.clientWidth, h = wrap.clientHeight, v = state.view;
    const [cx, cy] = project(v.lon, v.lat, v.zoom), ox = w / 2 - cx, oy = h / 2 - cy;
    d = a.polys.map((poly) => poly.map((ring) => {
      let s = '', px = NaN, py = NaN;
      for (let i = 0; i < ring.length; i++) {
        const [x, y] = project(ring[i][0], ring[i][1], v.zoom);
        const X = Math.round((x + ox) * 2) / 2, Y = Math.round((y + oy) * 2) / 2;
        if (X === px && Y === py) continue;
        s += (s ? 'L' : 'M') + X + ' ' + Y; px = X; py = Y;
      }
      return s + 'Z';
    }).join('')).join('');
    pathCache.set(a.id, d);
    return d;
  }
  const ctxOn = { province: true, main: false, sub: false };
  function draw() {
    const w = wrap.clientWidth, h = wrap.clientHeight;
    if (!w || !h || !state.view) return;
    svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    let out = '';
    // ระบายสีพื้นที่ที่คำนวณแล้วตามดัชนีที่เลือก (พื้นที่เล็กวาดทีหลังให้อยู่บน)
    if ($('show-fill').checked) {
      const [type] = mapIdx();
      const ids = [...results.keys()].sort((a, b) => byId.get(b).km2 - byId.get(a).km2);
      out += '<g class="fill">' + ids.map((id) => {
        const c = classOf(type, mapVal(results.get(id)));
        return c ? `<path d="${pathOf(byId.get(id))}" fill="${c.color}" fill-rule="evenodd"/>` : '';
      }).join('') + '</g>';
    }
    for (const kind of ['province', 'main', 'sub']) {
      if (!ctxOn[kind]) continue;
      out += `<g class="ctx ${kind}">${AREAS.filter((a) => a.kind === kind).map((a) => `<path d="${pathOf(a)}"/>`).join('')}</g>`;
    }
    const fillOn = $('show-fill').checked;
    const order = state.selected.filter((id) => id !== state.active).concat(state.active && state.selected.includes(state.active) ? [state.active] : []);
    for (const id of order) {
      const a = byId.get(id), c = colorOf(id), d = pathOf(a), filled = fillOn && results.has(id);
      out += `<g class="sel${id === state.active ? ' active' : ''}"><path d="${d}" class="halo"/><path d="${d}" class="line" stroke="${c}" fill="${filled ? 'none' : c}" fill-rule="evenodd"/></g>`;
    }
    if ($('show-lbl').checked) {
      const [type] = mapIdx();
      for (const id of state.selected) {
        const a = byId.get(id), r = results.get(id), [X, Y] = toPx(a.label[0], a.label[1]), v = mapVal(r);
        const txt = r && v != null && isFinite(v) ? ` · ${type === 'spi' ? fmtS(v) : fmt(v, 0) + (type === 'pon' ? '%' : '')}` : '';
        out += `<text x="${X.toFixed(1)}" y="${Y.toFixed(1)}">${esc(a.name)}${txt}</text>`;
      }
    }
    svg.innerHTML = out;
  }

  function hitTest(ev) {
    const rect = wrap.getBoundingClientRect(), v = state.view;
    const [cx, cy] = project(v.lon, v.lat, v.zoom);
    const [lon, lat] = unproject(cx + ev.clientX - rect.left - rect.width / 2, cy + ev.clientY - rect.top - rect.height / 2, v.zoom);
    const hits = AREAS.filter((a) => (state.kind === 'all' || a.kind === state.kind) && inside(a, lon, lat));
    hits.sort((a, b) => a.km2 - b.km2);
    return { hit: hits[0], lon, lat };
  }
  shield.addEventListener('click', (ev) => { const { hit } = hitTest(ev); if (hit) toggle(hit.id, false); });
  let moveRaf = 0;
  shield.addEventListener('mousemove', (ev) => {
    cancelAnimationFrame(moveRaf);
    moveRaf = requestAnimationFrame(() => {
      const { hit, lon, lat } = hitTest(ev);
      const rect = wrap.getBoundingClientRect();
      tip.hidden = false;
      tip.style.left = ev.clientX - rect.left + 'px';
      tip.style.top = ev.clientY - rect.top + 'px';
      const r = hit && results.get(hit.id);
      let extra = '';
      if (r) {
        const c = classOf('spi', r.spi), c4 = classOf('pct', r.p40);
        extra = ` · SPI-${r.N} ${fmtS(r.spi)}${c ? ` (${c.name})` : ''}` + (r.p40 === r.p40 && r.p40 != null ? ` · ดิน 0–40 ซม. P${fmt(r.p40, 0)}${c4 ? ` (${c4.name})` : ''}` : ` · ดินชั้นราก P${fmt(r.pctRoot, 0)}`);
      }
      tip.textContent = hit ? `${KIND_LABEL[hit.kind]} ${hit.name}${extra}` : `${lat.toFixed(3)}, ${lon.toFixed(3)}`;
    });
  });
  shield.addEventListener('mouseleave', () => { cancelAnimationFrame(moveRaf); tip.hidden = true; });

  layerSel.addEventListener('change', reload);
  $('ze-layer').addEventListener('change', updateLinks);
  $('ze-fires').addEventListener('change', updateLinks);
  $('wd-fit').addEventListener('click', () => { if (wrap.classList.contains('unlocked')) lockBtn.click(); fitSelection(); });
  lockBtn.addEventListener('click', () => {
    const locked = wrap.classList.toggle('unlocked') === false;
    lockBtn.setAttribute('aria-pressed', String(locked));
    lockBtn.textContent = locked ? 'ปลดล็อกแผนที่' : 'ล็อกและแสดงขอบเขต';
    if (locked) reload();
  });
  document.querySelectorAll('input[data-ctx]').forEach((cb) => {
    ctxOn[cb.dataset.ctx] = cb.checked;
    cb.addEventListener('change', () => { ctxOn[cb.dataset.ctx] = cb.checked; draw(); });
  });
  $('show-fill').addEventListener('change', draw);
  $('show-lbl').addEventListener('change', draw);
  $('map-idx').addEventListener('change', () => { draw(); renderList(); renderScale(); });
  let rzT = 0;
  const onResize = () => { clearTimeout(rzT); rzT = setTimeout(() => { pathCache.clear(); draw(); renderChart(); }, 80); };
  window.addEventListener('resize', onResize);
  if ('ResizeObserver' in window) new ResizeObserver(onResize).observe(wrap);

  // ---------- รายการค้นหา/กรอง ----------
  const nl = $('nl'), qInp = $('nl-q'), kindSel = $('nl-kind'), searchBox = $('nl-search');
  function setKind(k) {
    state.kind = k; kindSel.value = k;
    searchBox.classList.toggle('on', k !== 'all');
    document.querySelectorAll('#kind-tabs button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.kind === k)));
    renderList();
  }
  kindSel.addEventListener('change', () => setKind(kindSel.value));
  document.querySelectorAll('#kind-tabs button').forEach((b) => b.addEventListener('click', () => setKind(b.dataset.kind)));
  qInp.addEventListener('input', () => { state.q = qInp.value.trim().toLowerCase(); renderList(); });
  qInp.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { const first = nl.querySelector('.nl-row'); if (first) toggle(first.dataset.id, true); }
    if (e.key === 'ArrowDown') { e.preventDefault(); nl.querySelector('.nl-row')?.focus(); }
  });
  const collator = new Intl.Collator('th');
  const KORD = ['province', 'main', 'sub'];
  function sortKey(a, b) {
    if (a.kind !== b.kind) return KORD.indexOf(a.kind) - KORD.indexOf(b.kind);
    return a.kind === 'province' ? collator.compare(a.name, b.name) : a.code.localeCompare(b.code, 'en', { numeric: true });
  }
  function hl(s) {
    if (!state.q) return esc(s);
    const i = s.toLowerCase().indexOf(state.q);
    return i < 0 ? esc(s) : esc(s.slice(0, i)) + '<mark>' + esc(s.slice(i, i + state.q.length)) + '</mark>' + esc(s.slice(i + state.q.length));
  }
  function renderList() {
    const terms = state.q.split(/\s+/).filter(Boolean);
    const list = AREAS.filter((a) => (state.kind === 'all' || a.kind === state.kind) && terms.every((t) => a.search.includes(t))).sort(sortKey);
    $('nl-count').textContent = `${list.length.toLocaleString('th-TH')} พื้นที่`;
    if (!list.length) { nl.innerHTML = '<div class="nl-empty">ไม่พบพื้นที่ที่ตรงกับคำค้น</div>'; return; }
    const [type] = mapIdx();
    nl.innerHTML = list.map((a) => {
      const sel = state.selected.includes(a.id), r = results.get(a.id);
      const meta = a.kind === 'province' ? `จังหวัด · ${esc(a.en)}` : a.kind === 'main' ? `ลุ่มน้ำหลัก · รหัส ${esc(a.code)}` : `ลุ่มน้ำย่อย ${esc(a.code)} · ลุ่มน้ำ${hl(a.parent)}`;
      return `<div class="nl-row${sel ? ' sel' : ''}" role="option" tabindex="0" aria-selected="${sel}" data-id="${a.id}">
        <input type="checkbox" tabindex="-1" ${sel ? 'checked' : ''} aria-hidden="true">
        <span class="n">${hl(a.name)}</span>
        <span class="p">${r ? badge(type, mapVal(r)) + '<br>' : ''}${fmt(a.km2, 0)} ตร.กม.</span>
        <span class="k">${meta}</span></div>`;
    }).join('');
  }
  nl.addEventListener('click', (e) => { const row = e.target.closest('.nl-row'); if (row) toggle(row.dataset.id, true); });
  nl.addEventListener('keydown', (e) => {
    const row = e.target.closest('.nl-row'); if (!row) return;
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(row.dataset.id, true); }
    if (e.key === 'ArrowDown') { e.preventDefault(); row.nextElementSibling?.focus(); }
    if (e.key === 'ArrowUp') { e.preventDefault(); (row.previousElementSibling || qInp).focus(); }
  });

  function toggle(id, fit) {
    const i = state.selected.indexOf(id);
    if (i >= 0) { state.selected.splice(i, 1); if (state.active === id) state.active = state.selected[state.selected.length - 1] || null; }
    else { state.selected.push(id); state.active = id; }
    const focused = document.activeElement?.dataset?.id;
    selectionChanged(fit);
    if (focused) nl.querySelector(`.nl-row[data-id="${focused}"]`)?.focus();
    // เลือกพื้นที่ใหม่หลังเคยคำนวณแล้ว → คำนวณให้อัตโนมัติ
    if (i < 0 && ran && !series.has(id)) { clearTimeout(autoT); autoT = setTimeout(() => calc(state.selected.filter((x) => !series.has(x))), 400); }
  }
  let autoT = 0, ran = false;
  function setActive(id) { state.active = id; renderChips(); draw(); renderResults(); }
  function selectionChanged(fit) {
    renderList(); renderChips();
    if (fit) fitSelection(); else draw();
    renderResults();
  }
  function renderChips() {
    const el = $('chips');
    if (!state.selected.length) { el.innerHTML = '<span class="none">ยังไม่ได้เลือก — ค้นหาจากรายการ หรือคลิกบนแผนที่</span>'; return; }
    el.innerHTML = state.selected.map((id) => {
      const a = byId.get(id);
      return `<span class="chip${id === state.active ? ' active' : ''}" data-id="${id}" title="${KIND_LABEL[a.kind]} ${esc(a.name)}"><i style="background:${colorOf(id)}"></i>${esc(a.name)}<button type="button" aria-label="นำ ${esc(a.name)} ออก" data-rm="${id}">×</button></span>`;
    }).join('');
  }
  $('chips').addEventListener('click', (e) => {
    const rm = e.target.closest('[data-rm]');
    if (rm) { toggle(rm.dataset.rm, false); return; }
    const chip = e.target.closest('.chip'); if (chip) setActive(chip.dataset.id);
  });
  $('sel-clear').addEventListener('click', () => { state.selected = []; state.active = null; selectionChanged(true); });

  // ---------- ดึงข้อมูล NASA POWER ----------
  const statusEl = $('status');
  function setStatus(msg, err) { statusEl.textContent = msg; statusEl.classList.toggle('err', !!err); }
  const POWER = 'https://power.larc.nasa.gov/api/temporal/daily/point';
  const PARAMS = ['PRECTOTCORR', 'GWETROOT', 'GWETTOP'];
  const refYears = () => $('ref').value.split('-').map(Number);
  // ดึงตั้งแต่ปีก่อนปีแรกของช่วงค่าปกติ (ช่วงสะสม 365 วันของปีแรกต้องใช้ข้อมูลปีก่อน) ข้อมูล POWER เริ่ม 1981
  const fetchStartYear = () => Math.max(1981, refYears()[0] - 1);
  const cellData = new Map(); // key -> { s: วันแรก (dnum), P, R, T: Float32Array }
  const pending = new Map();

  async function fetchCell(c, sy) {
    const k = `${c.k}|${sy}`;
    if (cellData.has(k)) return cellData.get(k);
    if (pending.has(k)) return pending.get(k);
    const p = (async () => {
      const q = new URLSearchParams({ parameters: PARAMS.join(','), community: 'AG', longitude: c.lon, latitude: c.lat, start: `${sy}0101`, end: today.replace(/-/g, ''), format: 'CSV', 'time-standard': 'LST' });
      let txt;
      for (let attempt = 0; ; attempt++) {
        let r;
        try { r = await fetch(`${POWER}?${q}`); } catch (e) { if (attempt < 3) { await sleep(3000 * (attempt + 1)); continue; } throw e; }
        if (r.ok) { txt = await r.text(); break; }
        if ((r.status === 429 || r.status >= 500) && attempt < 4) { setStatus(`NASA POWER ตอบ ${r.status} รอแล้วลองใหม่…`); await sleep(5000 * (attempt + 1)); continue; }
        throw new Error(`NASA POWER ${r.status}`);
      }
      const lines = txt.slice(txt.indexOf('-END HEADER-') + 13).trim().split(/\r?\n/);
      const head = lines[0].split(','), iy = head.indexOf('YEAR'), id = head.indexOf('DOY');
      const cols = PARAMS.map((p) => head.indexOf(p));
      const s = dnum(`${sy}-01-01`), n = lines.length - 1;
      const arr = PARAMS.map(() => new Float32Array(n + 400).fill(NaN));
      let last = 0;
      for (let i = 1; i < lines.length; i++) {
        const f = lines[i].split(',');
        const day = dnum(`${f[iy]}-01-01`) + +f[id] - 1 - s;
        if (day < 0 || day >= arr[0].length) continue;
        cols.forEach((ci, j) => { const v = +f[ci]; arr[j][day] = v <= -990 ? NaN : v; });
        if (day > last) last = day;
      }
      const v = { s, P: arr[0], R: arr[1], T: arr[2], len: last + 1 };
      cellData.set(k, v); pending.delete(k);
      return v;
    })();
    pending.set(k, p);
    p.catch(() => pending.delete(k));
    return p;
  }
  const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

  // อนุกรมเฉลี่ยเชิงพื้นที่ (ถ่วงน้ำหนักช่องกริด) ของพื้นที่ → { s, P, R, T, last }
  const series = new Map(); // id -> series (ตามปีเริ่มที่ดึง)
  function buildSeries(a, sy) {
    const cells = cellsOf(a), ds = cells.map((c) => cellData.get(`${c.k}|${sy}`));
    const len = Math.min(...ds.map((d) => d.len)), s = ds[0].s;
    const out = { s, sy, len, P: new Float32Array(len), R: new Float32Array(len), T: new Float32Array(len), n: cells.length, last: -1 };
    for (const key of ['P', 'R', 'T']) {
      const o = out[key];
      for (let i = 0; i < len; i++) {
        let sum = 0, w = 0;
        for (let c = 0; c < cells.length; c++) { const v = ds[c][key][i]; if (v === v) { sum += v * cells[c].w; w += cells[c].w; } }
        o[i] = w > 0.98 ? sum / w : NaN; // ต้องมีข้อมูลเกือบครบทุกช่อง
      }
    }
    for (let i = len - 1; i >= 0; i--) if (out.P[i] === out.P[i] && out.R[i] === out.R[i]) { out.last = i; break; }
    // ผลรวมสะสมของฝนสำหรับคำนวณฝนช่วง N วันเร็ว ๆ (นับจำนวนวันที่ขาดข้อมูลด้วย)
    out.cum = new Float64Array(len + 1); out.miss = new Int32Array(len + 1);
    for (let i = 0; i < len; i++) { const v = out.P[i]; out.cum[i + 1] = out.cum[i] + (v === v ? v : 0); out.miss[i + 1] = out.miss[i] + (v === v ? 0 : 1); }
    return out;
  }

  // ---------- สถิติ ----------
  function lnGamma(z) {
    const g = [676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
    if (z < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * z)) - lnGamma(1 - z);
    z -= 1; let x = 0.99999999999980993;
    for (let i = 0; i < 8; i++) x += g[i] / (z + i + 1);
    const t = z + 7.5;
    return 0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(t) - t + Math.log(x);
  }
  function gammaP(a, x) { // regularized lower incomplete gamma
    if (x <= 0) return 0;
    const gln = lnGamma(a);
    if (x < a + 1) {
      let ap = a, sum = 1 / a, del = sum;
      for (let n = 0; n < 300; n++) { ap++; del *= x / ap; sum += del; if (Math.abs(del) < Math.abs(sum) * 1e-12) break; }
      return sum * Math.exp(-x + a * Math.log(x) - gln);
    }
    let b = x + 1 - a, c = 1e300, d = 1 / b, h = d;
    for (let i = 1; i < 300; i++) {
      const an = -i * (i - a); b += 2;
      d = an * d + b; if (Math.abs(d) < 1e-300) d = 1e-300;
      c = b + an / c; if (Math.abs(c) < 1e-300) c = 1e-300;
      d = 1 / d; const del = d * c; h *= del; if (Math.abs(del - 1) < 1e-12) break;
    }
    return 1 - Math.exp(-x + a * Math.log(x) - gln) * h;
  }
  function normInv(p) { // Acklam
    const a = [-3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2, 1.38357751867269e2, -3.066479806614716e1, 2.506628277459239];
    const b = [-5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2, 6.680131188771972e1, -1.328068155288572e1];
    const c = [-7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
    const d = [7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996, 3.754408661907416];
    const pl = 0.02425;
    if (p < pl) { const q = Math.sqrt(-2 * Math.log(p)); return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
    if (p > 1 - pl) { const q = Math.sqrt(-2 * Math.log(1 - p)); return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
    const q = p - 0.5, r = q * q;
    return ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
  }
  // SPI: แกมมา (ประมาณ MLE แบบ Thom) + โอกาสฝนเป็นศูนย์ (สูตร center-of-mass ของ Stagge et al. 2015)
  function spiOf(x, clim) {
    const nz = clim.filter((v) => v > 0.01), n = clim.length, n0 = n - nz.length;
    if (!(x >= 0) || n < 10 || nz.length < 6) return NaN;
    const mean = nz.reduce((s, v) => s + v, 0) / nz.length, lmean = nz.reduce((s, v) => s + Math.log(v), 0) / nz.length;
    const A = Math.log(mean) - lmean;
    const alpha = A > 0 ? (1 + Math.sqrt(1 + (4 * A) / 3)) / (4 * A) : 100, beta = mean / alpha;
    const q = n0 / (n + 1);
    let H = x <= 0.01 ? (n0 + 1) / (2 * (n + 1)) : q + (1 - q) * gammaP(alpha, x / beta);
    H = Math.min(1 - 1e-6, Math.max(1e-6, H));
    return Math.max(-3, Math.min(3, normInv(H)));
  }
  function pctRank(x, vals) {
    if (!(x === x) || vals.length < 20) return NaN;
    let lo = 0, eq = 0; for (const v of vals) { if (v < x) lo++; else if (v === x) eq++; }
    return ((lo + 0.5 * eq) / vals.length) * 100;
  }
  const quant = (sorted, p) => { const i = (sorted.length - 1) * p, f = Math.floor(i); return sorted[f] + (sorted[Math.min(sorted.length - 1, f + 1)] - sorted[f]) * (i - f); };

  // ประเมิน ณ วันที่ (index) e ของอนุกรม S
  function evalAt(S, e, N, ref) {
    const [y0, y1] = ref, day = dstr(S.s + e);
    const winSum = (i) => (i - N + 1 < 0 || i >= S.len ? NaN : S.miss[i + 1] - S.miss[i - N + 1] > 0 ? NaN : S.cum[i + 1] - S.cum[i - N + 1]);
    const clim = [], soilR = [], soilT = [];
    for (let y = y0; y <= y1; y++) {
      const ei = sameDay(day, y) - S.s;
      const v = winSum(ei); if (v === v) clim.push(v);
      for (let k = -7; k <= 7; k++) { const j = ei + k; if (j >= 0 && j < S.len) { const r = S.R[j], t = S.T[j]; if (r === r) soilR.push(r); if (t === t) soilT.push(t); } }
    }
    const P = winSum(e), normal = clim.length ? clim.reduce((s, v) => s + v, 0) / clim.length : NaN;
    let dry = 0; for (let i = e; i >= 0 && dry < 999 && S.P[i] < 1; i--) dry++;
    return {
      day, P, normal, dev: P - normal, pon: normal > 0.5 ? (P / normal) * 100 : NaN, spi: spiOf(P, clim), nClim: clim.length,
      root: S.R[e], pctRoot: pctRank(S.R[e], soilR), top: S.T[e], pctTop: pctRank(S.T[e], soilT), dry, soilR,
    };
  }

  // ---------- คำนวณ ----------
  const dEnd = $('d-end'), winSel = $('win'), refSel = $('ref');
  dEnd.max = today; dEnd.min = '1982-01-01';
  for (const el of [dEnd]) el.addEventListener('click', () => { try { el.showPicker(); } catch {} });
  let latest = null; // วันล่าสุดที่มีข้อมูลครบ (จากพื้นที่ที่ดึงมา)
  let calcSeq = 0;

  async function calc(ids, all) {
    if (!ids.length) { setStatus('เลือกพื้นที่อย่างน้อย 1 พื้นที่ก่อน', true); return; }
    ran = true;
    const sy = fetchStartYear(), seq = ++calcSeq;
    const need = new Map();
    for (const id of ids) for (const c of cellsOf(byId.get(id))) if (!cellData.has(`${c.k}|${sy}`)) need.set(c.k, c);
    const list = [...need.values()];
    const btns = [$('calc'), $('calc-all')]; btns.forEach((b) => { b.disabled = true; });
    try {
      if (list.length) {
        let done = 0, next = 0;
        const label = `กำลังดึงข้อมูลรายวัน ${sy}–ปัจจุบัน จาก NASA POWER ${list.length.toLocaleString('th-TH')} ช่องกริด`;
        setStatus(`${label}…`);
        const worker = async () => {
          while (next < list.length) {
            const c = list[next++];
            await fetchCell(c, sy);
            done++;
            if (seq === calcSeq) setStatus(`${label}… ${done}/${list.length}`);
          }
        };
        await Promise.all([worker(), worker(), worker(), worker()]);
      }
      if (seq !== calcSeq) return;
      for (const id of ids) {
        const S = series.get(id);
        if (!S || S.sy !== sy) series.set(id, buildSeries(byId.get(id), sy));
      }
      const lasts = ids.map((id) => series.get(id)).filter((S) => S.last >= 0).map((S) => S.s + S.last);
      if (!lasts.length) throw new Error('ไม่มีข้อมูลในช่วงที่ดึงมา');
      const prevLatest = latest;
      latest = dstr(Math.min(...lasts));
      if (!dEnd.value || dEnd.value > latest || dEnd.value === prevLatest) dEnd.value = latest;
      evaluate();
      baseStatus = `คำนวณแล้ว ${ids.length.toLocaleString('th-TH')} พื้นที่${all ? ` (${KIND_LABEL[all]}ทั้งหมด)` : ''} · NASA POWER ครบถึง ${thDate(latest, true)}`;
      setStatus(baseStatus);
      await omRun(ids, !!all);
    } catch (err) {
      if (seq === calcSeq) setStatus(`ดึงข้อมูลไม่สำเร็จ: ${err.message}`, true);
    } finally {
      if (seq === calcSeq) btns.forEach((b) => { b.disabled = false; });
    }
  }
  // ประเมินดัชนีของทุกพื้นที่ที่มีอนุกรมแล้ว ณ วันที่/ช่วงสะสม/ช่วงค่าปกติที่เลือก (ไม่ต้องดึงข้อมูลใหม่)
  function evaluate() {
    const N = +winSel.value, ref = refYears(), sy = fetchStartYear();
    results.clear();
    for (const [id, S] of series) {
      if (S.sy !== sy) continue;
      let e = dnum(dEnd.value || latest) - S.s;
      if (e > S.last) e = S.last;
      if (e < 0) continue;
      const res = { ...evalAt(S, e, N, ref), N, ref: ref.join('–'), n: S.n };
      const so = soilRes.get(id);
      if (so && so.omE === soilDate() && so.omRef === refSel.value) Object.assign(res, so);
      results.set(id, res);
    }
    renderList(); draw(); renderResults(); renderScale();
  }
  $('calc').addEventListener('click', () => calc(state.selected.slice()));
  $('calc-all').addEventListener('click', () => {
    const k = state.kind === 'all' ? 'province' : state.kind;
    calc(AREAS.filter((a) => a.kind === k).map((a) => a.id), k);
  });
  dEnd.addEventListener('change', () => { if (series.size) { evaluate(); omAgain(); } });
  winSel.addEventListener('change', () => { if (series.size) evaluate(); });
  refSel.addEventListener('change', () => {
    if (!series.size) return;
    const ids = [...series.keys()];
    if ([...series.values()].some((S) => S.sy !== fetchStartYear())) calc(ids); else { evaluate(); omAgain(); }
  });
  $('d-latest').addEventListener('click', () => { if (latest) { dEnd.value = latest; evaluate(); omAgain(); } else if (state.selected.length) calc(state.selected.slice()); });
  $('d-today').addEventListener('click', () => { dEnd.value = today; if (series.size) { evaluate(); omAgain(); } else if (state.selected.length) calc(state.selected.slice()); });

  // ---------- Open-Meteo: ความชื้นดิน ERA5-Land 0.1° + พยากรณ์ ECMWF IFS ----------
  // ค่าปกติ: หน้าต่าง ±7 วันรอบวันประเมินของทุกปีในช่วงค่าปกติ (ขอทีละปี ปีละ 15 วัน ≈ 1 call ต่อจุด)
  // ช่วงล่าสุด: ERA5-Land (ล่าช้าราว 5–6 วัน) ต่อด้วย ECMWF IFS (วิเคราะห์ + พยากรณ์ 10 วัน)
  //   ปรับไบแอสของ IFS ด้วยค่าเฉลี่ยผลต่าง ERA5-Land − IFS ในช่วงวันที่มีทั้งสองแหล่ง
  const OM_ARCH = 'https://archive-api.open-meteo.com/v1/archive', OM_FC = 'https://api.open-meteo.com/v1/forecast';
  const OM_VARS = ['soil_moisture_0_to_7cm_mean', 'soil_moisture_7_to_28cm_mean', 'soil_moisture_28_to_100cm_mean'];
  const OM_HW = 7, OM_BACK = 21, OM_FDAYS = 10, OM_BATCH = 50, OM_BUDGET = 4000;
  const omOn = $('om-on');
  let baseStatus = '';
  // ชั้น 0–7, 7–28, 28–100 ซม. → ค่าเฉลี่ยถ่วงความหนา 0–40 และ 0–100 ซม. (แบบเดียวกับชั้น 0–40/0–100 ซม. ใน Windy)
  const depthMix = (a, b, c) => (a == null || b == null || c == null ? [NaN, NaN] : [(7 * a + 21 * b + 12 * c) / 40, (7 * a + 21 * b + 72 * c) / 100]);

  // ช่องกริด ERA5-Land 0.1° ที่ทับขอบเขต (น้ำหนัก = สัดส่วนพื้นที่ในช่อง)
  function omCells(a) {
    if (a.omCells) return a.omCells;
    const [x0, y0, x1, y1] = a.bbox;
    const aDeg = a.km2 / (111.32 * 111.32 * Math.cos((((y0 + y1) / 2) * Math.PI) / 180));
    const s = Math.max(0.003, Math.sqrt(aDeg / 3000));
    const cnt = new Map(); let n = 0;
    const add = (x, y) => { const k = Math.round(y * 10) + ',' + Math.round(x * 10); cnt.set(k, (cnt.get(k) || 0) + 1); n++; };
    for (let x = x0 + s / 2; x < x1; x += s) for (let y = y0 + s / 2; y < y1; y += s) if (inside(a, x, y)) add(x, y);
    if (!n) add(a.label[0], a.label[1]);
    return (a.omCells = [...cnt].map(([k, c]) => { const [i, j] = k.split(',').map(Number); return { i, j, w: c / n }; }));
  }
  // ยุบช่องเป็นกลุ่มไม่เกิน K จุด เพื่อประหยัดโควตา (จุดตัวแทน = ช่องที่ใกล้จุดศูนย์ถ่วงของกลุ่ม น้ำหนัก = ผลรวมของกลุ่ม)
  function omPoints(a, K) {
    a.omPts = a.omPts || {};
    if (a.omPts[K]) return a.omPts[K];
    const cells = omCells(a);
    let groups;
    for (let g = 1; ; g++) {
      const m = new Map();
      for (const c of cells) { const k = Math.floor(c.i / g) + ',' + Math.floor(c.j / g); if (!m.has(k)) m.set(k, []); m.get(k).push(c); }
      if (m.size <= K || g > 100) { groups = [...m.values()]; break; }
    }
    return (a.omPts[K] = groups.map((cs) => {
      const w = cs.reduce((s, c) => s + c.w, 0), ci = cs.reduce((s, c) => s + c.i * c.w, 0) / w, cj = cs.reduce((s, c) => s + c.j * c.w, 0) / w;
      let best = cs[0], bd = Infinity;
      for (const c of cs) { const d = (c.i - ci) ** 2 + (c.j - cj) ** 2; if (d < bd) { bd = d; best = c; } }
      return { k: best.i + ',' + best.j, lat: best.i / 10, lon: best.j / 10, w };
    }));
  }

  // แคช: หน้าต่างค่าปกติเก็บใน localStorage (ไม่เปลี่ยนแล้ว) · ช่วงล่าสุด/พยากรณ์เก็บในหน่วยความจำเฉพาะวันนี้
  const omMem = new Map(); // `${จุด}|${ปี}|${เดือน-วัน}` -> { s, a: 0–40[], b: 0–100[] }
  const omRecent = new Map(); // จุด -> { s, a, b, eraLast }
  const LS = 'om1|';
  const lsGet = (k) => { try { const v = localStorage.getItem(LS + k); return v ? JSON.parse(v) : null; } catch { return null; } };
  function lsSet(k, v) {
    try { localStorage.setItem(LS + k, JSON.stringify(v)); } catch {
      try { for (let i = localStorage.length - 1; i >= 0; i--) { const x = localStorage.key(i); if (x && x.startsWith(LS)) localStorage.removeItem(x); } } catch {}
    }
  }
  const r3 = (v) => (v === v ? Math.round(v * 1000) / 1000 : null);
  const unNull = (arr) => Float32Array.from(arr, (v) => (v == null ? NaN : v));
  function omWin(pk, y, md, cur) {
    const k = `${pk}|${y}|${md}`;
    if (omMem.has(k)) return omMem.get(k);
    if (cur) return null; // ปีปัจจุบันยังอัปเดตได้ ไม่อ่านจาก localStorage
    const v = lsGet(k);
    if (!v) return null;
    const o = { s: v.s, a: unNull(v.a), b: unNull(v.b) };
    omMem.set(k, o);
    return o;
  }

  // คำขอ Open-Meteo พร้อมคุมอัตรา (อ่าน x-ratelimit-* ที่ API ส่งกลับ)
  let omRemain = 600, omReset = 0;
  async function omGet(base, params, pts, cost, onWait) {
    const q = new URLSearchParams({ ...params, latitude: pts.map((p) => p.lat.toFixed(1)).join(','), longitude: pts.map((p) => p.lon.toFixed(1)).join(','), daily: OM_VARS.join(','), timezone: 'Asia/Bangkok' });
    for (let attempt = 0; ; attempt++) {
      const now = Date.now() / 1000;
      if (omRemain < cost + 5 && omReset > now) { onWait?.(Math.ceil(omReset - now)); await sleep((omReset - now + 1) * 1000); omRemain = 600; }
      let r;
      try { r = await fetch(`${base}?${q}`); } catch (e) { if (attempt < 3) { await sleep(3000 * (attempt + 1)); continue; } throw e; }
      const rem = r.headers.get('x-ratelimit-remaining'), rs = r.headers.get('x-ratelimit-reset');
      if (rem != null) omRemain = +rem;
      if (rs != null) omReset = +rs;
      if (r.ok) { const j = await r.json(); return Array.isArray(j) ? j : [j]; }
      const j = await r.json().catch(() => ({}));
      if (r.status === 429 && attempt < 3 && !/daily|hourly|monthly/i.test(j.reason || '')) { onWait?.(60); await sleep(60000); continue; }
      if (r.status >= 500 && attempt < 3) { await sleep(5000 * (attempt + 1)); continue; }
      throw new Error(`Open-Meteo ${r.status}${j.reason ? ': ' + j.reason : ''}`);
    }
  }
  const mixLoc = (loc) => {
    const d = loc.daily || {}, L = OM_VARS.map((v) => d[v] || []), n = (d.time || []).length;
    const a = new Float32Array(n), b = new Float32Array(n);
    for (let i = 0; i < n; i++) { const [x, y] = depthMix(L[0][i], L[1][i], L[2][i]); a[i] = x; b[i] = y; }
    return { s: n ? dnum(d.time[0]) : 0, a, b };
  };

  const soilRes = new Map(); // id -> ผลความชื้นดิน Open-Meteo ณ วันประเมิน
  let omSeq = 0, omT = 0;
  const soilDate = () => { const d = dEnd.value || latest || today; return d > today ? today : d; };
  const omAgain = () => {
    clearTimeout(omT);
    const ids = [...series.keys()].filter((id) => soilRes.has(id) || state.selected.includes(id));
    if (ids.length) omT = setTimeout(() => omRun(ids, ids.length > 30).then(() => setStatus(baseStatus + omNote)), 600);
  };
  let omNote = '';

  async function omRun(ids, all) {
    omNote = '';
    if (!omOn.checked || !ids.length) return;
    const seq = ++omSeq, Ed = soilDate(), E = dnum(Ed), md = Ed.slice(5), yE = +Ed.slice(0, 4), T = dnum(today), ref = refSel.value;
    const [r0, r1] = refYears(), years = [];
    for (let y = r0; y <= r1; y++) years.push(y);
    if (!years.includes(yE)) years.push(yE);
    const needRecent = E + OM_HW >= T - OM_BACK + 1;
    const span = (y) => { const c = sameDay(Ed, y); return [c - OM_HW, Math.min(c + OM_HW, T)]; };
    // วางแผนคำขอ: ลดจำนวนจุดต่อพื้นที่ (6 → 3 → 1) จนอยู่ในงบโควตาต่อรอบ
    let plan = null;
    for (const K of all ? [3, 1] : [6, 3, 1]) {
      const pts = new Map();
      for (const id of ids) for (const p of omPoints(byId.get(id), K)) pts.set(p.k, p);
      const P = [...pts.values()], jobs = [];
      for (const y of years) {
        const [s, e] = span(y), miss = P.filter((p) => !omWin(p.k, y, md, y === yE));
        for (let i = 0; i < miss.length; i += OM_BATCH) jobs.push({ t: 'win', y, s, e, pts: miss.slice(i, i + OM_BATCH), cost: Math.min(OM_BATCH, miss.length - i) * Math.max(1, (e - s + 1) / 14) });
      }
      if (needRecent) {
        const miss = P.filter((p) => !omRecent.has(p.k));
        for (let i = 0; i < miss.length; i += OM_BATCH) {
          const chunk = miss.slice(i, i + OM_BATCH);
          jobs.push({ t: 'era', pts: chunk, cost: chunk.length * ((OM_BACK + 1) / 14) }, { t: 'fc', pts: chunk, cost: chunk.length });
        }
      }
      const cost = jobs.reduce((s, j) => s + j.cost, 0);
      if (cost <= OM_BUDGET) { plan = { K, jobs, cost }; break; }
    }
    if (!plan) {
      omNote = ` · ข้ามความชื้นดิน Open-Meteo: ${ids.length.toLocaleString('th-TH')} พื้นที่ใช้โควตาเกิน ${OM_BUDGET.toLocaleString('th-TH')} calls ต่อรอบ (เลือกเฉพาะพื้นที่ที่สนใจแทน)`;
      setStatus(baseStatus + omNote, true);
      return;
    }
    const era = new Map(), fc = new Map();
    let done = 0, next = 0;
    const lbl = () => `${baseStatus} · Open-Meteo ความชื้นดิน ERA5-Land ${done}/${plan.jobs.length} คำขอ (~${Math.round(plan.cost).toLocaleString('th-TH')} calls)`;
    if (plan.jobs.length) setStatus(lbl() + '…');
    const onWait = (s) => { if (seq === omSeq) setStatus(`${lbl()} · รอโควตารายนาที ${s} วินาที…`); };
    try {
      const worker = async () => {
        while (next < plan.jobs.length && seq === omSeq) {
          const j = plan.jobs[next++];
          if (j.t === 'win') {
            const locs = await omGet(OM_ARCH, { models: 'era5_land', start_date: dstr(j.s), end_date: dstr(j.e) }, j.pts, j.cost, onWait);
            j.pts.forEach((p, i) => {
              const m = mixLoc(locs[i] || {}), o = { s: j.s, a: m.a, b: m.b };
              const k = `${p.k}|${j.y}|${md}`;
              omMem.set(k, o);
              if (j.y !== yE || j.e < T - 15) lsSet(k, { s: j.s, a: Array.from(m.a, r3), b: Array.from(m.b, r3) });
            });
          } else if (j.t === 'era') {
            const locs = await omGet(OM_ARCH, { models: 'era5_land', start_date: dstr(T - OM_BACK), end_date: today }, j.pts, j.cost, onWait);
            j.pts.forEach((p, i) => era.set(p.k, mixLoc(locs[i] || {})));
          } else {
            const locs = await omGet(OM_FC, { models: 'ecmwf_ifs', past_days: OM_BACK, forecast_days: OM_FDAYS }, j.pts, j.cost, onWait);
            j.pts.forEach((p, i) => fc.set(p.k, mixLoc(locs[i] || {})));
          }
          done++;
          if (seq === omSeq) setStatus(lbl() + '…');
        }
      };
      await Promise.all([worker(), worker()]);
    } catch (err) {
      if (seq === omSeq) { omNote = ` · ความชื้นดิน Open-Meteo ไม่สำเร็จ: ${err.message}`; setStatus(baseStatus + omNote, true); }
      return;
    }
    if (seq !== omSeq) return;
    // ต่อ ERA5-Land กับ IFS (ปรับไบแอส) เป็นอนุกรมช่วงล่าสุดของแต่ละจุด
    for (const [k, F] of fc) {
      const R = era.get(k); if (!R) continue;
      const out = { s: F.s, eraLast: -Infinity };
      for (const key of ['a', 'b']) {
        const f = F[key], arr = new Float32Array(f.length);
        let sum = 0, n = 0;
        for (let i = 0; i < f.length; i++) { const ri = F.s + i - R.s, rv = ri >= 0 && ri < R[key].length ? R[key][ri] : NaN; if (rv === rv && f[i] === f[i]) { sum += rv - f[i]; n++; } }
        const off = n ? sum / n : 0;
        for (let i = 0; i < f.length; i++) {
          const ri = F.s + i - R.s, rv = ri >= 0 && ri < R[key].length ? R[key][ri] : NaN;
          arr[i] = rv === rv ? rv : f[i] + off;
          if (rv === rv) out.eraLast = Math.max(out.eraLast, F.s + i);
        }
        out[key] = arr;
      }
      omRecent.set(k, out);
    }
    // ค่าเฉลี่ยถ่วงพื้นที่ ณ วัน D (key: a = 0–40, b = 0–100)
    const ptVal = (p, D, key) => {
      const R = needRecent && omRecent.get(p.k);
      if (R) { const i = D - R.s; if (i >= 0 && i < R[key].length && R[key][i] === R[key][i]) return R[key][i]; }
      const W = omWin(p.k, yE, md, true); if (!W) return NaN;
      const i = D - W.s; return i >= 0 && i < W[key].length ? W[key][i] : NaN;
    };
    const areaMean = (pts, get) => { let s = 0, w = 0; for (const p of pts) { const v = get(p); if (v === v) { s += v * p.w; w += p.w; } } return w >= 0.6 ? s / w : NaN; };
    const F = Math.min(E + 7, T + OM_FDAYS - 1);
    for (const id of ids) {
      const pts = omPoints(byId.get(id), plan.K), clim = { a: [], b: [] };
      for (let y = r0; y <= r1; y++) {
        const W = pts.map((p) => omWin(p.k, y, md, y === yE));
        if (W.some((w) => !w)) continue;
        for (let d = 0; d < W[0].a.length; d++) for (const key of ['a', 'b']) {
          const v = areaMean(pts.map((p, i) => ({ ...p, v: W[i][key][d] })), (q) => q.v);
          if (v === v) clim[key].push(v);
        }
      }
      const x40 = areaMean(pts, (p) => ptVal(p, E, 'a')), x100 = areaMean(pts, (p) => ptVal(p, E, 'b'));
      const f40 = F > E ? areaMean(pts, (p) => ptVal(p, F, 'a')) : NaN, f100 = F > E ? areaMean(pts, (p) => ptVal(p, F, 'b')) : NaN;
      const eraLast = needRecent ? Math.min(...pts.map((p) => omRecent.get(p.k)?.eraLast ?? -Infinity)) : Infinity;
      soilRes.set(id, {
        omE: Ed, omRef: ref, omPts: pts.length, om40: x40, om100: x100, p40: pctRank(x40, clim.a), p100: pctRank(x100, clim.b),
        omF: F > E ? dstr(F) : null, f40, f100, fp40: pctRank(f40, clim.a), fp100: pctRank(f100, clim.b),
        omSrc: E > eraLast ? 'ECMWF IFS (ปรับไบแอสกับ ERA5-Land)' : 'ERA5-Land', omEraLast: isFinite(eraLast) ? dstr(eraLast) : null,
      });
    }
    omNote = ` · ความชื้นดิน ERA5-Land/ECMWF (Open-Meteo) ณ ${thDate(Ed, true)}${plan.K < (all ? 3 : 6) ? ` · ลดเหลือ ≤${plan.K} จุด/พื้นที่เพื่อประหยัดโควตา` : ''}`;
    setStatus(baseStatus + omNote);
    evaluate();
  }
  omOn.addEventListener('change', () => { if (omOn.checked) omAgain(); else { soilRes.clear(); if (series.size) evaluate(); } });

  // ---------- แสดงผล ----------
  function renderScale() {
    const [type] = mapIdx(), c = IDX[type].cls;
    const lab = { spi: 'SPI', pct: 'เปอร์เซ็นไทล์ความชื้นดิน', pon: 'ฝน % ของค่าปกติ' }[type];
    $('map-scale').innerHTML = results.size ? `<span>สีบนแผนที่ (${lab}):</span>` + c.map(([, col, name]) => `<span class="sw"><i style="background:${col}"></i>${esc(name)}</span>`).join('') : '';
  }
  function renderResults() {
    const has = [...results.keys()];
    $('csv').disabled = !has.length;
    const r = state.active && results.get(state.active), a = state.active && byId.get(state.active);
    const kpi = (l, v, n, c) => `<div class="kpi" style="border-left-color:${c || colorOf(state.active)}"><span class="lbl">${l}</span><span class="val">${v}</span><span class="note">${n}</span></div>`;
    if (r) {
      const cs = classOf('spi', r.spi), cr = classOf('pct', r.pctRoot), ct = classOf('pct', r.pctTop), cp = classOf('pon', r.pon);
      const om = r.omE ? [
        kpi(`ความชื้นดิน 0–40 ซม. · ${thDate(r.omE)}`, `P${fmt(r.p40, 0)}`, `${fmt(r.om40 * 100, 1)}% ปริมาตร · ${classOf('pct', r.p40)?.name || '–'} · ${esc(r.omSrc)}`, classOf('pct', r.p40)?.color),
        kpi(`ความชื้นดิน 0–100 ซม. · ${thDate(r.omE)}`, `P${fmt(r.p100, 0)}`, `${fmt(r.om100 * 100, 1)}% ปริมาตร · ${classOf('pct', r.p100)?.name || '–'} · ${r.omPts} จุด ERA5-Land 0.1°`, classOf('pct', r.p100)?.color),
        r.omF ? kpi(`แนวโน้ม 0–40 ซม. ถึง ${thDate(r.omF)}`, `P${fmt(r.fp40, 0)}`, `เปลี่ยน ${fmtS((r.f40 - r.om40) * 100, 1)} จุด% · ${classOf('pct', r.fp40)?.name || '–'} · ${r.omF > today ? 'พยากรณ์ ECMWF IFS' : r.omEraLast && r.omF <= r.omEraLast ? 'ERA5-Land' : 'วิเคราะห์ ECMWF IFS'}`, classOf('pct', r.fp40)?.color) : '',
      ] : [];
      $('kpis').innerHTML = [
        ...om,
        kpi(`SPI-${Math.round(r.N / 30)} (${r.N} วัน)`, fmtS(r.spi), `${esc(a.name)} · ${cs ? cs.name : 'คำนวณไม่ได้ (ฝนเป็นศูนย์เกือบทุกปี)'}`, cs?.color),
        kpi(`ฝนสะสม ${r.N} วัน`, `${fmt(r.P, 0)}<small>มม.</small>`, `ค่าปกติ ${fmt(r.normal, 0)} มม. · ${fmt(r.pon, 0)}% (${fmtS(r.dev, 0)} มม.)${cp ? ' · ' + cp.name : ''}`, cp?.color),
        kpi('ดินชั้นราก (NASA POWER)', `${fmt(r.root * 100, 0)}<small>%</small>`, `เปอร์เซ็นไทล์ ${fmt(r.pctRoot, 0)} · ${cr ? cr.name : '–'} · ${thDate(r.day)}`, cr?.color),
        kpi('ดินผิวดิน (NASA POWER)', `${fmt(r.top * 100, 0)}<small>%</small>`, `เปอร์เซ็นไทล์ ${fmt(r.pctTop, 0)} · ${ct ? ct.name : '–'}`, ct?.color),
        kpi('วันแล้งติดต่อกัน', `${r.dry >= 999 ? '>999' : r.dry}<small>วัน</small>`, `ฝนเฉลี่ยพื้นที่ < 1 มม./วัน ถึง ${thDate(r.day, true)}`),
      ].join('');
    } else {
      $('kpis').innerHTML = `<div class="kpi" style="grid-column:1/-1"><span class="lbl">${state.selected.length ? 'กด "คำนวณพื้นที่ที่เลือก" เพื่อดึงข้อมูลและคำนวณดัชนีความแล้ง' : 'เลือกพื้นที่จากแถบค้นหาด้านขวา หรือคลิกบนแผนที่ แล้วกด "คำนวณพื้นที่ที่เลือก" · หรือกด "คำนวณทุกพื้นที่ของประเภทนี้" เพื่อดูภาพรวมทั้งประเทศ'}</span></div>`;
    }
    renderChart();
    // ตาราง: พื้นที่ที่เลือก ตามด้วยพื้นที่อื่นที่คำนวณแล้ว (เรียงจากแล้งมากสุด)
    const others = has.filter((id) => !state.selected.includes(id)).sort((x, y) => (results.get(x).spi || 0) - (results.get(y).spi || 0));
    const rows = state.selected.concat(others);
    const tbl = $('summary');
    if (!rows.length) { tbl.innerHTML = ''; return; }
    tbl.innerHTML = `<thead><tr><th>พื้นที่</th><th>ประเภท</th><th class="num">พื้นที่ (ตร.กม.)</th><th class="num">ช่องกริด</th><th>วันที่ประเมิน</th><th class="num">ฝน ${winSel.value} วัน (มม.)</th><th class="num">ค่าปกติ (มม.)</th><th class="num">% ปกติ</th><th class="num">SPI</th><th>ระดับ (SPI)</th><th class="num">ดินชั้นราก (P)</th><th class="num">ดินผิวดิน (P)</th><th class="num">วันแล้ง</th><th class="num">ดิน 0–40 ซม. (P)</th><th class="num">ดิน 0–100 ซม. (P)</th><th class="num">0–40 ซม. +7 วัน (P)</th></tr></thead><tbody>` +
      rows.map((id) => {
        const x = byId.get(id), r = results.get(id), sel = state.selected.includes(id);
        const sub = x.kind === 'sub' ? ` <span class="hint">(${esc(x.parent)})</span>` : '';
        const dot = sel ? `<i style="background:${colorOf(id)}"></i>` : '<i style="background:transparent;border:1px solid var(--line)"></i>';
        return `<tr data-id="${id}" class="${id === state.active ? 'active' : ''}"><td>${dot}${esc(x.name)}${sub}</td><td>${KIND_LABEL[x.kind]}</td><td class="num">${fmt(x.km2, 0)}</td><td class="num">${cellsOf(x).length}</td>` +
          (r ? `<td>${thDate(r.day, true)}</td><td class="num">${fmt(r.P, 0)}</td><td class="num">${fmt(r.normal, 0)}</td><td class="num">${badge('pon', r.pon)}</td><td class="num">${badge('spi', r.spi)}</td><td>${classOf('spi', r.spi)?.name || '–'}</td><td class="num">${badge('pct', r.pctRoot, '')}</td><td class="num">${badge('pct', r.pctTop, '')}</td><td class="num">${r.dry}</td>` +
            (r.omE ? `<td class="num">${badge('pct', r.p40, '')}</td><td class="num">${badge('pct', r.p100, '')}</td><td class="num">${badge('pct', r.fp40, '')}</td>` : '<td class="num" colspan="3" style="color:var(--muted)">–</td>')
            : '<td colspan="12" style="color:var(--muted)">ยังไม่คำนวณ</td>') + '</tr>';
      }).join('') + '</tbody>';
  }
  $('summary').addEventListener('click', (e) => {
    const tr = e.target.closest('tr[data-id]'); if (!tr) return;
    const id = tr.dataset.id;
    if (!state.selected.includes(id)) { state.selected.push(id); selectionChanged(false); }
    setActive(id);
  });

  // กราฟ 12 เดือนจนถึงวันประเมิน: SPI รายวัน (บน) และความชื้นดินชั้นรากเทียบช่วงปกติ (ล่าง)
  const chartSvg = $('chart-svg'), chartTip = $('chart-tip');
  let chartData = null;
  function renderChart() {
    const r = state.active && results.get(state.active), S = state.active && series.get(state.active);
    $('chart-legend').hidden = !r;
    chartSvg.style.display = r ? '' : 'none';
    chartData = null;
    if (!r || !S) { chartSvg.innerHTML = ''; return; }
    const N = r.N, ref = refYears(), e = dnum(r.day) - S.s, n = 365;
    const pts = [];
    for (let i = e - n + 1; i <= e; i++) {
      if (i < 0) continue;
      const v = evalAt(S, i, N, ref), sr = v.soilR.slice().sort((a, b) => a - b);
      pts.push({ day: v.day, spi: v.spi, root: v.root, p10: sr.length ? quant(sr, 0.1) : NaN, p50: sr.length ? quant(sr, 0.5) : NaN, p90: sr.length ? quant(sr, 0.9) : NaN, pct: v.pctRoot, P: v.P });
    }
    chartData = pts;
    const W = chartSvg.clientWidth || 800, H = 320, L = 44, R = 16, T = 12, gapY = 26, Bm = 24;
    const h1 = 130, h2 = H - T - Bm - gapY - h1, iw = W - L - R, bw = iw / pts.length;
    const y1 = (v) => T + h1 / 2 - (Math.max(-3, Math.min(3, v)) / 3) * (h1 / 2);
    const top2 = T + h1 + gapY;
    let lo = Infinity, hi = -Infinity; for (const p of pts) for (const v of [p.root, p.p10, p.p90]) if (v === v) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
    lo = Math.max(0, Math.floor(lo * 10) / 10); hi = Math.min(1, Math.ceil(hi * 10) / 10); if (hi <= lo) hi = lo + 0.1;
    const y2 = (v) => top2 + h2 - ((v - lo) / (hi - lo)) * h2;
    let s = '<g class="axis">';
    for (const v of [-2, -1, 0, 1, 2]) s += `<line x1="${L}" x2="${W - R}" y1="${y1(v)}" y2="${y1(v)}"${v === 0 ? ' class="zero"' : ''}/><text x="${L - 6}" y="${y1(v) + 4}" text-anchor="end">${v > 0 ? '+' + v : v}</text>`;
    for (let k = 0; k <= 4; k++) { const v = lo + ((hi - lo) * k) / 4; s += `<line x1="${L}" x2="${W - R}" y1="${y2(v)}" y2="${y2(v)}"/><text x="${L - 6}" y="${y2(v) + 4}" text-anchor="end">${Math.round(v * 100)}</text>`; }
    s += `<text class="ttl" x="${L}" y="${T + 10}" dx="4">SPI-${Math.round(N / 30)} (${N} วัน)</text><text class="ttl" x="${L}" y="${top2 - 6}" dx="4">ความชื้นดินชั้นราก (%)</text>`;
    let lastM = '';
    pts.forEach((p, i) => { const m = p.day.slice(0, 7); if (m !== lastM && p.day.slice(8) <= '07') { lastM = m; s += `<text x="${L + bw * i}" y="${H - 6}">${new Date(p.day + 'T00:00:00Z').toLocaleDateString('th-TH', { month: 'short', year: '2-digit', timeZone: 'UTC' })}</text><line x1="${L + bw * i}" x2="${L + bw * i}" y1="${T}" y2="${top2 + h2}" class="mline"/>`; } });
    s += '</g>';
    // SPI แท่งรายวัน
    s += '<g class="spi">' + pts.map((p, i) => { if (!(p.spi === p.spi)) return ''; const Y = y1(p.spi), Z = y1(0); return `<rect x="${(L + bw * i).toFixed(2)}" y="${Math.min(Y, Z).toFixed(1)}" width="${Math.max(0.6, bw).toFixed(2)}" height="${Math.abs(Y - Z).toFixed(1)}" fill="${p.spi < 0 ? '#e8590c' : '#1c7ed6'}"/>`; }).join('') + '</g>';
    // ช่วงปกติความชื้นดิน
    const line = (k) => pts.map((p, i) => (p[k] === p[k] ? `${i && pts[i - 1][k] === pts[i - 1][k] ? 'L' : 'M'}${(L + bw * i + bw / 2).toFixed(1)} ${y2(p[k]).toFixed(1)}` : '')).join('');
    const band = pts.map((p, i) => `${i ? 'L' : 'M'}${(L + bw * i + bw / 2).toFixed(1)} ${y2(p.p90).toFixed(1)}`).join('') + pts.slice().reverse().map((p, j) => `L${(L + bw * (pts.length - 1 - j) + bw / 2).toFixed(1)} ${y2(p.p10).toFixed(1)}`).join('') + 'Z';
    s += `<path class="band" d="${band}"/><path class="med" d="${line('p50')}"/><path class="soil" d="${line('root')}"/>`;
    s += `<rect class="hit" x="${L}" y="${T}" width="${iw}" height="${top2 + h2 - T}"/><line class="cursor" id="ch-cur" x1="0" x2="0" y1="${T}" y2="${top2 + h2}" visibility="hidden"/>`;
    chartSvg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    chartSvg.style.height = H + 'px';
    chartSvg.innerHTML = s;
    chartData.geo = { L, bw };
  }
  function chartIndex(e) {
    if (!chartData) return -1;
    const box = chartSvg.getBoundingClientRect(), W = chartSvg.viewBox.baseVal.width || box.width;
    const x = ((e.clientX - box.left) / box.width) * W;
    const i = Math.floor((x - chartData.geo.L) / chartData.geo.bw);
    return i >= 0 && i < chartData.length ? i : -1;
  }
  chartSvg.addEventListener('mousemove', (e) => {
    const i = chartIndex(e), cur = $('ch-cur');
    if (i < 0) { chartTip.hidden = true; if (cur) cur.setAttribute('visibility', 'hidden'); return; }
    const p = chartData[i], r = results.get(state.active), cs = classOf('spi', p.spi), cr = classOf('pct', p.pct);
    const X = chartData.geo.L + chartData.geo.bw * (i + 0.5);
    cur.setAttribute('x1', X); cur.setAttribute('x2', X); cur.setAttribute('visibility', 'visible');
    chartTip.innerHTML = `<b>${thDate(p.day, true)}</b><br>ฝน ${r.N} วัน ${fmt(p.P, 0)} มม. · SPI ${fmtS(p.spi)}${cs ? ` (${cs.name})` : ''}<br>ดินชั้นราก ${fmt(p.root * 100, 0)}% · ปกติ ${fmt(p.p10 * 100, 0)}–${fmt(p.p90 * 100, 0)}% · P${fmt(p.pct, 0)}${cr ? ` (${cr.name})` : ''}`;
    const box = $('chart').getBoundingClientRect();
    chartTip.hidden = false;
    const x = e.clientX - box.left;
    chartTip.style.left = Math.max(4, Math.min(x + 12, box.width - chartTip.offsetWidth - 4)) + 'px';
    chartTip.style.top = e.clientY - box.top - 70 + 'px';
  });
  chartSvg.addEventListener('mouseleave', () => { chartTip.hidden = true; $('ch-cur')?.setAttribute('visibility', 'hidden'); });
  chartSvg.addEventListener('click', (e) => {
    const i = chartIndex(e); if (i < 0) return;
    dEnd.value = chartData[i].day; evaluate();
  });

  $('csv').addEventListener('click', () => {
    const ids = state.selected.filter((id) => results.has(id)).concat([...results.keys()].filter((id) => !state.selected.includes(id)));
    if (!ids.length) return;
    const q = (s) => `"${String(s).replace(/"/g, '""')}"`;
    const N = +winSel.value, ref = refYears();
    const f = (v, d) => (v == null || !isFinite(v) ? '' : v.toFixed(d));
    const rows = [['id', 'type', 'name', 'name_en_or_code', 'area_km2', 'power_cells', 'date', `rain_${N}d_mm`, 'normal_mm', 'pct_of_normal', `spi_${N}d`, 'spi_class', 'root_soil_wetness', 'root_percentile', 'top_soil_wetness', 'top_percentile', 'dry_days', 'ref_period',
      'om_date', 'om_source', 'om_points', 'sm_0_40cm_m3m3', 'sm_0_40cm_pct', 'sm_0_100cm_m3m3', 'sm_0_100cm_pct', 'om_fc_date', 'fc_sm_0_40cm_m3m3', 'fc_sm_0_40cm_pct', 'fc_sm_0_100cm_pct'].join(',')];
    for (const id of ids) {
      const a = byId.get(id), r = results.get(id);
      rows.push([id, a.kind, q(a.name), q(a.en || a.code || ''), a.km2.toFixed(1), r.n, r.day, f(r.P, 1), f(r.normal, 1), f(r.pon, 1), f(r.spi, 2), q(classOf('spi', r.spi)?.name || ''), f(r.root, 3), f(r.pctRoot, 1), f(r.top, 3), f(r.pctTop, 1), r.dry, ref.join('-'),
        r.omE || '', q(r.omSrc || ''), r.omPts || '', f(r.om40, 3), f(r.p40, 1), f(r.om100, 3), f(r.p100, 1), r.omF || '', f(r.f40, 3), f(r.fp40, 1), f(r.fp100, 1)].join(','));
    }
    // อนุกรมรายวัน 365 วันของพื้นที่ที่เลือก
    const selIds = state.selected.filter((id) => results.has(id) && series.has(id));
    if (selIds.length) {
      rows.push('', ['date', ...selIds.flatMap((id) => { const n = byId.get(id).name; return [q(`${n} rain_mm`), q(`${n} spi_${N}d`), q(`${n} root_soil`), q(`${n} root_pct`)]; })].join(','));
      const end = dnum(results.get(selIds[0]).day);
      for (let d = end - 364; d <= end; d++) {
        rows.push([dstr(d), ...selIds.flatMap((id) => {
          const S = series.get(id), i = d - S.s;
          if (i < 0 || i > S.last) return ['', '', '', ''];
          const v = evalAt(S, i, N, ref);
          return [f(S.P[i], 2), f(v.spi, 2), f(v.root, 3), f(v.pctRoot, 1)];
        })].join(','));
      }
    }
    const blob = new Blob(['﻿' + rows.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob), link = document.createElement('a');
    link.href = url; link.download = `drought_${dEnd.value || latest}_spi${N}d.csv`;
    document.body.appendChild(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });

  // ---------- เริ่มต้น ----------
  setKind('province');
  renderChips();
  renderResults();
  renderScale();
  requestAnimationFrame(() => setView(THAILAND));
})();
