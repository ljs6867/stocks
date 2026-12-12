// ─────────────────────────────────────────────
// chart.js : 그래프 탭 (가격 봉차트 + RSI + MACD)
// 시세는 config.js 의 LIVE_URL 에 ?chart=종목코드&period=days|weeks|months 를 붙여 받습니다.
// '년' 그래프는 월봉을 해마다 묶어서 만듭니다.
// ─────────────────────────────────────────────

// 기간별로 화면에 보여줄 봉 개수 (지표는 그보다 앞 데이터까지 써서 계산)
const SHOW = { days: 120, weeks: 104, months: 120, years: 40 };
// 이동평균선 (가격 그래프 위 가는 선)
const MAS = [{ n: 5, color: '#f59e0b' }, { n: 20, color: '#10b981' }, { n: 60, color: '#a855f7' }];
const RSI_N = 14;
const MACD_FAST = 12, MACD_SLOW = 26, MACD_SIG = 9;

let curStock = null;      // 고른 종목 (리스트 데이터)
let period = 'days';
let series = null;        // 계산된 봉과 지표
let hover = -1;           // 손가락으로 짚은 봉 위치 (-1이면 마지막 봉)
const chartCache = {};    // 같은 종목·기간은 1분 동안 다시 받지 않음

// ───── 지표 계산 ─────
function sma(arr, n) {
  const out = []; let sum = 0;
  arr.forEach((v, i) => { sum += v; if (i >= n) sum -= arr[i - n]; out.push(i >= n - 1 ? sum / n : null); });
  return out;
}
function ema(arr, n) {
  const k = 2 / (n + 1), out = []; let prev = null;
  arr.forEach((v, i) => {
    if (v == null) { out.push(null); return; }
    prev = prev == null ? v : v * k + prev * (1 - k);
    out.push(prev);
  });
  return out;
}
// RSI (와일더 방식, 증권사 앱과 같은 계산)
function rsi(close, n) {
  const out = new Array(close.length).fill(null);
  let gain = 0, loss = 0;
  for (let i = 1; i < close.length; i++) {
    const d = close[i] - close[i - 1], g = Math.max(d, 0), l = Math.max(-d, 0);
    if (i <= n) { gain += g; loss += l; if (i === n) { gain /= n; loss /= n; } }
    else { gain = (gain * (n - 1) + g) / n; loss = (loss * (n - 1) + l) / n; }
    if (i >= n) out[i] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
  }
  return out;
}
function macd(close) {
  const f = ema(close, MACD_FAST), s = ema(close, MACD_SLOW);
  const line = close.map((_, i) => i >= MACD_SLOW - 1 ? f[i] - s[i] : null);
  const firstIdx = MACD_SLOW - 1;
  const sigPart = ema(line.slice(firstIdx), MACD_SIG);
  const signal = line.map((_, i) => i < firstIdx + MACD_SIG - 1 ? null : sigPart[i - firstIdx]);
  const hist = line.map((v, i) => v == null || signal[i] == null ? null : v - signal[i]);
  return { line, signal, hist };
}

// 월봉 → 년봉
function toYears(c) {
  const out = [];
  c.forEach(x => {
    const last = out[out.length - 1];
    if (!last || last.date.slice(0, 4) !== x.date.slice(0, 4)) out.push({ ...x });
    else { last.date = x.date; last.h = Math.max(last.h, x.h); last.l = Math.min(last.l, x.l); last.c = x.c; last.v += x.v; }
  });
  return out;
}

