// ─────────────────────────────────────────────
// info.js : 기업정보 탭 (포괄손익계산서 · 재무상태표)
// 자료: 금융감독원 DART 최근 사업보고서 (3개년) + 최근 분기 누적, 단위 억원
// PC에서 update-fin.bat 으로 만든 fin.json 파일(전 종목 한 파일)을 읽습니다.
// (Supabase 서버는 DART와 보안 연결 방식이 맞지 않아 직접 받지 못함)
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
  if (v == null) return '-';  // 주당이익 같은 '원' 단위 항목은 renderInfo에서 따로 처리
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

// fin.json 은 처음 한 번만 받아서 계속 씀
let finPromise = null;
function finAll() {
  if (!finPromise) finPromise = fetch('fin.json', { cache: 'no-cache' }).then(r => {
    if (r.status === 404) throw new Error('NOALL');
    if (!r.ok) throw new Error(r.status);
    return r.json();
  }).catch(e => { finPromise = null; throw e; });
  return finPromise;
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
      const all = await finAll();
      const it = all.items && all.items[code];
      if (!it || !it[fs]) throw new Error('NOFILE');
      d = { ...it[fs], updated: all.updated };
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
    sub.textContent = msg === 'NOALL'
      ? '재무제표 파일(fin.json)이 없어요. PC에서 update-fin.bat 실행 후 fin.json을 GitHub에 올리세요.'
      : msg === 'NOFILE'
        ? '이 종목은 재무제표가 없어요. update-fin.bat을 다시 실행해 fin.json을 새로 올려 보세요.'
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
  const qc = d.cols && d.cols[0];
  sub.textContent = `${d.year}년 사업보고서${qc ? ' + ' + qc.replace('.', ' ') + ' 누적' : ''} · ${fsName}${infoFs === 'CFS' && d.fs === 'OFS' ? '(연결 없음)' : ''} · 억원 · DART${d.updated ? ' · ' + d.updated.slice(2) + ' 받음' : ''}`;
  const rows = (infoKind === 'income' ? d.income : d.balance).flat();  // 예전 파일의 겹친 목록도 펼침
  const wrap = document.getElementById('i-table');
  if (!rows.length) { wrap.innerHTML = '<div class="empty">표시할 항목이 없어요</div>'; return; }
  // 열: [최근 분기 누적, 사업연도 3개] — 분기 자료가 없으면 그 열은 뺌
  const cols = d.cols || d.years.map(String);
  const show = cols.map((c, i) => c == null ? -1 : i).filter(i => i >= 0);
  const label = c => /Q$/.test(c) ? `${c.slice(2, 4)}.${c.slice(-2)}<br><small>누적</small>` : c;
  const head = `<tr><th class="fix1 fin-name">항목</th>${show.map(i => `<th class="${/Q$/.test(cols[i]) ? 'qcol' : ''}">${label(cols[i])}</th>`).join('')}</tr>`;
  const body = rows.map(r =>
    `<tr class="${KEY_ROWS.test(r.name) ? 'key' : ''}"><td class="fix1 fin-name">${r.name}</td>`
    + show.map(i => `<td class="num${/Q$/.test(cols[i]) ? ' qcol' : ''}">${/주당/.test(r.name) && r.v[i] != null ? fmt(r.v[i]) + '원' : eok(r.v[i])}</td>`).join('') + '</tr>'
  ).join('');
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
