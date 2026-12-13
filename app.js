// ─────────────────────────────────────────────
// app.js : 동작 (시세 받기·검색·정렬·표 그리기)
// 설정값(LIVE_URL 등)은 config.js에 있습니다.
// ─────────────────────────────────────────────
// 날짜를 "2026-12-12(토)" 형태로 바꾸기
function ymd(d) {
  const p = n => String(n).padStart(2, '0');
  const w = '일월화수목금토'[d.getDay()];
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}(${w})`;
}

let stocks = [];
let listRows = [];  // 그래프 탭 자동 넘김이 따라갈 종목 순서 (그래프를 연 탭의 순서)
let allRows = [], favRows = [];  // 리스트 탭 / 관심종목 탭에 지금 보이는 순서

// ───── 관심종목 (이 휴대폰 브라우저에 저장) ─────
const FAV_KEY = 'jamesStock.favs';
let favs = new Set();
try { favs = new Set(JSON.parse(localStorage.getItem(FAV_KEY) || '[]')); } catch { favs = new Set(); }
function saveFavs() { try { localStorage.setItem(FAV_KEY, JSON.stringify([...favs])); } catch {} }
function toggleFav(code) {
  if (favs.has(code)) favs.delete(code); else favs.add(code);
  saveFavs();
  if (navigator.vibrate) navigator.vibrate(10);
  render();
}

// CSV 한 줄을 칸 단위로 나누기 (따옴표로 감싼 값 처리)
function parseLine(line) {
  const out = []; let cur = ''; let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === ',') { out.push(cur); cur = ''; }
    else cur += c;
  }
  out.push(cur);
  return out;
}

// "45.98%", "1,234", "" 같은 값을 숫자로 바꾸기 (없으면 null)
function num(v) {
  if (v == null) return null;
  v = String(v).replace(/,/g, '').trim();
  if (v === '') return null;
  const pct = v.endsWith('%');
  const n = parseFloat(v);
  if (isNaN(n)) return null;
  return pct ? n : n;
}

function parseCSV(text) {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/).filter(l => l.trim());
  const head = parseLine(lines[0]).map(h => h.trim());
  const col = name => head.findIndex(h => h.startsWith(name));
  const idx = {
    rank: col('순위'), sector: col('업종'), name: col('종목명'), mcap: col('시가총액'),
    pbr: col('PBR'), per: col('PER'), fr: col('외국인'), price: col('현재가'),
    market: col('시장'), code: col('종목코드')
  };
  return lines.slice(1).map(l => {
    const r = parseLine(l);
    let fr = num(r[idx.fr]);
    // 시트에서 내려받은 CSV는 0.4598처럼 소수로 나올 수 있어 %로 맞춤
    if (fr != null && fr <= 1 && !String(r[idx.fr]).includes('%')) fr = fr * 100;
    return {
      rank: num(r[idx.rank]), sector: r[idx.sector] || '', name: r[idx.name] || '',
      mcap: num(r[idx.mcap]), pbr: num(r[idx.pbr]), per: num(r[idx.per]), fr,
      price: num(r[idx.price]), market: r[idx.market] || '',
      code: String(r[idx.code] || '').replace(/^'/, '')
    };
  });
}

const fmt = (n, d = 0) => n == null ? '-' : n.toLocaleString('ko-KR', { minimumFractionDigits: d, maximumFractionDigits: d });

// 억원 → "1,049조 4,070억" 형태
function won(eok) {
  if (eok == null) return '-';
  const jo = Math.floor(eok / 10000), rest = Math.round(eok % 10000);
  if (jo === 0) return fmt(rest) + '억';
  return fmt(jo) + '조' + (rest ? ' ' + fmt(rest) + '억' : '');
}

// 등락률 칸: 오르면 빨강 ▲, 내리면 파랑 ▼ (한국 증시 표기)
function chgCell(v) {
  if (v == null || isNaN(v)) return '-';
  if (v > 0) return `<span class="up">▲${fmt(v, 2)}</span>`;
  if (v < 0) return `<span class="neg">▼${fmt(-v, 2)}</span>`;
  return '0.00';
}

// 표의 열: 제목, 데이터 키, 종류(text/num), 표시 방법
// hide:true 인 열은 표에서 가려집니다. 다시 보이게 하려면 hide:true 를 지우세요.
// 표에 보이는 순서 = 아래 줄 순서 (순위-종목명-등락률-현재가-PER-PBR-시가총액-외국인)
const COLS = [
  { label:'순위', key:'rank', type:'num', cls:'c fix1 rank', show:s => s.rank ?? '' },
  { label:'종목명', key:'name', type:'text', cls:'name fix2', show:s => s.name },
  { label:'등락률', key:'chg', type:'num', cls:'num chg', show:s => chgCell(s.chg) },
  { label:'현재가(원)', key:'price', type:'num', cls:'num', show:s => fmt(s.price) },
  { label:'PER', key:'per', type:'num', cls:'num', show:s => s.per == null ? '-' : (s.per < 0 ? '<span class="neg">적자</span>' : fmt(s.per, 2)) },
  { label:'PBR', key:'pbr', type:'num', cls:'num', show:s => s.pbr == null ? '-' : fmt(s.pbr, 2) },
  { label:'시가총액(억)', key:'mcap', type:'num', cls:'num', show:s => fmt(s.mcap) },
  { label:'외국인(%)', key:'fr', type:'num', cls:'num', show:s => s.fr == null ? '-' : fmt(s.fr, 2) },
  { label:'업종', key:'sector', type:'text', cls:'', hide:true, show:s => s.sector },
  { label:'시장', key:'market', type:'text', cls:'c', hide:true, show:s => s.market },
  { label:'종목코드', key:'code', type:'text', cls:'c', hide:true, show:s => s.code },
];
// 처음 정렬: 시가총액 높은순
let sortKey = 'mcap', sortDir = 'desc';

function setSort(key) {
  if (sortKey === key) sortDir = sortDir === 'asc' ? 'desc' : 'asc';
  else {
    sortKey = key;
    // 숫자 열은 처음 누를 때 큰 값부터, PER·PBR은 낮은 값부터, 글자 열은 가나다순
    const col = COLS.find(c => c.key === key);
    sortDir = (col.type === 'text' || key === 'per' || key === 'pbr' || key === 'rank') ? 'asc' : 'desc';
  }
  render();
}

// 정렬 (빈 값과 PER 적자는 항상 맨 뒤)
function sortRows(rows) {
  const col = COLS.find(c => c.key === sortKey);
  return rows.sort((a, b) => {
    const x = a[sortKey], y = b[sortKey];
    const bad = v => v == null || v === '' || (sortKey === 'per' && v <= 0);
    if (bad(x) && bad(y)) return 0;
    if (bad(x)) return 1;
    if (bad(y)) return -1;
    const c = col.type === 'text' ? String(x).localeCompare(String(y), 'ko') : x - y;
    return sortDir === 'asc' ? c : -c;
  });
}

// 표 하나 그리기 (리스트 탭·관심종목 탭 공용)
function drawTable(wrap, rows, emptyMsg) {
  const keepX = wrap.scrollLeft, keepY = wrap.scrollTop;  // 새로고침해도 보던 위치 유지
  if (!rows.length) { wrap.innerHTML = `<div class="empty">${emptyMsg}</div>`; return; }
  const cols = COLS.filter(c => !c.hide);  // 가린 열 빼기
  const head = cols.map(c =>
    `<th class="${c.cls.split(' ').filter(x => x.startsWith('fix') || x === 'chg').join(' ')}" data-key="${c.key}">${c.label}${
      c.key === sortKey ? `<span class="arrow">${sortDir === 'asc' ? '▲' : '▼'}</span>` : ''}</th>`).join('');
  const body = rows.map(s => `<tr data-code="${s.code}">` + cols.map(c =>
    `<td class="${c.cls}${c.key === 'rank' && favs.has(s.code) ? ' fav' : ''}">${c.show(s)}</td>`).join('') + '</tr>').join('');
  wrap.innerHTML = `<table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
  wrap.querySelectorAll('th').forEach(th => th.addEventListener('click', () => setSort(th.dataset.key)));
  wrap.scrollLeft = keepX; wrap.scrollTop = keepY;
}