// ───── 매수/매도 신호 ─────
// 가격 그래프: MACD선이 시그널선을 아래→위로 뚫으면 매수(골든크로스), 위→아래로 뚫으면 매도(데드크로스)
// RSI 그래프: RSI가 30 아래에서 위로 올라오면 매수, 70 위에서 아래로 내려오면 매도
const RSI_BUY = 30, RSI_SELL = 70;
function signals(m, r) {
  const price = [], rsiSig = [];
  for (let i = 1; i < m.line.length; i++) {
    const a = m.line[i - 1], b = m.line[i], sa = m.signal[i - 1], sb = m.signal[i];
    price.push(a == null || sa == null ? 0 : (a <= sa && b > sb) ? 1 : (a >= sa && b < sb) ? -1 : 0);
    const ra = r[i - 1], rb = r[i];
    rsiSig.push(ra == null || rb == null ? 0 : (ra < RSI_BUY && rb >= RSI_BUY) ? 1 : (ra > RSI_SELL && rb <= RSI_SELL) ? -1 : 0);
  }
  return { price: [0, ...price], rsi: [0, ...rsiSig] };  // 1 = 매수, -1 = 매도, 0 = 없음
}

function build(candles) {
  const close = candles.map(x => x.c);
  const all = {
    c: candles, rsi: rsi(close, RSI_N), macd: macd(close),
    ma: MAS.map(m => sma(close, m.n)),
  };
  all.sig = signals(all.macd, all.rsi);
  const from = Math.max(0, candles.length - SHOW[period]);
  const cut = a => a.slice(from);
  return {
    c: cut(all.c), rsi: cut(all.rsi),
    macd: { line: cut(all.macd.line), signal: cut(all.macd.signal), hist: cut(all.macd.hist) },
    ma: all.ma.map(cut),
    sig: { price: cut(all.sig.price), rsi: cut(all.sig.rsi) },
  };
}

// ───── 데이터 받기 ─────
async function fetchCandles(code, p) {
  const key = code + p, hit = chartCache[key];
  if (hit && Date.now() - hit.at < 60000) return hit.c;
  const api = p === 'years' ? 'months' : p;
  const res = await fetch(`${LIVE_URL}?chart=${code}&period=${api}`, { cache: 'no-store' });
  const j = await res.json();
  if (!res.ok || !j.candles) throw new Error(j.error || res.status);
  let c = j.candles;
  if (p === 'years') c = toYears(c);
  chartCache[key] = { at: Date.now(), c };
  return c;
}

let reqNo = 0;
async function loadChart() {
  if (!curStock) return;
  loadedKey = curStock.code + period;
  const my = ++reqNo;
  const note = document.getElementById('c-note');
  note.textContent = '그래프 받는 중…'; note.className = 'meta note';
  try {
    const c = await fetchCandles(curStock.code, period);
    if (my !== reqNo) return;  // 그 사이 다른 종목·기간을 눌렀으면 버림
    if (!c.length) throw new Error('데이터 없음');
    series = build(c); hover = -1;
    note.innerHTML = `${{ days: '일봉', weeks: '주봉', months: '월봉', years: '년봉' }[period]} ${series.c.length}개 · <span class="up">▲매수</span> <span class="neg">▼매도</span>(MACD·RSI 기준, 참고용) · 다음 금융`;
  } catch (e) {
    if (my !== reqNo) return;
    console.warn('그래프 실패:', e);
    series = null;
    note.textContent = '그래프 시세를 받지 못했어요. Supabase의 stocks 함수를 새 코드로 다시 배포했는지 확인하세요.';
    note.className = 'meta note warn';
  }
  drawCharts();
}

// 리스트에서 종목을 누르면 불림
// 종목 고르기 (그래프·기업정보 탭이 같이 씀)
function selectStock(s) {
  if (!curStock || curStock.code !== s.code) { curStock = s; series = null; hover = -1; }
  try { localStorage.setItem('lastStock', s.code); } catch {}
  updateChartHeader();
}
function openChart(s) {
  selectStock(s);
  loadChart();
  showTab('chart');
}
// 그래프 탭을 열었는데 고른 종목·기간 그래프가 아직 없으면 받기
let loadedKey = '';
function ensureChart() { if (curStock && loadedKey !== curStock.code + period) loadChart(); }

