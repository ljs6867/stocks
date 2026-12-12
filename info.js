// ─────────────────────────────────────────────
// info.js : 기업정보 탭 (포괄손익계산서 · 재무상태표)
// 시세와 같은 Supabase 함수에 ?fin=종목코드&fs=CFS|OFS 를 붙여 받습니다.
// 자료: 금융감독원 DART 최근 사업보고서 (3개년), 단위 억원
// ─────────────────────────────────────────────

let infoKind = 'income';   // income = 포괄손익계산서, balance = 재무상태표
let infoFs = 'CFS';        // CFS = 연결, OFS = 별도
let infoData = null;
let infoKey = '';
const infoCache = {};

// 굵게 보여줄 핵심 항목
const KEY_ROWS = /^(매출액|수익\(매출액\)|영업수익|영업이익|영업이익\(손실\)|법인세비용차감전순이익|당기순이익|당기순이익\(손실\)|총포괄이익|총포괄손익|자산총계|부채총계|자본총계|유동자산|비유동자산|유동부채|비유동부채)/;

// 원 → 억원
function eok(v) {
  if (v == null) return '-';
  const n = v / 1e8;
  const t = Math.abs(n) < 10 && n !== 0 ? fmt(n, 1) : fmt(Math.round(n));
  return n < 0 ? `<span class="neg">${t}</span>` : t;
}

// 리스트 말풍선에서 '종목정보'를 고르면 불림
function openInfo(s) {
  selectStock(s);
  showTab('info');
}

// 기업정보 탭이 열릴 때: 고른 종목 자료가 없으면 받기
function ensureInfo() {
  if (!curStock) return;
  updateChartHeader();
  if (infoKey !== curStock.code + infoFs) loadInfo();
  else renderInfo();
}

let infoReq = 0;
async function loadInfo() {
  const code = curStock.code, fs = infoFs, key = code + fs, my = ++infoReq;
  infoKey = key;
  const sub = document.getElementById('i-sub'), wrap = document.getElementById('i-table');
  sub.textContent = '재무제표 받는 중…'; sub.className = 'meta';
  wrap.innerHTML = '';
  try {
    let d = infoCache[key];
    if (!d) {
      const res = await fetch(`${LIVE_URL}?fin=${code}&fs=${fs}`, { cache: 'no-store' });
      d = await res.json();
      if (!res.ok || !d.income) throw new Error(d.error || res.status);
      infoCache[key] = d;
    }
    if (my !== infoReq) return;
    infoData = d;
    renderInfo();
  } catch (e) {
    if (my !== infoReq) return;
    console.warn('기업정보 실패:', e);
    infoData = null; infoKey = '';
    const msg = String(e.message || e);
    sub.textContent = msg.includes('DART_API_KEY')
      ? 'DART 인증키가 아직 없어요. Supabase에 DART_API_KEY를 넣고 함수를 다시 배포하세요.'
      : `재무제표를 받지 못했어요 (${msg})`;
    sub.className = 'meta warn';
  }
}

function renderInfo() {
  const d = infoData;
  if (!d) return;
  const sub = document.getElementById('i-sub');
  const fsName = d.fs === 'CFS' ? '연결' : '별도';
  sub.className = 'meta';
  sub.textContent = `${d.year}년 사업보고서 · ${fsName}${infoFs === 'CFS' && d.fs === 'OFS' ? '(연결 없음)' : ''} · 단위 억원 · 출처 DART`;
  const rows = infoKind === 'income' ? d.income : d.balance;
  const wrap = document.getElementById('i-table');
  if (!rows.length) { wrap.innerHTML = '<div class="empty">표시할 항목이 없어요</div>'; return; }
  const head = `<tr><th class="fix1 fin-name">항목</th>${d.years.map(y => `<th>${y}</th>`).join('')}<th>전년비</th></tr>`;
  const body = rows.map(r => {
    const [a, b] = r.v;
    const yoy = a != null && b != null && b !== 0 ? (a - b) / Math.abs(b) * 100 : null;
    return `<tr class="${KEY_ROWS.test(r.name) ? 'key' : ''}"><td class="fix1 fin-name">${r.name}</td>`
      + r.v.map(v => `<td class="num">${eok(v)}</td>`).join('')
      + `<td class="num">${yoy == null ? '-' : chgCell(yoy)}</td></tr>`;
  }).join('');
  wrap.innerHTML = `<table class="fin"><thead>${head}</thead><tbody>${body}</tbody></table>`;
}

function initInfo() {
  document.querySelectorAll('#i-kind button').forEach(b => b.addEventListener('click', () => {
    infoKind = b.dataset.k;
    document.querySelectorAll('#i-kind button').forEach(x => x.classList.toggle('on', x === b));
    renderInfo();
    document.getElementById('i-table').scrollTop = 0;
  }));
  document.querySelectorAll('#i-fs button').forEach(b => b.addEventListener('click', () => {
    infoFs = b.dataset.fs;
    document.querySelectorAll('#i-fs button').forEach(x => x.classList.toggle('on', x === b));
    if (curStock) loadInfo();
  }));
}
initInfo();
