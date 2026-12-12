// ─────────────────────────────────────────────
// config.js : 앱 설정 (주소·갱신 주기)
// 화면(index.html)이나 디자인(style.css)을 바꿔도 이 파일은 그대로 두세요.
// ─────────────────────────────────────────────
// Supabase에 올린 Edge Function 주소. "프로젝트ID" 부분을 내 프로젝트 것으로 바꾸세요.
const LIVE_URL = 'https://amaqyhxdmuaoltbwrkbd.supabase.co/functions/v1/stocks';
// 실시간 시세를 못 받을 때 대신 보여줄 파일 (없어도 됨)
const DATA_FILE = 'stocks.csv';
// 화면을 열어 두면 몇 초마다 시세를 새로 받을지
const AUTO_REFRESH_SEC = 60;