function updateChartHeader() {
  if (!curStock) return;
  const s = stocks.find(x => x.code === curStock.code) || curStock;  // 새로고침된 시세 반영
  curStock = s;
  document.getElementById('c-name').textContent = s.name;
  const price = `${fmt(s.price)}원 <small>${chgCell(s.chg)}</small>`;
  document.getElementById('c-price').innerHTML = price;
  const iname = document.getElementById('i-name');  // 기업정보 탭 머리글도 같이
  if (iname) { iname.textContent = s.name; document.getElementById('i-price').innerHTML = price; }
  showPos();
}

// ───── 그리기 ─────
const PAD_L = 6, PAD_R = 56;  // 오른쪽은 가격 눈금 자리

function css(name) { return getComputedStyle(document.documentElement).getPropertyValue(name).trim(); }

// 캔버스를 화면 크기·해상도에 맞추고 그리기 도구 돌려주기
function prep(cv) {
  const dpr = window.devicePixelRatio || 1, w = cv.clientWidth, h = cv.clientHeight;
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
  const g = cv.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  g.font = '11px -apple-system, "Malgun Gothic", sans-serif';
  g.textBaseline = 'middle';
  return { g, w, h };
}

// n개 봉의 가로 위치
function xAt(i, n, w) { const cw = (w - PAD_L - PAD_R) / n; return PAD_L + cw * (i + 0.5); }

function niceNum(v) {
  if (Math.abs(v) < 1e-9) return '0';
  const a = Math.abs(v);
  if (a >= 1e6) return (v / 1e4).toLocaleString('ko-KR', { maximumFractionDigits: 0 }) + '만';
  if (a >= 1000) return Math.round(v).toLocaleString('ko-KR');
  if (a >= 10) return v.toFixed(1);
  return v.toFixed(2);
}

function gridY(g, w, top, bottom, min, max, count, color, sub, skipY) {
  g.strokeStyle = color; g.fillStyle = sub; g.lineWidth = 1; g.textAlign = 'left';
  for (let k = 0; k <= count; k++) {
    const v = min + (max - min) * k / count, y = bottom - (bottom - top) * k / count;
    g.beginPath(); g.moveTo(PAD_L, Math.round(y) + .5); g.lineTo(w - PAD_R, Math.round(y) + .5); g.stroke();
    if (skipY == null || Math.abs(y - skipY) > 14) g.fillText(niceNum(v), w - PAD_R + 4, y);
  }
}

function line(g, vals, n, w, Y, color, width = 1.2) {
  g.strokeStyle = color; g.lineWidth = width; g.beginPath();
  let started = false;
  vals.forEach((v, i) => {
    if (v == null) { started = false; return; }
    const x = xAt(i, n, w), y = Y(v);
    started ? g.lineTo(x, y) : g.moveTo(x, y); started = true;
  });
  g.stroke();
}

// 화살표: 매수는 빨강 ▲(아래에서 위를 가리킴), 매도는 파랑 ▼(위에서 아래를 가리킴)
function arrow(g, x, y, up, color) {
  const s = 6;
  g.fillStyle = color; g.strokeStyle = css('--card'); g.lineWidth = 1.5;
  g.beginPath();
  if (up) { g.moveTo(x, y); g.lineTo(x - s, y + s * 1.6); g.lineTo(x + s, y + s * 1.6); }
  else { g.moveTo(x, y); g.lineTo(x - s, y - s * 1.6); g.lineTo(x + s, y - s * 1.6); }
  g.closePath(); g.stroke(); g.fill();
}

function crossX(g, idx, n, w, h, color) {
  if (hover < 0) return;
  const x = Math.round(xAt(idx, n, w)) + .5;
  g.strokeStyle = color; g.lineWidth = 1; g.setLineDash([3, 3]);
  g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); g.setLineDash([]);
}

function dateLabel(d) {
  if (period === 'years') return d.slice(0, 4);
  if (period === 'months') return d.slice(2, 4) + '.' + d.slice(5, 7);
  return d.slice(5, 7) + '/' + d.slice(8, 10);
}

