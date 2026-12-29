/* 20261209: pause once on migration; retain all settings and subsequent manual changes. */
(function(){try{const k='ac_gascheck_visual_v1',m=k+'_pause_20261209';if(!localStorage.getItem(m)){const p=JSON.parse(localStorage.getItem(k)||'{}')||{};p.on=false;localStorage.setItem(k,JSON.stringify(p));localStorage.setItem(m,'1')}}catch(_){}})();
/* ui-motion.js — 共用介面動效（2026-11-22 Paul 指定 5 項規格；GASCheck 與 AC-GA-EXP 共用同一份）
 * 1 懸停回饋：按鈕上移 2px、陰影加深、底色加深 8%、150ms ease-out、手型游標（只在有滑鼠的裝置）
 * 2 游標聚光燈：深色底的卡片網格（目前：GASCheck 平台首頁模組格），半徑 240px、15% 光圈，並照亮範圍內卡片邊框
 * 3 3D 傾斜：重點卡片（平台首頁模組卡、GA-EXP 首頁模組卡），最大 8°、透視 1000px、放大 1.02、離開 300ms 復位
 * 4 導覽列吸頂：只處理「原本就吸頂」的頁首；捲動超過 80px 時收合高度、半透明（淺色頁首→白、深色頁首→深色）、12px 毛玻璃、細陰影、200ms
 * 5 回到頂部：捲動超過一屏後右下角淡入 48px 圓鈕（會自動避開頁面原有的浮動按鈕），點擊 500ms 平滑回頂，到頂淡出
 * 安全原則：
 *  - 按鈕上移用 CSS 的 translate 屬性（不是 transform），不會蓋掉按鈕原本的 transform；卡片有原本的 transform 就不做傾斜
 *  - 卡片（data-ui-card）不套用按鈕懸停規則，避免與傾斜放大衝突
 *  - 分段切換鈕、分頁列、表格內的小按鈕、停用的按鈕不上移
 *  - 觸控手機不做 1–3（沒有滑鼠懸停）；系統設定「減少動態效果」時關閉動畫
 *  - 滑鼠追蹤與捲動都用 requestAnimationFrame 節流
 */
