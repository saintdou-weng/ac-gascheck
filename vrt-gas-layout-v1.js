/* GAS layout controls. Operates only on explicitly enabled pages and original UI nodes. */
(() => {
'use strict';
const d=document,h=d.documentElement,platform=h.dataset.gasLayoutPlatform;
if(!['check','expense','psjgas'].includes(platform)||h.hasAttribute('data-gas-layout-ready')||new URLSearchParams(location.search).has('qr'))return;
h.setAttribute('data-gas-layout-ready','');
const words={
 effects:['特效','Effects','បែបផែន'],sort:['排序','Order','លំដាប់'],palette:['調色盤','Palette','ក្ដារពណ៌'],
 close:['關閉','Close','បិទ'],tabs:['分頁','Tabs','ផ្ទាំង'],module:['模組','Module','ម៉ូឌុល'],
 arrange:['🔒 調整首頁卡片','🔒 Arrange home cards','🔒 រៀបកាតទំព័រដើម'],lock:['🔓 鎖定順序','🔓 Lock order','🔓 ចាក់សោលំដាប់'],
 choose:['選擇要移動的卡片','Pick a card to move','ជ្រើសកាតដើម្បីផ្លាស់ទី'],reset:['還原預設','Restore default','ស្ដារលំនាំដើម'],
 up:['向上交換','Swap up','ប្ដូរឡើងលើ'],down:['向下交換','Swap down','ប្ដូរចុះក្រោម'],left:['向左交換','Swap left','ប្ដូរទៅឆ្វេង'],right:['向右交換','Swap right','ប្ដូរទៅស្ដាំ'],
 moved:['已交換','Swapped','បានប្ដូរ'],saved:['同瀏覽器保留順序','Saved in this browser','រក្សាលំដាប់ក្នុងកម្មវិធីរុករកនេះ']
};
const w=k=>words[k][/^en/i.test(h.lang)?1:/^(km|kh)/i.test(h.lang)?2:0];
function el(tag,cls){const e=d.createElement(tag);if(cls)e.className=cls;return e}
function label(e,s){if(e.textContent!==s)e.textContent=s}
function btn(key,fn){const b=el('button','gas-layout-button');b.type='button';b.onclick=fn;if(key)label(b,w(key));return b}
const settings={
 check:{effect:'#gv-settings',palette:'#gc-theme-btn',dialog:'#gv-dialog',home:'.mod-grid[data-gas-home-grid]',card:'a.mb[href]',caption:'.mb-zh'},
 expense:{effect:'#ga-fx-v1',dialog:'#gafx-dialog',home:'.grid[data-gas-home-grid]',card:'a.card[href]',caption:'.card-name'},
 psjgas:{effect:'#vrt-page-motion',palette:'.topbar .ga-theme-trigger',home:'.ga-home-menu>.module-grid',card:'button[data-route]',caption:'b'}
}[platform];
const modal=el('dialog','gas-layout-dialog');
const supported=typeof modal.showModal==='function';
modal.id='gas-layout-order-dialog';modal.dataset.noswipe='';modal.setAttribute('aria-labelledby','gas-layout-order-title');
const title=el('strong');title.id='gas-layout-order-title';
const close=btn('close',()=>modal.close());
const head=el('header','gas-layout-dialog-header');head.append(title,close);
const switcher=el('select','gas-layout-switch'),body=el('div','gas-layout-dialog-body');
modal.append(head,switcher,body);
const dock=el('div','gas-layout-dock');dock.id='gas-layout-dock';dock.dataset.noswipe='';dock.dataset.fx='off';dock.dataset.vt='off';
const sort=btn('sort',()=>{if(!findPanes().length)return;syncDock();if(modal.isConnected&&!modal.open){modal.showModal();(switcher.hidden?close:switcher).focus()}});
sort.setAttribute('aria-haspopup','dialog');sort.setAttribute('aria-controls',modal.id);
const effect=btn('effects',()=>{
 const target=original('effect');if(target)target.click();else if(platform==='psjgas'&&window.VRTMotionPreferences)window.VRTMotionPreferences.save(!window.VRTMotionPreferences.enabled());
 syncDock();
});
const palette=btn('palette',()=>original('palette')?.click());
const original=k=>settings[k]?d.querySelector(settings[k]):null;
const old=new Map();
const findPanes=()=>[...d.querySelectorAll('.sec-order-ui[data-vrt-order-id]')].filter(p=>p.querySelector('.sec-order-panel')&&(p.parentElement===body||p.parentElement?.getClientRects().length));
let signatures='',paused=false;
function syncDock(){
 label(title,w('sort'));label(close,w('close'));label(effect,w('effects'));label(sort,w('sort'));label(palette,w('palette'));
 if(!supported||!h.hasAttribute('data-gas-compact-dock'))return;
 const originalDialog=settings.dialog&&d.querySelector(settings.dialog);if(originalDialog&&!originalDialog.hasAttribute('data-noswipe'))originalDialog.dataset.noswipe='';
 const controls=[['effect',effect],['palette',palette]],panes=findPanes();
 const firstOriginal=original('effect')||original('palette');
 const anchor=h.querySelector('[data-gas-dock-anchor]')||d.querySelector('.topbar,.top-bar,.header,.hdr,header:not(.gas-layout-dialog-header)')||firstOriginal?.closest('.wrap')?.firstElementChild||d.querySelector('[data-vrt-menu-order]')||firstOriginal;
 const nativeMotion=platform==='psjgas'&&window.VRTMotionPreferences;
 const have=Boolean(anchor&&(panes.length||nativeMotion||controls.some(([k])=>original(k))));
 if(!have){dock.remove();if(modal.open)modal.close();return}
 if(!dock.isConnected||dock.previousElementSibling!==anchor)anchor.after(dock);
 if(!modal.isConnected)d.body.append(modal);
 else if(!modal.open&&d.body.lastElementChild!==modal){ /* preserve native modal/overlay mounting order */ }
 if(!dock.contains(sort))dock.append(effect,sort,palette);
 for(const [k,proxy] of controls){
  const e=original(k),prev=old.get(k);
  if(prev&&prev!==e){prev.removeAttribute('data-gas-dock-forwarded');const a=old.get(k+'aria');if(a==null)prev.removeAttribute('aria-hidden');else prev.setAttribute('aria-hidden',a);const t=old.get(k+'tab');if(t==null)prev.removeAttribute('tabindex');else prev.setAttribute('tabindex',t);}
  if(e&&prev!==e){old.set(k+'tab',e.getAttribute('tabindex'));old.set(k+'aria',e.getAttribute('aria-hidden'));e.setAttribute('aria-hidden','true');e.tabIndex=-1;e.setAttribute('data-gas-dock-forwarded','');}
  old.set(k,e);proxy.hidden=!e&&!(k==='effect'&&nativeMotion);
  const pressed=e?.getAttribute('aria-pressed')??(k==='effect'&&nativeMotion?String(nativeMotion.enabled()):null);
  if(pressed!==null){proxy.setAttribute('aria-pressed',pressed);if(k==='effect')label(proxy,w('effects')+(pressed==='true'?' ✓':''));}else proxy.removeAttribute('aria-pressed');
  if(e?.matches('button')&&e.disabled!==proxy.disabled)proxy.disabled=e.disabled;
  if(e?.getAttribute('aria-haspopup')&&!proxy.hasAttribute('aria-haspopup'))proxy.setAttribute('aria-haspopup',e.getAttribute('aria-haspopup'));
 }
 sort.hidden=!panes.length;
 for(const pane of panes)if(pane.parentElement!==body)body.append(pane);
 const items=[...body.querySelectorAll('.sec-order-ui[data-vrt-order-id]')],ids=items.map(e=>e.dataset.vrtOrderId);
 const sig=JSON.stringify([ids,h.lang]);
 const selected=ids.includes(switcher.value)?switcher.value:ids[0];
 if(sig!==signatures){
  signatures=sig;switcher.replaceChildren(...ids.map((id,i)=>{const opt=el('option');opt.value=id;opt.textContent=(platform==='psjgas'?w('module'):w('tabs'))+(ids.length>1?' '+(i+1):'');return opt; }));
 }
 switcher.hidden=ids.length<2;switcher.setAttribute('aria-label',w('sort'));switcher.value=selected||'';
 for(const p of items)p.hidden=p.dataset.vrtOrderId!==selected;
 if(!items.length&&modal.open)modal.close();
}
switcher.onchange=syncDock;
modal.addEventListener('close',()=>{if(sort.isConnected&&!sort.hidden)sort.focus({preventScroll:true})});
const homes=new WeakMap(),key='vrt_gas_home_card_order_v1:'+platform;
function read(){try{const v=JSON.parse(localStorage.getItem(key)||'[]');return Array.isArray(v)?[...new Set(v.filter(x=>typeof x==='string'&&x.length<110).slice(0,80))]:[]}catch(_){return []}}
const id=e=>{
 if(e.dataset.route)return e.dataset.route;
 try{const raw=e.getAttribute('href');if(!raw)return '';const url=new URL(raw,location.href);if(!/^https?:$/.test(url.protocol))return '';url.searchParams.delete('v');return (url.origin===location.origin?'':url.origin)+url.pathname+url.search+url.hash;}catch(_){return '';}
};
function home(grid){
 const cards=()=>[...grid.children].filter(e=>e.matches(settings.card)&&id(e));
 const title=e=>e.querySelector(settings.caption)?.textContent.trim()||id(e);
 if(!homes.has(grid)){
  const c={base:cards().map(id),order:read(),editing:false,sel:'',sig:'',root:el('div','gas-home-order')};
  if(c.base.length<2||new Set(c.base).size!==c.base.length)return;
  c.root.dataset.fx='off';c.root.dataset.vt='off';c.root.dataset.noswipe='';
  c.panel=el('div','gas-home-order-panel');c.panel.id='gas-home-order-panel';c.pick=el('select');c.panel.append(c.pick);
  c.toggle=btn('arrange',()=>{c.editing=!c.editing;c.notice='';paint();(c.editing?c.pick:c.toggle).focus()});c.toggle.setAttribute('aria-controls',c.panel.id);
  c.pick.onchange=()=>{c.sel=c.pick.value;c.notice='';paint()};
  c.dirs=Object.fromEntries(Object.entries({up:'↑',down:'↓',left:'←',right:'→'}).map(([k,a])=>{const b=btn(null,()=>swap(k));b.textContent=a;c.panel.append(b);return[k,b]}));
  c.reset=btn('reset',()=>{if(!c.editing)return;save([]);c.notice='';refresh()});c.note=el('small');c.live=el('span','gas-home-order-live');c.live.setAttribute('aria-live','polite');
  c.panel.append(c.reset,c.note,c.live);c.root.append(c.toggle,c.panel);grid.before(c.root);homes.set(grid,c);
  const save=order=>{c.order=order;try{localStorage.setItem(key,JSON.stringify(order))}catch(_){} };
  function neighbor(dir){
   const rows=cards().map(e=>{const r=e.getBoundingClientRect();return{k:id(e),x:r.left,y:r.top,w:r.width,h:r.height}}).filter(r=>r.w>0&&r.h>0),pivot=rows.find(r=>r.k===c.sel);
   if(!pivot)return null;
   const horiz=dir==='left'||dir==='right',sign=dir==='up'||dir==='left'?-1:1;
   return rows.map(r=>({r,p:sign*(horiz?r.x-pivot.x:r.y-pivot.y),s:Math.abs(horiz?r.y-pivot.y:r.x-pivot.x)})).filter(o=>o.p>4&&(!horiz||o.s<=5)).sort((a,b)=>a.p-b.p||a.s-b.s)[0]?.r.k||null;
  }
  function swap(dir){const other=neighbor(dir);if(other)exchange(c.sel,other)}
  function exchange(from,to){if(!c.editing)return;const current=cards(),keys=current.map(id),i=keys.indexOf(from),j=keys.indexOf(to);if(i<0||j<0||i===j)return;[keys[i],keys[j]]=[keys[j],keys[i]];save(keys);c.sel=from;c.notice=w('moved')+': '+title(current[i])+' ⇄ '+title(current[j]);refresh()}
  const handles=new WeakMap();let drag=null;
  function clearDrag(){if(!drag)return;drag.card.classList.remove('gas-home-dragging');drag.over?.classList.remove('gas-home-drop-target');drag=null}
  function dragHandle(card){
   if(handles.has(card))return handles.get(card);
   const grip=el('span','gas-home-drag-handle');grip.textContent='⠿';grip.dataset.noswipe='';grip.setAttribute('aria-hidden','true');
   grip.onclick=e=>{e.preventDefault();e.stopPropagation()};
   grip.ondragstart=e=>e.preventDefault();
   grip.onpointerdown=e=>{
    if(!c.editing||drag||!e.isPrimary||e.button!==0)return;
    e.preventDefault();e.stopPropagation();
    try{grip.setPointerCapture(e.pointerId)}catch(_){return}
    drag={pointer:e.pointerId,card,x:e.clientX,y:e.clientY,over:null,active:false};
   };
   function target(e){const hit=d.elementFromPoint(e.clientX,e.clientY);return cards().find(item=>item!==card&&item.contains(hit))||null}
   grip.onpointermove=e=>{
    if(!drag||e.pointerId!==drag.pointer)return;
    if(!drag.active&&Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<6)return;
    drag.active=true;card.classList.add('gas-home-dragging');const over=target(e);
    if(over!==drag.over){drag.over?.classList.remove('gas-home-drop-target');drag.over=over;over?.classList.add('gas-home-drop-target')}
   };
   grip.onpointerup=e=>{
    if(!drag||e.pointerId!==drag.pointer)return;
    e.preventDefault();e.stopPropagation();
    const dest=drag.active&&target(e);clearDrag();if(dest)exchange(id(card),id(dest))
   };
   grip.onpointercancel=grip.onlostpointercapture=e=>{if(drag&&e.pointerId===drag.pointer)clearDrag()};
   handles.set(card,grip);return grip;
  }
  function paint(){
   const current=cards();
   c.root.hidden=current.length<2||!grid.getClientRects().length;c.panel.hidden=!c.editing;c.toggle.setAttribute('aria-expanded',String(c.editing));
   label(c.toggle,w(c.editing?'lock':'arrange'));label(c.reset,w('reset'));label(c.note,w('saved'));label(c.live,c.notice||'');
   c.pick.setAttribute('aria-label',w('choose'));if(!current.some(e=>id(e)===c.sel))c.sel=current[0]?id(current[0]):'';
   const items=current.map(e=>[id(e),title(e)]),sig=JSON.stringify(items);
   if(sig!==c.sig){c.sig=sig;c.pick.replaceChildren(...items.map(([k,v])=>{const o=el('option');o.value=k;o.textContent=v;return o}))}
   c.pick.value=c.sel;
   if(!c.editing)clearDrag();
   for(const e of current){
    e.classList.toggle('gas-home-card-selected',c.editing&&id(e)===c.sel);
    if(c.editing&&typeof PointerEvent==='function'&&typeof e.setPointerCapture==='function'){
     const grip=dragHandle(e);grip.title=/^en/i.test(h.lang)?'Drag to swap cards':/^(km|kh)/i.test(h.lang)?'អូសដើម្បីប្ដូរកាត':'拖到另一張卡片交換';
     if(grip.parentElement!==e){if(getComputedStyle(e).position==='static')e.classList.add('gas-home-drag-relative');e.append(grip)}
    }else if(handles.has(e)){handles.get(e).remove();e.classList.remove('gas-home-drag-relative')}
   }
   if(c.editing)for(const [k,b] of Object.entries(c.dirs)){b.setAttribute('aria-label',w(k));b.title=w(k);const disabled=!neighbor(k);if(b.disabled!==disabled)b.disabled=disabled}
  }
  function refresh(){
   const current=cards(),map=new Map(current.map(e=>[id(e),e])),ids=new Set(map.keys());
   const desired=[...c.order,...c.base,...ids].filter(k=>ids.delete(k)).map(k=>map.get(k));
   if(desired.length===current.length&&!desired.every((n,i)=>n===current[i])){
    const slots=current.map(n=>{const s=d.createComment('home card order');n.before(s);return s});desired.forEach((n,i)=>slots[i].after(n));slots.forEach(s=>s.remove());
   }
   paint();
  }
  c.refresh=refresh;c.reload=()=>{c.order=read();refresh()};if(typeof ResizeObserver==='function'){const ro=new ResizeObserver(()=>{if(grid.isConnected)paint();else ro.disconnect()});ro.observe(grid);}
 }
 homes.get(grid)?.refresh();
}
function update(){paused=false;syncDock();const homeGrid=d.querySelector(settings.home);if(homeGrid)home(homeGrid)}
function queue(){if(!paused){paused=true;requestAnimationFrame(update)}}
function boot(){
 const style=el('style');style.textContent='.gas-layout-dock,.gas-home-order,.gas-home-order-panel{display:flex;align-items:center;flex-wrap:wrap;gap:5px;min-width:0}.gas-layout-dock{padding:4px 8px}.gas-home-order{margin:5px 0}.gas-layout-button,.gas-home-order select,.gas-layout-switch{box-sizing:border-box;min-height:36px;padding:4px 8px;border:1px solid #7791a4;border-radius:8px;font:700 12px system-ui;background:#edf4fa;color:#183446}.gas-layout-button{cursor:pointer}.gas-layout-button:disabled{opacity:.46;cursor:default}.gas-layout-button:focus-visible,.gas-layout-dock select:focus-visible,.gas-home-order select:focus-visible{outline:2px solid #2584b5;outline-offset:2px}.gas-layout-dock [hidden],.gas-home-order[hidden],.gas-home-order-panel[hidden],.gas-layout-dialog [hidden]{display:none!important}[data-gas-dock-forwarded]{position:fixed!important;width:1px!important;height:1px!important;padding:0!important;border:0!important;clip-path:inset(50%)!important;pointer-events:none!important;overflow:hidden!important;opacity:0!important}.gas-layout-dialog{box-sizing:border-box;position:fixed;inset:0;margin:auto;width:min(calc(100vw - 20px),540px);max-height:min(76dvh,630px);overflow:auto;overscroll-behavior:contain;background:var(--panel,#f4f8fc);color:var(--ink,#183446);border:1px solid #7690a7;border-radius:12px;padding:10px}.gas-layout-dialog::backdrop{background:#10263a85}.gas-layout-dialog-header{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:6px}.gas-layout-dialog-body .sec-order-ui{margin:4px 0}.gas-home-drag-relative{position:relative}.gas-home-drag-handle{position:absolute;z-index:2;inset-block-start:2px;inset-inline-end:2px;display:grid;place-items:center;width:32px;height:32px;background:#edf4fa;color:#183446;border:1px solid #7791a4;border-radius:7px;cursor:grab;user-select:none;touch-action:none;font:700 20px system-ui}.gas-home-dragging{opacity:.72}.gas-home-drop-target{outline:3px solid #278aac!important;outline-offset:-3px}.gas-home-card-selected{outline:3px solid #ffb200!important;outline-offset:-3px}.gas-home-order-live{font-size:11px}[data-gas-layout-ready] :is(#gv-dialog,#gafx-dialog) select{position:relative;z-index:1;max-width:100%;min-height:36px;appearance:auto;pointer-events:auto}[data-gas-layout-ready] :is(#gv-dialog,#gafx-dialog){max-height:80dvh;overflow:auto;overscroll-behavior:contain}@media print{.gas-layout-dock,.gas-home-order,.gas-layout-dialog{display:none!important}}';
 d.head.append(style);
 const obs=new MutationObserver(m=>{if(m.some(x=>x.type==='attributes'||!x.target.closest?.('.gas-layout-dock,.gas-layout-dialog,.gas-home-order')&&[...x.addedNodes,...x.removedNodes].some(n=>n.nodeType===1&&!n.matches('.gas-layout-dock,.gas-layout-dialog,.gas-home-order'))))queue()});
 obs.observe(h,{subtree:true,childList:true,attributes:true,attributeFilter:['lang','data-vrt-order-id','data-route','disabled']});
 window.addEventListener('storage',e=>{if(e.key===key)homes.get(d.querySelector(settings.home))?.reload()});
 window.addEventListener('vrt-motion-change',queue);
 update();
}
if(d.readyState==='loading')d.addEventListener('DOMContentLoaded',boot,{once:true});else boot();
})();

/* Scoped compact toolbar on existing PSJ layouts. */
(()=>{const d=document,id='psj-compact-tools-loader-v1';if(window.top!==window.self||d.getElementById(id)||new URLSearchParams(location.search).has('qr'))return;const s=d.createElement('script');s.id=id;s.src='/ac-admin/shared/psj-compact-tools-v1.js?v=20261220.1';s.defer=true;(d.head||d.documentElement).append(s);})();

/* Home section controls are integrated in the existing home-card editor. */
(()=>{const d=document,id='psj-home-3d-layout-loader';if(window.top!==window||d.getElementById(id)||new URLSearchParams(location.search).has('qr'))return;const s=d.createElement('script');s.id=id;s.src='/ac-admin/shared/psj-home-3d-layout-v1.js?v=20261220.1';d.head.append(s);})();
