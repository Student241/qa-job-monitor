'use strict';
/**
 * utils/theme.js
 * Спільна тема "Obsidian Signal" (UI/obsidian_signal/DESIGN.md) — один CSS-текст,
 * який вшивається в кожну згенеровану сторінку (jobs.html/applied.html/later.html)
 * і в статичний web/public/index.html. Дублюється по файлах (кожна сторінка
 * самодостатня, без окремого /theme.css — працює і через file://, і через сервер),
 * але джерело істини одне, щоб усі сторінки лишались візуально консистентними.
 *
 * Клас-неймінг (.chk-cell, .sc-num, .tb-select, .badge, .chip...) навмисно НЕ
 * змінено між старою і новою темою — уся існуюча JS-логіка (сортування, фільтри,
 * автозбереження) працює з тими самими id/класами, тому редизайн — суто CSS.
 */
const THEME_CSS = `<style>
:root{
  --bg:#06080d;--bg2:#0b0f17;--bg3:#131b2e;
  --surface:#0b1326;--surface-low:#131b2e;--surface-container:#171f33;
  --surface-high:#222a3d;--surface-highest:#2d3449;--surface-bright:#31394d;
  --text:#dae2fd;--text2:#bdc8d1;--text3:#87929a;
  --border:rgba(148,163,184,.14);--border-strong:rgba(148,163,184,.28);
  --accent:#38bdf8;--accent-container:#0e2a3a;
  --green:#10b981;--green-container:rgba(16,185,129,.16);
  --amber:#f59e0b;--amber-container:rgba(245,158,11,.16);
  --red:#f43f5e;--red-container:rgba(244,63,94,.16);
  --purple:#a855f7;
  --radius-sm:4px;--radius-md:6px;--radius-lg:10px;--radius-xl:14px;
  --font-ui:'Geist',-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;
  --font-mono:'JetBrains Mono',ui-monospace,'SF Mono',Consolas,monospace;
}
*,*::before,*::after{box-sizing:border-box;margin:0;padding:0}
html{font-size:13px}
body{font-family:var(--font-ui);background:var(--bg);color:var(--text);min-height:100vh;-webkit-font-smoothing:antialiased}
a{color:inherit}

/* ── Top nav ── */
.topnav{position:sticky;top:0;z-index:50;background:rgba(11,19,38,.92);backdrop-filter:blur(16px);
  border-bottom:1px solid var(--border);padding:0 20px;display:flex;align-items:center;gap:20px;min-height:64px;flex-wrap:wrap}
.topnav-brand{display:flex;align-items:center;gap:10px;padding:10px 0}
.topnav-dot{width:9px;height:9px;border-radius:50%;background:var(--green);box-shadow:0 0 10px rgba(16,185,129,.7);flex-shrink:0;animation:pulse-dot 2.4s ease-in-out infinite}
@keyframes pulse-dot{0%,100%{opacity:1}50%{opacity:.45}}
.topnav-title{font-size:15px;font-weight:600;color:#f8fafc;letter-spacing:-.01em;white-space:nowrap}
.topnav-meta{font-family:var(--font-mono);font-size:10.5px;color:var(--text2);display:flex;gap:6px;align-items:center;flex-wrap:wrap;white-space:nowrap}
.topnav-meta b{color:var(--accent);font-weight:600}
.topnav-meta .dim{color:var(--text3)}
.topnav-links{display:flex;align-items:center;gap:2px;padding:3px;background:var(--surface-low);border-radius:10px;flex-wrap:wrap}
.topnav-links a{padding:7px 12px;border-radius:7px;font-size:12px;color:var(--text2);text-decoration:none;white-space:nowrap;transition:background .12s,color .12s}
.topnav-links a:hover{background:var(--surface-container);color:var(--text)}
.topnav-links a.active{background:var(--surface-high);color:var(--accent);font-weight:600}
.topnav-right{margin-left:auto;display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:10px 0}
.topnav-pill{display:flex;align-items:center;gap:5px;padding:4px 9px;border-radius:8px;font-family:var(--font-mono);font-size:10.5px;white-space:nowrap}
.topnav-pill.n{background:var(--surface-low);color:var(--text2)}
.topnav-pill.g{background:var(--green-container);color:var(--green)}
.topnav-pill.a{background:var(--amber-container);color:var(--amber)}
.topnav-pill a{text-decoration:none;color:inherit;display:flex;align-items:center;gap:5px}

/* ── Buttons ── */
.btn{padding:7px 13px;background:var(--surface-container);border:1px solid var(--border);border-radius:9px;
  color:var(--text2);font-family:var(--font-ui);font-size:12px;font-weight:500;cursor:pointer;white-space:nowrap;
  transition:background .12s,color .12s,border-color .12s;text-decoration:none;display:inline-flex;align-items:center;gap:6px}
.btn:hover{background:var(--surface-high);color:var(--text);border-color:var(--border-strong)}
.btn-primary{background:linear-gradient(135deg,#0284c7,#0ea5e9);color:#fff;border-color:rgba(255,255,255,.15);
  box-shadow:0 0 14px rgba(56,189,248,.25)}
.btn-primary:hover{filter:brightness(1.08);color:#fff}
.btn-danger{border-color:rgba(244,63,94,.3);color:#fda4af}
.btn-danger:hover{background:var(--red-container);color:#fff;border-color:var(--red)}
.btn:disabled{opacity:.55;cursor:default}

/* ── Stats ── */
.stats-bar{display:flex;gap:10px;padding:16px 20px 10px;flex-wrap:wrap;align-items:stretch}
.stats-main{display:grid;grid-template-columns:repeat(auto-fit,minmax(118px,1fr));gap:8px;flex:1}
.stat-card{background:var(--surface-low);border:1px solid var(--border);border-radius:var(--radius-lg);
  padding:11px 13px;display:flex;flex-direction:column;justify-content:space-between;min-width:0;transition:background .15s}
.stat-card:hover{background:var(--surface-container)}
.stat-card .sc-num{font-family:var(--font-mono);font-size:22px;font-weight:700;line-height:1.1;letter-spacing:-.02em}
.stat-card .sc-lbl{font-size:10.5px;color:var(--text2);margin-top:4px;text-transform:uppercase;letter-spacing:.04em;font-weight:600}
.stat-card.sc-perfect .sc-num{color:#fbbf24}
.stat-card.sc-good    .sc-num{color:#4ade80}
.stat-card.sc-applied  .sc-num{color:var(--green)}
.stat-card.sc-rejected .sc-num{color:var(--red)}
.stat-card.sc-later    .sc-num{color:var(--amber)}
.stat-card.sc-total    .sc-num{color:var(--text)}
.stat-card.sc-filtered .sc-num{color:var(--accent)}
.stat-card.sc-filtered{border-color:rgba(56,189,248,.3)}
.src-bars{display:grid;grid-template-columns:1fr 1fr;gap:3px 16px;min-width:260px;max-width:420px;
  background:var(--surface-low);border:1px solid var(--border);border-radius:var(--radius-lg);padding:11px 14px;align-content:start}
.src-bar{display:flex;flex-direction:column;gap:2px;font-size:11px;padding:2px 0}
.src-bar-lbl{color:var(--text2);font-family:var(--font-mono);font-size:10.5px;display:flex;justify-content:space-between}
.src-bar-track{height:4px;background:var(--surface-highest);border-radius:3px;overflow:hidden;margin-top:1px}
.src-bar-fill{height:100%;border-radius:3px}
.src-bar-num{color:var(--text);font-weight:600;font-family:var(--font-mono)}

/* ── Toolbar / command bar ── */
.toolbar{margin:0 20px 10px;padding:10px;background:var(--surface-low);border:1px solid var(--border);
  border-radius:var(--radius-lg);display:flex;gap:7px;align-items:center;flex-wrap:wrap;position:sticky;top:64px;z-index:40;
  box-shadow:0 8px 24px -8px rgba(0,0,0,.5)}
.tb-search{flex:1;min-width:200px;padding:7px 11px;background:var(--bg2);border:1px solid var(--border);
  border-radius:var(--radius-md);color:var(--text);font-family:var(--font-ui);font-size:12.5px;outline:none;transition:border-color .12s}
.tb-search::placeholder{color:var(--text3)}
.tb-search:focus{border-color:var(--accent);box-shadow:0 0 0 3px rgba(56,189,248,.15)}
.tb-select{padding:6px 9px;background:var(--surface-highest);border:1px solid transparent;border-radius:var(--radius-md);
  color:var(--text);font-family:var(--font-ui);font-size:11.5px;cursor:pointer}
.tb-select:hover{background:var(--surface-bright)}
.tb-label{font-size:11.5px;color:var(--text2);display:flex;gap:5px;align-items:center;white-space:nowrap;cursor:pointer;font-family:var(--font-mono)}
.tb-label:hover{color:var(--text)}
.tb-label input{accent-color:var(--accent);cursor:pointer}
.tb-btn{padding:6px 11px;background:var(--surface-container);border:1px solid var(--border);border-radius:var(--radius-md);
  color:var(--accent);font-family:var(--font-ui);font-size:11.5px;cursor:pointer;white-space:nowrap;font-weight:500}
.tb-btn:hover{border-color:var(--accent);background:var(--accent-container)}
.tb-btn:disabled{opacity:.6;cursor:default}
.count-lbl{font-size:11.5px;color:var(--text3);margin-left:auto;white-space:nowrap;font-family:var(--font-mono)}

/* ── Segmented controls ── */
.seg{display:inline-flex;background:var(--bg2);border-radius:var(--radius-md);overflow:hidden;gap:0;padding:2px}
.seg-btn{padding:5px 11px;background:transparent;border:none;border-radius:var(--radius-sm);color:var(--text2);
  font-family:var(--font-ui);font-size:11.5px;cursor:pointer;transition:background .12s,color .12s}
.seg-btn:hover{color:var(--text)}
.seg-btn.active{background:var(--accent);color:#00354a;font-weight:600}
.seg-btn[data-match="perfect"].active{background:var(--ac,#22c55e);color:#04230f}
.seg-btn[data-match="good"].active{background:var(--ac,#3b82f6);color:#eff6ff}
.seg-btn[data-match="partial"].active{background:var(--ac,#eab308);color:#2a2000}
.seg-btn[data-match="poor"].active{background:var(--ac,#64748b);color:#f1f5f9}
.role-seg .seg-btn[data-role="manual"].active{background:var(--green);color:#042e1e}
.role-seg .seg-btn[data-role="auto"].active{background:var(--purple);color:#2a0845}

/* ── Table ── */
.tbl-wrap{overflow-x:auto;padding:0 20px 40px}
table{width:100%;border-collapse:collapse;background:var(--bg2);border-radius:var(--radius-lg);overflow:hidden;
  border:1px solid var(--border)}
th{background:var(--surface-high);color:var(--text3);font-weight:600;padding:9px 10px;text-align:left;white-space:nowrap;
  cursor:pointer;user-select:none;font-family:var(--font-mono);font-size:10px;text-transform:uppercase;letter-spacing:.04em}
th:hover{color:var(--accent)}
th.no-sort{cursor:default}th.no-sort:hover{color:var(--text3)}
th.asc::after{content:' ▲';font-size:8px;color:var(--accent)}
th.desc::after{content:' ▼';font-size:8px;color:var(--accent)}
td{padding:8px 10px;vertical-align:middle;border-bottom:1px solid rgba(255,255,255,.04);color:var(--text);font-size:12.5px}
tr.even td{background:var(--bg2)}
tr.odd  td{background:rgba(255,255,255,.012)}
tr:hover td{background:rgba(56,189,248,.05)!important}
tr.hidden{display:none}

/* ── Row states ── */
tr.was-visited .job-link{color:#c4b5fd}
tr.was-visited .job-link::after{content:' ✓';font-size:10px;color:var(--purple)}
tr.was-visited{opacity:.78}
tr.is-applied td{background:rgba(16,185,129,.07)!important}
tr.is-applied:hover td{background:rgba(16,185,129,.12)!important}
tr.is-rejected{opacity:.4}
tr.is-rejected td{background:rgba(244,63,94,.06)!important;text-decoration:line-through}
tr.is-later td{background:rgba(245,158,11,.07)!important}
tr.is-later:hover td{background:rgba(245,158,11,.12)!important}
tr.is-later .title-cell{border-left:3px solid var(--amber)}
tr.is-auto .title-cell{border-left:3px solid var(--purple)}
tr.sync-ok td{background:rgba(16,185,129,.18)!important;transition:background .6s ease}
tr.sync-fail td{background:rgba(244,63,94,.18)!important;transition:background .6s ease}

/* ── Cells ── */
.chk-cell{text-align:center;width:30px;padding:4px}
input[type=checkbox]{cursor:pointer;width:14px;height:14px;accent-color:var(--green)}
.chk-rejected{accent-color:var(--red)!important}
.chk-later{accent-color:var(--amber)!important}
.badge{display:inline-block;padding:2px 8px;border-radius:5px;font-family:var(--font-mono);font-size:9.5px;
  font-weight:700;white-space:nowrap;text-transform:uppercase;letter-spacing:.03em;
  background:var(--surface-highest);color:var(--text2);border:1px solid var(--border)}
.title-cell{max-width:320px}
.company-cell{color:var(--text2);font-size:12px;white-space:nowrap;max-width:160px;overflow:hidden;text-overflow:ellipsis}
.job-link{color:var(--accent);text-decoration:none;font-weight:600}
.job-link:hover{text-decoration:underline;color:#7dd3fc}
.kw{font-family:var(--font-mono);font-size:10px;color:var(--text3);margin-left:3px}
.sal-cell{font-weight:600;font-family:var(--font-mono);color:var(--green);white-space:nowrap}
.sal-cell.hourly{color:#86efac}
.sal-unknown{font-family:var(--font-mono);color:var(--text3);opacity:.55;letter-spacing:1px;cursor:help}
.h-hint{opacity:.5;font-size:10px;cursor:help}
.sal-info{position:relative;display:inline-flex;margin-left:5px;color:var(--text3);cursor:help;
  font-size:10.5px;width:14px;height:14px;align-items:center;justify-content:center;
  border:1px solid var(--border);border-radius:50%;vertical-align:middle}
.sal-info:hover,.sal-info:focus{color:var(--accent);border-color:var(--accent);outline:none}
.sal-info .sal-tooltip{display:none;position:fixed;z-index:9999;min-width:260px;
  background:var(--surface-high);border:1px solid var(--border-strong);border-radius:var(--radius-md);
  padding:10px 12px;font-size:11px;line-height:1.6;color:var(--text);
  box-shadow:0 10px 28px -6px rgba(0,0,0,.65);white-space:normal;cursor:default;font-family:var(--font-ui);
  text-transform:none;letter-spacing:normal;font-weight:400}
.sal-info .sal-tooltip.show{display:block}
.sal-tooltip .row{display:flex;justify-content:space-between;gap:14px;font-family:var(--font-mono);font-size:10.5px}
.sal-tooltip .row .lbl{color:var(--text3);font-family:var(--font-ui)}
.sal-tooltip hr{border:none;border-top:1px solid var(--border);margin:6px 0}
.num{text-align:right;white-space:nowrap;font-family:var(--font-mono)}
.loc-cell{color:var(--text2);font-size:12px;white-space:nowrap}
.age-wrap{display:flex;align-items:center;gap:5px;white-space:nowrap}
.age-bar{height:6px;border-radius:2px;flex-shrink:0}
.age-lbl{font-size:11px;font-weight:600;font-family:var(--font-mono)}
.age-na{color:var(--text3);font-size:11px}
.tech-cell{max-width:240px}
.chip{display:inline-block;padding:1px 7px;border-radius:4px;font-family:var(--font-mono);font-size:10px;
  background:var(--surface-high);color:var(--text2);margin:1px 1px;white-space:nowrap;border:1px solid var(--border)}
.prof-badge{display:inline-block;padding:1px 7px;border-radius:4px;font-size:10px;
  margin-left:5px;font-weight:600;white-space:nowrap;vertical-align:middle}

/* ── Misc shared ── */
.dup-examples{margin:-2px 20px 16px;font-size:12px;color:var(--text3)}
.dup-examples summary{cursor:pointer;color:var(--text2);user-select:none}
.dup-example-row{padding:5px 0 5px 14px;border-bottom:1px solid var(--border);color:var(--text2)}
.dup-example-row b{color:var(--amber)}
.page-footer{padding:14px 20px;border-top:1px solid var(--border);display:flex;justify-content:space-between;
  flex-wrap:wrap;gap:8px;font-family:var(--font-mono);font-size:10.5px;color:var(--text3)}
.page-footer .dot{display:inline-block;width:6px;height:6px;border-radius:50%;background:var(--green);margin-right:5px}
</style>`;

module.exports = { THEME_CSS };