(function () {
  'use strict';
  if (window.UIMotion) return;
  var fine = window.matchMedia && matchMedia('(hover:hover) and (pointer:fine)').matches;
  var reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  var coarse=window.matchMedia&&matchMedia('(pointer:coarse)').matches;
  var scrollIdle=0;window.addEventListener('scroll',function(){window.__gcScrollBusy=true;clearTimeout(scrollIdle);scrollIdle=setTimeout(function(){window.__gcScrollBusy=false;},220);},{passive:true,capture:true});
  var SKIP_PARENTS = '.ptoggle,.tg,.pc-tabs,.gc-period,.seg,.segmented,[role=tablist],.tabs,.tab-bar,#page-tabs,.ptab,table,.sw,.wview-bar,.gcpt';
  var SPOT_GRIDS = ['.mod-grid'];
  var TILT_CARDS = ['.mod-grid > .mb', '.mod-grid > a', 'body > main .grid > a.card', '.grid > a.card'];
  var STICKY = ['.ga-hd', '.topbar', '.hd', '.hdr', '.header', '.exp-nav', 'body > header', 'header.plat'];

  /* ---------- CSS ---------- */
  var css = '' +
    '@media (hover:hover) and (pointer:fine){' +
    'button:not(:disabled):not(.ui-nomo):not([data-ui-card]),.btn:not(:disabled):not(.ui-nomo),[role=button]:not([aria-disabled=true]):not(.ui-nomo):not([data-ui-card]){cursor:pointer;transition-property:translate,box-shadow,background-color,color,border-color,opacity;transition-duration:150ms;transition-timing-function:ease-out}' +
    'button.ui-hov:hover,.btn.ui-hov:hover,[role=button].ui-hov:hover{translate:0 -2px;box-shadow:inset 0 0 0 999px rgba(0,0,0,.08),0 6px 14px rgba(15,23,42,.18)}' +
    '}' +
    /* 2 聚光燈 */
    '.ui-spot{position:relative;isolation:isolate}' +
    '.ui-spot::before{content:"";position:absolute;inset:-180px;pointer-events:none;z-index:0;opacity:var(--ui-on,0);transition:opacity .25s ease-out;background:radial-gradient(240px circle at var(--ui-mx,50%) var(--ui-my,50%),rgba(255,255,255,.15),transparent 70%)}' +
    '.ui-spot>*{position:relative;z-index:1}' +
    '.ui-glow{position:absolute;inset:0;border-radius:inherit;pointer-events:none;padding:1px;z-index:3;opacity:var(--ui-on,0);transition:opacity .25s ease-out;' +
    'background:radial-gradient(240px circle at var(--ui-cx,-999px) var(--ui-cy,-999px),rgba(255,255,255,.75),rgba(255,255,255,.12) 45%,transparent 70%);' +
    '-webkit-mask:linear-gradient(#000 0 0) content-box,linear-gradient(#000 0 0);-webkit-mask-composite:xor;mask:linear-gradient(#000 0 0) content-box exclude,linear-gradient(#000 0 0)}' +
    /* 3 傾斜 */
    '[data-ui-card]{will-change:transform;transform-style:preserve-3d}' +
    '[data-ui-card].ui-tilt-out{transition:transform 300ms ease-out !important}' +
    /* 4 吸頂 */
    '.ui-sticky{transition:padding 200ms ease-out,min-height 200ms ease-out,height 200ms ease-out,background-color 200ms ease-out,box-shadow 200ms ease-out,backdrop-filter 200ms ease-out}' +
    '.ui-sticky.ui-scrolled{backdrop-filter:blur(12px) saturate(1.3);-webkit-backdrop-filter:blur(12px) saturate(1.3);box-shadow:0 2px 12px rgba(15,23,42,.12) !important}' +
    '.ui-sticky.ui-scrolled.ui-light{background:rgba(255,255,255,.82) !important}' +
    '.ui-sticky.ui-scrolled.ui-dark{background:var(--ui-dark-bg,rgba(15,23,42,.82)) !important}' +
    /* 5 回頂 */
    '#ui-top{position:fixed;right:24px;bottom:24px;width:48px;height:48px;border-radius:50%;border:none;cursor:pointer;z-index:8990;background:var(--gc-hdr,#1e293b);color:#fff;font-size:20px;line-height:48px;text-align:center;box-shadow:0 6px 18px rgba(15,23,42,.28);opacity:0;pointer-events:none;translate:0 8px;transition:opacity 200ms ease-out,translate 200ms ease-out,box-shadow 150ms ease-out}' +
    '#ui-top.on{opacity:.92;pointer-events:auto;translate:0 0}' +
    '@media (hover:hover) and (pointer:fine){#ui-top.on:hover{translate:0 -3px;opacity:1;box-shadow:0 10px 22px rgba(15,23,42,.32)}}' +
    /* 6 卡片互動微變色（2026-11-22）：電腦滑鼠移入、手機手指按下時，卡片底色與邊框柔和變色；淺藍／淺綠／粉紅／粉橘輪替；深色底用 13% 色光疊加 */
    '.ui-cc{-webkit-tap-highlight-color:transparent;transition:box-shadow 150ms ease-out,border-color 150ms ease-out}' +
    '.ui-cc>td{transition:box-shadow 150ms ease-out}' +
    '@media (hover:hover) and (pointer:fine){.ui-cc:hover,.ui-cc:hover>td{box-shadow:inset 0 0 0 999px rgba(var(--ucc,96,165,250),.14) !important;border-color:rgba(var(--ucc,96,165,250),.55) !important}' +
    '.ui-cc.ui-cc-dk:hover{box-shadow:inset 0 0 0 999px rgba(var(--ucc,96,165,250),.13) !important;border-color:rgba(var(--ucc,96,165,250),.5) !important}}' +
    '@media (hover:none),(pointer:coarse){.ui-cc:active,.ui-cc:active>td{box-shadow:inset 0 0 0 999px rgba(var(--ucc,96,165,250),.18) !important;border-color:rgba(var(--ucc,96,165,250),.6) !important;transition:none}' +
    '.ui-cc.ui-cc-dk:active{box-shadow:inset 0 0 0 999px rgba(var(--ucc,96,165,250),.15) !important}}' +
    '@media (prefers-reduced-motion: reduce){button.ui-hov:hover,.btn.ui-hov:hover{translate:none}.ui-sticky,#ui-top{transition:none}}';
  function addCss() { if (document.getElementById('ui-motion-css')) return; var s = document.createElement('style'); s.id = 'ui-motion-css'; s.textContent = css; (document.head || document.documentElement).appendChild(s); }

  /* ---------- 1 懸停：標記可安全上移的按鈕 ---------- */
  function markButtons(root) {
    if (!fine) return;
    var list = (root || document).querySelectorAll('button:not(.ui-hov),.btn:not(.ui-hov),[role=button]:not(.ui-hov)');
    for (var i = 0; i < list.length; i++) {
      var b = list[i];
      if (b.hasAttribute('data-ui-card') || b.classList.contains('ui-nomo') || b.id === 'ui-top') continue;
      if (b.closest(SKIP_PARENTS)) { b.classList.add('ui-nomo'); continue; }
      var cs = getComputedStyle(b);
      if (cs.position === 'fixed' || (cs.translate && cs.translate !== 'none')) continue; /* 浮動鈕與已用 translate 的不動 */
      b.classList.add('ui-hov');
    }
  }

  /* ---------- 6 卡片微變色：找出「可以點的卡片／列」加上 ui-cc ---------- */
  var CARD_SEL = '.gk-row,.gk-h.go,.mb,.card,.recordCard,.mt-request-card,.stat-card,.exp-card,.sum-card,.recv-month-card,.recv-balance-card,.inv-card2,.proc3916-card,.cmp-rec,.gc-card,[data-ui-card],tbody>tr,[onclick]:not(button):not(input):not(select):not(option),a.card';
  var PAL = ['96,165,250', '74,222,128', '244,114,182', '251,146,60'];
  var seenC = typeof WeakSet !== 'undefined' ? new WeakSet() : null;
  function cardDark(el) { /* 半透明（<35%）的底色當作透明，往外層找真正的底色 */
    for (var e = el; e && e.nodeType === 1; e = e.parentElement) {
      var cs = getComputedStyle(e), m = String(cs.backgroundColor).match(/[\d.]+/g);
      if (m && m.length >= 3 && !(m.length > 3 && +m[3] < 0.35)) return (0.299 * m[0] + 0.587 * m[1] + 0.114 * m[2]) / 255 < 0.4;
      if (cs.backgroundImage && /gradient/.test(cs.backgroundImage)) return darkBehind(e);
    }
    return false;
  }
  function markCards() {
    var list = document.querySelectorAll(CARD_SEL);
    for (var i = 0; i < list.length; i++) {
      var el = list[i];
      if (seenC && seenC.has(el)) continue;
      if (el.offsetHeight === 0) continue; /* 還沒顯示的，之後再看 */
      if (seenC) seenC.add(el);
      if (el.tagName === 'BUTTON' || el.id === 'ui-top' || el.closest('.ui-sticky,.gmh-h,nav,.gk-top,.gk-tabs,.gk-strip,thead,.ptoggle,.tabs,[role=tablist]')) continue;
      var h = el.offsetHeight, w = el.offsetWidth; if (w < 110 || h < 26 || h > 560) continue;
      var tr = el.tagName === 'TR', cs = getComputedStyle(el);
      var click = cs.cursor === 'pointer' || el.hasAttribute('onclick') || el.tagName === 'A' || el.hasAttribute('data-ui-card') || /\b(gk-row|gk-h)\b/.test(el.className || '');
      if (!click && tr) { var td = el.querySelector('td'); click = !!(td && getComputedStyle(td).cursor === 'pointer'); }
      if (!click) continue;
      var k = 0; for (var p = el.previousElementSibling; p && k < 400; p = p.previousElementSibling) k++;
      el.style.setProperty('--ucc', PAL[k % 4]);
      el.classList.add('ui-cc'); if (cardDark(el)) el.classList.add('ui-cc-dk');
    }
  }

  /* ---------- 2 聚光燈 ---------- */
  function lum(c) { var m = String(c).match(/[\d.]+/g); if (!m || m.length < 3) return 1; if (m.length > 3 && +m[3] < 0.05) return -1; return (0.299 * m[0] + 0.587 * m[1] + 0.114 * m[2]) / 255; }
  function darkBehind(el) {
    for (var e = el; e && e.nodeType === 1; e = e.parentElement) {
      var cs = getComputedStyle(e), L = lum(cs.backgroundColor);
      if (L >= 0) return L < 0.4;
      if (cs.backgroundImage && /gradient/.test(cs.backgroundImage)) { var m = cs.backgroundImage.match(/rgba?\([^)]*\)|#[0-9a-f]{3,8}/i); if (m) { var c = m[0]; if (c[0] === '#') { var h = c.length === 4 ? c.replace(/#(.)(.)(.)/, '#$1$1$2$2$3$3') : c; c = 'rgb(' + parseInt(h.slice(1, 3), 16) + ',' + parseInt(h.slice(3, 5), 16) + ',' + parseInt(h.slice(5, 7), 16) + ')'; } return lum(c) < 0.4; } }
    }
    return false;
  }
  var spots = [];
  function setupSpots() {
    if (!fine || reduce) return;
    SPOT_GRIDS.forEach(function (sel) {
      document.querySelectorAll(sel).forEach(function (g) {
        if (g.classList.contains('ui-spot') || !darkBehind(g)) return;
        var gr = g.getBoundingClientRect(); if (gr.left < 190 || gr.right > window.innerWidth - 190) return; /* 光圈外擴 180px，空間不夠就不做，避免出現橫向捲軸 */
        g.classList.add('ui-spot'); spots.push(g);
        Array.prototype.forEach.call(g.children, function (c) { if (getComputedStyle(c).position === 'static') c.style.position = 'relative'; var gl = document.createElement('span'); gl.className = 'ui-glow'; gl.setAttribute('aria-hidden', 'true'); c.appendChild(gl); });
        g.addEventListener('pointerenter', function () { g.style.setProperty('--ui-on', '1'); Array.prototype.forEach.call(g.querySelectorAll('.ui-glow'), function (x) { x.style.setProperty('--ui-on', '1'); }); });
        g.addEventListener('pointerleave', function () { g.style.setProperty('--ui-on', '0'); Array.prototype.forEach.call(g.querySelectorAll('.ui-glow'), function (x) { x.style.setProperty('--ui-on', '0'); }); });
      });
    });
  }
  /* ---------- 3 傾斜 ---------- */
  var tilts = [];
  function setupTilt() {
    if (!fine || reduce) return;
    TILT_CARDS.forEach(function (sel) {
      document.querySelectorAll(sel).forEach(function (c) {
        if (c.hasAttribute('data-ui-card')) return;
        var t = getComputedStyle(c).transform; if (t && t !== 'none') return; /* 原本就有 transform 的卡片不動 */
        c.setAttribute('data-ui-card', '1'); tilts.push(c);
        c.addEventListener('pointerleave', function () { c.classList.add('ui-tilt-out'); c.style.transform = ''; setTimeout(function () { c.classList.remove('ui-tilt-out'); }, 320); });
      });
    });
  }
  /* 滑鼠：rAF 節流 */
  var mx = -1, my = -1, mTarget = null, mPending = false;
  function onMove(e) { mx = e.clientX; my = e.clientY; mTarget = e.target; if (!mPending) { mPending = true; requestAnimationFrame(frameMouse); } }
  function frameMouse() {
    mPending = false;
    spots.forEach(function (g) {
      var r = g.getBoundingClientRect(); if (mx < r.left - 60 || mx > r.right + 60 || my < r.top - 60 || my > r.bottom + 60) return;
      g.style.setProperty('--ui-mx', (mx - r.left + 180) + 'px'); g.style.setProperty('--ui-my', (my - r.top + 180) + 'px');
      Array.prototype.forEach.call(g.querySelectorAll('.ui-glow'), function (gl) { var cr = gl.getBoundingClientRect(); gl.style.setProperty('--ui-cx', (mx - cr.left) + 'px'); gl.style.setProperty('--ui-cy', (my - cr.top) + 'px'); });
    });
    var card = mTarget && mTarget.closest && mTarget.closest('[data-ui-card]');
    if (card) {
      var r = card.getBoundingClientRect(), px = (mx - r.left) / r.width - 0.5, py = (my - r.top) / r.height - 0.5;
      card.classList.remove('ui-tilt-out');
      card.style.transition = 'transform 80ms linear';
      card.style.transform = 'perspective(1000px) rotateX(' + (-py * 16).toFixed(2) + 'deg) rotateY(' + (px * 16).toFixed(2) + 'deg) scale(1.02)';
    }
  }

  /* ---------- 4 吸頂 ---------- */
  var stickies = [];
  function setupSticky() {
    var seen = [];
    STICKY.forEach(function (sel) {
      document.querySelectorAll(sel).forEach(function (h) {
        if (seen.indexOf(h) >= 0 || h.classList.contains('ui-sticky')) return; seen.push(h);
        var cs = getComputedStyle(h);
        if (cs.position !== 'sticky' && cs.position !== 'fixed') return; /* 只處理原本就吸頂的，避免影響版面 */
        if (coarse || h.offsetHeight < 30 || h.offsetHeight > 220) return;
        var dark = darkBehindSelf(h);
        h.classList.add('ui-sticky', dark ? 'ui-dark' : 'ui-light');
        var hdr = getComputedStyle(document.documentElement).getPropertyValue('--gc-hdr').trim();
        if (dark) h.style.setProperty('--ui-dark-bg', hdr ? 'color-mix(in srgb,' + hdr + ' 84%,transparent)' : 'rgba(15,23,42,.82)');
        stickies.push({ el: h, pt: parseFloat(cs.paddingTop) || 0, pb: parseFloat(cs.paddingBottom) || 0, h: h.offsetHeight });
      });
    });
  }
  function darkBehindSelf(h) { var cs = getComputedStyle(h), L = lum(cs.backgroundColor); if (cs.backgroundImage && /gradient/.test(cs.backgroundImage)) return lum(cs.color) > 0.6; if (L < 0) return lum(cs.color) > 0.6; return L < 0.45; }
  var sPending = false, lastY = -1;
  function onScroll() { if (!sPending) { sPending = true; requestAnimationFrame(frameScroll); } }
  function frameScroll() {
    sPending = false; var y = window.scrollY || document.documentElement.scrollTop || 0; if (y === lastY) return; lastY = y;
    var was = document.querySelector('.ui-sticky.ui-scrolled') != null; var on = was ? y > 56 : y > 80; /* 上下緩衝，避免在 80px 附近閃動 */
    stickies.forEach(function (s) {
      if (s.el.classList.contains('ui-scrolled') === on) return;
      s.el.classList.toggle('ui-scrolled', on);
      /* 高度收合：依 80→64 的比例（收 20%）縮小上下內距（只動內距、不動內容），原本就很矮的頁首不壓縮 */
      if (on && s.h > 52) { var cut = Math.min(s.h * 0.2, Math.max(0, s.pt + s.pb - 6)), share = (s.pt + s.pb) ? s.pt / (s.pt + s.pb) : 0.5; s.el.style.paddingTop = (s.pt - cut * share) + 'px'; s.el.style.paddingBottom = (s.pb - cut * (1 - share)) + 'px'; }
      else { s.el.style.paddingTop = ''; s.el.style.paddingBottom = ''; }
    });
    var btn = document.getElementById('ui-top');
    if (btn) { var show = y > window.innerHeight; if (show && !btn.classList.contains('on') && !coarse) placeTop(btn); btn.classList.toggle('on', show); }
  }

  /* ---------- 5 回到頂部 ---------- */
  function placeTop(btn) {
    /* 避開右下角原有的浮動按鈕（例如 📥🖼️、💡、匯入鈕） */
    var W = window.innerWidth, H = window.innerHeight, bottom = 24;
    var all = document.querySelectorAll('#vrtScrollEnds,#vrtReturnDock,#vpBtn,#vmBox,#gv-settings,.floating-btn,.fab,[style*="position:fixed"],[style*="position: fixed"]');
    for (var i = 0; i < all.length; i++) {
      var e = all[i]; if (e === btn || e.offsetWidth === 0) continue;
      var cs = getComputedStyle(e); if (cs.position !== 'fixed' || cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0) continue;
      var r = e.getBoundingClientRect(); if (r.width > W * 0.6 || r.height > H * 0.5) continue;
      if (r.right > W - 90 && r.bottom > H - 220 && r.top < H) bottom = Math.max(bottom, H - r.top + 12);
    }
    btn.style.bottom = bottom + 'px';
  }
  function scrollTop500() {
    var y0 = window.scrollY || document.documentElement.scrollTop, t0 = performance.now(), d = reduce ? 1 : 500;
    function ease(t) { return 1 - Math.pow(1 - t, 3); }
    function step(now) { var p = Math.min(1, (now - t0) / d); window.scrollTo(0, Math.round(y0 * (1 - ease(p)))); if (p < 1) requestAnimationFrame(step); }
    requestAnimationFrame(step);
  }
  function setupTop() {
    if (document.getElementById('ui-top')) return;
    var b = document.createElement('button'); b.type = 'button'; b.id = 'ui-top'; b.textContent = '↑';
    b.setAttribute('aria-label', 'Back to top'); b.title = '回到頂部 / Back to top';
    b.addEventListener('click', scrollTop500);
    document.body.appendChild(b);
  }

  /* ---------- 啟動 ---------- */
  function boot() {
    addCss(); setupTop(); if(!coarse){setupSticky(); setupSpots(); setupTilt(); markButtons(); markCards();}
    try { document.addEventListener('touchstart', function () {}, { passive: true }); } catch (e) {} /* 讓手機的 :active 按下變色生效 */
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', function () { var b = document.getElementById('ui-top'); if (b && b.classList.contains('on')) placeTop(b); }, { passive: true });
    if (fine && !reduce) document.addEventListener('pointermove', onMove, { passive: true });
    frameScroll();
    /* 頁面會動態產生按鈕與卡片：稍後與每次 DOM 大變動後補標記（節流） */
    var mt = null;
    try { if(!coarse)new MutationObserver(function (rs) { if (mt||!rs.some(r=>[...r.addedNodes].some(n=>n.nodeType===1))) return; var run=function(){if(window.__gcScrollBusy){mt=setTimeout(run,250);return;}mt=null;markButtons();setupSticky();setupSpots();setupTilt();markCards();};mt=setTimeout(run,500); }).observe(document.body, { childList: true, subtree: true }); } catch (e) {}
  }
  addCss();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { setTimeout(boot, 300); }); else setTimeout(boot, 300);
  window.UIMotion = { refresh: function () { markButtons(); setupSticky(); setupSpots(); setupTilt(); markCards(); } };
})();
/* 2026-11-24 Paul：回平台選單改成 🏠 小圖示（＋名稱）跟 ‹ 箭頭，放在上方標題列 logo 旁邊，不再佔一整條 */
function __fxPlaceHome(a,name){
 a.innerHTML='<span style="font-size:15px;line-height:1">‹</span><span style="font-size:15px;line-height:1">🏠</span><b>'+name+'</b>';
 a.title='回 '+name+' 選單 Back to menu';
 var base='font:700 12px/1 system-ui,"Noto Sans TC",sans-serif;text-decoration:none;display:inline-flex;align-items:center;gap:4px;padding:6px 10px;border-radius:999px;white-space:nowrap;flex:none;';
 var light='color:#0f172a;background:#fff;border:1px solid rgba(15,23,42,.18);box-shadow:0 1px 4px rgba(15,23,42,.12);',dark='color:#fff;background:rgba(255,255,255,.16);border:1px solid rgba(255,255,255,.35);';
 function lum(c){var m=String(c||'').match(/[\d.]+/g);if(!m||m.length<3||(m.length>3&&+m[3]<.5))return null;return (0.2126*m[0]+0.7152*m[1]+0.0722*m[2])/255}
 function bgL(el){while(el&&el!==document.documentElement){var cs=getComputedStyle(el),l=lum(cs.backgroundColor);if(l===null&&/gradient/.test(cs.backgroundImage)){var g=cs.backgroundImage.match(/rgba?\([^)]+\)/);l=g&&lum(g[0])}if(l!==null)return l;el=el.parentElement}return 1}
 var W=innerWidth,hdr=null,c=document.querySelectorAll('header,.header,.hdr,.top,.topbar,#topbar,.app-header,.ct-apphead,.hd,.head,.appbar,.app-bar');
 for(var i=0;i<c.length&&!hdr;i++){var r=c[i].getBoundingClientRect(),cs=getComputedStyle(c[i]);if(cs.display!=='none'&&r.width>=W*.6&&r.top<120&&r.height>=28&&r.height<260)hdr=c[i]}
 var spot=null;
 if(hdr){var hr=hdr.getBoundingClientRect(),y=hr.top+Math.min(hr.height/2,40),x=hr.left+Math.min(30,hr.width*.05);
  /* 找左上角那塊（logo／VRT／標題）→ 放在它前面 */
  var p=document.elementFromPoint(Math.max(x,4),Math.max(y,4));
  if(p&&hdr.contains(p)&&p!==hdr){while(p.parentElement&&p.parentElement!==hdr){var ps=getComputedStyle(p.parentElement);if(/flex|grid/.test(ps.display)&&!/column/.test(ps.flexDirection))break;p=p.parentElement}spot=p}
  else{var f=hdr.firstElementChild;while(f&&/^(SCRIPT|STYLE)$/.test(f.tagName))f=f.nextElementSibling;spot=f}}
 if(spot&&spot.parentElement){var pd=getComputedStyle(spot.parentElement).display;a.style.cssText=base+(bgL(spot.parentElement)<.45?dark:light)+'margin-right:8px;'+(/flex|grid/.test(pd)?'':'vertical-align:middle;');spot.parentElement.insertBefore(a,spot);return true}
 a.style.cssText=base+light+'position:fixed;top:6px;left:6px;z-index:80;opacity:.95';document.body.appendChild(a);return false}