function render() {
  const q = document.getElementById('q').value.trim().toLowerCase();
  const sector = document.getElementById('sector').value;

  allRows = sortRows(stocks.filter(s =>
    (!sector || s.sector === sector) &&
    (!q || s.name.toLowerCase().includes(q) || String(s.code).includes(q))
  ));
  favRows = sortRows(stocks.filter(s => favs.has(s.code)));
  if (!listRows.length || listSrc === 'list') listRows = allRows; else listRows = favRows;

  document.getElementById('count').textContent = `${allRows.length}개 종목 · 순위 숫자를 누르면 관심종목 추가/해제`;
  drawTable(document.getElementById('list'), allRows, '조건에 맞는 종목이 없어요');

  const missing = [...favs].filter(c => !stocks.some(s => s.code === c)).length;
  document.getElementById('f-count').textContent = favs.size
    ? `${favRows.length}개 종목${missing && stocks.length ? ` (시총 200위 밖으로 빠진 ${missing}개는 숨김)` : ''} · 리스트 탭에서 순위 숫자를 다시 누르면 해제`
    : '';
  drawTable(document.getElementById('fav'), favRows, '관심종목이 없어요<br><small>리스트 탭에서 종목의 순위 숫자를 누르면 여기에 추가돼요</small>');
}