function drawPrice(cv, S, idx) {
  const { g, w, h } = prep(cv);
  const top = 24, bottom = h - 34, n = S.c.length;  // 위아래는 화살표 자리
  const vals = S.c.flatMap(x => [x.h, x.l]).concat(S.ma.flat().filter(v => v != null));
  let min = Math.min(...vals), max = Math.max(...vals);
  const pad = (max - min) * 0.03 || max * 0.01; min -= pad; max += pad;
  const Y = v => bottom - (v - min) / (max - min) * (bottom - top);
  gridY(g, w, top, bottom, min, max, 4, css('--line'), css('--sub'), Y(S.c[n - 1].c));

  // 날짜 눈금 (5개 정도)
  g.fillStyle = css('--sub'); g.textAlign = 'center';
  const step = Math.max(1, Math.ceil(n / 5));
  for (let i = n - 1; i >= 0; i -= step) g.fillText(dateLabel(S.c[i].date), Math.min(Math.max(xAt(i, n, w), 20), w - PAD_R - 16), h - 9);

  // 봉: 오르면 빨강, 내리면 파랑
  const cw = (w - PAD_L - PAD_R) / n, bw = Math.max(1, cw * 0.7);
  S.c.forEach((x, i) => {
    const up = x.c >= x.o, col = up ? css('--up') : css('--down'), cx = xAt(i, n, w);
    g.strokeStyle = col; g.fillStyle = col; g.lineWidth = 1;
    g.beginPath(); g.moveTo(Math.round(cx) + .5, Y(x.h)); g.lineTo(Math.round(cx) + .5, Y(x.l)); g.stroke();
    const y1 = Y(Math.max(x.o, x.c)), y2 = Y(Math.min(x.o, x.c));
    g.fillRect(cx - bw / 2, y1, bw, Math.max(1, y2 - y1));
  });
  MAS.forEach((m, k) => line(g, S.ma[k], n, w, Y, m.color, 1.1));

  // 매수/매도 화살표 (MACD 교차)
  S.sig.price.forEach((v, i) => {
    if (!v) return;
    const x = xAt(i, n, w), c = S.c[i];
    if (v > 0) arrow(g, x, Y(c.l) + 4, true, css('--up'));
    else arrow(g, x, Y(c.h) - 4, false, css('--down'));
  });

  // 마지막 종가 표시
  const last = S.c[n - 1], ly = Y(last.c);
  g.fillStyle = last.c >= last.o ? css('--up') : css('--down');
  g.fillRect(w - PAD_R + 1, ly - 8, PAD_R - 2, 16);
  g.fillStyle = '#fff'; g.textAlign = 'left'; g.fillText(niceNum(last.c), w - PAD_R + 4, ly);

  crossX(g, idx, n, w, h, css('--sub'));
}

function drawRSI(cv, S, idx) {
  const { g, w, h } = prep(cv);
  const top = 22, bottom = h - 4, n = S.c.length;
  const Y = v => bottom - (v + 10) / 120 * (bottom - top);  // 0~100 위아래로 화살표 여유
  // 30~70 구간 옅게 칠하기
  g.fillStyle = css('--zebra'); g.fillRect(PAD_L, Y(70), w - PAD_L - PAD_R, Y(30) - Y(70));
  g.strokeStyle = css('--line'); g.fillStyle = css('--sub'); g.textAlign = 'left'; g.lineWidth = 1;
  [30, 50, 70].forEach(v => {
    g.setLineDash(v === 50 ? [2, 3] : []);
    g.beginPath(); g.moveTo(PAD_L, Math.round(Y(v)) + .5); g.lineTo(w - PAD_R, Math.round(Y(v)) + .5); g.stroke();
    if (v !== 50) g.fillText(v, w - PAD_R + 4, Y(v));  // 좁은 화면에서 숫자가 겹치지 않게 50은 선만
  });
  g.setLineDash([]);
  g.strokeStyle = css('--up'); g.beginPath(); g.moveTo(PAD_L, Y(70)); g.lineTo(w - PAD_R, Y(70)); g.stroke();
  g.strokeStyle = css('--down'); g.beginPath(); g.moveTo(PAD_L, Y(30)); g.lineTo(w - PAD_R, Y(30)); g.stroke();
  line(g, S.rsi, n, w, Y, css('--accent'), 1.5);
  S.sig.rsi.forEach((v, i) => {
    if (!v) return;
    const x = xAt(i, n, w), y = Y(S.rsi[i]);
    if (v > 0) arrow(g, x, y + 3, true, css('--up'));
    else arrow(g, x, y - 3, false, css('--down'));
  });
  const v = S.rsi[idx];
  g.fillStyle = css('--text'); g.textAlign = 'left';
  g.fillText(`RSI(${RSI_N})  ${v == null ? '-' : v.toFixed(1)}${v >= 70 ? '  과매수' : v != null && v <= 30 ? '  과매도' : ''}`, PAD_L + 2, 9);
  crossX(g, idx, n, w, h, css('--sub'));
}

