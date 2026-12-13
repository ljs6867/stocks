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
const KEY_ROWS = /^(매출액|수익\(매출액\)|영업수익|매출총이익|영업이익|영업이익\(손실\)|법인세비용차감전순이익|당기순이익|당기순이익\(손실\)|총포괄이익|총포괄손익|자산총계|부채총계|자본총계|유동자산|비유동자산|유동부채|비유동부채|(부채.{0,3}자본|자본.{0,3}부채)\s*총계)/;

// ───── 재무제표 항목을 일반적인 순서로 정렬 ─────
// 예전 fin.json은 DART 계정코드(영문) 순서라 '영업이익 → 기타수익 → … → 매출액'처럼 뒤섞여 있음.
// 새 update-fin.ps1로 받은 파일은 DART 공시 순서(ord)가 담겨 있어 그대로 보여 줌(d.ordered).

// 이름 → 순번 (먼저 맞는 규칙이 이김). 표 순서 = 순번 작은 것부터
function rankOf(rules, name, def) {
  for (const [re, r] of rules) if (re.test(name)) return r;
  return def;
}

// 손익계산서: 이 '기준 항목'들만 순서를 정하고, 나머지(세부 항목)는 바로 앞 기준 항목에 붙어 다님
const IS_ANCHORS = [
  [/주당/, 990],
  [/총포괄/, 950],
  [/^(연결|당기연결|당기)?기타포괄손익(\s*\(.*\))?$|차감후\s*기타포괄손익$|^세후기타포괄손익$/, 900],
  [/^후속적으로|재분류(되|될|되지|하지)|재분류\s*되/, 905],
  [/^중단영업/, 830],
  [/^계속영업/, 820],
  [/당기순(이익|손익|손실)|^연결당기순이익/, 850],
  [/^법인세(비용)?(차감전|차감 전)|^법인세차감전/, 800],
  [/^법인세(비용|수익|비용\(수익\))?$|^법인세비용\(?/, 810],
  [/^(지분법|관계기업|공동기업|종속기업)/, 750],
  [/^금융(손익|순손익)$/, 699], [/^금융수익$/, 700], [/^금융(비용|원가)$/, 701],
  [/^기타영업외(수익|손익)$/, 612], [/^기타영업외비용$/, 613],
  [/^영업외(손익)$/, 609], [/^영업외수익$/, 610], [/^영업외비용$/, 611],
  [/^기타손익$/, 599], [/^기타(수익|이익)$/, 600], [/^기타(비용|손실)$/, 601],
  [/^영업(이익|손실|손익)/, 500],
  [/신용손실충당금\s*반영\s*전|충당금\s*반영전/, 450],
  [/^신용손실충당금|^대손/, 460],
  [/^판매비와\s*관리비|^판관비|^일반관리비|^관리비$|^판매비$/, 400],
  [/^매출총(이익|손익|손실)/, 300],
  [/^매출원가|^영업비용$/, 200],
  [/^기타영업손익$/, 150],
  [/^당기손익-?\s*공정가치/, 140],
  [/^투자(손익|서비스결과)$/, 135],
  [/^보험(서비스)?(결과|손익)$/, 130],
  [/^순수수료/, 120], [/^수수료수익$/, 121], [/^수수료비용$/, 122],
  [/^순이자/, 110], [/^이자수익$/, 111], [/^이자비용$/, 112],
  [/^(매출액|매출|수익|영업수익|수익\(매출액\)|매출액\(수익\))$|^매출액/, 100],
];
const IS_ATTR = /지배|소유주|비지배/;  // 지배·비지배 귀속분 → 당기순이익/총포괄 밑에 붙임

function sortIncome(rows) {
  const units = [];   // { r: 순번, rows: [...] }
  let ociUnit = null;
  for (const row of rows) {
    const n = row.name.replace(/\s+/g, ' ').trim();
    const last = units[units.length - 1];
    if (IS_ATTR.test(n) && !/주당/.test(n)) {
      // '포괄'이 들어가면 총포괄 밑, '순이익/순손익'이면 당기순이익 밑, 아니면 바로 앞 항목 밑
      const want = /포괄/.test(n) ? 950 : /순이익|순손익|순손실|영업이익|영업손익/.test(n) ? 850 : null;
      const tgt = want ? [...units].reverse().find(u => u.r === want) || last : last;
      if (tgt && (want || tgt.r === 850 || tgt.r === 950 || tgt.r === 820)) { tgt.rows.push(row); continue; }
      units.push({ r: 855, rows: [row] }); continue;
    }
    let r = rankOf(IS_ANCHORS, n, null);
    // 기타포괄손익 묶음 안: 다음 기준 항목이 나올 때까지 세부 항목은 계속 붙임
    if (ociUnit && (r == null || r === 905 || r === 750)) { ociUnit.rows.push(row); continue; }
    ociUnit = null;
    if (r == null) {
      if (/기타포괄|재측정|환산|위험회피|자본변동|평가손익/.test(n) && !/^당기손익|관련(이익|손실|손익)/.test(n)) r = 910;
      else if (last) { last.rows.push(row); continue; }
      else r = 550;
    }
    const u = { r: r === 905 ? 900 : r, rows: [row] };
    units.push(u);
    if (r === 900 || r === 905) ociUnit = u;
  }
  // 같은 기타포괄 묶음이 두 번 생기면(헤더 + 소제목) 순서는 원래대로 유지
  return units.map((u, i) => ({ ...u, i })).sort((a, b) => a.r - b.r || a.i - b.i).flatMap(u => u.rows);
}

// 재무상태표: 소계 행(유동자산·부채총계 등)으로 구역을 나누고, 구역 안은 관례 순서대로
const BS_HEAD = [
  [/^자산총계$/, 'TA'], [/^유동자산$/, 'CA'], [/^비유동자산$/, 'NCA'],
  [/^(부채.{0,3}자본|자본.{0,3}부채)\s*총계$/, 'TLE'], [/^자본총계$/, 'TE'],
  [/^유동부채$/, 'CL'], [/^비유동부채$/, 'NCL'], [/^부채총계$/, 'TL'],
];
const BS_RULES = {
  CA: [[/현금/, 0], [/단기금융상품|단기예금|정기예금/, 1], [/매각예정/, 9], [/금융자산|단기투자|당기손익|상각후원가|기타포괄/, 2],
       [/매출채권/, 3], [/채권|미수금/, 3.5], [/미수수익|선급/, 4], [/재고/, 5], [/당기법인세/, 6], [/^기타/, 8]],
  NCA: [[/장기금융상품|장기예금/, 1], [/금융자산|투자자산|당기손익|기타포괄|상각후원가|장기투자|매도가능|만기보유/, 2],
        [/채권|미수|대여금|보증금/, 2.5], [/관계기업|공동기업|종속기업|지분법/, 3], [/^유형자산$|유형자산/, 4],
        [/사용권/, 5], [/투자부동산/, 6], [/영업권/, 7], [/무형/, 8], [/이연법인세/, 9], [/확정급여|종업원급여/, 9.5], [/^기타/, 10]],
  A:  [[/현금/, 0], [/예치금|대출|금융자산|투자금융|유가증권|당기손익|상각후원가|기타포괄/, 1], [/파생/, 1.5],
       [/관계기업|공동기업|종속기업/, 3], [/투자부동산/, 5], [/유형자산/, 4], [/사용권/, 4.5], [/무형|영업권/, 6],
       [/법인세/, 7], [/확정급여/, 7.5], [/매각예정/, 9], [/^기타/, 8]],
  CL: [[/매입채무/, 0], [/미지급금/, 1], [/단기차입|^차입금|차입부채/, 2], [/유동성|사채/, 3], [/선수|예수|계약부채/, 4],
       [/미지급비용/, 5], [/당기법인세|미지급법인세/, 6], [/매각예정/, 10], [/금융부채|파생/, 6.5], [/리스/, 7], [/충당/, 8], [/^기타/, 9]],
  NCL: [[/사채/, 0], [/차입/, 1], [/미지급|채무/, 2], [/리스/, 3], [/금융부채|파생/, 3.5], [/확정급여|종업원급여/, 4], [/충당/, 5],
        [/이연법인세/, 6], [/^기타/, 8]],
  L:  [[/예수|예금부채/, 0], [/보험계약|투자계약|계약자/, 0.5], [/금융부채|파생/, 1], [/차입/, 2], [/사채/, 3], [/리스/, 4],
       [/충당/, 5], [/확정급여/, 6], [/법인세/, 7], [/매각예정/, 9], [/^기타/, 8]],
  E:  [[/^비지배/, 9], [/지배기업|소유주|주주지분/, 0], [/자본금/, 1], [/신종자본|영구채/, 2], [/자본잉여금|주식발행초과금/, 3],
       [/자본조정|자기주식|기타자본|기타불입|자본구성/, 4], [/기타포괄손익누계|적립금/, 5], [/이익잉여금|결손금/, 6]],
};
const BS_DEF = { CA: 7, NCA: 8.5, A: 2.5, CL: 8.8, NCL: 7, L: 4.5, E: 4.5 };

function sortBalance(rows) {
  const heads = {}, buckets = { CA: [], NCA: [], A: [], CL: [], NCL: [], L: [], E: [] };
  let ctx = 'A';
  for (const row of rows) {
    const n = row.name.replace(/\s+/g, '').trim();
    const h = rankOf(BS_HEAD, n, null);
    if (h) {
      if (!heads[h]) heads[h] = row; else (buckets[ctx] || buckets.A).push(row);
      ctx = { TA: 'A', CA: 'CA', NCA: 'NCA', TE: 'E', TLE: 'L', CL: 'CL', NCL: 'NCL', TL: 'L' }[h];
      continue;
    }
    buckets[ctx].push(row);
  }
  const ord = k => buckets[k].map((row, i) => ({ row, i, r: rankOf(BS_RULES[k], row.name.replace(/\s+/g, ''), BS_DEF[k]) }))
    .sort((a, b) => a.r - b.r || a.i - b.i).map(x => x.row);
  const H = k => heads[k] ? [heads[k]] : [];
  return [
    ...H('CA'), ...ord('CA'), ...H('NCA'), ...ord('NCA'), ...ord('A'), ...H('TA'),
    ...H('CL'), ...ord('CL'), ...H('NCL'), ...ord('NCL'), ...ord('L'), ...H('TL'),
    ...ord('E'), ...H('TE'), ...H('TLE'),
  ];
}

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
  let rows = (infoKind === 'income' ? d.income : d.balance).flat();  // 예전 파일의 겹친 목록도 펼침
  if (!d.ordered) rows = infoKind === 'income' ? sortIncome(rows) : sortBalance(rows);  // 예전 파일은 순서 바로잡기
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