function hm(d) {
  const p = n => String(n).padStart(2, '0');
  return `${p(d.getHours())}:${p(d.getMinutes())}`;
}

function setMeta(text, warn) {
  ['meta', 'f-meta'].forEach(id => {
    const el = document.getElementById(id);
    el.textContent = text;
    el.className = 'meta' + (warn ? ' warn' : '');
  });
}

// 업종 목록을 다시 채우되, 고른 업종은 유지
function fillSectors() {
  const sel = document.getElementById('sector');
  const cur = sel.value;
  const sectors = [...new Set(stocks.map(s => s.sector).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ko'));
  sel.innerHTML = '<option value="">전체 업종</option>' + sectors.map(s => `<option>${s}</option>`).join('');
  if (sectors.includes(cur)) sel.value = cur;
}

// 1순위: Supabase를 거쳐 다음 금융 실시간 시세
async function loadLive() {
  const res = await fetch(LIVE_URL, { cache: 'no-store' });
  const j = await res.json();
  if (!res.ok || !j.items) throw new Error(j.error || res.status);
  stocks = j.items;
  const t = new Date(j.fetchedAt);
  setMeta(`${ymd(t)} ${hm(t)} 시세 · 출처: ${j.source}`);
}

// 2순위: 실시간 시세를 못 받으면 stocks.csv
async function loadCSV() {
  const res = await fetch(DATA_FILE, { cache: 'no-store' });
  if (!res.ok) throw new Error(res.status);
  stocks = parseCSV(await res.text());
  const lm = res.headers.get('Last-Modified');
  setMeta(`실시간 시세 연결 실패 · 저장된 파일(${lm ? ymd(new Date(lm)) : '날짜 모름'}) 표시 중`, true);
}

let loading = false;
async function load() {
  if (loading) return;
  loading = true;
  const btns = ['refresh', 'f-refresh'].map(id => document.getElementById(id));
  btns.forEach(b => { b.disabled = true; b.textContent = '받는 중…'; });
  try {
    await loadLive();
  } catch (e) {
    console.warn('실시간 시세 실패:', e);
    try { await loadCSV(); }
    catch { if (!stocks.length) setMeta('시세를 불러오지 못했어요. 인터넷 연결과 LIVE_URL 주소를 확인하세요.', true); }
  }
  fillSectors();
  render();
  if (window.updateChartHeader) updateChartHeader();
  btns.forEach(b => { b.disabled = false; b.textContent = '새로고침'; });
  loading = false;
}

// ───── 길게 누름 말풍선 ─────
let menuCode = null;
function showMenu(code, [x, y]) {
  const s = stocks.find(v => v.code === code);
  if (!s) return;
  menuCode = code;
  const m = document.getElementById('pressmenu');
  document.getElementById('pm-title').textContent = s.name;
  m.hidden = false;
  const w = m.offsetWidth, h = m.offsetHeight;
  const left = Math.min(Math.max(x - w / 2, 8), innerWidth - w - 8);
  const above = y - h - 16;
  m.style.left = left + 'px';
  m.style.top = (above > 8 ? above : y + 16) + 'px';
  m.classList.toggle('below', above <= 8);
  m.style.setProperty('--tip', (x - left) + 'px');  // 말풍선 꼬리 위치
}
let menuSrc = 'list';
function hideMenu() { document.getElementById('pressmenu').hidden = true; menuCode = null; }

// ───── 탭 전환 (관심종목 ↔ 리스트 ↔ 그래프 ↔ 기업정보) ─────
function showTab(name) {
  document.querySelectorAll('.tab').forEach(b => b.classList.toggle('on', b.dataset.tab === name));
  document.querySelectorAll('.page').forEach(p => { p.hidden = p.id !== 'page-' + name; });
  if (name === 'chart' && window.ensureChart) ensureChart();  // 고른 종목 그래프가 없으면 받아 옴
  if (name === 'chart' && window.drawCharts) drawCharts();    // 그래프 탭이 보일 때 크기에 맞춰 다시 그림
  if (name === 'info' && window.ensureInfo) ensureInfo();
  hideMenu();
}

// 그래프 자동 넘김이 어느 탭의 순서를 따를지
let listSrc = 'list';
function useRowsOf(src) { listSrc = src; listRows = src === 'fav' ? favRows : allRows; }

function bindTable(list, src) {
  let pressTimer = null, pressTr = null, pressXY = null, suppressClick = false;
  const cancelPress = () => {
    clearTimeout(pressTimer); pressTimer = null;
    if (pressTr) pressTr.classList.remove('pressing');
  };
  list.addEventListener('pointerdown', e => {
    suppressClick = false;
    const tr = e.target.closest('tbody tr');
    if (!tr) return;
    cancelPress();
    pressTr = tr; pressXY = [e.clientX, e.clientY];
    tr.style.setProperty('--press', LONG_PRESS_MS + 'ms');
    tr.classList.add('pressing');
    pressTimer = setTimeout(() => {
      pressTimer = null; tr.classList.remove('pressing');
      suppressClick = true;  // 손을 뗄 때 생기는 '짧게 누름'은 무시
      if (navigator.vibrate) navigator.vibrate(20);
      menuSrc = src;
      showMenu(tr.dataset.code, pressXY);
    }, LONG_PRESS_MS);
  });
  list.addEventListener('pointermove', e => {
    if (pressTimer && Math.hypot(e.clientX - pressXY[0], e.clientY - pressXY[1]) > 10) cancelPress();  // 스크롤하면 취소
  });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(t => list.addEventListener(t, () => { if (pressTimer) cancelPress(); }));
  list.addEventListener('scroll', cancelPress);
  list.addEventListener('contextmenu', e => e.preventDefault());  // 안드로이드 길게 누름 메뉴 막기
  list.addEventListener('click', e => {
    if (suppressClick) { suppressClick = false; return; }
    const tr = e.target.closest('tbody tr');
    if (!tr) return;
    if (e.target.closest('td.rank')) { toggleFav(tr.dataset.code); return; }  // 순위 칸 = 관심종목 별표
    const s = stocks.find(x => x.code === tr.dataset.code);
    if (!s) return;
    if (typeof openChart !== 'function') {  // chart.js가 안 올라갔거나 못 받았을 때
      setMeta('그래프 파일(chart.js)을 불러오지 못했어요. GitHub에 chart.js가 있는지 확인하세요.', true);
      return;
    }
    useRowsOf(src);
    openChart(s);
  });
}

function init() {
  document.querySelectorAll('.tab').forEach(b => b.addEventListener('click', () => showTab(b.dataset.tab)));
  // 표에서 종목 줄을 짧게 누르면 그래프 탭, 길게 누르면 '그래프/종목정보' 말풍선, 순위 숫자를 누르면 관심종목 추가/해제
  ['list', 'fav'].forEach(id => bindTable(document.getElementById(id), id));
  // 말풍선 버튼
  document.querySelectorAll('#pressmenu button').forEach(b => b.addEventListener('click', () => {
    const s = stocks.find(x => x.code === menuCode);
    hideMenu();
    useRowsOf(menuSrc);
    if (!s) return;
    if (b.dataset.go === 'info') {
      if (typeof openInfo !== 'function') { setMeta('기업정보 파일(info.js)을 불러오지 못했어요. GitHub에 info.js가 있는지 확인하세요.', true); return; }
      openInfo(s);
    } else openChart(s);
  }));
  // 말풍선 밖을 누르면 닫기
  document.addEventListener('pointerdown', e => { if (!e.target.closest('#pressmenu')) hideMenu(); }, true);
  ['q', 'sector'].forEach(id => document.getElementById(id).addEventListener('input', render));
  ['refresh', 'f-refresh'].forEach(id => document.getElementById(id).addEventListener('click', load));
  // 화면이 켜져 있을 때만 자동으로 새로 받기
  setInterval(() => { if (!document.hidden) load(); }, AUTO_REFRESH_SEC * 1000);
  // 다른 앱에 갔다가 돌아오면 바로 새로 받기
  document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
  load();
}
init();
