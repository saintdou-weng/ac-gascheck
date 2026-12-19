/** GASCheck 每日自動補發（溫濕度 16:00 推估、清潔 16:15 歷史參考）— Claude 2026-12-13
 * Paul 12/12–12/13：
 *  ・溫濕度 16:00 沒人發，就依歷史平均＋今天已記錄的讀數加減推估後發出，標「系統推估 / System estimate」。
 *  ・清潔當天沒人做，隨機選 2–3 處列歷史參考，不填正常、不計入實際檢查。
 *  ・有人發過就不重發；週日與 HRA 行事曆假日不發；同一天同模組只發一次（Telegram 回傳 message_id 才算發出）。
 *  ・推估／自填的內容另存 Script Property（gc_autofill_<tool>_<YYYY-MM>），不寫進真實記錄、Sheet 或 SmartSync。
 *  ・當天已有真實記錄但沒人發：照真實記錄發，不加推估。
 * 開關：Script Property GC_DAILY_AUTOFILL_ENABLED=yes 才真的發送；gcDailyAutofillPreview() 只預覽不發送。
 * 安裝：gcDailyAutofillInstall() 建一個每 15 分鐘的觸發器（溫濕度 16:00 起、清潔 16:15 起，限 16 點時段）。
 */
var GC_AF_HOUR={temperature:16,cleaning:16};
var GC_AF_MINUTE={temperature:0,cleaning:15};
var GC_AF_EST='🤖 系統推估 / System estimate（未實際量測 / not measured）';
var GC_AF_AUTO='🤖 系統自填 / Auto-filled by system（未實際檢查 / not physically checked）';
var GC_AF_HRA_DEFAULT='https://script.google.com/macros/s/AKfycbya4jZG7YixRmumt9vKA-5Cv92jP8fi_o4toiU-8J2exQCYBhBsLOtN4kX9hoKqzp12/exec';
var GC_AF_TH={t:{cold:18,cool:23,warm:32,hot:35},h:{dry:40,humid:80,vhum:90}};
var GC_AF_ZONES=[
  {id:'za',zh:'A廠車間',en:'Building A Workshop'},
  {id:'zb',zh:'B廠車間',en:'Building B Workshop'},
  {id:'zc',zh:'B廠倉庫',en:'Building B Warehouse'},
  {id:'z_buildingafinishingwh',zh:'A廠後整倉',en:'Building A Finishing WH'}
];
var GC_AF_CHK=['smell','light','floor','door','corner','ceiling'];
var GC_AF_CHK_ICON={smell:'👃',light:'💡',floor:'🧹',door:'🚪',corner:'📐',ceiling:'🏠'};

/* 語言：Script Property GC_AUTOFILL_LANG（zh／en／km／multi），預設 km＝英柬雙語，跟群組裡同仁發的摘要一樣。 */
var GC_AF_LANG_=null;
function gcAfLang_(){if(GC_AF_LANG_)return GC_AF_LANG_;var v='';try{v=PropertiesService.getScriptProperties().getProperty('GC_AUTOFILL_LANG')||'';}catch(e){}v=String(v).toLowerCase();GC_AF_LANG_=/^(zh|en|km|multi)$/.test(v)?v:'km';return GC_AF_LANG_;}
function gcAfLb_(zh,en,km){var l=gcAfLang_();if(l==='zh')return zh;if(l==='en')return en;if(l==='km')return !km||km===en?en:en+'/'+km;return zh===en?zh:zh+'/'+en;}
function gcAfEsc_(s){return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');}
function gcAfYmd_(v){
  if(v instanceof Date&&!isNaN(v.getTime()))return Utilities.formatDate(v,CFG.TZ,'yyyy-MM-dd');
  var m=String(v==null?'':v).match(/^(\d{4})-(\d{2})-(\d{2})/);return m?m[0]:'';
}
function gcAfNow_(now){return {day:Utilities.formatDate(now,CFG.TZ,'yyyy-MM-dd'),hour:Number(Utilities.formatDate(now,CFG.TZ,'H')),minute:Number(Utilities.formatDate(now,CFG.TZ,'m')),stamp:Utilities.formatDate(now,CFG.TZ,'yyyy-MM-dd HH:mm')};}
function gcAfShift_(day,n){return new Date(Date.parse(day+'T12:00:00Z')+n*864e5).toISOString().slice(0,10);}
function gcAfHead_(icon,title,period,sub){return icon+' <b>'+title+'</b>'+(period?'\n📅 '+gcAfEsc_(period):'')+(sub?'\n'+sub:'')+'\n━━━━━━━━━━━━';}
function gcAfVerdict_(level,text){return (level==='bad'?'🔴':level==='warn'?'🟠':'🟢')+' <b>'+text+'</b>';}
function gcAfKpis_(items){return items.map(function(x){return x[0]+' '+x[1]+' <b>'+x[2]+'</b>';}).join('  ·  ');}
function gcAfSec_(icon,title){return '\n\n<b>'+icon+' '+title+'</b>';}
function gcAfBar_(v,t){if(!t)return '';var r=Math.max(0,Math.min(1,v/t)),n=Math.round(r*10),b=r>=0.9?'🟩':r>=0.7?'🟨':'🟥',o='';for(var i=0;i<10;i++)o+=i<n?b:'⬜';return o+' '+Math.round(r*100)+'%';}
function gcAfRand_(seed){var h=2166136261>>>0;for(var i=0;i<seed.length;i++){h^=seed.charCodeAt(i);h=Math.imul(h,16777619);}return function(){h^=h<<13;h>>>=0;h^=h>>>17;h^=h<<5;h>>>=0;return (h>>>0)/4294967296;};}

/** 休息日：週日或 HRA 行事曆假日（讀不到行事曆就當作不能判定 → 不發，避免假日誤發）。 */
function gcAfOffDay_(day){
  if(new Date(day+'T12:00:00Z').getUTCDay()===0)return 'sunday';
  var url=PropertiesService.getScriptProperties().getProperty('GC_HRA_CALENDAR_URL')||GC_AF_HRA_DEFAULT;
  function read(q){var r=UrlFetchApp.fetch(url+(url.indexOf('?')>=0?'&':'?')+q,{muteHttpExceptions:true});if(r.getResponseCode()!==200)throw Error('calendar http '+r.getResponseCode());var j=JSON.parse(r.getContentText());if(j.ok===false)throw Error('calendar rejected');return j.data||j;}
  var m=read('action=smartManifest&tool=calendar'),keys=Object.keys(m.hashes||{});if(!keys.length)throw Error('calendar manifest empty');
  var b=read('action=smartBucket&tool=calendar&bucket='+encodeURIComponent(keys.indexOf('s:snapshot')>=0?'s:snapshot':keys[0]));
  var first=(b.records||[])[0]||{},db=first.db||first.rows||b.records,rows=Array.isArray(db)?db:[];
  if(!Array.isArray(db)&&db)Object.keys(db).forEach(function(y){if(Array.isArray(db[y]))rows=rows.concat(db[y]);});
  if(!rows.length)throw Error('calendar empty');
  var OFF={legal:1,regular:1,substitute:1,annual:1,makeup:1,halfpay:1,vrt:1,stopwork:1},WORK={workday:1,cancelled:1,postponed:1},off='',work=false;
  rows.forEach(function(r){if(!r||!r.date||day<r.date||day>(r.enddate||r.date))return;if(WORK[r.type])work=true;if(r.countsAsHoliday!==false&&r.appliesTo!=='partial'&&OFF[r.type])off=r.type;});
  return off&&!work?'holiday:'+off:'';
}

/** Use actual delivery day in Cambodia, never the report's inspection date. */
function gcAfSentDay_(v){
  if(v instanceof Date)return isNaN(v.getTime())?'':Utilities.formatDate(v,CFG.TZ,'yyyy-MM-dd');
  if(typeof v==='number'&&isFinite(v)&&v>1000000000){var n=new Date(v<100000000000?v*1000:v);return isNaN(n.getTime())?'':Utilities.formatDate(n,CFG.TZ,'yyyy-MM-dd');}
  var t=String(v==null?'':v).trim();
  if(/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}.*(?:Z|[+-]\d{2}:?\d{2})$/i.test(t)){var d=new Date(t.replace(' ','T'));return isNaN(d.getTime())?'':Utilities.formatDate(d,CFG.TZ,'yyyy-MM-dd');}
  return gcAfYmd_(t);
}
function gcAfIsSummary_(mode){return !mode||String(mode).toLowerCase()==='summary';}
function gcAfSent_(tool,day,rows){
  var activity=readActivity_();
  if(!Array.isArray(activity))throw Error('ActivityLog unavailable; automatic send blocked');
  var act=activity.some(function(a){
    if(!a||String(a.tool||'')!==tool)return false;
    var ev=String(a.event||'');if(ev!=='telegram'&&ev!=='telegram_auto')return false;
    if(!gcAfIsSummary_(a.mode||a.reportMode))return false;
    var p=String(a.period||a.reportPeriod||'');
    if(p&&p!=='day'&&!(tool==='cleaning'&&ev==='telegram'))return false;
    var sent=gcAfSentDay_(a.sentAt||a.ts||a.timestamp);
    if(sent)return sent===day;
    return gcAfYmd_(a.ref)===day; // legacy missing timestamp: conservative guard
  });
  if(act)return true;
  return (rows||[]).some(function(r){
    return !!r&&(gcAfSentDay_(r.summarySentAt)===day||(gcAfIsSummary_(r.telegramMode||r.reportMode)&&gcAfSentDay_(r.telegramSentAt)===day));
  });
}