function drawMACD(cv, S, idx) {
  const { g, w, h } = prep(cv);
  const top = 18, bottom = h - 6, n = S.c.length, M = S.macd;
  const vals = [...M.line, ...M.signal, ...M.hist].filter(v => v != null);
  if (!vals.length) return;
  let ext = Math.max(...vals.map(Math.abs)) * 1.1 || 1;
  const Y = v => bottom - (v + ext) / (2 * ext) * (bottom - top);
  gridY(g, w, top, bottom, -ext, ext, 2, css('--line'), css('--sub'));
  const cw = (w - PAD_L - PAD_R) / n, bw = Math.max(1, cw * 0.6);
  M.hist.forEach((v, i) => {
    if (v == null) return;
    g.fillStyle = v >= 0 ? css('--up') : css('--down');
    g.globalAlpha = 0.45;
    const y0 = Y(0), y = Y(v);
    g.fillRect(xAt(i, n, w) - bw / 2, Math.min(y, y0), bw, Math.max(1, Math.abs(y - y0)));
  });
  g.globalAlpha = 1;
  line(g, M.line, n, w, Y, css('--accent'), 1.5);
  line(g, M.signal, n, w, Y, '#f59e0b', 1.2);
  const f = v => v == null ? '-' : niceNum(v);
  g.fillStyle = css('--text'); g.textAlign = 'left';
  g.fillText(`MACD(${MACD_FAST},${MACD_SLOW},${MACD_SIG})  ${f(M.line[idx])}  시그널 ${f(M.signal[idx])}  히스토 ${f(M.hist[idx])}`, PAD_L + 2, 9);
  crossX(g, idx, n, w, h, css('--sub'));
}

// 그래프 위 한 줄 정보: 짚은 봉(없으면 마지막 봉)의 시고저종·거래량
function sigText(v, what) {
  if (!v) return '';
  return v > 0 ? ` <span class="sig up">▲${what} 매수</span>` : ` <span class="sig neg">▼${what} 매도</span>`;
}
function drawInfo(S, idx) {
  const el = document.getElementById('c-info');
  const x = S.c[idx], prev = S.c[idx - 1];
  const ch = prev ? (x.c - prev.c) / prev.c * 100 : null;
  el.innerHTML = `<b>${x.date}</b> 시 ${fmt(x.o)} 고 ${fmt(x.h)} 저 ${fmt(x.l)} 종 <b>${fmt(x.c)}</b> ${chgCell(ch)}`
    + ` · 거래량 ${fmt(x.v)}`
    + sigText(S.sig.price[idx], 'MACD') + sigText(S.sig.rsi[idx], 'RSI');
}

