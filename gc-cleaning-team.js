/* Cleaning personnel / PSJHR bridge. HR and attendance are read-only;
 * only employee references and work assignments belong to Cleaning metadata. */
(function (g) {
  'use strict';
  const text = v => String(v == null ? '' : v).trim();
  const norm = v => text(v).normalize('NFKC').toLocaleLowerCase().replace(/[\s\-_.·]+/g, '');
  const name = v => typeof v === 'string' ? v : text(v && (v.name || v.label || v.id));
  const unique = a => Array.from(new Set(a.map(text).filter(Boolean)));
  const E = v => text(v).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const kitchen = e => /kitchen|cook|chef|廚房|廚師|厨师|ផ្ទះបាយ|ចុងភៅ/i.test([e.grp,e.pos].join(' '));
  const cleaner = e => /clean(?:er|ing)?|housekeep|janitor|清潔|清洁|環境|环境|餐廳|餐厅|សម្អាត/i.test([e.grp,e.pos,e.dept,e.title].join(' '));
  const today = () => new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Phnom_Penh',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  const areaDefaults = [
    ['loc_factory_a','factory','A 廠廠房','Factory Floor A','កន្លែងផលិត A'],
    ['loc_factory_b','factory','B 廠廠房','Factory Floor B','កន្លែងផលិត B'],
    ['loc_b_warehouse','warehouse','B 廠倉庫','Factory B · Warehouse','រោងចក្រ B · ឃ្លាំង'],
    ['loc_b_cutting','factory','B 廠裁剪區','Factory B · Cutting','រោងចក្រ B · ផ្នែកកាត់'],
    ['loc_a_rear_women','toilet','廁所 C','Toilet C','បង្គន់ C'],
    ['loc_a_canteen','canteen','食堂','Canteen','អាហារដ្ឋាន'],
    ['loc_a_canteen_out','canteen','A 廠食堂外圍','Factory A · Canteen exterior','រោងចក្រ A · ខាងក្រៅអាហារដ្ឋាន'],
    ['loc_b_canteen','canteen','B 廠食堂','Factory B · Canteen','រោងចក្រ B · អាហារដ្ឋាន'],
    ['loc_b_canteen_out','canteen','B 廠食堂外圍','Factory B · Canteen exterior','រោងចក្រ B · ខាងក្រៅអាហារដ្ឋាន']
  ];
  const activeOrder = ['loc_toilet_a','loc_toilet_b','loc_a_rear_women','loc_factory_a','loc_factory_b','loc_office','loc_kitchen','loc_a_canteen'];
  const renamed = new Set(['loc_factory_a','loc_factory_b','loc_a_rear_women','loc_a_canteen']);
  const retired = new Set(['loc_b_warehouse','loc_b_cutting','loc_a_canteen_out','loc_b_canteen','loc_b_canteen_out']);
  const legacyArea = loc => !!loc && ['loc_factory','loc_canteen'].includes(loc.id);
  const activeCleaningArea = loc => !!loc && !legacyArea(loc) && !retired.has(loc.id);
  function cleaningAreas(list) {
    const active=(list||[]).filter(activeCleaningArea);
    const order=loc=>{
      const rank=activeOrder.indexOf(loc.type==='kitchen'?'loc_kitchen':loc.id);
      return rank<0?activeOrder.length:rank;
    };
    return active.sort((a,b)=>order(a)-order(b));
  }
  function ensureAreas(db) {
    for(const [id,type,zh,en,km] of areaDefaults){
      const loc=db.locations.find(l=>l.id===id);
      if(!loc)db.locations.push({id,type,name:en,zh,km,resp:''});
      else if(renamed.has(id))Object.assign(loc,{name:en,zh,km});
    }
  }
  function metadata(v) {
    v = v && typeof v === 'object' ? v : {};
    const links = {}, assignments = {};
    Object.entries(v.links || {}).forEach(([a,id]) => {if(norm(a) && text(id)) links[norm(a)] = text(id);});
    Object.entries(v.assignments || {}).forEach(([id,refs]) => {if(Array.isArray(refs)) assignments[id] = unique(refs);});
    const out={links,assignments,kitchenRemoved:v.kitchenRemoved===true};
    if(v.assignmentHistory && typeof v.assignmentHistory==='object')out.assignmentHistory=v.assignmentHistory;
    return out;
  }
  function migrate(db) {
    db.personnel = metadata(db.personnel);
    db.locations = db.locations || [];
    let loc = db.locations.find(l => l.type === 'kitchen' || /^(kitchen|廚房|厨房|ផ្ទះបាយ)$/i.test(text(l.name)));
    if(loc) {loc.type = 'kitchen'; return false;}
    if(db.personnel.kitchenRemoved) return false;
    let id = 'loc_kitchen';
    while(db.locations.some(l => l.id === id)) id += '_1';
    db.locations.push({id,name:'Kitchen',type:'kitchen',resp:'',teamSource:'kitchen'});
    return true;
  }
  function unpack(b) {
    if(!b || !Array.isArray(b.rows)) return [];
    let cols = b.cols || [];
    if(typeof cols === 'string') {try{cols=JSON.parse(cols);}catch(_){cols=[];}}
    return b.rows.map(a => Array.isArray(a) ? Object.fromEntries(cols.map((c,i) => [c,a[i]])) : a).filter(Boolean);
  }
  function roster(db) {
    const people = new Map();
    // Employee master is authoritative for current status; detail adds group / job.
    (db.emp || []).concat(db.empdet || []).forEach(r => {
      if(!r || !text(r.emp_no)) return;
      const id = text(r.emp_no), old = people.get(id) || {id,name:'',en:'',grp:'',pos:'',join:'',exit:'',status:''};
      [['name','name'],['en','name_en'],['grp','group'],['pos','position'],['join','join_date'],['exit','leave_date'],['status','status']].forEach(([to,from])=>{if(text(r[from]))old[to]=text(r[from]);});
      people.set(id,old);
    });
    (db.emp || []).forEach(r=>{const p=people.get(text(r.emp_no));if(p){if(text(r.status))p.status=text(r.status);if(text(r.leave_date))p.exit=text(r.leave_date);}});
    // Job title / department also come from job codes and pay records (PSJHR shows 職稱 環境／餐廳人員 from there).
    const jc={};(db.jobcode||[]).forEach(j=>{if(j&&j.code)jc[j.code]=text(j.desc);});
    (db.emp||[]).forEach(r=>{const p=people.get(text(r.emp_no));if(p&&r.title_code&&!p.title)p.title=jc[r.title_code]||text(r.title_code);});
    (db.basepay||[]).concat(db.contact||[]).forEach(r=>{const p=people.get(text(r&&r.emp_no));if(!p)return;if(!p.title&&text(r.title))p.title=text(r.title);if(!p.dept&&text(r.dept)&&!/^\d{3}$/.test(text(r.dept)))p.dept=text(r.dept);});
    for(const r of db.joinleave||[]){
      const id=text(r.emp_no);if(!id)continue;
      const p=people.get(id)||{id,status:'unknown'};
      p.name=p.name||text(r.name);p.join=p.join||text(r.join_date);
      const exit=text(r.leave_date);
      if(exit&&exit>=text(p.join)&&exit>text(p.exit))p.exit=exit;
      people.set(id,p);
    }
    // Respect PSJHR's saved edits, without copying unrelated private fields.
    ['emp','empdet'].forEach(k => Object.entries((db.edits || {})[k] || {}).forEach(([id,patch]) => {
      const p=people.get(text(id)); if(!p || !patch || typeof patch !== 'object')return;
      if(patch.del){if(k==='emp')people.delete(text(id));return;}
      const fields=patch.f || patch.fields || patch;
      [['name','name'],['en','name_en'],['grp','group'],['pos','position'],['join','join_date'],['exit','leave_date'],['status','status']].forEach(([to,from])=>{if(Object.prototype.hasOwnProperty.call(fields,from))p[to]=text(fields[from]);});
    }));
    return Array.from(people.values()).sort((a,b)=>a.id.localeCompare(b.id,undefined,{numeric:true}));
  }
  function active(p,date) {
    const joined=text(p.join).slice(0,10), left=text(p.exit).slice(0,10);
    if(joined && joined>date)return false;
    if(left)return date<left;
    return !/resign|terminat|inactive|^left$|^quit$|^unknown$|離職|离职/i.test(p.status||'');

  }
  function match(alias,people,links) {
    const k=norm(alias), explicit=links && links[k];
    if(explicit) return people.find(p=>p.id===explicit) || null; // Never silently replace a saved link.
    if(!k)return null;
    // Paul 11/28: cleaners are few — a name on a cleaning record belongs to the PSJHR cleaner/kitchen staff
    // (職稱 環境／餐廳人員, Cleaner…) by exact name or ID.
    const pick=a=>a.length===1?a[0]:null;
    const team=people.filter(p=>cleaner(p)||kitchen(p));
    const byId=people.filter(p=>norm(p.id)===k);if(byId.length===1)return byId[0];
    const exact=pick(team.filter(p=>[p.name,p.en].some(s=>norm(s)===k)));if(exact)return exact;
    const ids=people.filter(p=>[p.name,p.en].some(s=>norm(s)===k));
    return ids.length===1 ? ids[0] : null;
  }
  function attendance(batches,date) {
    const rows=new Map();
    // Newest revision wins for a person/day, so overlapping imports cannot double count.
    batches.slice().sort((a,b)=>text(a.at).localeCompare(text(b.at)) || text(a.key).localeCompare(text(b.key))).forEach(b=>{
      unpack(b).forEach(r=>{
        const d=text(r.date).slice(0,10), id=text(r.emp_no);
        if(d!==date || !id)return;
        const tin=text(r.time_in),tout=text(r.time_out),hrs=Number(r.hrs_actual)||0;
        const punched=v=>v && !/^(?:-|—|0|00:00(?::00)?)$/.test(v);
        rows.set(id,{id,date:d,tin,tout,hrs,status:punched(tin)||punched(tout)||hrs>0?'present':'no-punch'});
      });
    });
    return rows;
  }
  function binRows(zones) {
    return (zones || []).flatMap(z=>Object.entries(z.bins || {}).filter(([no,q])=>+no>=1 && +no<=5 && Number(q)>0).map(([no,q])=>({zone:z.id,label:z.label,sub:z.sub || '',no:+no,qty:Number(q)})));
  }
  function resolve(ref,people,links,recordDate) {
    if(ref.startsWith('hr:'))return people.find(p=>p.id===ref.slice(3))||null;
    if(!recordDate)return match(ref,people,links);
    const id=(links||{})[norm(ref)];
    const candidates=people.filter(p=>[p.id,p.name,p.en].some(v=>norm(v)===norm(ref))&&active(p,recordDate));
    if(id){
      const linked=people.find(p=>p.id===id);
      return linked&&(!(linked.join||linked.exit)||active(linked,recordDate))?linked:null;
    }
    return candidates.length===1?candidates[0]:null;
  }
  const splitNames=value=>text(value).split(/\s*[\/,，、]\s*/).filter(Boolean);
  function recordRefs(record,people,links) {
    if(Array.isArray(record.cleanerRefs)&&record.cleanerRefs.length)return unique(record.cleanerRefs.map(r=>{const p=resolve(r,people,links,record.date);return p?'hr:'+p.id:r;}));
    return unique(splitNames(record.cleaner).map(r=>{const p=resolve(r,people,links,record.date);return p?'hr:'+p.id:r;}));
  }
  function assigned(db,loc,people,date) {
    const m=metadata(db.personnel),versions=m.assignmentHistory?.[loc.id]||[];
    const records=(db.records||[]).filter(r=>r&&!r._deleted&&r.locId===loc.id&&text(r.date)<=date&&name(r.cleaner));
    if(date<today()){
      const recorded=records.filter(r=>r.date===date);
      if(recorded.length)return unique(recorded.flatMap(r=>recordRefs(r,people,m.links)));
    }
    const saved=versions.filter(v=>v.date<=date).sort((a,b)=>b.date.localeCompare(a.date))[0];
    const current=refs=>unique(refs).filter(r=>{const p=resolve(r,people,m.links);return p?active(p,date):!r.startsWith('hr:')||!people.length;});
    if(saved && Array.isArray(saved.refs))return current(saved.refs);
    if(!versions.length&&m.assignments[loc.id])return current(m.assignments[loc.id]);
    if(loc.type==='kitchen'||loc.teamSource==='kitchen')return people.filter(p=>kitchen(p)&&active(p,date)).map(p=>'hr:'+p.id);
    const responsible=name(loc.resp);
    if(current([responsible]).length&&((db.cleaners||[]).some(r=>norm(name(r))===norm(responsible))||match(responsible,people,m.links)))return current([responsible]);
    const latest=records.reduce((d,r)=>text(r.date)>d?text(r.date):d,'');
    const recent=current(records.filter(r=>text(r.date)===latest).flatMap(r=>recordRefs(r,people,m.links)));
    return recent.length?recent:current([responsible]);
  }
  const core={norm,metadata,migrate,ensureAreas,legacyArea,activeCleaningArea,cleaningAreas,unpack,roster,active,match,attendance,binRows,assigned,recordRefs,kitchen,cleaner};
  if(typeof module!=='undefined' && module.exports)module.exports=core;
  if(!g.document)return;
  const doc=g.document, $=id=>doc.getElementById(id);
  const L=(zh,en,km)=>{const l=g.i18n?.get()||'zh';return l==='en'?en:l==='km'?(km||en):zh;};
  const db=()=>g.state.db();
  let people=[],files=[],hrDB=null,dbPromise=null,loadPromise=null,loaded=false,source='',error='',selectedDate=today(),view='locations',search='';
  let hrRefresh=0;
  let att=new Map(),attDate='',attRequest=0,readRequest=0,renderRequest=0,busy=false;
  const batches=new Map(),photos=new Map();
  // Same read endpoint used by PSJHR. Reuse its existing connection on this device.
  const HR_URL='https://script.google.com/macros/s/AKfycbx9Pdt5vu_AcTHCrlLH4lcVONXS_VoE47SEjDUn7Iv27C2CRgoADRLpalVIJQHWBcqK/exec';
  function idb() {
    if(dbPromise)return dbPromise;
    return dbPromise=new Promise(resolve=>{
      try{
        const q=g.indexedDB.open('psjhr');
        q.onupgradeneeded=()=>q.transaction.abort(); // Do not create or modify HR's database.
        q.onsuccess=()=>{const d=q.result;if(!d.objectStoreNames.contains('kv')){d.close();resolve(null);}else{d.onversionchange=()=>{d.close();dbPromise=null;};resolve(d);}};
        q.onerror=q.onblocked=()=>resolve(null);
      }catch(_){resolve(null);}
    });
  }
  async function get(key) {
    const d=await idb();if(!d)return null;
    return new Promise(resolve=>{try{const q=d.transaction('kv','readonly').objectStore('kv').get(key);q.onsuccess=()=>resolve(q.result||null);q.onerror=()=>resolve(null);}catch(_){resolve(null);}});
  }
  function connection() {
    let key='';try{key=JSON.parse(g.localStorage.getItem('psjhr_synckey')||'""');}catch(_){}
    // PSJHR already distributes this shared read configuration in its frontend.
    return {url:text(hrDB?.sync?.gas)||HR_URL,key:text(key)||'12345'};
  }
  async function read(params) {
    const c=connection(),url=new URL(c.url);
    if(url.protocol!=='https:' || url.hostname!=='script.google.com' || !/\/exec$/.test(url.pathname))throw Error(L('PSJHR 連線網址無效','Invalid PSJHR endpoint'));
    Object.entries(Object.assign({k:c.key},params)).forEach(([k,v])=>url.searchParams.set(k,v));
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),20000);
    try{const r=await g.fetch(url.href,{signal:controller.signal});if(!r.ok)throw Error('HTTP '+r.status);const j=await r.json();if(!j.ok)throw Error(j.msg||j.error||'PSJHR');return j;}finally{clearTimeout(timer);}
  }
  async function remoteBatch(f) {
    let rows=[],off=0,total=0,cols=f.cols||[];
    do {const j=await read({action:'hr_get',key:f.key,offset:off,limit:3000});rows=rows.concat(j.rows||[]);total=Number(j.total)||0;cols=j.cols||cols;off+=3000;if(off>300000)throw Error('PSJHR row limit');}while(off<total);
    return {cols,rows,at:f.at,key:f.key};
  }
  async function load(force) {
    if(loadPromise)return loadPromise;
    if(loaded && !force && Date.now()-hrRefresh<300000)return true;
    busy=true;error='';
    loadPromise=(async()=>{
      hrDB=await get('db_v1')||{};
      const localPeople=roster(hrDB);
      if(localPeople.length){people=localPeople;files=(hrDB.hrfiles||[]).filter(f=>f.rep==='att');source='local';}
      if(force || !hrRefresh || Date.now()-hrRefresh>=300000){
        hrRefresh=Date.now();
        try{
          const manifest=await read({action:'hr_manifest'}), all=manifest.files||[];
          const remote={emp:[],empdet:[],joinleave:[],jobcode:hrDB.jobcode,basepay:hrDB.basepay,contact:hrDB.contact,edits:JSON.parse(JSON.stringify(hrDB.edits||{}))};
          const wanted=[];
          for(const rep of ['emp','empdet','joinleave','jobcode']){
            const fs=all.filter(f=>f.rep===rep).sort((a,b)=>text(a.at||a.asof).localeCompare(text(b.at||b.asof)));
            for(const f of rep==='emp'||rep==='jobcode'?fs.slice(-1):fs)wanted.push(f);
          }
          const editFile=all.find(f=>f.rep==='edits');if(editFile)wanted.push(editFile);
          const downloaded=await Promise.all(wanted.map(f=>remoteBatch(f)));
          wanted.forEach((f,i)=>{if(f.rep==='jobcode')remote.jobcode=unpack(downloaded[i]);else if(f.rep!=='edits')remote[f.rep].push(...unpack(downloaded[i]));});
          if(editFile){
            for(const r of unpack(downloaded[wanted.indexOf(editFile)])){
              if(!['emp','empdet'].includes(r.ds))continue;
              let patch;try{patch=JSON.parse(r.data);}catch(_){continue;}
              const bucket=remote.edits[r.ds]||(remote.edits[r.ds]={}),old=bucket[r.rk];
              if(patch.revert){if(old&&text(old.at)<=text(r.at))delete bucket[r.rk];}
              else if(!old||text(old.at)<text(patch.at))bucket[r.rk]=patch;
            }
          }
          const rosterRemote=roster(remote);
          if(rosterRemote.length){
            const localById=new Map(people.map(p=>[p.id,p])),seen=new Set(rosterRemote.map(p=>p.id));
            people=rosterRemote.map(p=>{
              const prior=localById.get(p.id);
              if(!prior)return p;
              const profile={...prior};
              for(const [k,v] of Object.entries(p))if(v||k==='status'||k==='exit')profile[k]=v;
              return profile;
            }).concat(people.filter(p=>!seen.has(p.id)).map(p=>({...p,status:p.exit?p.status:'unknown'})));
          }
          const allFiles=new Map(files.map(f=>[f.key,f]));all.filter(f=>f.rep==='att').forEach(f=>{const old=allFiles.get(f.key);if(!old || !old.dirty)allFiles.set(f.key,f);});
          files=Array.from(allFiles.values());source='cloud';
        }catch(e){error=L('PSJHR 雲端讀取未完成：','PSJHR cloud read incomplete: ')+e.message;}
      }
      loaded=true;attDate='';batches.clear();attRequest++;
      if(g.state?.populate)g.state.populate();
      return people.length>0;
    })().finally(()=>{busy=false;loadPromise=null;});
    return loadPromise;
  }
  async function loadAttendance(date) {
    if(attDate===date)return;
    const ticket=++attRequest;
    const fs=files.filter(f=>{let r=f.range;try{if(typeof r==='string')r=JSON.parse(r);}catch(_){return false;}return r && r[0]<=date && (r[1]||r[0])>=date;});
    const all=[];
    for(const f of fs){
      const cacheKey=f.key+'@'+text(f.version||f.at);
      if(!batches.has(cacheKey))batches.set(cacheKey,(async()=>{
        const local=await get('bat|'+f.key), lm=(hrDB?.hrfiles||[]).find(x=>x.key===f.key);
        if(local && (source!=='cloud' || lm?.dirty || text(lm?.version)===text(f.version)))return Object.assign({},local,{at:f.at,key:f.key});
        if(source==='cloud')return remoteBatch(f);
        return {rows:[],cols:[],at:f.at,key:f.key};
      })().catch(e=>{batches.delete(cacheKey);throw e;}));
      try{all.push(await batches.get(cacheKey));}catch(e){if(ticket===attRequest)error=L('部分出勤資料未取得：','Some attendance data is unavailable: ')+e.message;}
    }
    if(ticket!==attRequest)return;
    att=attendance(all,date);attDate=date;
  }
  function person(ref) {
    return resolve(ref,people,metadata(db().personnel).links);
  }
  function display(ref) {const p=person(ref);return p?[(g.i18n?.get()==='km'?p.name:p.en||p.name),p.id].filter(Boolean).join(' · '):ref.replace(/^hr:/,'');}
  function refs(loc) {return assigned(db(),loc,people,selectedDate);}
  function locLabel(loc) {return loc?L(loc.zh||loc.name,loc.name,loc.km||loc.name):'';}
  function cleanerNames(values,date=today()) {
    const displayName=p=>p.en||p.name||p.id;
    const all=values.map(name).filter(r=>{const p=person(r);return r&&(!p||active(p,date));});
    return unique(all.concat(people.filter(p=>cleaner(p)&&active(p,date)).map(displayName)));
  }
  function recordSnapshot(value,date,locId) {
    const loc=db().locations.find(l=>l.id===locId),links=metadata(db().personnel).links;
    const refs=loc?assigned(db(),loc,people,date):[];
    return unique(splitNames(value).map(r=>{
      const candidates=refs.map(person).filter(p=>p&&[p.name,p.en,p.id].some(v=>norm(v)===norm(r)));
      const p=resolve(r,people,links,date)||(candidates.length===1?candidates[0]:null);
      return p?'hr:'+p.id:r;
    }));
  }
  function personRecords(ref) {
    const p=person(ref),stable=p?'hr:'+p.id:ref,links=metadata(db().personnel).links;
    return (db().records||[]).filter(r=>r&&!r._deleted).flatMap(r=>{
      if(recordRefs(r,people,links).includes(stable))return [r];
      const previous=(r.crewHistory||[]).find(h=>recordRefs({...h,date:r.date},people,links).includes(stable));
      return previous?[{...r,cleaner:previous.cleaner}]:[];
    }).sort((a,b)=>text(b.date).localeCompare(text(a.date)));
  }
  function recordList(rows) {
    return '<div class="ct-record-list">'+rows.map(r=>'<article><b>'+E(r.date)+' · '+E(locLabel(db().locations.find(l=>l.id===r.locId))||r.locId)+'</b><small>'+E((r.slots||[]).join(' / ')+' · '+(r.cleaner||''))+'</small>'+(r.note?'<p>'+E(r.note)+'</p>':'')+'</article>').join('')+'</div>';
  }

  function status(p) {
    if(p&&!active(p,selectedDate))return '<span class="ct-badge warn">'+L('非在職','Inactive','អសកម្ម')+(p.exit?' · '+E(p.exit.slice(0,10)):'')+'</span>';
    const r=p && attDate===selectedDate && att.get(p.id);
    if(!r)return '<span class="ct-badge muted">'+L('出勤未取得','Attendance unavailable','មិនមានទិន្នន័យវត្តមាន')+'</span>';
    return '<span class="ct-badge '+(r.status==='present'?'good':'warn')+'">'+(r.status==='present'?'● '+L('有出勤','Present','មានវត្តមាន'):'◌ '+L('無刷卡紀錄','No punch recorded','គ្មានកំណត់ត្រាស្កេន'))+'</span>'+(r.status==='present'?'<small>'+E([r.tin,r.tout].filter(Boolean).join(' – '))+(r.hrs?' · '+E(r.hrs)+'h':'')+'</small>':'');
  }
  function personCard(ref,role) {
    const p=person(ref),id=p?.id||'',related=(db().locations||[]).filter(l=>refs(l).some(r=>r===ref || (p && person(r)?.id===id)));
    return '<article class="ct-person"><div class="ct-avatar" '+(id?'data-ct-photo="'+E(id)+'"':'')+'>👤</div><div class="ct-person-main"><b>'+E(display(ref))+'</b><small>'+E(p?[p.grp,p.pos||p.title].filter(Boolean).join(' · '):L('待連結 PSJHR 工號','Link a PSJHR employee ID','ភ្ជាប់លេខកូដ PSJHR'))+'</small><small>'+E(role || related.map(locLabel).join(' / '))+'</small>'+status(p)+'</div><button class="btn bo" data-ct-action="person" data-ref="'+E(ref)+'">'+L('查看','View','មើល')+'</button></article>';
  }
  function allRefs() {
    return unique((db().cleaners||[]).map(name).concat((db().checkers||[]).map(name),(db().locations||[]).flatMap(refs),people.filter(p=>(cleaner(p)||kitchen(p))&&active(p,selectedDate)).map(p=>'hr:'+p.id))).filter((r,i,a)=>{
      const p=person(r);return !p || active(p,selectedDate)&&!a.slice(0,i).some(x=>person(x)?.id===p.id);
    });
  }
  function locationCard(loc,editable) {
    const rs=refs(loc),title=(loc.type==='kitchen'?'🍳 ':g.cleaningLocIcon?g.cleaningLocIcon(loc)+' ':'📍 ')+locLabel(loc);
    const count=rs.filter(r=>person(r)&&att.get(person(r).id)?.status==='present').length;
    const recorded=(db().records||[]).some(r=>r&&!r._deleted&&r.locId===loc.id&&rs.includes(name(r.cleaner)));
    return '<section class="ct-location"><div class="ct-location-head"><button class="ct-link" data-ct-action="location" data-id="'+E(loc.id)+'"><b>'+E(title)+'</b><small>'+E(rs.map(display).join(' / ')||L('尚未分配人員','No people assigned','មិនទាន់ចាត់តាំងបុគ្គលិក'))+'</small></button><span class="ct-badge">'+rs.length+' '+L('人','people','នាក់')+'</span></div><small>'+E(L('已取得出勤','Attendance confirmed','បានបញ្ជាក់វត្តមាន'))+' '+count+' / '+rs.length+(recorded?' · '+L('含最近紀錄人員','Includes latest recorded cleaners','រួមបុគ្គលិកក្នុងកំណត់ត្រាចុងក្រោយ'):'')+'</small>'+(editable?'<div class="ct-actions"><button class="btn bo" data-ct-action="assign" data-id="'+E(loc.id)+'">'+L('分配人員','Assign people','ចាត់តាំងបុគ្គលិក')+'</button><button class="btn bo" data-ct-action="location" data-id="'+E(loc.id)+'">'+L('人員列表','Personnel list','បញ្ជីបុគ្គលិក')+'</button></div>':'')+'</section>';
  }
  function paint() {
    const root=$('clean-team-root');if(!root)return;
    const rs=allRefs(),filtered=rs.filter(r=>norm(display(r)+' '+[person(r)?.grp,person(r)?.pos].join(' ')).includes(norm(search)));
    const locations=cleaningAreas(db().locations).filter(l=>norm(locLabel(l)+' '+refs(l).map(display).join(' ')).includes(norm(search)));
    root.innerHTML='<div class="ct-toolbar"><div><h2>👥 '+L('人員與工作分配','People & work assignments','បុគ្គលិក និងការចាត់តាំង')+'</h2><small>'+L('沿用原清潔員與檢查員；以工號連結 PSJHR 與每日出勤。','Existing cleaners and inspectors, linked to PSJHR and daily attendance.','ភ្ជាប់អ្នកសម្អាត និងអ្នកត្រួតពិនិត្យទៅ PSJHR និងវត្តមានប្រចាំថ្ងៃ។')+'</small></div><button class="btn bp" data-ct-action="refresh" '+(busy?'disabled':'')+'>'+(busy?'⏳ ':'☁️ ')+L('更新人員／出勤','Refresh people / attendance','ធ្វើបច្ចុប្បន្នភាពបុគ្គលិក / វត្តមាន')+'</button></div>'+
      '<div class="ct-controls"><label>'+L('出勤日期','Attendance date','កាលបរិច្ឆេទវត្តមាន')+' <input class="fi" type="date" id="ct-date" value="'+E(selectedDate)+'"></label><input class="fi" id="ct-search" value="'+E(search)+'" placeholder="'+L('找姓名、工號、組別…','Search name, ID, group…','ស្វែងរកឈ្មោះ លេខកូដ ក្រុម…')+'"></div>'+
      '<p class="ct-note" role="status">'+(busy?L('讀取中…','Reading…','កំពុងអាន…'):E(error || (source==='cloud'?L('已讀取 PSJHR 雲端；不會定時重複拉取。','PSJHR cloud loaded. No repeated polling.','បានអាន PSJHR ពពក។'):source==='local'?L('已讀取本機 PSJHR；按更新可讀取雲端新版。','Local PSJHR loaded; refresh for the latest cloud data.','បានអាន PSJHR ក្នុងឧបករណ៍។'):L('尚未取得 PSJHR 資料；原人名保留。','PSJHR is unavailable; existing names are retained.','មិនមានទិន្នន័យ PSJHR។'))))+'</p>'+
      '<div class="ct-segments" role="group">'+[['locations',L('區域人員','Areas','តំបន់')],['people',L('人員名單','People','បុគ្គលិក')],['history',L('歷史人員','Past personnel','បុគ្គលិកចាស់')],['org',L('組織／工作分配圖','Work assignment chart','គំនូសតាងការចាត់តាំង')]].map(([k,label])=>'<button class="btn '+(view===k?'bp':'bo')+'" data-ct-action="view" data-view="'+k+'" aria-pressed="'+(view===k)+'">'+label+'</button>').join('')+'</div>'+
      (view==='locations'?'<div class="ct-location-grid">'+locations.map(l=>locationCard(l,true)).join('')+'</div>':view==='history'?'<div class="ct-person-grid">'+unique((db().records||[]).filter(r=>r&&!r._deleted).flatMap(r=>[r,...(r.crewHistory||[]).map(h=>({...h,date:r.date}))].flatMap(h=>recordRefs(h,people,metadata(db().personnel).links))).concat(people.filter(p=>(cleaner(p)||kitchen(p))&&!active(p,today())).map(p=>'hr:'+p.id))).filter(r=>norm(display(r)).includes(norm(search))).map(r=>personCard(r)).join('')+'</div>':view==='people'?'<div class="ct-person-grid">'+filtered.map(r=>personCard(r)).join('')+'</div>':
        '<div class="ct-org"><section class="ct-org-head"><b>🔎 '+L('檢查人員（沿用設定）','Inspectors (existing settings)','អ្នកត្រួតពិនិត្យ (ការកំណត់ដើម)')+'</b><div class="ct-person-grid">'+((db().checkers||[]).length?(db().checkers||[]).map(r=>personCard(name(r),L('檢查人','Inspector','អ្នកត្រួតពិនិត្យ'))).join(''):'<p>'+L('尚未設定檢查人','No inspectors configured','មិនទាន់កំណត់អ្នកត្រួតពិនិត្យ')+'</p>')+'</div></section><p class="ct-note">'+L('下方依清潔地點顯示負責人；此圖表示工作分配。','Responsible teams by cleaning area; this chart represents work assignments.','ក្រុមទទួលខុសត្រូវតាមតំបន់សម្អាត។')+'</p><div class="ct-org-grid">'+(db().locations||[]).filter(l=>!legacyArea(l)).map(l=>'<section class="ct-org-branch">'+locationCard(l,false)+refs(l).map(r=>personCard(r)).join('')+'</section>').join('')+'</div></div>');
    const latest=files.reduce((m,f)=>{let r=f.range;try{if(typeof r==='string')r=JSON.parse(r);}catch(_){return m;}const d=text(r?.[1]||r?.[0]);return d>m?d:m;},'');
    if(latest){const note=doc.createElement('p');note.className='ct-note';note.textContent=L('可用出勤資料截至：','Available attendance through: ','ទិន្នន័យវត្តមានដល់៖ ')+latest;root.querySelector('.ct-controls').after(note);}
    photoCards(root);
  }
  async function render(force) {
    const ticket=++renderRequest;
    const work=load(force);paint();await work;if(ticket!==renderRequest)return;paint();await loadAttendance(selectedDate);if(ticket!==renderRequest)return;paint();
  }
  async function photoCards(root) {
    for(const el of root.querySelectorAll('[data-ct-photo]')){
      const id=el.dataset.ctPhoto;if(!photos.has(id))photos.set(id,get('photo|'+id));
      const p=await photos.get(id),src=typeof p==='string'?p:p?.data||p?.dataUrl||'';
      if(el.isConnected && /^data:image\//.test(src)){el.textContent='';const im=doc.createElement('img');im.alt='';im.src=src;el.appendChild(im);}
    }
  }
  let previousFocus=null;
  function modal(title,html) {
    const old=$('clean-team-modal');if(old)old.remove();else previousFocus=doc.activeElement;
    const box=doc.createElement('div');box.id='clean-team-modal';box.setAttribute('data-no-i18n','');
    box.innerHTML='<section class="ct-dialog" role="dialog" aria-modal="true" aria-labelledby="ct-modal-title" tabindex="-1"><header><h2 id="ct-modal-title">'+E(title)+'</h2><button class="btn bo" data-ct-action="close" aria-label="'+L('關閉','Close','បិទ')+'">✕</button></header><div class="ct-dialog-body">'+html+'</div></section>';
    doc.body.appendChild(box);box.querySelector('.ct-dialog').focus();photoCards(box);
  }
  function close() {const el=$('clean-team-modal');if(el){el.remove();if(previousFocus?.isConnected)previousFocus.focus();}}
  async function openLocation(id) {
    const loc=(db().locations||[]).find(l=>l.id===id);if(!loc)return;
    const ticket=++readRequest;
    modal(locLabel(loc),'<p>'+L('讀取人員與出勤…','Reading people and attendance…','កំពុងអានបុគ្គលិក និងវត្តមាន…')+'</p>');
    await load();await loadAttendance(selectedDate);if(ticket!==readRequest||!$('clean-team-modal'))return;
    const rows=(db().records||[]).filter(r=>r&&!r._deleted&&r.locId===id).sort((a,b)=>text(b.date).localeCompare(text(a.date)));
    modal(locLabel(loc),'<p>'+E(selectedDate)+'</p>'+refs(loc).map(r=>personCard(r)).join('')+
      (activeCleaningArea(loc)?'<button class="btn bp" data-ct-action="assign" data-id="'+E(id)+'">'+L('編輯分配','Edit assignments','កែសម្រួលការចាត់តាំង')+'</button>':'')+
      '<h3>'+L('垃圾桶','Dustbins','ធុងសំរាម')+'</h3>'+binList((db().bins||[]).filter(b=>b.locId===id&&!b._deleted))+
      '<h3>'+L('清潔歷史','Cleaning history','ប្រវត្តិសម្អាត')+' · '+rows.length+'</h3>'+recordList(rows));
  }
  async function openPerson(ref) {
    const ticket=++readRequest;
    await load();try{await loadAttendance(selectedDate);}catch(_){}if(ticket!==readRequest)return;
    const p=person(ref),rows=personRecords(ref);
    const areas=cleaningAreas(db().locations).filter(l=>assigned(db(),l,people,today()).some(r=>r===ref||p&&person(r)?.id===p.id));
    const locations=areas.map(l=>'<button class="btn bo" data-ct-action="location" data-id="'+E(l.id)+'">'+E(locLabel(l))+'</button>').join('');
    const assignment=p&&active(p,today())?'<button class="btn bp" data-ct-action="person-areas" data-ref="hr:'+E(p.id)+'">'+L('編輯負責區域','Edit areas','កែតំបន់')+'</button>':'';
    const profile=p?'<a class="btn bo" href="https://saintdou-weng.github.io/psjhr/#empno-'+encodeURIComponent(p.id)+'" target="_blank" rel="noopener">PSJHR ↗</a>':'';
    const link=ref.startsWith('hr:')?'':'<label>'+L('PSJHR 員工','PSJHR employee','បុគ្គលិក PSJHR')+'<input class="fi" id="ct-link-search" placeholder="'+L('輸入姓名或工號篩選','Filter by name or ID','ស្វែងរកឈ្មោះ ឬលេខកូដ')+'"><select class="fi" id="ct-link-id" data-selected="'+E(p?.id||'')+'">'+options(p?.id)+'</select></label><button class="btn bp" data-ct-action="link" data-ref="'+E(ref)+'">'+L('儲存工號連結','Save employee link','រក្សាទុកការភ្ជាប់')+'</button>';
    modal(display(ref),personCard(ref)+'<div class="ct-actions">'+profile+assignment+locations+'</div>'+link+'<h3>'+L('清潔歷史','Cleaning history','ប្រវត្តិសម្អាត')+' · '+rows.length+'</h3>'+recordList(rows));
  }
  function personAreas(ref) {
    const p=person(ref);if(!p||!active(p,today()))return;
    modal(display(ref),'<form id="ct-person-areas">'+cleaningAreas(db().locations).map(l=>{
      const checked=assigned(db(),l,people,today()).some(r=>r===ref||person(r)?.id===p.id);
      return '<label class="ct-choice"><input type="checkbox" value="'+E(l.id)+'" '+(checked?'checked':'')+'> '+E(locLabel(l))+'</label>';
    }).join('')+'<button type="button" class="btn bp" data-ct-action="save-person-areas" data-ref="'+E(ref)+'">'+L('儲存分配','Save assignments','រក្សាទុកការចាត់តាំង')+'</button></form>');
  }
  function writeAssignment(id,refs) {
    const m=db().personnel,history=m.assignmentHistory||(m.assignmentHistory={}),date=today();
    const old=history[id]||(m.assignments[id]?[{date:'0000-01-01',refs:m.assignments[id]}]:[]);
    history[id]=old.filter(v=>v.date!==date).concat({date,refs});
    if(refs===null)delete m.assignments[id];else m.assignments[id]=refs;
  }
  function options(id,filter,currentOnly) {
    return '<option value="">'+L('尚未連結','Unlinked','មិនទាន់ភ្ជាប់')+'</option>'+people.filter(p=>(!currentOnly||active(p,today()))&&(!filter||norm([p.id,p.name,p.en,p.grp,p.pos].join(' ')).includes(norm(filter))||p.id===id)).map(p=>'<option value="'+E(p.id)+'" '+(p.id===id?'selected':'')+'>'+E([p.id,p.en||p.name,p.grp,p.pos].filter(Boolean).join(' · '))+'</option>').join('');
  }
  async function assign(id) {
    await load();const loc=db().locations.find(l=>l.id===id);if(!loc)return;
    const selected=assigned(db(),loc,people,today()),candidates=unique(selected.concat(cleanerNames(db().cleaners),people.filter(p=>active(p,today())&&(loc.type==='kitchen'?kitchen(p):cleaner(p))).map(p=>'hr:'+p.id)).map(r=>{const p=person(r);return p?'hr:'+p.id:r;}));
    modal(L('分配人員 · ','Assign people · ','ចាត់តាំងបុគ្គលិក · ')+locLabel(loc),'<p class="ct-note">'+L('可多選；不會更動檢查人。廚房可選自動跟隨 PSJHR 廚房編制。','Select multiple people. Inspectors are unchanged. Kitchen can follow the PSJHR kitchen team.','អាចជ្រើសច្រើន។ មិនផ្លាស់ប្តូរអ្នកត្រួតពិនិត្យ។')+'</p><input class="fi" id="ct-assign-search" placeholder="'+L('搜尋姓名或工號','Search name or ID','ស្វែងរកឈ្មោះ ឬលេខកូដ')+'"><div id="ct-assignment-options">'+candidates.map(r=>'<label class="ct-choice" data-search="'+E(norm(display(r)))+'"><input type="checkbox" value="'+E(r)+'" '+(selected.some(x=>x===r||person(x)&&person(x)?.id===person(r)?.id)?'checked':'')+'> '+E(display(r))+'</label>').join('')+'</div><p>'+L('加入其他員工','Add another employee','បន្ថែមបុគ្គលិក')+'</p><select class="fi" id="ct-add-person">'+options('',null,true)+'</select><button class="btn bo" data-ct-action="add-choice">＋</button><div class="ct-actions"><button class="btn bp" data-ct-action="save-assignment" data-id="'+E(id)+'">'+L('儲存分配','Save assignments','រក្សាទុកការចាត់តាំង')+'</button>'+(loc.type==='kitchen'?'<button class="btn bo" data-ct-action="auto-kitchen" data-id="'+E(id)+'">'+L('跟隨 PSJHR 廚房人員','Follow PSJHR kitchen team','តាមក្រុមផ្ទះបាយ PSJHR')+'</button>':'')+'</div>');
  }
  function save() {db().personnel=metadata(db().personnel);g.state.touchConfig();const ok=g.state.save();if(ok!==false){g.state.populate();g.areas.render();paint();g.ui.toast('✅ '+L('人員設定已儲存','Personnel settings saved','បានរក្សាទុកការកំណត់បុគ្គលិក'));}return ok!==false;}
  function defaultCleaner(loc,date) {
    return assigned(db(),loc,people,date||today()).map(r=>person(r)?.en||person(r)?.name||r.replace(/^hr:/,'')).join(' / ');
  }
  function areaButtons() {
    const grid=$('areas-grid');if(!grid)return;
    grid.querySelectorAll('.alc').forEach((card,i)=>{
      const loc=db().locations[i];if(!loc || card.querySelector('[data-ct-action]'))return;
      const b=doc.createElement('button');b.className='btn bo';b.dataset.ctAction='location';b.dataset.id=loc.id;b.textContent='👥 '+L('人員','People','បុគ្គលិក');card.appendChild(b);
    });
  }
  function binIcon(no,color,size) {
    no=Number(no);color=/^#[0-9a-f]{3,8}$/i.test(color||'')?color:['','#22C55E','#3B82F6','#F59E0B','#8B5CF6','#EF4444'][no]||'#64748B';
    const shape=no===3?'<path d="M5 8h22l-3 19H8z"/><path d="M10 11l2 13m4-13v13m6-13l-2 13M8 16h16M7 21h18" fill="none" stroke="white" stroke-width="1.4"/>':no===5?'<path d="M5 8h20v17H5z"/><path d="M24 4h4v22H4" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="8" cy="28" r="3"/><circle cx="24" cy="28" r="3"/>':'<path d="M7 9h18l-2 18H9z"/><path d="M6 6h20M12 3h8" fill="none" stroke="currentColor" stroke-width="2.5"/>'+(no===4?'<path d="M4 5h24v4H4z"/>':'')+'<path d="M12 13v10m8-10v10" stroke="white" stroke-width="1.5"/>';
    return '<svg class="ct-bin-icon" viewBox="0 0 32 32" width="'+(size||28)+'" height="'+(size||28)+'" style="color:'+color+';fill:'+color+'" aria-hidden="true">'+shape+'</svg>';
  }
  function renderBins() {
    const root=$('clean-bin-inventory');if(!root)return;
    const rows=binRows(db().mapZones),tot=rows.reduce((n,r)=>n+r.qty,0);
    root.innerHTML='<div class="ct-toolbar"><h3>🗑️ '+L('垃圾桶清冊','Dustbin inventory','បញ្ជីធុងសំរាម')+' · '+tot+'</h3><input class="fi" id="ct-bin-search" placeholder="'+L('搜尋區域、種類…','Search area, type…','ស្វែងរកតំបន់ ប្រភេទ…')+'"></div><div class="ct-bin-list">'+rows.map(r=>{const label=g.i18n.t(['','bin-green','bin-small','bin-basket','bin-lid','bin-trolley'][r.no]);return '<button class="ct-bin-row" data-ct-action="bin" data-id="'+E(r.zone)+'" data-search="'+E(norm(r.label+' '+r.sub+' '+label))+'">'+binIcon(r.no)+'<span><b>'+E(r.label)+(r.sub?' · '+E(r.sub):'')+'</b><small>'+E(label)+'</small></span><strong>'+r.qty+'</strong><span>›</span></button>';}).join('')+'</div><p class="ct-note">'+L('清冊與地圖使用相同數量，點選可編輯該區。個別登記只作明細，不重複加總。','Inventory and map share counts. Tap to edit an area. Individual registrations are details and are not added twice.','បញ្ជី និងផែនទីប្រើចំនួនដូចគ្នា។ ចុចដើម្បីកែតំបន់។')+'</p>';
    renderLegacyBins();
  }
  const binArea=b=>locLabel(db().locations.find(l=>l.id===b.locId))||b.area||'—';
  const binType=b=>g.i18n.t('bin-t-'+b.type)==='bin-t-'+b.type?({general:L('一般','General','ទូទៅ'),fabric:L('布料','Fabric','ក្រណាត់'),plastic:L('塑膠','Plastic','ប្លាស្ទិក'),metal:L('金屬','Metal','លោហៈ'),paper:L('紙張','Paper','ក្រដាស'),hazard:L('危廢','Hazardous','គ្រោះថ្នាក់')}[b.type]||b.type):g.i18n.t('bin-t-'+b.type);
  function binImage(b) {
    const photo=(b.photos||[])[0];
    return /^(?:data:image\/(?:jpeg|png|webp|gif);base64,|https:\/\/)/i.test(photo||'')?'<img class="ct-bin-photo" src="'+E(photo)+'" alt="" loading="lazy">':'<span class="ct-bin-photo">🗑️</span>';
  }
  function binList(rows) {
    return rows.filter(b=>!b._deleted).map(b=>'<button type="button" class="ct-bin-row" data-ct-action="bin-detail" data-id="'+E(b.id)+'" data-search="'+E(norm([binArea(b),b.desc,b.resp,binType(b),b.size,b.color].join(' ')))+'">'+binImage(b)+'<span><b>'+E(b.desc||binType(b))+'</b><small>'+E([binArea(b),binType(b),b.resp].filter(Boolean).join(' · '))+'</small></span><strong>'+E(b.qty==null?'—':b.qty)+'</strong><span>›</span></button>').join('');
  }
  const binFilters={mode:'all',date:today(),type:'',loc:'',q:'',limit:80};
  function filteredBins(){
    const f=binFilters,[from,to]=f.mode==='all'?['','']:g.VRTLogScan.period(f.date,f.mode);
    return (db().bins||[]).filter(b=>!b._deleted&&(!f.type||b.type===f.type)&&(!f.loc||b.locId===f.loc)&&
      (!f.q||norm([binArea(b),b.desc,b.resp,binType(b),b.color,b.size].join(' ')).includes(norm(f.q)))&&
      (!from||(()=>{const d=text(b.date??b.updatedAt??b.lastClean).slice(0,10);return d>=from&&d<=to;})()));
  }
  function renderLegacyBins() {
    const root=$('clean-bin-legacy');if(!root)return;
    const f=binFilters,rows=filteredBins(),qty=rows.reduce((n,b)=>n+(+b.qty||0),0);
    const option=(v,l,value)=>'<option value="'+E(v)+'" '+(v===value?'selected':'')+'>'+E(l)+'</option>';
    const button=(action,label)=>'<button type="button" class="btn bo" data-ct-action="'+action+'">'+label+'</button>';
    const modes=[['all',L('全部','All','ទាំងអស់')],['day',L('日','Day','ថ្ងៃ')],['week',L('週','Week','សប្តាហ៍')],['month',L('月','Month','ខែ')],['year',L('年','Year','ឆ្នាំ')]];
    root.innerHTML='<div class="ct-toolbar"><h3>'+L('垃圾桶台帳','Dustbin register','បញ្ជីធុងសំរាម')+' · '+rows.length+' '+L('筆','entries','កំណត់ត្រា')+' · '+qty+' '+L('個','bins','ធុង')+'</h3></div><div class="ct-actions">'+
      button('bin-add',L('＋ 新增','＋ Add','＋ បន្ថែម'))+button('bin-import',L('匯入 Excel','Import Excel','នាំចូល Excel'))+button('bin-export',L('匯出 Excel','Export Excel','នាំចេញ Excel'))+
      button('bin-up',L('☁↑ 上傳','☁↑ Upload','☁↑ ផ្ទុកឡើង'))+button('bin-down',L('☁↓ 下載','☁↓ Download','☁↓ ទាញយក'))+'</div><div class="ct-actions">'+
      '<select class="fi" data-bin-filter="mode" aria-label="'+L('登記期間','Registration period','រយៈពេលចុះបញ្ជី')+'">'+modes.map(([v,l])=>option(v,l,f.mode)).join('')+'</select>'+
      (f.mode!=='all'?'<input class="fi" type="date" data-bin-filter="date" value="'+E(f.date)+'">':'')+
      '<select class="fi" data-bin-filter="type">'+option('',L('全部種類','All types','គ្រប់ប្រភេទ'),f.type)+BIN_KINDS.map(v=>option(v,binType({type:v}),f.type)).join('')+'</select>'+
      '<select class="fi" data-bin-filter="loc">'+option('',L('全部區域','All areas','គ្រប់តំបន់'),f.loc)+db().locations.map(l=>option(l.id,locLabel(l),f.loc)).join('')+'</select>'+
      '<input class="fi" id="ct-register-search" value="'+E(f.q)+'" placeholder="'+L('搜尋區域、種類或負責人','Search area, type or person','ស្វែងរកតំបន់ ប្រភេទ ឬបុគ្គលិក')+'"></div><div class="ct-bin-list">'+binList(rows.slice(0,f.limit))+'</div>'+
      (rows.length>f.limit?button('bin-more',L('更多','More','បន្ថែម')+' ('+(rows.length-f.limit)+')'):'');
  }
  const BIN_KINDS=['general','fabric','plastic','metal','paper','hazard'];
  const BIN_COLUMNS=[
    ['id','Record ID','登記編號'],['date','Registration date','登記日期'],['locId','Area code','區域代號'],['area','Area','清潔區域'],
    ['type','Type','種類'],['desc','Placement','位置'],['qty','Quantity','數量'],['size','Capacity','容量'],['color','Color','顏色'],
    ['status','Condition','狀態'],['freq','Frequency','清理頻率'],['lastClean','Last cleaned','上次清理日'],
    ['respRef','Employee ID','工號'],['resp','Responsible person','負責人'],['note','Notes','備註']
  ];
  function binRecordKey(b){
    const loc=b.locId||db().locations.find(l=>norm(l.name)===norm(b.area)||norm(locLabel(l))===norm(b.area))?.id||b.area;
    return [norm(loc),b.type,norm(b.desc)].join('|');
  }
  function binExport(){
    const X=g.XLSX,book=X.utils.book_new();
    const rows=filteredBins().map(b=>BIN_COLUMNS.map(([key])=>key==='area'?binArea(b):key==='date'?text(b.date??b.updatedAt??b.lastClean).slice(0,10):b[key]??''));
    X.utils.book_append_sheet(book,X.utils.aoa_to_sheet([BIN_COLUMNS.map(c=>c[1]),...rows]),'Dustbins');
    X.writeFile(book,'Cleaning_Dustbins_'+today()+'.xlsx');
  }
  function binImport(){
    const S=g.VRTLogScan;
    function normalizeBin(raw){
      const r={...raw},loc=db().locations.find(l=>l.id===r.locId||norm(locLabel(l))===norm(r.area)||norm(l.name)===norm(r.area));
      if(loc){r.locId=loc.id;r.area=locLabel(loc);}
      r.type=BIN_KINDS.find(k=>k===r.type||norm(binType({type:k}))===norm(r.type))||'';
      r.date=S.date(r.date);r.lastClean=S.date(r.lastClean);
      if(r.respRef&&!r.respRef.startsWith('hr:'))r.respRef='hr:'+r.respRef;
      r.qty=Number(r.qty);return r;
    }
    return S.open({smartModule:'gc-cleaning',
      L,accept:'.xlsx,.xls,.xlsb,.xlsm,.csv',title:L('垃圾桶台帳','Dustbin register','បញ្ជីធុងសំរាម'),identities:['desc'],detailKeys:['qty'],dateOptional:true,
      fields:BIN_COLUMNS.map(([key,en,zh])=>({key,label:L(zh,en),alias:[en,zh,key],type:key==='qty'?'number':key==='date'||key==='lastClean'?'date':'text',
        ...(key==='locId'?{options:db().locations.map(l=>[l.id,locLabel(l)])}:key==='type'?{options:BIN_KINDS.map(k=>[k,binType({type:k})])}:{})})),
      prepare:r=>[normalizeBin(r)],normalize:normalizeBin,blank:()=>({date:today(),type:'general'}),
      valid:r=>!!(r.locId&&r.desc&&r.type&&Number.isInteger(r.qty)&&r.qty>0),
      invalid:L('請填區域、種類、位置和正整數數量。','Enter area, type, placement and a positive whole number.','បំពេញតំបន់ ប្រភេទ ទីតាំង និងចំនួន។'),
      commit:async batch=>{
        const previous=db().bins||[],next=previous.slice(),byId=new Map(next.map((b,i)=>[b.id,i])),byKey=new Map(next.map((b,i)=>[binRecordKey(b),i]));
        let added=0,updated=0,skipped=0;
        for(const {row} of batch){
          const key=binRecordKey(row),i=(row.id?byId.get(row.id):undefined)??byKey.get(key),old=next[i];
          if(old?._deleted){skipped++;continue;}
          const loc=db().locations.find(l=>l.id===row.locId),stamp=new Date().toISOString();
          const values=Object.fromEntries(Object.entries(row).filter(([key,value])=>key!=='id'&&key!=='date'&&key!=='area'&&value!==''&&value!=null));
          if(old&&Object.entries(values).every(([k,v])=>String(old[k]??'')===String(v))){skipped++;continue;}
          const n={...old,...values,area:loc.name,id:old?.id||'BI-'+S.hash(key),date:old?.date||row.date||today(),updatedAt:stamp};
          if(old){next[i]=n;updated++;}
          else{byId.set(n.id,next.length);byKey.set(key,next.length);next.push(n);added++;}
        }
        if(added||updated){
          db().bins=next;g.state.touchConfig();
          if(g.state.save()===false){db().bins=previous;throw Error(L('本機儲存失敗','Local save failed','រក្សាទុកមិនបាន'));}
          renderLegacyBins();
        }
        g.ui.toast(L('新增 ','Added ')+added+' · '+L('更新 ','Updated ')+updated+' · '+L('相同略過 ','Skipped ')+skipped);
      }
    },false);
  }
  function openBin(id) {
    const rows=(db().bins||[]).filter(b=>!b._deleted),index=rows.findIndex(b=>b.id===id),b=rows[index];
    if(!b)return;
    const related=rows.filter(x=>x.id!==b.id&&(b.locId?x.locId===b.locId:x.area===b.area));
    modal(b.desc||binType(b),binDetail(b)+
      '<div class="ct-actions">'+
      (rows[index-1]?'<button class="btn bo" data-ct-action="bin-detail" data-id="'+E(rows[index-1].id)+'">'+L('上一筆','Previous','មុន')+'</button>':'')+
      (rows[index+1]?'<button class="btn bo" data-ct-action="bin-detail" data-id="'+E(rows[index+1].id)+'">'+L('下一筆','Next','បន្ទាប់')+'</button>':'')+'</div>'+
      (related.length?'<h3>'+L('同區垃圾桶','Bins in this area','ធុងក្នុងតំបន់នេះ')+'</h3>'+binList(related):'')+
      '<div id="ct-bin-cont"></div>');
    const list=$('ct-bin-cont'),scroller=list.closest('.ct-dialog-body');
    let cursor=index+1;
    const append=()=>{
      while(cursor<rows.length&&scroller.scrollHeight-scroller.clientHeight-scroller.scrollTop<350){
        const next=rows[cursor++];
        list.insertAdjacentHTML('beforeend','<section class="ct-record-list"><h3>'+E(next.desc||binType(next))+'</h3>'+binDetail(next)+'</section>');
      }
    };
    scroller.addEventListener('scroll',append,{passive:true});append();
  }
  function binDetail(b) {
    const id=b.id,p=b.respRef||b.resp;
    const items=[binArea(b),binType(b),b.qty==null?L('待填數量','Quantity pending','រង់ចាំចំនួន'):b.qty+' '+L('個','bins','ធុង'),b.status,b.size,b.color,b.freq,b.lastClean].filter(Boolean);
    return '<div class="ct-bin-hero">'+binImage(b)+'</div><p>'+E(items.join(' · '))+'</p>'+(b.note?'<p>'+E(b.note)+'</p>':'')+
      '<div class="ct-actions"><button class="btn bp" data-ct-action="bin-edit" data-id="'+E(id)+'">'+L('編輯','Edit','កែប្រែ')+'</button>'+
      (b.locId?'<button class="btn bo" data-ct-action="location" data-id="'+E(b.locId)+'">'+E(binArea(b))+'</button>':'')+
      (p?'<button class="btn bo" data-ct-action="person" data-ref="'+E(p)+'">'+E(b.resp||display(p))+'</button>':'')+
      '<button class="btn bo" data-ct-action="bin-remove" data-id="'+E(id)+'">'+L('刪除','Delete','លុប')+'</button></div>';
  }
  function editBin(id) {
    const b=(db().bins||[]).find(b=>b.id===id&&!b._deleted)||{};
    const field=(label,key,type='text')=>'<label>'+label+'<input class="fi" name="'+key+'" type="'+type+'" '+(type==='number'?'min="1" step="1" required ':'')+'value="'+E(b[key]??'')+'"></label>';
    const opt=(value,label,selected)=>'<option value="'+E(value)+'" '+(selected?'selected':'')+'>'+E(label)+'</option>';
    const zones=db().locations.filter(l=>!legacyArea(l)||l.id===b.locId);
    const selected=b.locId||zones.find(l=>norm(locLabel(l))===norm(b.area)||norm(l.name)===norm(b.area))?.id;
    const available=people.filter(p=>(cleaner(p)||kitchen(p))&&active(p,today())||'hr:'+p.id===b.respRef);
    modal(id?L('編輯垃圾桶','Edit dustbin','កែធុងសំរាម'):L('新增垃圾桶','Add dustbin','បន្ថែមធុងសំរាម'),
      '<form id="ct-bin-form" data-id="'+E(id||'')+'"><div class="ct-bin-hero" id="ct-bin-preview">'+binImage(b)+'</div><div class="ct-actions">'+
      '<label class="btn bo">📷 '+L('拍照','Camera','ថតរូប')+'<input type="file" class="ct-photo-file" accept="image/*" capture="environment"></label>'+
      '<label class="btn bo">🖼️ '+L('選標準照','Choose standard photo','ជ្រើសរូបស្តង់ដារ')+'<input type="file" class="ct-photo-file" accept="image/*"></label></div>'+
      '<div class="ct-bin-fields"><label>'+L('清潔區域','Cleaning area','តំបន់សម្អាត')+'<select class="fi" name="locId" required>'+opt('',b.area||L('選區域','Select area','ជ្រើសតំបន់'),!selected)+zones.map(l=>opt(l.id,locLabel(l),selected===l.id)).join('')+'</select></label>'+
      '<label>'+L('類型','Type','ប្រភេទ')+'<select class="fi" name="type">'+['general','fabric','plastic','metal','paper','hazard'].map(type=>opt(type,binType({type}),b.type===type)).join('')+'</select></label>'+
      field(L('位置／名稱','Placement / name','ទីតាំង / ឈ្មោះ'),'desc')+field(L('數量','Quantity','ចំនួន'),'qty','number')+
      field(L('尺寸／容量','Size / capacity','ទំហំ / ចំណុះ'),'size')+field(L('顏色','Color','ពណ៌'),'color')+field(L('狀態','Condition','ស្ថានភាព'),'status')+
      field(L('清理頻率','Cleaning frequency','ភាពញឹកញាប់សម្អាត'),'freq')+field(L('上次清理日','Last cleaned','សម្អាតចុងក្រោយ'),'lastClean','date')+
      '<label>'+L('負責人','Responsible person','អ្នកទទួលខុសត្រូវ')+'<select class="fi" name="respRef">'+opt('',b.resp||'—',!b.respRef)+available.map(p=>opt('hr:'+p.id,display('hr:'+p.id),b.respRef==='hr:'+p.id)).join('')+'</select></label>'+
      '<label>'+L('備註','Notes','កំណត់សម្គាល់')+'<textarea class="fi" name="note">'+E(b.note)+'</textarea></label></div>'+
      '<div class="ct-actions"><button class="btn bp" type="submit">'+L('儲存垃圾桶','Save dustbin','រក្សាទុកធុងសំរាម')+'</button></div></form>');
  }
  doc.addEventListener('submit',e=>{
    const form=e.target;if(form.id!=='ct-bin-form')return;e.preventDefault();
    const fields=Object.fromEntries(new FormData(form)),loc=db().locations.find(l=>l.id===fields.locId);
    if(!loc||!Number.isSafeInteger(+fields.qty)||+fields.qty<1||!text(fields.desc)){
      g.ui.toast(L('請填區域、位置及正整數數量','Enter an area, placement and positive quantity','បញ្ចូលតំបន់ ទីតាំង និងចំនួន'));return;
    }
    const old=(db().bins||[]).find(b=>b.id===form.dataset.id),now=new Date().toISOString();
    const row={...old,...fields,id:old?.id||'bin-'+Date.now().toString(36)+Math.random().toString(36).slice(2,9),area:loc.name,qty:+fields.qty,
      resp:fields.respRef?(person(fields.respRef)?.en||person(fields.respRef)?.name||old?.resp||''):old?.respRef?'':old?.resp||'',
      photos:form.photoData?[form.photoData]:(old?.photos||[]),date:old?text(old.date??old.updatedAt??old.lastClean).slice(0,10):now.slice(0,10),updatedAt:now};
    const prior=db().bins||[];
    if(prior.some(b=>b.id!==old?.id&&!b._deleted&&binRecordKey(b)===binRecordKey(row))){
      g.ui.toast(L('同區已有相同種類和位置，請編輯原紀錄。','This location and type are already registered. Edit the existing entry.','ទីតាំង និងប្រភេទនេះបានចុះបញ្ជីរួច។'));return;
    }
    db().bins=old?prior.map(b=>b.id===row.id?row:b):prior.concat(row);
    g.state.touchConfig();
    if(g.state.save()===false){db().bins=prior;return;}
    renderLegacyBins();openBin(row.id);
  });
  doc.addEventListener('change',async e=>{
    if(!e.target.matches('#ct-bin-form .ct-photo-file')||!e.target.files[0])return;
    const form=e.target.form,button=form.querySelector('[type=submit]');
    if(button.disabled)return;
    button.disabled=true;
    try{
      form.photoData=await g.VRTPhotoStd.compress(e.target.files[0],600,0.72);
      if(form.isConnected)$('ct-bin-preview').innerHTML=binImage({photos:[form.photoData]});
    }catch(_){g.ui.toast(L('無法讀取照片','Could not read photo','មិនអាចអានរូបថត'));}
    finally{button.disabled=false;}
  });
  /* Names shown on records / detail cards (清潔員、檢查員) become clickable employee cards. */
  function knownNames() {
    const d=db()||{},out=new Set();
    (d.cleaners||[]).concat(d.checkers||[]).forEach(r=>out.add(text(name(r))));
    (d.records||[]).slice(-600).forEach(r=>{if(!r)return;[r.cleaner,r.checker].forEach(v=>text(name(v)).split(/\s*[\/,、]\s*/).forEach(x=>x&&out.add(x)));});
    return out;
  }
  let nameTimer=0;
  function linkNames() {
    clearTimeout(nameTimer);nameTimer=setTimeout(()=>{
      if(!doc.getElementById('ct-name-css')){const st=doc.createElement('style');st.id='ct-name-css';st.textContent='.ct-name-link{cursor:pointer;text-decoration:underline dotted 1.5px;text-underline-offset:3px}.ct-name-link:after{content:" 👤";font-size:.8em}';doc.head.appendChild(st);}
      const names=knownNames();if(!names.size)return;
      doc.querySelectorAll('b,strong,span,div,dd,td,p').forEach(el=>{
        if(el.children.length||el.classList.contains('ct-name-link')||el.closest('select,option,input,textarea,button,#clean-team-modal,.ct-person'))return;
        const t=text(el.textContent);if(t.length<2||t.length>60||!names.has(t))return;
        el.classList.add('ct-name-link');el.dataset.ctName=t;el.title=L('查看員工卡片','View employee card','មើលកាតបុគ្គលិក');
      });
    },350);
  }
  doc.addEventListener('click',e=>{const el=e.target.closest&&e.target.closest('.ct-name-link');if(!el)return;e.preventDefault();e.stopPropagation();openPerson(el.dataset.ctName);},true);
  /* 共用員工卡（PSJLinks.empCard）加一段：這個人負責的清潔區域（Paul 11/29：各平台卡片一致、互相連） */
  function regSection(n) {
    if (!g.PSJLinks || !g.PSJLinks.addSection) { if ((n||0) < 20) setTimeout(()=>regSection((n||0)+1), 1500); return; }
    if (g.__gcSec) return; g.__gcSec = 1;
    g.PSJLinks.addSection(async e => { try { await load(); const locs=(db().locations||[]).filter(l=>l&&!l._deleted); const id=String(e.no).replace(/^0+/,'');
      const mine=locs.filter(l=>refs(l).some(r=>{const p=person(r);return p&&String(p.id).replace(/^0+/,'')===id;}));
      const recs=(db().records||[]).filter(r=>r&&!r._deleted&&(()=>{const p=person(name(r.cleaner));return p&&String(p.id).replace(/^0+/,'')===id;})()).slice(-5).reverse();
      if(!mine.length&&!recs.length) return '';
      return '<b>🧹 '+L('負責清潔區域','Cleaning areas','តំបន់សម្អាត')+'</b><div style="margin-top:6px;line-height:2">'+(mine.map(l=>'<span style="display:inline-block;margin:0 8px 0 0;padding:2px 8px;border-radius:99px;background:#ecfdf5">'+E(l.name||l.label||l.id)+'</span>').join('')||'—')+'</div>'+
        (recs.length?'<div style="font-size:12px;color:#64748b;margin-top:6px">'+L('最近清潔紀錄：','Recent records: ','')+recs.map(r=>E((r.date||'')+' '+((locs.find(l=>l.id===r.locId)||{}).name||r.locId||''))).join('、')+'</div>':'');
    } catch(_) { return ''; } });
  }
  function setup() {
    regSection(0);
    areaButtons();
    try{new MutationObserver(linkNames).observe(doc.body,{childList:true,subtree:true});linkNames();}catch(_){}
    // Opening the module reads local HR once. Network access is lazy on the people page.
    load().then(()=>paint());
    doc.addEventListener('visibilitychange',()=>{if(!doc.hidden)load().then(()=>paint());});
  }
  doc.addEventListener('click',async e=>{
    const b=e.target.closest('[data-ct-action]');if(!b)return;
    const a=b.dataset.ctAction,id=b.dataset.id,ref=b.dataset.ref;
    if(a==='close'){readRequest++;close();}
    if(a==='view'){view=b.dataset.view;paint();}
    if(a==='refresh')render(true);
    if(a==='location')openLocation(id);
    if(a==='person')openPerson(ref);
    if(a==='person-areas')personAreas(ref);
    if(a==='save-person-areas'){
      const p=person(ref);if(!p||!active(p,today()))return;
      doc.querySelectorAll('#ct-person-areas input').forEach(input=>{
        const l=db().locations.find(l=>l.id===input.value);if(!l)return;
        const old=assigned(db(),l,people,today()),others=old.filter(r=>r!==ref&&person(r)?.id!==p.id);
        if(input.checked===(old.length!==others.length))return;
        writeAssignment(l.id,input.checked?others.concat(ref):others);
      });
      if(save())close();
    }
    if(a==='assign')assign(id);
    if(a==='link'){const selected=$('ct-link-id').value;if(selected)db().personnel.links[norm(ref)]=selected;else delete db().personnel.links[norm(ref)];if(save())close();}
    if(a==='save-assignment'||a==='auto-kitchen'){
      writeAssignment(id,a==='auto-kitchen'?null:unique(Array.from(doc.querySelectorAll('#ct-assignment-options input:checked'),n=>n.value)));
      if(save()){const loc=db().locations.find(l=>l.id===id);if(loc)g.state.setLocCleaner(id,defaultCleaner(loc),{auto:true});close();}
    }
    if(a==='add-choice'){
      const value=$('ct-add-person').value;if(!value)return;
      const rs=Array.from(doc.querySelectorAll('#ct-assignment-options input'));
      const old=rs.find(x=>x.value==='hr:'+value || person(x.value)?.id===value);if(old){old.checked=true;old.closest('label').hidden=false;return;}
      const label=doc.createElement('label');label.className='ct-choice';label.dataset.search=norm(display('hr:'+value));const input=doc.createElement('input');input.type='checkbox';input.value='hr:'+value;input.checked=true;label.appendChild(input);label.appendChild(doc.createTextNode(' '+display(input.value)));$('ct-assignment-options').appendChild(label);
    }
    if(a==='bin')g.binMap.editZone(id);
    if(a==='bin-detail')openBin(id);
    if(a==='bin-more'){binFilters.limit+=80;renderLegacyBins();}
    if(a==='bin-export')binExport();
    if(a==='bin-import')binImport().catch(e=>g.ui.toast(e.message));
    if(a==='bin-up'||a==='bin-down'){
      b.disabled=true;
      try{if(a==='bin-up')await g.GC.sync.upload('cleaning',{silent:false});else await g.GC.sync.download('cleaning',{silent:false});renderLegacyBins();}
      catch(e){g.ui.toast(e.message||String(e));}finally{b.disabled=false;}
    }
    if(a==='bin-remove'&&g.confirm(L('刪除這筆垃圾桶登記？','Delete this dustbin entry?','លុបកំណត់ត្រាធុងសំរាមនេះ?'))){
      const prior=db().bins||[];
      db().bins=prior.map(b=>b.id===id?{...b,_deleted:true,photos:[],updatedAt:new Date().toISOString()}:b);
      g.state.touchConfig();
      if(g.state.save()===false)db().bins=prior;else{renderLegacyBins();close();}
    }
    if(a==='bin-add'||a==='bin-edit'){const ticket=++readRequest;await load();if(ticket===readRequest)editBin(id);}

  });
  doc.addEventListener('input',e=>{
    if(e.target.id==='ct-search'){search=e.target.value;const pos=e.target.selectionStart;paint();$('ct-search').focus();$('ct-search').setSelectionRange(pos,pos);}
    if(e.target.id==='ct-link-search')$('ct-link-id').innerHTML=options($('ct-link-id').dataset.selected,e.target.value);
    if(e.target.id==='ct-assign-search')doc.querySelectorAll('#ct-assignment-options .ct-choice').forEach(x=>x.hidden=!x.dataset.search.includes(norm(e.target.value)));

    if(e.target.id==='ct-bin-search')doc.querySelectorAll('.ct-bin-list [data-search]').forEach(x=>x.hidden=!x.dataset.search.includes(norm(e.target.value)));
  });
  doc.addEventListener('change',e=>{
    if(e.target.matches('[data-bin-filter]')||e.target.id==='ct-register-search'){
      const key=e.target.dataset.binFilter||'q';if(key==='date'&&!e.target.value)return;
      binFilters[key]=e.target.value;binFilters.limit=80;renderLegacyBins();
      if(key==='q')$('ct-register-search')?.focus();
    }
    if(e.target.id==='ct-link-id')e.target.dataset.selected=e.target.value;if(e.target.id==='ct-date' && /^\d{4}-\d{2}-\d{2}$/.test(e.target.value)){selectedDate=e.target.value;render();}});
  doc.addEventListener('keydown',e=>{
    if((e.key==='Enter'||e.key===' ')&&e.target.matches('.map-zone[data-ct-action]')){e.preventDefault();e.target.dispatchEvent(new MouseEvent('click',{bubbles:true}));}
    const box=$('clean-team-modal');if(!box)return;
    if(e.key==='Escape'){readRequest++;close();}
    if(e.key==='Tab'){const items=Array.from(box.querySelectorAll('button,a[href],input,select,[tabindex="0"]')).filter(x=>!x.disabled&&!x.hidden);if(!items.length)return;const first=items[0],last=items[items.length-1];if(e.shiftKey && (doc.activeElement===first||doc.activeElement.classList.contains('ct-dialog'))){e.preventDefault();last.focus();}else if(!e.shiftKey&&doc.activeElement===last){e.preventDefault();first.focus();}}
  });
  g.GCCleaningTeam=Object.assign(core,{render,paint,setup,openLocation,areaButtons,defaultCleaner,cleanerNames,recordSnapshot,locLabel,binIcon,renderBins,renderLegacyBins});
})(typeof window!=='undefined'?window:globalThis);