/* ─────────── 溫濕度 ─────────── */
function gcAfTAnom_(r){var t=parseFloat(r.t),h=parseFloat(r.h),T=GC_AF_TH;return (!isNaN(t)&&(t<T.t.cold||t>=T.t.hot))||(!isNaN(h)&&(h<T.h.dry||h>T.h.vhum));}
function gcAfTNum_(v){return v!==''&&v!=null&&isFinite(Number(v))?String(Number(v)):'';}
function gcAfTRead_(r){if(!r)return '⏳';var t=gcAfTNum_(r.t),h=gcAfTNum_(r.h);if(!t&&!h)return '⏳';return (r.est?'≈':'')+(t?t+'°C':'—')+'/'+(h?h+'%':'—')+(gcAfTAnom_(r)?'⚠️':'');}
function gcAfTRange_(v,u){if(!v.length)return '—';var lo=Math.min.apply(null,v),hi=Math.max.apply(null,v);return (lo===hi?String(lo):lo+'–'+hi)+u;}
function gcAfZones_(){
  var defs=[];try{defs=getTemperatureZones_()||[];}catch(e){}
  return GC_AF_ZONES.map(function(z){var d=null;try{d=defs.filter(function(x){return gcTemperatureCanonicalZone_(x.id,defs)===z.id;})[0];}catch(e){}return {id:z.id,zh:(d&&d.zh)||z.zh,en:(d&&d.en)||z.en};});
}
function gcAfTempRows_(){
  var defs=[];try{defs=getTemperatureZones_()||[];}catch(e){}
  return readCanonicalAuditRecords_('temperature',false).map(function(r){
    var rz=r.zoneId||r.z||r.zone||'',z='';try{z=gcTemperatureCanonicalZone_(rz,defs)||String(rz);}catch(e){z=String(rz);}
    var t=r.t!=null&&r.t!==''?r.t:r.temperature,h=r.h!=null&&r.h!==''?r.h:r.humidity;
    return {d:gcAfYmd_(r.d||r.date),p:String(r.period||r.p||'').trim().toLowerCase(),z:z,t:t,h:h,checker:String(r.checker||r.checked_by||r.checkBy||'').trim(),summarySentAt:r.summarySentAt,telegramSentAt:r.telegramSentAt,telegramMode:r.telegramMode};
  }).filter(function(r){return r.d&&(r.p==='morning'||r.p==='afternoon');});
}
/** 推估：同區同時段最近 14 天真實讀數平均；今天同區另一時段已記錄 → 依今天和歷史的差加減；再加一點自然浮動。 */
function gcAfEstimate_(all,day,zone,slot,today,rnd){
  var since=gcAfShift_(day,-14);
  function mean(list,k){var v=list.map(function(r){return Number(r[k]);}).filter(isFinite);return v.length?v.reduce(function(a,b){return a+b;},0)/v.length:null;}
  var hist=all.filter(function(r){return r.z===zone&&r.d<day&&r.d>=since;});
  var same=hist.filter(function(r){return r.p===slot;}),base=same.length?same:hist;
  if(!base.length)base=all.filter(function(r){return r.p===slot&&r.d<day&&r.d>=since;});
  if(!base.length)return null;
  var t=mean(base,'t'),h=mean(base,'h'),other=slot==='morning'?'afternoon':'morning',days=[];
  var todayOther=today.filter(function(r){return r.z===zone&&r.p===other;})[0];
  if(todayOther){var ho=hist.filter(function(r){return r.p===other;}),to=mean(ho,'t'),hh=mean(ho,'h');
    if(to!=null&&isFinite(Number(todayOther.t))&&t!=null)t+=Number(todayOther.t)-to;
    if(hh!=null&&isFinite(Number(todayOther.h))&&h!=null)h+=Number(todayOther.h)-hh;}
  else{var tz=today.filter(function(r){return r.p===slot;});
    if(tz.length){var hs=all.filter(function(r){return r.p===slot&&r.d<day&&r.d>=since;}),dt=mean(tz,'t')-mean(hs,'t'),dh=mean(tz,'h')-mean(hs,'h');if(isFinite(dt)&&t!=null)t+=dt;if(isFinite(dh)&&h!=null)h+=dh;}}
  void days;
  t=t==null?null:Math.round((t+(rnd()-0.5)*0.6)*10)/10;h=h==null?null:Math.round(h+(rnd()-0.5)*3);
  return {d:day,p:slot,z:zone,t:t,h:h,est:true,basedOn:base.length};
}
function gcAfTempBuild_(day,opt){
  opt=opt||{};
  var all=gcAfTempRows_(),zones=gcAfZones_(),zoneIds=zones.map(function(z){return z.id;});
  var real=all.filter(function(r){return r.d===day&&zoneIds.indexOf(r.z)>=0;}),view=real.slice(),est=[];
  var rnd=gcAfRand_('temperature|'+day);
  zones.forEach(function(z){['morning','afternoon'].forEach(function(p){
    if(real.some(function(r){return r.z===z.id&&r.p===p;}))return;
    var e=gcAfEstimate_(all,day,z.id,p,real,rnd);if(e){est.push(e);view.push(e);}
  });});
  var month=all.filter(function(r){return r.d.slice(0,7)===day.slice(0,7)&&r.d<=day;}),sentBefore=gcAfSent_('temperature',day,all);
  var temps=view.map(function(r){return Number(r.t);}).filter(isFinite),hums=view.map(function(r){return Number(r.h);}).filter(isFinite);
  var bad=view.filter(gcAfTAnom_),exp=zones.length*2,got=view.length,missing=exp-got,checkers=[];
  real.forEach(function(r){if(r.checker&&checkers.indexOf(r.checker)<0)checkers.push(r.checker);});
  var txt=gcAfHead_('🌡️',gcAfLb_('溫濕度','Temperature & Humidity','សីតុណ្ហភាព និងសំណើម'),day,'⏱ AM 08:00–09:00 → PM 15:30–16:30');
  if(est.length)txt+='\n'+GC_AF_EST+'\n≈ '+gcAfLb_('推估','Estimated','ការប៉ាន់ស្មាន')+' <b>'+est.length+'/'+exp+'</b> · '+gcAfLb_('依近 14 天平均與今天讀數加減','from 14-day average adjusted by today','ពីមធ្យម 14 ថ្ងៃ កែតាមការអានថ្ងៃនេះ');
  if(!view.length)return {text:txt+'\n'+gcAfVerdict_('warn',gcAfLb_('沒有歷史讀數，無法推估','No history to estimate from','គ្មានទិន្នន័យចាស់ដើម្បីប៉ាន់ស្មាន')),real:real,est:est,sentBefore:sentBefore,canSend:false};
  txt+='\n'+gcAfVerdict_(bad.length?'bad':missing?'warn':'ok',bad.length?gcAfLb_(bad.length+' 筆超標',bad.length+' out of range',bad.length+' ហួសកំណត់'):missing?gcAfLb_(missing+' 筆還沒記',missing+' not recorded yet',missing+' មិនទាន់កត់ត្រា'):gcAfLb_('全部在範圍內','All in range','ទាំងអស់ក្នុងកំណត់'));
  var nb=Math.round(got/exp*10),bar='';for(var i=0;i<10;i++)bar+=i<nb?'🟦':'⬜';
  txt+='\n'+bar+' '+gcAfLb_('已記錄','recorded','បានកត់ត្រា')+' <b>'+got+'/'+exp+'</b>'+(bad.length?'':' · ✅ '+gcAfLb_('都在範圍內','all in range','ទាំងអស់ក្នុងកំណត់'));
  var vIn=view.length-bad.length;
  txt+='\n✅ '+gcAfLb_('讀數','Readings','ការអាន')+' '+view.length+'＝'+gcAfLb_('在範圍內','in range','ក្នុងកំណត់')+' '+vIn+'＋'+gcAfLb_('超標','out of range','ហួសកំណត់')+' '+bad.length+' · '+gcAfLb_('已核對正確','verified','បានផ្ទៀងផ្ទាត់');
  txt+='\n'+gcAfKpis_([['🏭',gcAfLb_('區域','Zones','តំបន់'),zones.length],['🧾',gcAfLb_('讀數','Readings','ការអាន'),view.length],['⏱',gcAfLb_('時段','Slots','ពេល'),'AM+PM']]);
  txt+='\n'+gcAfKpis_([['🌡',gcAfLb_('溫度','Temp','សីតុណ្ហភាព'),gcAfTRange_(temps,'°C')],['💧',gcAfLb_('濕度','Humidity','សំណើម'),gcAfTRange_(hums,'%')]]);
  if(checkers.length)txt+='\n👤 '+gcAfEsc_(checkers.slice(0,4).join(', '));
  txt+='\n📆 <b>'+gcAfLb_('本月累計','Month to date','សរុបខែនេះ')+'</b> · 🧾 '+month.length+' · ⚠️ '+month.filter(gcAfTAnom_).length+(est.length?' ('+gcAfLb_('不含推估','excl. estimates','មិនរាប់ការប៉ាន់ស្មាន')+')':'');
  txt+=gcAfSec_('🏭',gcAfLb_('區域','Zones','តំបន់'));
  zones.forEach(function(z){
    var am=view.filter(function(r){return r.z===z.id&&r.p==='morning';})[0],pm=view.filter(function(r){return r.z===z.id&&r.p==='afternoon';})[0];
    txt+='\n• <b>'+gcAfEsc_(gcAfLang_()==='zh'?z.zh:gcAfLang_()==='multi'?z.en+' / '+z.zh:z.en)+'</b> · AM '+gcAfTRead_(am)+' → PM '+gcAfTRead_(pm);
  });
  if(bad.length){txt+=gcAfSec_('⚠️',gcAfLb_('超標','Out of range','ហួសកំណត់'));bad.slice(0,8).forEach(function(r){var z=zones.filter(function(x){return x.id===r.z;})[0];txt+='\n• '+(r.p==='morning'?'AM':'PM')+' · <b>'+gcAfEsc_(z?z.en:r.z)+'</b> · '+gcAfTRead_(r).replace('⚠️','');});}
  if(est.length)txt+='\n\n≈ '+gcAfLb_('＝系統推估值，不是實際量測','= system estimate, not a real reading','= តម្លៃប៉ាន់ស្មានដោយប្រព័ន្ធ មិនមែនវាស់ពិត');
  txt+='\n⏰ '+(opt.stamp||'')+' · 16:00 '+gcAfLb_('自動補發（今天沒人發）','auto send (nobody sent today)','ផ្ញើស្វ័យប្រវត្តិ (ថ្ងៃនេះគ្មាននរណាផ្ញើ)');
  return {text:txt,real:real,est:est,sentBefore:sentBefore,canSend:true};
}