function drawCharts() {
  const page = document.getElementById('page-chart');
  const cvs = ['cv-price', 'cv-rsi', 'cv-macd'].map(id => document.getElementById(id));
  if (page.hidden) return;
  if (!series) { cvs.forEach(cv => prep(cv)); document.getElementById('c-info').textContent = ''; return; }
  const idx = hover < 0 ? series.c.length - 1 : hover;
  drawPrice(cvs[0], series, idx);
  drawRSI(cvs[1], series, idx);
  drawMACD(cvs[2], series, idx);
  drawInfo(series, idx);
}

// ───── 자동 넘김 (리스트 순서대로 다음 종목) ─────
let autoTimer = null;
function curPos() { return curStock ? listRows.findIndex(x => x.code === curStock.code) : -1; }
function step(d) {
  if (!listRows.length) return;
  const i = curPos();
  const ni = i < 0 ? 0 : (i + d + listRows.length) % listRows.length;
  openChart(listRows[ni]);
}
function showPos() {
  const i = curPos();
  document.getElementById('a-pos').textContent = i < 0 ? '' : `${i + 1} / ${listRows.length}`;
}
function setAuto(on) {
  clearInterval(autoTimer); autoTimer = null;
  const btn = document.getElementById('a-play');
  if (on) {
    const sec = Number(document.getElementById('a-sec').value);
    // 그래프 탭이 보이고 화면이 켜져 있을 때만 넘김
    autoTimer = setInterval(() => {
      if (!document.getElementById('page-chart').hidden && !document.hidden) step(1);
    }, sec * 1000);
  }
  btn.textContent = on ? '■ 멈춤' : '▶ 자동 넘김';
  btn.classList.toggle('on', on);
}

// ───── 손가락으로 짚기 (가로로 밀면 그 날 값 표시, 세로로 밀면 화면 스크롤) ─────
function pick(e) {
  if (!series) return;
  const r = e.currentTarget.getBoundingClientRect();
  const n = series.c.length, cw = (r.width - PAD_L - PAD_R) / n;
  const i = Math.floor((e.clientX - r.left - PAD_L) / cw);
  const nh = Math.max(0, Math.min(n - 1, i));
  if (nh !== hover) { hover = nh; drawCharts(); }
}

function initChart() {
  document.querySelectorAll('#periods button').forEach(b => b.addEventListener('click', () => {
    period = b.dataset.p;
    document.querySelectorAll('#periods button').forEach(x => x.classList.toggle('on', x === b));
    series = null; drawCharts(); loadChart();
  }));
  document.querySelectorAll('.cv').forEach(cv => {
    cv.addEventListener('pointerdown', pick);
    cv.addEventListener('pointermove', e => { if (e.pointerType === 'mouse' || e.buttons) pick(e); });
    cv.addEventListener('dblclick', () => { hover = -1; drawCharts(); });
  });
  window.addEventListener('resize', drawCharts);
  // 자동 넘김 버튼·간격 (고른 간격은 기억)
  const sec = document.getElementById('a-sec');
  try { const v = localStorage.getItem('autoSec'); if (v) sec.value = v; } catch {}
  sec.addEventListener('change', () => {
    try { localStorage.setItem('autoSec', sec.value); } catch {}
    if (autoTimer) setAuto(true);  // 켜져 있으면 새 간격으로 다시 시작
  });
  document.getElementById('a-play').addEventListener('click', () => {
    if (!curStock && listRows.length) openChart(listRows[0]);
    setAuto(!autoTimer);
  });
  document.getElementById('a-prev').addEventListener('click', () => step(-1));
  document.getElementById('a-next').addEventListener('click', () => step(1));
  // 지난번에 보던 종목 기억해 두기 (리스트가 다 받아지면 그래프 탭에 미리 채움)
  let last = null;
  try { last = localStorage.getItem('lastStock'); } catch {}
  if (last) {
    const t = setInterval(() => {
      const s = stocks.find(x => x.code === last);
      if (s) { clearInterval(t); if (!curStock) { curStock = s; updateChartHeader(); loadChart(); } }
    }, 500);
    setTimeout(() => clearInterval(t), 15000);
  }
}
initChart();