/* ── 回平台選單（2026-11-22 Paul：每頁最上面一條，不用退出再進來；頁面最上面已經有回選單的連結就不加；放在平台框架裡面時不加）── */
(function(){var O={href:'./ac_gascheck_portal_v1.html',name:'GASCheck',skip:/^(ac_gascheck_portal_v1\.html|index\.html)$/,alt:null};
 function run(){try{if(window.top!==window.self||document.getElementById('fx-home')||/[?&]embed=1/.test(location.search))return;
  var file=location.pathname.split('/').pop()||'index.html';if(O.skip.test(file))return;
  var target=new URL(O.href,location.href).pathname,ls=document.querySelectorAll('a[href]');
  for(var i=0;i<ls.length;i++){var a=ls[i];if(/^\s*PROD v/i.test(a.textContent||''))continue;var u;try{u=new URL(a.getAttribute('href'),location.href)}catch(e){continue}
   if(u.pathname===target||(O.alt&&O.alt.test(u.pathname))){var r=a.getBoundingClientRect();if(r.width>0&&r.height>0&&r.top<180)return}}
  var b=document.createElement('a');b.id='fx-home';b.href=O.href;b.setAttribute('data-fx','off');__fxPlaceHome(b,O.name)}catch(e){}}
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',function(){setTimeout(run,700)});else setTimeout(run,700)})();

/* GAS Check visual overlay 20261204.1 */
(function gasVisual(){
'use strict';
const w=window,d=document,H=d.documentElement;if(w.GCVisual||!location.pathname.includes('/ac-gascheck/')||new URLSearchParams(location.search).get('gv')==='off')return;
const K='ac_gascheck_visual_v1',defaults={on:false,speed:.25,depth:0,mode:'loop',seconds:10},rm=matchMedia('(prefers-reduced-motion: reduce)');let p=load(),timer=0,settle=0,queued=0;
function load(){try{const x=JSON.parse(localStorage.getItem(K)||'{}');return {on:x.on===true,speed:[.15,.25,.35,.5,.75,1,1.5,2].includes(x.speed)?x.speed:.25,depth:[0,1,2,3].includes(x.depth)?x.depth:0,mode:['loop','ambient','static'].includes(x.mode)?x.mode:'loop',seconds:[5,10,15,20,30,45,60,120].includes(x.seconds)?x.seconds:10}}catch(_){return {...defaults}}}
const lang=()=>{try{const x=localStorage.getItem('gc_lang')||H.lang||'zh';return x.startsWith('en')?'en':x.startsWith('km')?'km':'zh'}catch(_){return 'zh'}},T=(z,e,k)=>lang()==='en'?e:lang()==='km'?k:z,B=(z,e,k)=>lang()==='km'?k+' / '+e:z+' / '+e,active=()=>p.on&&!rm.matches&&!d.hidden;
const css=`
.gv-net{margin:12px 0;padding:12px;border:1.5px solid #6986a7;border-radius:14px;background:radial-gradient(ellipse at center,#254569,#101e32 72%);color:#e8f4ff}.gv-net h3{margin:0 0 5px;font:700 15px system-ui}.gv-net p{font:11px/1.5 system-ui;color:#b8d1e6;margin:0 0 4px}.gv-net svg{display:block;width:100%;max-height:420px}.gv-net a{cursor:pointer}.gv-net a:focus-visible{outline:2px solid #fff}.gv-net text{pointer-events:none;font-family:system-ui,sans-serif}.gv-net .gv-line{opacity:.7}.gv-dot{offset-distance:0%;offset-rotate:0deg;opacity:0}.gv-node{transform-box:fill-box;transform-origin:center}.gv-ring{transform-box:fill-box;transform-origin:center;opacity:.5}
html[data-gv-depth="3"] .gv-net{box-shadow:0 7px 16px #14233855,inset 0 2px 4px #ffffff33}html[data-gv-depth="3"] .gv-bar{box-shadow:inset 0 3px 4px #ffffff55,inset 0 -3px 4px #17243e44}html[data-gv-depth="0"] :is(.gv-net,.gv-bar){box-shadow:none!important}
html[data-gv-on="1"] .gv-playing .gv-dot{animation:gv-travel calc(2s * var(--gv-time)) linear infinite;animation-delay:var(--gv-delay,0s)}
html[data-gv-on="1"] .gv-playing .gv-ring{animation:gv-ring calc(2.4s * var(--gv-time)) ease-out infinite;animation-delay:var(--gv-delay,0s)}
html[data-gv-on="1"] .gv-playing .gv-node{animation:gv-node calc(.65s * var(--gv-time)) ease-out both;animation-delay:var(--gv-delay,0s)}
.gv-bar{position:relative;overflow:hidden;transform-origin:left}
html[data-gv-on="1"] .gv-playing.gv-bar{animation:gv-grow clamp(1.4s,calc(.9s * var(--gv-time)),3.8s) cubic-bezier(.35,.05,.35,1) both}
html[data-gv-on="1"] .gv-playing.gv-bar::after{content:"";position:absolute;inset:0;pointer-events:none;background:linear-gradient(105deg,transparent,#fff7,transparent);animation:none;opacity:0}
html[data-gv-on="1"] .gv-playing.gcpt-svg{animation:gv-reveal calc(.8s * var(--gv-time)) ease-out both}
html[data-gv-settled="1"] .gv-playing,html[data-gv-settled="1"] .gv-playing *,html[data-gv-settled="1"] .gv-playing::after{animation:none!important}
.gv-count{position:relative;color:transparent!important}.gv-count::after{content:attr(data-gv-n);position:absolute;inset:0;color:var(--gv-ink);text-align:inherit;pointer-events:none;font:inherit}
.gv-settings{display:inline-flex;align-items:center;gap:4px;padding:6px 9px;border:1px solid #8295a9;border-radius:8px;background:#edf3f7;color:#183049;font:600 12px system-ui;cursor:pointer;white-space:nowrap}.gv-dialog{margin:auto!important;width:min(440px,92vw);max-height:85dvh;overflow:auto;box-sizing:border-box;padding:15px;border:2px solid #8195a9;border-radius:12px;background:#f3f7fa;color:#183049;font:14px/1.5 system-ui}.gv-dialog::backdrop{background:#14233a88}.gv-dialog label{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin:10px 0}.gv-dialog select,.gv-dialog button,.gv-footer button{font:inherit;padding:7px 8px;border:1px solid #8195a9;border-radius:6px;background:#fff;color:#183049}.gv-footer{display:flex;gap:6px;position:sticky;bottom:0;padding:8px 0;background:#fff;z-index:3}.gv-footer button{flex:1;font-size:12px;cursor:pointer}
@keyframes gv-travel{0%{offset-distance:0%;opacity:0}8%{opacity:1}90%{opacity:1}100%{offset-distance:100%;opacity:0}}@keyframes gv-ring{0%{transform:scale(.85);opacity:.8}100%{transform:scale(1.65);opacity:0}}@keyframes gv-node{from{opacity:.4;transform:scale(.75)}to{opacity:1;transform:scale(1)}}@keyframes gv-grow{from{transform:scaleX(.08)}to{transform:scaleX(1)}}@keyframes gv-shine{0%,10%{transform:translateX(-120%)}80%,100%{transform:translateX(120%)}}@keyframes gv-reveal{from{clip-path:inset(0 100% 0 0)}to{clip-path:inset(0)}}
@media(prefers-reduced-motion:reduce){.gv-playing,.gv-playing *, .gv-playing::after{animation:none!important}}@media print{.gv-net,.gv-settings,.gv-footer{display:none!important}}
`;
const st=d.createElement('style');st.id='gc-visual-css';st.textContent=css;d.head.append(st);
const seen=new Set(),visible=new Set(),sig=new WeakMap(),numbers=new Map(),charts=new Map();
const NUM='.stat-v,.stat-n,.stat-val,.stat-num,.kpi-n,.kpi-value,.gcpt-kpi .v,.gcpt-br .vl,.stat-card .value';
const BARS='.gcpt-br .tk>i,.gcpt-kpi .t>i,.bar-fill';
function chartFor(x){try{return w.Chart?.getChart?.(x)||Object.values(w.Chart?.instances||{}).find(c=>c.canvas===x)}catch(_){return null}}
function clearNum(x){let a=numbers.get(x);if(a)cancelAnimationFrame(a.raf);numbers.delete(x);x.classList.remove('gv-count');x.removeAttribute('data-gv-n');x.style.removeProperty('--gv-ink')}
function count(x){if(numbers.has(x)||x.children.length)return;let f=x.textContent.trim();if(shownNumber.get(x)===f)return;shownNumber.set(x,f);if(!/^-?[\d,]+(?:\.\d+)?%?$/.test(f))return;let v=Number(f.replace(/[,%]/g,''));if(!Number.isFinite(v))return;const dec=(f.split('.')[1]||'').replace('%','').length,a={raf:0};numbers.set(x,a);x.style.setProperty('--gv-ink',getComputedStyle(x).color);x.dataset.gvN=f;x.classList.add('gv-count');let t0=0;function tick(t){if(!active()||!x.isConnected||x.textContent.trim()!==f){clearNum(x);return}if(!t0)t0=t;let q=Math.min(1,(t-t0)/(700/p.speed));x.dataset.gvN=(v*(1-(1-q)**3)).toLocaleString('en-US',{minimumFractionDigits:dec,maximumFractionDigits:dec})+(f.endsWith('%')?'%':'');if(q<1)a.raf=requestAnimationFrame(tick);else clearNum(x)}a.raf=requestAnimationFrame(tick)}
function chart(x){let c=chartFor(x);if(!c||!c.config?.options)return;try{let o=c.config.options;if(!charts.has(c))charts.set(c,o.animation);let old=charts.get(c);o.animation={...(old&&typeof old==='object'?old:{}),duration:Math.round(750/p.speed),easing:'easeOutQuart'};c.stop?.();c.reset?.();c.update()}catch(_){}}
function restore(c){try{if(!charts.has(c))return;c.stop?.();c.config.options.animation=charts.get(c);if(c.canvas?.isConnected)c.update('none')}catch(_){}charts.delete(c)}
function play(x){if(!active()||w.__gcScrollBusy||H.dataset.gvSettled==='1')return;x.classList.add('gv-playing');if(x.tagName==='CANVAS')chart(x);else if(x.matches(NUM))count(x)}
const io=typeof IntersectionObserver==='function'?new IntersectionObserver(es=>{for(const e of es)targetVisible.set(e.target,e.isIntersecting);for(const e of es)for(const x of targets.get(e.target)||[]){if(e.isIntersecting){if(visible.has(x))continue;visible.add(x);play(x)}else{if(!visible.delete(x))continue;x.classList.remove('gv-playing');if(numbers.has(x))clearNum(x)}}},{threshold:0}):null;
const targets=new Map(),targetVisible=new WeakMap(),targetFor=new WeakMap(),shownNumber=new WeakMap();function attachVisual(x){const t=x.matches(BARS)&&x.parentElement?x.parentElement:x;let s=targets.get(t);if(!s){s=new Set();targets.set(t,s);io.observe(t)}s.add(x);targetFor.set(x,t);if(targetVisible.get(t)){visible.add(x);play(x)}}function detachVisual(x){const t=targetFor.get(x),s=targets.get(t);if(!s)return;s.delete(x);targetFor.delete(x);if(!s.size){io?.unobserve(t);targets.delete(t)}}
function watch(x){if(seen.has(x))return;seen.add(x);if(io)attachVisual(x);else{visible.add(x);play(x)}}
function network(){if(w.VRTFiberHome)return;const grid=d.querySelector('.mod-grid');if(!grid)return;const links=[...grid.querySelectorAll('a.mb[href]')];if(!links.length)return;const key=links.map(a=>a.querySelector('.mb-zh')?.textContent.trim()).join('|');let old=d.querySelector('.gv-net');if(old?.dataset.key===key)return;if(old)old.remove();const section=d.createElement('section');section.className='gv-net';section.dataset.key=key;section.dataset.vt='off';section.dataset.fx='off';const h=d.createElement('h3');h.textContent=T('GA 廠務分流控制中心','GA facility flow center','មជ្ឈមណ្ឌលគ្រប់គ្រង GA');const n=d.createElement('p');n.textContent=T('點選各節點進入原分頁。光點表示功能連接，非即時雲端傳輸。','Tap a node to open its module. Lights represent navigation, not live cloud transfers.','ចុចលើចំណុចដើម្បីបើកផ្នែក។ ពន្លឺបង្ហាញតំណ មិនមែនការផ្ទេរទិន្នន័យផ្ទាល់។');section.append(h,n);
const ns='http://www.w3.org/2000/svg',make=(tag,attrs,parent)=>{const e=d.createElementNS(ns,tag);Object.entries(attrs).forEach(([k,v])=>e.setAttribute(k,String(v)));parent.append(e);return e},s=make('svg',{viewBox:'0 0 440 420',role:'group','aria-label':h.textContent},section),defs=make('defs',{},s),C=['#62baff','#b7a0ff','#46dfb1','#ffbb66','#ff8bb8','#45cbe4','#e5d36d'],cx=220,cy=200;
C.forEach((c,i)=>{const g=make('radialGradient',{id:'gv-grad'+i},defs);make('stop',{offset:'0%','stop-color':c},g);make('stop',{offset:'100%','stop-color':'#193858'},g)});
links.forEach((a,i)=>{const t=i*Math.PI*2/links.length-Math.PI/2,x=cx+145*Math.cos(t),y=cy+139*Math.sin(t),c=C[i%C.length],dx=x-cx,dy=y-cy,len=Math.hypot(dx,dy),sx=cx+dx*35/len,sy=cy+dy*35/len,ex=x-dx*25/len,ey=y-dy*25/len,path='M '+sx+' '+sy+' L '+ex+' '+ey;make('path',{d:path,fill:'none',stroke:c,'stroke-width':2,class:'gv-line'},s);for(let j=0;j<3;j++){const dot=make('circle',{cx:0,cy:0,r:j===0?4:2.5,fill:j===0?'#f3fcff':c,stroke:c,'stroke-width':1.5,class:'gv-dot'},s);dot.style.offsetPath='path("'+path+'")';dot.style.setProperty('--gv-delay',(-j*2.5-i*.3)+'s');}const l=make('a',{href:a.getAttribute('href'),tabindex:0},s),g=make('g',{class:'gv-node',style:'--gv-delay:'+i*.12+'s'},l);make('circle',{cx:x,cy:y,r:27,fill:'none',stroke:c,'stroke-width':1.5,class:'gv-ring',style:'--gv-delay:'+i*.3+'s'},g);make('circle',{cx:x,cy:y,r:24,fill:'url(#gv-grad'+i%C.length+')',stroke:c,'stroke-width':2},g);make('text',{x,y:y+6,'text-anchor':'middle','font-size':17},g).textContent=a.querySelector('.mb-ic')?.textContent.trim()||'•';let z=a.querySelector('.mb-zh')?.textContent.trim()||a.textContent.trim();l.setAttribute('aria-label',z);const tx=make('text',{x,y:y+42,'text-anchor':'middle',fill:'#eef8ff','font-size':z.length>18?10:12,'font-weight':600},g);tx.textContent=z;make('title',{},g).textContent=z;});make('circle',{cx,cy,r:36,fill:'#254d73',stroke:'#a5dbfa','stroke-width':2.5},s);make('text',{x:cx,y:cy-3,'text-anchor':'middle',fill:'#fff','font-size':15,'font-weight':700},s).textContent='GAS';make('text',{x:cx,y:cy+13,'text-anchor':'middle',fill:'#b8ddf4','font-size':12},s).textContent='CHECK';grid.before(section);watch(section)}
function settings(){let x=d.getElementById('gv-dialog');if(!x){x=d.createElement('dialog');x.id='gv-dialog';x.className='gv-dialog';d.body.append(x)}const opts=(a,v)=>a.map(([k,n])=>'<option value="'+k+'" '+(String(k)===String(v)?'selected':'')+'>'+n+'</option>').join('');x.innerHTML='<h3>'+B('平台特效','Visual effects','ចលនា')+'</h3><label>'+B('特效','Effects','ចលនា')+'<input id="gv-on" type="checkbox" '+(p.on?'checked':'')+'></label><label>'+B('速度','Speed','ល្បឿន')+'<select id="gv-speed">'+opts([.15,.25,.35,.5,.75,1,1.5,2].map(n=>[n,n+'×']),p.speed)+'</select></label><label>'+B('3D 深度','Depth','ជម្រៅ')+'<select id="gv-depth">'+opts([[0,'0'],[1,'1'],[2,'2'],[3,B('深度','Deep','ជ្រៅ')]],p.depth)+'</select></label><label>'+B('播放模式','Playback','របៀបចាក់')+'<select id="gv-mode">'+opts([['loop',B('循環','Loop','ចាក់ឡើងវិញ')],['ambient',B('微動態','Ambient','ចលនាបន្ត')],['static',B('播完靜止','Static','ឈប់')]],p.mode)+'</select></label><label>'+B('重播間隔（秒）','Replay seconds','វិនាទី')+'<select id="gv-sec">'+opts([5,10,15,20,30,45,60,120].map(n=>[n,n]),p.seconds)+'</select></label><p>'+T('GAS Check 所有分頁共用；不修改檢查或雲端資料。','Shared across GAS Check pages; does not edit inspection or cloud data.','ប្រើរួមគ្រប់ទំព័រ')+'</p><button type="button" id="gv-reset">'+B('恢復預設','Reset','កំណត់ឡើងវិញ')+'</button> <button type="button" id="gv-done">'+B('完成','Done','រួចរាល់')+'</button>';const save=()=>{try{localStorage.setItem(K,JSON.stringify(p))}catch(_){}apply();cycle()};x.querySelectorAll('input,select').forEach(e=>e.onchange=()=>{p={on:x.querySelector('#gv-on').checked,speed:+x.querySelector('#gv-speed').value,depth:+x.querySelector('#gv-depth').value,mode:x.querySelector('#gv-mode').value,seconds:+x.querySelector('#gv-sec').value};save()});x.querySelector('#gv-reset').onclick=()=>{p={...defaults};save();settings()};x.querySelector('#gv-done').onclick=()=>x.close();if(!x.open)x.showModal()}
function place(){let b=d.getElementById('gv-settings');if(!b){b=d.createElement('button');b.type='button';b.id='gv-settings';b.className='gv-settings';b.dataset.fx='off';b.dataset.vt='off';b.onclick=settings;const grid=d.querySelector('.mod-grid'),head=d.querySelector('header,.header,.hdr,.topbar,.app-header,.head');if(grid)grid.before(b);else if(head)head.append(b);else d.body.prepend(b)}const label='⚙ '+T('特效','FX','ចលនា')+' '+(p.on?p.speed+'×':'OFF');if(b.textContent!==label)b.textContent=label;for(const id of ['vmPanel','vpPanel']){const panel=d.getElementById(id);if(!panel||panel.hidden||panel.querySelector('.gv-footer'))continue;const row=d.createElement('div');row.className='gv-footer';row.innerHTML='<button type="button" data-gv-open>⚙ 特效 / FX</button><button type="button" data-gv-done>完成 / Done</button>';panel.append(row)}}
d.addEventListener('click',e=>{const b=e.target.closest('[data-gv-open],[data-gv-done]');if(!b||!b.closest('#vmPanel,#vpPanel'))return;e.preventDefault();e.stopImmediatePropagation();b.closest('#vmPanel,#vpPanel').hidden=true;if(b.hasAttribute('data-gv-open'))settings()},true);
function scan(){if(!active()){place();return;}for(const x of seen)if(!x.isConnected){detachVisual(x);seen.delete(x);visible.delete(x);if(numbers.has(x))clearNum(x)}for(const c of charts.keys())if(!c.canvas?.isConnected)charts.delete(c);d.querySelectorAll(BARS).forEach(x=>{if(x.closest('#kn-mask,.pkn-mask,.gip-ov,.modal,dialog,[aria-modal="true"],[data-fx="off"]'))return;x.classList.add('gv-bar');x.dataset.vt='off'});d.querySelectorAll('canvas,.gcpt-svg,'+NUM+','+BARS).forEach(x=>{if(x.closest('.gv-dialog,#vmPanel,#vpPanel,#kn-mask,.pkn-mask,.gip-ov,.modal,dialog,[aria-modal="true"],[data-fx="off"]'))return;let c=x.tagName==='CANVAS'?chartFor(x):null;if(x.tagName==='CANVAS'&&!c)return;let key=c?JSON.stringify([c.id,c.data.labels,c.data.datasets.map(y=>y.data)]):x.matches(NUM)?x.textContent.trim():(x.style.width||'')+'|'+(x.style.height||'');let old=sig.get(x);sig.set(x,key);watch(x);if(old!==undefined&&old!==key&&visible.has(x)&&active()){if(numbers.has(x))clearNum(x);x.classList.remove('gv-playing');void x.offsetWidth;play(x)}});network();place()}
function cycle(){if(!active()||w.__gcScrollBusy)return;H.dataset.gvSettled='0';let xs=[...visible].filter(x=>x.isConnected&&!x.matches('.gv-net')&&!x.matches(NUM));xs.forEach(x=>{x.classList.remove('gv-playing');if(numbers.has(x))clearNum(x)});void H.offsetWidth;xs.forEach(play);if(p.mode==='static'){clearTimeout(settle);settle=setTimeout(()=>{H.dataset.gvSettled='1';for(const c of [...charts.keys()])restore(c)},Math.max(9000,2400/p.speed))}}
function apply(){H.dataset.gvOn=active()?'1':'0';H.dataset.gvDepth=String(p.depth);H.dataset.gvSettled='0';H.style.setProperty('--gv-time',1/p.speed);clearInterval(timer);clearTimeout(settle);if(!active()){for(const x of seen){x.classList.remove('gv-playing');if(numbers.has(x))clearNum(x)}for(const c of [...charts.keys()])restore(c)}else{for(const x of visible)if(x.matches('.gv-net'))play(x);if(p.mode==='loop')timer=setInterval(()=>{if(!w.__gcScrollBusy)cycle()},p.seconds*1000)}place()}
function queue(){if(queued)return;const run=()=>{if(w.__gcScrollBusy){queued=setTimeout(run,250);return;}queued=0;scan()};queued=setTimeout(run,300)}
w.GCVisual={settings,replay:cycle,version:'20261204.1'};function boot(){apply();scan();cycle();new MutationObserver(rs=>{if(rs.some(r=>r.type==='characterData'||r.type==='attributes'||[...r.addedNodes,...r.removedNodes].some(n=>n.nodeType===1||n.nodeType===3)))queue()}).observe(d.body,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['hidden']});w.addEventListener('gc:langchange',queue);w.addEventListener('storage',e=>{if(e.key===K){p=load();apply();cycle()}});d.addEventListener('visibilitychange',()=>{apply();if(!d.hidden){scan();cycle()}});rm.addEventListener?.('change',()=>{apply();cycle()});d.addEventListener('click',queue,{passive:true});d.addEventListener('change',queue,{passive:true});w.addEventListener('load',queue);setTimeout(queue,1000)}
if(d.readyState==='loading')d.addEventListener('DOMContentLoaded',boot,{once:true});else boot();
})();

/* VRT appearance v14 (Admin OS excluded) */
(function(){if(!/\/(?:ac-hra-pay|ac-hra-portal|ac-gascheck|ac-gas-sec|ac-ga-exp|ac-audit|vrt-prod|PSJHR)\//i.test(location.pathname)||window.VRTSurface14||document.querySelector('script[src*="vrt-surface-v14.js"]'))return;let x=document.createElement('script');x.src='./gc-surface-lite.js?v=20261209.1';x.defer=true;(document.head||document.documentElement).append(x)})();

/* GASCheck mobile: keep theme colours but remove expensive background compositing. */
(function(){const d=document,s=d.createElement('style');s.id='gc-scroll-lite';s.textContent=`@media(max-width:820px),(pointer:coarse){html:root body{background-attachment:scroll!important}html:root[data-vrt-scene] body{background-attachment:scroll!important}html:root body :is([data-vrt-surface],.card,.panel,.acard,.topbar,.tabs,.ui-sticky,.loc-rule-card,.loc-rule-chip,.gip-row,button,select,input){backdrop-filter:none!important;-webkit-backdrop-filter:none!important}html:root body :is(.acard,.loc-rule-card,.gip-row){box-shadow:0 1px 3px #0002!important}html:root body :is(.loc-rule-chip,.sl,.gip-row,.acard){transition:none!important}html:root body .ui-sticky{transition:none!important}}`;d.head.append(s);})();