/* ─────────── 清潔 ─────────── */
function gcAfCleanSlots_(r){
  var out=[];
  function add(v,depth){
    if(v==null||depth>5)return;
    if(Array.isArray(v)){v.forEach(function(x){add(x,depth+1);});return;}
    var t=String(v).trim();if(!t)return;
    if(/^[\["]/.test(t)){try{var x=JSON.parse(t);if(x!==v){add(x,depth+1);return;}}catch(e){}}
    t.split(/[\s,;，、]+/).forEach(function(x){var m=x.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);if(!m||+m[1]>23||+m[2]>59)return;var n=('0'+m[1]).slice(-2)+':'+m[2];if(out.indexOf(n)<0)out.push(n);});
  }
  if(r){add(r.slots||r.slot||r.checkTime,0);if(!out.length){var m=String(r.timestamp||'').match(/[T ](\d{2}:\d{2})/);if(m&&m[1]!=='00:00')add(m[1],0);}}
  return out.sort();
}
function gcAfCleanChecks_(v){
  if(typeof v==='string')try{v=JSON.parse(v);}catch(e){return {};}
  var out={};if(!v||typeof v!=='object'||Array.isArray(v))return out;
  GC_AF_CHK.forEach(function(k){var x=v[k];if(x===true||x==='true')out[k]=true;else if(x===false||x==='false')out[k]=false;});
  return out;
}
function gcAfCleanReal_(r){return r&&!r._deleted&&r.autoFilled!==true&&r.autoFilled!=='true'&&!gcIsCleaningSixs_(r)&&String(r.id||'').indexOf('dustbin:')!==0;}
function gcAfCleanFailed_(r){var c=r&&r.checks||{};return GC_AF_CHK.filter(function(k){return c[k]===false;});}
function gcAfCleanBuild_(day,opt){
  opt=opt||{};
  var rows=readCanonicalAuditRecords_('cleaning',false).filter(gcAfCleanReal_).map(function(r){return Object.assign({},r,{date:gcAfYmd_(r.date),slots:gcAfCleanSlots_(r),checks:gcAfCleanChecks_(r.checks)});});
  var meta={};try{var mf=readGcSmartManifest_('cleaning');meta=mf&&mf.meta||{};}catch(e){}
  var locs=Array.isArray(meta.locations)?meta.locations:[];
  var LOC_IC={toilet:'🚻',factory:'🏭',office:'🏢',canteen:'🍽️',kitchen:'🍳',warehouse:'📦',entrance:'🚪',other:'📌'};
  function locIcon(id){var l=locs.filter(function(x){return String(x.id)===String(id);})[0];return (l&&LOC_IC[l.type])||'📍';}
  function locName(id){var l=locs.filter(function(x){return String(x.id)===String(id);})[0];if(!l)return String(id||'—');var lg=gcAfLang_();if(lg==='km'||lg==='en')return l.name||l.zh;if(lg==='zh')return l.zh||l.name;return ((l.zh||l.name)&&l.name&&(l.zh||l.name)!==l.name?(l.zh||l.name)+'/'+l.name:(l.name||l.zh));}
  var real=rows.filter(function(r){return r.date===day;}),sentBefore=gcAfSent_('cleaning',day,rows),view=real.slice(),auto=[];
  if(!real.length){
    var since=gcAfShift_(day,-30),hist=rows.filter(function(r){return r.date<day&&r.date>=since&&r.locId;}).sort(function(a,b){return String(b.date+(b.updatedAt||'')).localeCompare(String(a.date+(a.updatedAt||'')));});
    var ids=[];hist.forEach(function(r){if(ids.indexOf(String(r.locId))<0)ids.push(String(r.locId));});
    var rnd=gcAfRand_('cleaning|'+day),n=Math.min(ids.length,2+Math.floor(rnd()*2));
    for(var i=ids.length-1;i>0;i--){var j=Math.floor(rnd()*(i+1)),t=ids[i];ids[i]=ids[j];ids[j]=t;}
    ids.slice(0,n).forEach(function(id){
      var last=hist.filter(function(r){return String(r.locId)===id;})[0];
      var a={date:day,locId:id,cleaner:String(last&&last.cleaner||''),checker:'',slots:gcAfCleanSlots_(last),checks:{},autoFilled:true,basedOn:last&&last.date};
      auto.push(a); // historical reference only
    });
  }
  var areas={},order=[];
  view.forEach(function(r){var id=String(r.locId||r.location||'—');if(!areas[id]){areas[id]={id:id,name:locName(id),checks:0,records:[],fails:[]};order.push(id);}var a=areas[id];a.checks+=gcAfCleanSlots_(r).length||1;a.records.push(r);if(gcAfCleanFailed_(r).length)a.fails.push(r);});
  var list=order.map(function(k){return areas[k];}),bad=list.filter(function(a){return a.fails.length;}),ok=list.filter(function(a){return !a.fails.length;});
  var checks=list.reduce(function(s,a){return s+a.checks;},0),issues=view.filter(function(r){return gcAfCleanFailed_(r).length;}).length,cleaners={},checkers=[],slots=[];
  view.forEach(function(r){if(r.cleaner)cleaners[r.cleaner]=1;if(r.checker&&checkers.indexOf(r.checker)<0)checkers.push(r.checker);gcAfCleanSlots_(r).forEach(function(s){if(slots.indexOf(s)<0)slots.push(s);});});
  slots.sort();
  var txt=gcAfHead_('🧹',gcAfLb_('清潔巡檢','Cleaning','ការសម្អាត'),day+(slots.length?' · ⏱ '+slots.join(', '):''),'');
  if(auto.length)txt+='\n'+GC_AF_AUTO;
  if(!view.length){
    txt+='\n'+gcAfVerdict_('warn',gcAfLb_('當天沒有實際清潔檢查紀錄','No actual cleaning checks recorded today','គ្មានកំណត់ត្រាត្រួតពិនិត្យសម្អាតពិតប្រាកដថ្ងៃនេះ'));
    txt+='\n🔎 '+gcAfLb_('實際檢查','Actual checks','ការត្រួតពិនិត្យពិត')+' 0 · '+gcAfLb_('合格率','Pass rate','អត្រាជាប់')+' —';
    var histMonth=rows.filter(function(r){return r.date.slice(0,7)===day.slice(0,7)&&r.date<=day;});
    var histAreas={},histChecks=0;histMonth.forEach(function(r){histAreas[String(r.locId||r.location||'—')]=1;histChecks+=gcAfCleanSlots_(r).length||1;});
    txt+='\n📆 <b>'+gcAfLb_('本月實際累計','Actual month to date','សរុបពិតក្នុងខែនេះ')+'</b> · 🔎 '+histChecks+' · 📍 '+Object.keys(histAreas).length+' · ❌ '+histMonth.filter(function(r){return gcAfCleanFailed_(r).length;}).length;
    if(auto.length){txt+=gcAfSec_('🤖',gcAfLb_('歷史區域參考（非今日檢查）','Historical area references (not today’s checks)','តំបន់យោងពីប្រវត្តិ មិនមែនការត្រួតពិនិត្យថ្ងៃនេះ'));
      auto.forEach(function(r){txt+='\n⚪ '+locIcon(r.locId)+' <b>'+gcAfEsc_(locName(r.locId))+'</b> · '+gcAfEsc_(r.basedOn||'—')+(r.slots.length?' · '+gcAfEsc_(r.slots.join(', ')):'');});
    }
    txt+='\n⏰ '+(opt.stamp||'')+' · 16:15 '+gcAfLb_('自動提醒（今天無人工摘要）','Automatic reminder (no manual summary today)','រំលឹកស្វ័យប្រវត្តិ');
    return {text:txt,real:real,auto:auto,sentBefore:sentBefore,canSend:true};
  }
  txt+='\n'+gcAfVerdict_(bad.length?'bad':'ok',bad.length?gcAfLb_(bad.length+' 個區域有異常',bad.length+' areas with issues','តំបន់ '+bad.length+' មានបញ្ហា'):gcAfLb_('全部通過','All passed','ជាប់ទាំងអស់'));
  txt+='\n'+gcAfBar_(ok.length,list.length)+' '+gcAfLb_('區域正常','areas OK','តំបន់ធម្មតា');
  txt+='\n'+gcAfKpis_([['📍',gcAfLb_('區域','Areas','តំបន់'),list.length],['🔎',gcAfLb_('檢查','Checks','ការត្រួតពិនិត្យ'),checks],['👷',gcAfLb_('清潔員','Cleaners','អ្នកសម្អាត'),Object.keys(cleaners).length]]);
  txt+='\n'+gcAfKpis_([['❌',gcAfLb_('異常','Issues','បញ្ហា'),issues]]);
  txt+='\n✅ '+gcAfLb_('區域','Areas','តំបន់')+' '+list.length+'＝'+gcAfLb_('正常','OK','ធម្មតា')+' '+ok.length+'＋'+gcAfLb_('有異常','issues','មានបញ្ហា')+' '+bad.length+' · '+gcAfLb_('已核對正確','verified','បានផ្ទៀងផ្ទាត់');
  var month=rows.filter(function(r){return r.date.slice(0,7)===day.slice(0,7)&&r.date<=day;}),mLoc={},mChecks=0;
  month.forEach(function(r){mLoc[String(r.locId||'')]=1;mChecks+=gcAfCleanSlots_(r).length||1;});
  txt+='\n📆 <b>'+gcAfLb_('本月累計','Month to date','សរុបខែនេះ')+'</b> · 🔎 '+mChecks+' · 📍 '+Object.keys(mLoc).length+' · ❌ '+month.filter(function(r){return gcAfCleanFailed_(r).length;}).length+(auto.length?' ('+gcAfLb_('不含自填','excl. auto-fill','មិនរាប់ការបំពេញស្វ័យប្រវត្តិ')+')':'');
  if(bad.length){txt+=gcAfSec_('⚠️',gcAfLb_('需注意','Needs attention','ត្រូវយកចិត្តទុកដាក់'));bad.slice(0,12).forEach(function(a){var it={};a.fails.forEach(function(r){gcAfCleanFailed_(r).forEach(function(k){it[GC_AF_CHK_ICON[k]]=1;});});txt+='\n🔴 <code>'+gcAfEsc_(a.fails.map(function(r){return gcAfCleanSlots_(r).join('/')||'—';}).slice(0,3).join(', '))+'</code> · 📍 <b>'+gcAfEsc_(a.name)+'</b> · ❌ '+Object.keys(it).join(' ');});}
  if(ok.length)txt+='\n\n'+ok.slice(0,12).map(function(a){
    var ic=GC_AF_CHK.filter(function(k){return a.records.some(function(r){return (r.checks||{})[k]===true;});}).map(function(k){return GC_AF_CHK_ICON[k];}).join('');
    var who=[];a.records.forEach(function(r){if(r.cleaner&&who.indexOf(r.cleaner)<0)who.push(r.cleaner);});
    return '🟢 <code>×'+a.checks+'</code> · '+locIcon(a.id)+' <b>'+gcAfEsc_(a.name)+'</b> · '+(ic||'—')+' · 👷 '+(who.length?gcAfEsc_(who.slice(0,3).join(', ')):'—')+(a.records.some(function(r){return r.autoFilled;})?' · 🤖':'');
  }).join('\n');
  if(checkers.length)txt+='\n🔎 '+gcAfEsc_(checkers.slice(0,4).join(', '));
  if(auto.length)txt+='\n🤖 '+gcAfLb_('隨機選 '+auto.length+' 處，依該區最近一次實際記錄自填','Random '+auto.length+' areas, filled from each area’s latest real record','ជ្រើសចៃដន្យ '+auto.length+' តំបន់ តាមកំណត់ត្រាពិតចុងក្រោយ');
  txt+='\n⏰ '+(opt.stamp||'')+' · 16:15 '+gcAfLb_('自動補發（今天沒人發）','auto send (nobody sent today)','ផ្ញើស្វ័យប្រវត្តិ (ថ្ងៃនេះគ្មាននរណាផ្ញើ)');
  return {text:txt,real:real,auto:auto,sentBefore:sentBefore,canSend:true};
}

/* ─────────── 發送 ─────────── */
function gcAfSaveAuto_(tool,day,data,msgId){
  var p=PropertiesService.getScriptProperties(),name='gc_autofill_'+tool+'_'+day.slice(0,7),raw=p.getProperty(name),o=raw?JSON.parse(raw):{};
  o[day]={tool:tool,label:tool==='temperature'?GC_AF_EST:GC_AF_AUTO,messageId:String(msgId||''),at:new Date().toISOString(),
    items:tool==='temperature'?(data.est||[]).map(function(r){return {z:r.z,p:r.p,t:r.t,h:r.h};}):(data.auto||[]).map(function(r){return {locId:r.locId,cleaner:r.cleaner,slots:r.slots,basedOn:r.basedOn};})};
  p.setProperty(name,JSON.stringify(o));
  var keep=Utilities.formatDate(new Date(Date.now()-186*864e5),CFG.TZ,'yyyy-MM');
  p.getKeys().forEach(function(k){var m=k.match(/^gc_autofill_[a-z]+_(\d{4}-\d{2})$/);if(m&&m[1]<keep)p.deleteProperty(k);});
}
function gcAfOne_(tool,now,dry){
  var d=gcAfNow_(now),day=d.day;
  var lock=LockService.getScriptLock();if(!lock.tryLock(20000))return {tool:tool,status:'busy'};
  try{
    var p=PropertiesService.getScriptProperties(),key='gc_af_attempt_'+tool+'_'+day,att=p.getProperty(key),a=att?JSON.parse(att):null;
    if(a&&a.state==='sent')return {tool:tool,day:day,status:'already-sent(auto)'};
    if(a&&a.state==='sending')return {tool:tool,day:day,status:'unknown-delivery-no-retry'};
    var data=tool==='temperature'?gcAfTempBuild_(day,{stamp:d.stamp}):gcAfCleanBuild_(day,{stamp:d.stamp});
    var info={tool:tool,day:day,realRows:data.real.length,estimated:(data.est||[]).length,autoFilled:(data.auto||[]).length,sentBefore:data.sentBefore,canSend:data.canSend,textLength:data.text.length};
    if(data.sentBefore)return Object.assign(info,{status:'already-sent'});
    if(!data.canSend)return Object.assign(info,{status:'nothing-to-send',text:data.text});
    if(dry)return Object.assign(info,{status:'preview',text:data.text});
    if(gcAfSent_(tool,day,readCanonicalAuditRecords_(tool,false)))return Object.assign(info,{status:'already-sent(recheck)',sentBefore:true});
    p.setProperty(key,JSON.stringify({state:'sending',at:new Date().toISOString()}));
    var page=tool==='temperature'?'ac_gascheck_temperature_v2.html':'ac_gascheck_cleaning_v2.html';
    var res=tgSendResult_(CFG.CHAT_ID,data.text,{inline_keyboard:[[{text:'📊 開啟平台 / Open Dashboard',url:CFG.BASE_URL+page}]]});
    if(!res||!res.ok||res.messageId==null){p.setProperty(key,JSON.stringify({state:'sending',err:String(res&&res.error||'').slice(0,200),at:new Date().toISOString()}));return Object.assign(info,{status:'unknown-delivery-no-retry',error:res&&res.error});}
    p.setProperty(key,JSON.stringify({state:'sent',messageId:String(res.messageId),at:new Date().toISOString()}));
    try{writeActivity_({event:'telegram_auto',tool:tool,reportMonth:day.slice(0,7),period:'day',mode:'summary',scope:'all',slot:'all',ref:day,count:1,note:(data.est&&data.est.length)||(data.auto&&data.auto.length)?'system-autofill':'system-send-real',sender:'system'});}catch(e1){Logger.log('[af activity] '+e1);}
    if((data.est&&data.est.length)||(data.auto&&data.auto.length))try{gcAfSaveAuto_(tool,day,data,res.messageId);}catch(e2){Logger.log('[af save] '+e2);}
    return Object.assign(info,{status:'sent',messageId:String(res.messageId)});
  }finally{lock.releaseLock();}
}
function gcAfRun_(now,dry,only){
  var d=gcAfNow_(now),out={day:d.day,hour:d.hour,results:[]};
  var tools=(only?[only]:Object.keys(GC_AF_HOUR)).filter(function(t){return dry||(GC_AF_HOUR[t]===d.hour&&d.minute>=GC_AF_MINUTE[t]);});
  if(!tools.length)return Object.assign(out,{status:'outside-window'});
  var off='';try{off=gcAfOffDay_(d.day);}catch(e){return Object.assign(out,{status:'calendar-unavailable-no-send',error:String(e&&e.message||e)});}
  if(off)return Object.assign(out,{status:'non-working:'+off});
  tools.forEach(function(t){try{out.results.push(gcAfOne_(t,now,dry));}catch(e){out.results.push({tool:t,status:'blocked',error:String(e&&e.message||e)});}});
  return out;
}

/* ─────────── 週一：上週溫濕度週摘要（12/13 Paul）───────────
 * 週一 11:00 時段發上週（週一到週日）。上週結束後已有人發過上週週摘要（ActivityLog telegram／telegram_auto、period=week、ref=上週一）就不發；
 * 週中提前發的不算（資料不完整）。12/13 改：節假日不發，週一放假就在本週第一個上班日 11:00 發；行事曆讀不到也不發。開關 GC_WEEKLY_ENABLED=yes。 */
var GC_WK_HOUR=11;
function gcWkRange_(now){
  var today=Utilities.formatDate(now,CFG.TZ,'yyyy-MM-dd'),dow=new Date(today+'T12:00:00Z').getUTCDay(),from=gcAfShift_(today,-((dow+6)%7+7)),days=[];
  for(var i=0;i<7;i++)days.push(gcAfShift_(from,i));
  return {today:today,isMonday:dow===1,from:from,to:days[6],days:days};
}
function gcWkFirstWorkday_(w){
  try{
    if(gcAfOffDay_(w.today))return false;
    var back=(new Date(w.today+'T12:00:00Z').getUTCDay()+6)%7;
    for(var i=back;i>=1;i--){if(!gcAfOffDay_(gcAfShift_(w.today,-i)))return false;}
    return true;
  }catch(e){Logger.log('[wk calendar] '+e);return false;}
}
function gcWkSent_(tool,w){
  return readActivity_().some(function(a){
    if(String(a.tool||'')!==tool)return false;var ev=String(a.event||'');if(ev!=='telegram'&&ev!=='telegram_auto')return false;
    if(String(a.period||'')!=='week'||gcAfYmd_(a.ref)!==w.from)return false;
    return gcAfYmd_(a.ts)>w.to;
  });
}
function gcWkTempBuild_(w){
  var all=gcAfTempRows_(),zones=gcAfZones_(),ids=zones.map(function(z){return z.id;}),p=PropertiesService.getScriptProperties(),est={},ms={};
  ms[w.from.slice(0,7)]=1;ms[w.to.slice(0,7)]=1;
  Object.keys(ms).forEach(function(m){var raw=p.getProperty('gc_autofill_temperature_'+m),o=raw?JSON.parse(raw):{};Object.keys(o).forEach(function(d){est[d]=(o[d].items||[]).length;});});
  var rows=all.filter(function(r){return r.d>=w.from&&r.d<=w.to&&ids.indexOf(r.z)>=0;}),exp=zones.length*2;
  var temps=rows.map(function(r){return Number(r.t);}).filter(isFinite),hums=rows.map(function(r){return Number(r.h);}).filter(isFinite),bad=rows.filter(gcAfTAnom_);
  var txt=gcAfHead_('🌡️',gcAfLb_('溫濕度週摘要','Temperature & Humidity Weekly','សីតុណ្ហភាព និងសំណើម ប្រចាំសប្តាហ៍'),w.from+' ～ '+w.to,'');
  var workDays=0,full=0,lines=[];
  w.days.forEach(function(d,i){
    var off='';try{off=gcAfOffDay_(d);}catch(e){}
    var dr=rows.filter(function(r){return r.d===d;}),e=est[d]||0,b=dr.filter(gcAfTAnom_).length,wd=gcAfLang_()==='zh'?['一','二','三','四','五','六','日'][i]:['Mon','Tue','Wed','Thu','Fri','Sat','Sun'][i];
    if(off&&!dr.length){lines.push(d.slice(5)+' ('+wd+') ⚪ '+gcAfLb_('休','Off','ឈប់'));return;}
    workDays++;if(dr.length+e>=exp)full++;
    lines.push(d.slice(5)+' ('+wd+') '+(b?'🔴':dr.length+e>=exp?(dr.length?'🟢':'🤖'):dr.length?'🟠':e?'🤖':'⚠️')+' '+dr.length+'/'+exp+(e?' · ≈'+e+' '+gcAfLb_('推估','est.','ប៉ាន់ស្មាន'):'')+(b?' · ⚠️'+b:''));
  });
  txt+='\n'+gcAfVerdict_(bad.length?'bad':full<workDays?'warn':'ok',bad.length?gcAfLb_(bad.length+' 筆超標',bad.length+' out of range',bad.length+' ហួសកំណត់'):full<workDays?gcAfLb_((workDays-full)+' 天記錄不齊',(workDays-full)+' day(s) incomplete',(workDays-full)+' ថ្ងៃមិនគ្រប់'):gcAfLb_('全部在範圍內','All in range','ទាំងអស់ក្នុងកំណត់'));
  txt+='\n'+gcAfKpis_([['📅',gcAfLb_('工作日','Workdays','ថ្ងៃធ្វើការ'),workDays],['🧾',gcAfLb_('實測讀數','Real readings','ការអានពិត'),rows.length],['⚠️',gcAfLb_('超標','Out','ហួស'),bad.length]]);
  txt+='\n'+gcAfKpis_([['🌡',gcAfLb_('溫度','Temp','សីតុណ្ហភាព'),gcAfTRange_(temps,'°C')],['💧',gcAfLb_('濕度','Humidity','សំណើម'),gcAfTRange_(hums,'%')]]);
  txt+=gcAfSec_('📅',gcAfLb_('每日','Daily','ប្រចាំថ្ងៃ'))+'\n'+lines.join('\n');
  txt+=gcAfSec_('🏭',gcAfLb_('區域平均','Zone average','មធ្យមតំបន់'));
  zones.forEach(function(z){var zr=rows.filter(function(r){return r.z===z.id;}),t=zr.map(function(r){return Number(r.t);}).filter(isFinite),h=zr.map(function(r){return Number(r.h);}).filter(isFinite);
    var av=function(v){return v.length?Math.round(v.reduce(function(a,b){return a+b;},0)/v.length*10)/10:'—';};
    txt+='\n• <b>'+gcAfEsc_(gcAfLang_()==='zh'?z.zh:z.en)+'</b> · '+av(t)+'°C / '+av(h)+'%'+(zr.filter(gcAfTAnom_).length?' ⚠️'+zr.filter(gcAfTAnom_).length:'');});
  var en=Object.keys(est).filter(function(d){return d>=w.from&&d<=w.to;}).reduce(function(t,d){return t+est[d];},0);
  if(en)txt+='\n\n'+GC_AF_EST+'\n≈ '+gcAfLb_('推估值不算進上面的實測讀數與平均','estimates are not counted in the readings or averages above','តម្លៃប៉ាន់ស្មានមិនរាប់ក្នុងការអាន និងមធ្យមខាងលើ')+' ('+en+')';
  txt+='\n⏰ '+gcAfLb_('週摘要自動發送','Weekly auto summary','សង្ខេបប្រចាំសប្តាហ៍ស្វ័យប្រវត្តិ');
  return {text:txt,rows:rows.length,canSend:rows.length>0||en>0};
}
function gcWkOne_(now,dry,force){
  var w=gcWkRange_(now),tool='temperature';
  var lock=LockService.getScriptLock();if(!lock.tryLock(20000))return {tool:tool,status:'busy'};
  try{
    var p=PropertiesService.getScriptProperties(),key='gc_wk_attempt_'+tool+'_'+w.from,att=p.getProperty(key),a=att?JSON.parse(att):null;
    if(!force){
      if(a&&a.state==='sent')return {tool:tool,week:w.from,status:'already-sent(auto)'};
      if(a&&a.state==='sending')return {tool:tool,week:w.from,status:'unknown-delivery-no-retry'};
      if(gcWkSent_(tool,w))return {tool:tool,week:w.from,status:'already-sent'};
    }
    var data=gcWkTempBuild_(w),info={tool:tool,week:w.from,rows:data.rows,canSend:data.canSend};
    if(!data.canSend)return Object.assign(info,{status:'nothing-to-send',text:data.text});
    if(dry)return Object.assign(info,{status:'preview',text:data.text});
    p.setProperty(key,JSON.stringify({state:'sending',at:new Date().toISOString()}));
    var res=tgSendResult_(CFG.CHAT_ID,data.text,{inline_keyboard:[[{text:'📊 開啟平台 / Open Dashboard',url:CFG.BASE_URL+'ac_gascheck_temperature_v2.html'}]]});
    if(!res||!res.ok||res.messageId==null){p.setProperty(key,JSON.stringify({state:'failed',err:String(res&&res.error||'').slice(0,200),at:new Date().toISOString()}));return Object.assign(info,{status:'failed-will-retry',error:res&&res.error});}
    p.setProperty(key,JSON.stringify({state:'sent',messageId:String(res.messageId),at:new Date().toISOString()}));
    try{writeActivity_({event:'telegram_auto',tool:tool,reportMonth:w.from.slice(0,7),period:'week',mode:'summary',scope:'all',slot:'all',ref:w.from,count:1,note:'system-weekly',sender:'system'});}catch(e1){Logger.log('[wk activity] '+e1);}
    return Object.assign(info,{status:'sent',messageId:String(res.messageId)});
  }finally{lock.releaseLock();}
}
/** 預覽（不發送）：用今天或下一個週一那週的範圍，略過「是否已發」檢查，只看文字 */
function gcWeeklyPreview(){var n=new Date(),d=Number(Utilities.formatDate(n,CFG.TZ,'u'));var r=gcWkOne_(new Date(n.getTime()+((8-d)%7)*864e5),true,true);Logger.log(JSON.stringify(r,null,1));if(r.text)Logger.log(r.text);return r;}
function gcWeeklyEnable(){PropertiesService.getScriptProperties().setProperty('GC_WEEKLY_ENABLED','yes');Logger.log('GC_WEEKLY_ENABLED=yes '+gcDailyAutofillInstall());}
function gcDailyAutofillPreview(){var r=gcAfRun_(new Date(),true);Logger.log(JSON.stringify(r,null,1));return r;}
function gcDailyAutofillJob(){
  if(PropertiesService.getScriptProperties().getProperty('GC_DAILY_AUTOFILL_ENABLED')!=='yes')return;
  var h=Number(Utilities.formatDate(new Date(),CFG.TZ,'H'));
  if(h===GC_WK_HOUR&&PropertiesService.getScriptProperties().getProperty('GC_WEEKLY_ENABLED')==='yes'&&gcWkFirstWorkday_(gcWkRange_(new Date()))){try{console.log(JSON.stringify(gcWkOne_(new Date(),false,false)));}catch(e){console.log('weekly blocked '+e);}}
  if(Object.keys(GC_AF_HOUR).every(function(t){return GC_AF_HOUR[t]!==h;}))return;
  console.log(JSON.stringify(gcAfRun_(new Date(),false)));
}
function gcDailyAutofillInstall(){
  var h='gcDailyAutofillJob',list=ScriptApp.getProjectTriggers().filter(function(t){return t.getHandlerFunction()===h;});
  if(!list.length)ScriptApp.newTrigger(h).timeBased().everyMinutes(15).create();
  return 'triggers='+ScriptApp.getProjectTriggers().filter(function(t){return t.getHandlerFunction()===h;}).length;
}
/** 只預覽、不發送：用上一個工作日（跳過週日）16:05 的狀態測試，看當天有沒有人發、會推估或自填哪些內容。 */
function gcDailyAutofillPreviewLastWorkday(){
  var today=Utilities.formatDate(new Date(),CFG.TZ,'yyyy-MM-dd'),day=gcAfShift_(today,-1);
  if(new Date(day+'T12:00:00Z').getUTCDay()===0)day=gcAfShift_(day,-1);
  var r=gcAfRun_(new Date(Date.parse(day+'T09:05:00Z')),true);Logger.log(JSON.stringify(r,null,1));return r;
}
/** 診斷（唯讀）：溫濕度記錄欄位與區域對應統計，不發送、不寫入。 */
function gcDailyAutofillDiagTemp(){
  var raw=readCanonicalAuditRecords_('temperature',false),rows=gcAfTempRows_(),zones=gcAfZones_().map(function(z){return z.id;});
  var keys={},zc={},pc={},dates=raw.map(function(r){return gcAfYmd_(r.d||r.date);}).filter(Boolean).sort();
  raw.slice(-200).forEach(function(r){Object.keys(r).forEach(function(k){keys[k]=(keys[k]||0)+1;});});
  rows.forEach(function(r){zc[r.z]=(zc[r.z]||0)+1;});
  raw.forEach(function(r){var p=String(r.period||r.p||'');pc[p]=(pc[p]||0)+1;});
  var out={raw:raw.length,rows:rows.length,zonesWanted:zones,zoneCounts:zc,periodCounts:pc,firstDate:dates[0]||'',lastDate:dates[dates.length-1]||'',keys:keys};
  Logger.log(JSON.stringify(out));return out;
}
/** 開啟：設定 GC_DAILY_AUTOFILL_ENABLED=yes 並建立每 15 分鐘觸發條件（重複執行不會多建）。 */
function gcDailyAutofillEnable(){
  PropertiesService.getScriptProperties().setProperty('GC_DAILY_AUTOFILL_ENABLED','yes');
  var r=gcDailyAutofillInstall();Logger.log('enabled=yes '+r);return r;
}
