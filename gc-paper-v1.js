/* GASCheck 紙本表單 → 逐列核對 → 轉成該模組自己讀得懂的 Excel（2026-12-16，B4／07.01–07.02、07.06–07.08）
   智慧匯入中心收到照片或 PDF 時用：先選是哪一種表，共用辨識引擎（ac-ga-exp/shared/vrt-log-scan.js）讀出每一列，
   人逐列核對、刪掉不要的列，再轉成一個 Excel，交回匯入中心用「該模組頁自己的智慧匯入」匯入（同一套去重與上雲）。
   這個檔本身不寫任何模組資料。簽名、檢查人一律不讀（留空），看不清楚的格子留空，不猜。 */
(function (g) {
  'use strict';
  if (g.GCPaper) return;
  var SCAN_SRC = '../ac-ga-exp/shared/vrt-log-scan.js?v=20261216.pf';
  function lang() { var l = (g.GC && g.GC.lang) || (g.GC && g.GC.i18n && g.GC.i18n.lang) || document.documentElement.lang || 'zh'; return String(typeof l === 'function' ? l() : l).slice(0, 2); }
  function L(zh, en, km) { if (g.GC && typeof g.GC.L === 'function') return g.GC.L(zh, en, km); var l = lang(); return l === 'en' ? en : l === 'km' ? (km || en) : zh; }
  function str(v) { return String(v == null ? '' : v).trim().normalize('NFKC'); }
  function today() { return new Intl.DateTimeFormat('en-CA', { timeZone:'Asia/Phnom_Penh', year:'numeric', month:'2-digit', day:'2-digit' }).format(new Date()); }
  function num(v, max) { var q = str(v).replace(/[%°℃c]/gi, '').trim(); if (q === '') return ''; var n = Number(q); return isFinite(n) && n >= 0 && n <= max ? n : NaN; }
  function check(v) {
    var s = str(v).toLowerCase(); if (!s || /^(—|-|n\/a|null)$/.test(s)) return '';
    if (/^(ok|pass|✓|✔|✅|v|y|yes|good|normal|正常|通過|合格)$/.test(s)) return 'ok';
    if (/^(ng|fail|x|✕|✗|❌|×|n|no|bad|abnormal|異常|不合格)$/.test(s)) return 'ng';
    return '';
  }
  function read(key) { try { var v = JSON.parse(g.localStorage.getItem(key) || 'null'); return v && typeof v === 'object' ? v : null; } catch (_) { return null; } }
  var CHECKS = [['smell', '氣味', 'Smell', 'ក្លិន'], ['light', '燈光', 'Light', 'ភ្លើង'], ['floor', '地板', 'Floor', 'ឥដ្ឋ'], ['door', '門', 'Door', 'ទ្វារ'], ['corner', '角落', 'Corner', 'ជ្រុង'], ['ceiling', '天花', 'Ceiling', 'ពិដាន']];
  var ZONES = [['za', 'A廠車間', 'Building A workshop', 'អគារ A'], ['zb', 'B廠車間', 'Building B workshop', 'អគារ B'], ['zc', 'B廠倉庫', 'Building B warehouse', 'ឃ្លាំង B'], ['z_buildingafinishingwh', 'A廠後整倉', 'Building A finishing warehouse', 'ឃ្លាំង A']];
  function cleaningPlaces() {
    var db = read('vrt_clean_hub_v2') || {}, list = Array.isArray(db.locations) ? db.locations : [];
    return list.filter(function (x) { return x && x.id && !x._deleted && x.active !== false && x.on !== false; }).map(function (x) { return [String(x.id), L(x.zh || x.name, x.name || x.zh, x.km || x.name) || String(x.id)]; });
  }
  function cleaningSlots() {
    var db = read('vrt_clean_hub_v2') || {}, s = Array.isArray(db.slots) && db.slots.length ? db.slots : ['09:00', '11:00', '13:00', '15:00', '16:00'];
    return s.map(str).filter(function (x) { return /^\d{1,2}:\d{2}$/.test(x); });
  }

  var FORMS = {
    temperature: {
      ic:'🌡️', zh:'溫濕度紀錄表', en:'Temperature & humidity log', km:'កំណត់ត្រាសីតុណ្ហភាព', module:'temperature', smartModule:'gc-temperature',
      hint:'Temperature and humidity log. Each date has a morning and an afternoon reading; return one row per date, zone and period. Temperature and humidity are separate columns. For dial or needle gauges leave a value empty unless the needle is clearly on a mark. Do not read signatures or inspector names.',
      fields:function (S) { return [
        { key:'date', label:L('日期', 'Date', 'កាលបរិច្ឆេទ'), alias:S.common.date, type:'date' },
        { key:'zone', label:L('區域', 'Zone', 'តំបន់'), alias:['Zone', '區域', 'Area', 'តំបន់'], options:ZONES.map(function (z) { return [z[0], L(z[1], z[2], z[3])]; }) },
        { key:'period', label:L('時段', 'Period', 'ពេល'), alias:['Period', '時段', 'Time'], options:[['morning', L('上午', 'Morning', 'ព្រឹក')], ['afternoon', L('下午', 'Afternoon', 'រសៀល')]] },
        { key:'temp', label:L('溫度 °C', 'Temperature °C', 'សីតុណ្ហភាព °C'), alias:['Temperature', 'Temp', '溫度'], type:'number' },
        { key:'hum', label:L('濕度 %', 'Humidity %', 'សំណើម %'), alias:['Humidity', 'Hum', '濕度'], type:'number' },
        { key:'note', label:L('備註', 'Note', 'ចំណាំ'), alias:S.common.note || ['Note', '備註'], type:'text' }
      ]; },
      identities:['zone', 'period'], carry:['date', 'zone'],
      hasData:function (r) { return r.temp !== '' || r.hum !== ''; },
      clean:function (r, S) {
        var p = str(r.period).toLowerCase(), z = str(r.zone);
        var zone = ZONES.filter(function (x) { return x[0] === z || [x[1], x[2]].some(function (n) { return n.toLowerCase() === z.toLowerCase(); }); })[0];
        return { date:S.date(r.date), zone:zone ? zone[0] : '', period:/afternoon|pm|下午|រសៀល/.test(p) ? 'afternoon' : /morning|am|上午|早上|ព្រឹក/.test(p) ? 'morning' : '', temp:num(r.temp, 60), hum:num(r.hum, 100), note:str(r.note) };
      },
      problem:function (r) {
        if (!r.date || r.date > today()) return 'date'; if (!r.zone) return 'zone'; if (!r.period) return 'period';
        if (r.temp === '' && r.hum === '') return 'value'; if (r.temp !== '' && !isFinite(r.temp)) return 'temp'; if (r.hum !== '' && !isFinite(r.hum)) return 'hum'; return '';
      },
      invalid:function () { return L('請核對日期（不能是未來）、區域、時段，溫度 0–60、濕度 0–100。', 'Check date (not in the future), zone, period; temperature 0–60, humidity 0–100.', 'ពិនិត្យកាលបរិច្ឆេទ តំបន់ ពេល និងតម្លៃ។'); },
      sheet:function (rows) { return [['Date', 'Zone', 'Period', 'Temperature', 'Humidity', 'Note']].concat(rows.map(function (r) { return [r.date, r.zone, r.period, r.temp, r.hum, r.note || 'Paper form (reviewed)']; })); }
    },
    cleaning: {
      ic:'🧹', zh:'每日清潔檢查表', en:'Daily cleaning checklist', km:'បញ្ជីត្រួតពិនិត្យការសម្អាត', module:'cleaning', smartModule:'generic',
      hint:'Daily cleaning / toilet and common-area hygiene checklist. Return one row per location and check time. The columns smell, light, floor, door, corner and ceiling are ticked (✓ = OK) or crossed (✗ = not OK); leave a column empty when it has no clear mark. Cleaner is the printed or written cleaner name. Never read signatures or inspector names. Unreadable cells stay empty; never guess.',
      fields:function (S) {
        var places = cleaningPlaces();
        return [
          { key:'date', label:L('日期', 'Date', 'កាលបរិច្ឆេទ'), alias:S.common.date, type:'date' },
          places.length ? { key:'loc', label:L('地點', 'Location', 'ទីតាំង'), alias:['Location', '地點', 'Area', '區域', 'ទីតាំង'], options:places }
                        : { key:'loc', label:L('地點', 'Location', 'ទីតាំង'), alias:['Location', '地點', 'Area', '區域', 'ទីតាំង'], type:'text' },
          { key:'slot', label:L('檢查時間', 'Check time', 'ម៉ោងពិនិត្យ'), alias:['Time', 'Check time', '時段', '檢查時間', 'Slot'], type:'time', list:cleaningSlots }
        ].concat(CHECKS.map(function (c) { return { key:c[0], label:L(c[1], c[2], c[3]), alias:[c[2], c[1], c[3]], options:[['ok', '✓ ' + L('正常', 'OK', 'ល្អ')], ['ng', '✗ ' + L('異常', 'Not OK', 'មិនល្អ')]] }; }), [
          { key:'cleaner', label:L('清潔人員', 'Cleaner', 'អ្នកសម្អាត'), alias:['Cleaner', '清潔人員', '清潔員', 'អ្នកសម្អាត'], type:'text' },
          { key:'note', label:L('備註', 'Note', 'ចំណាំ'), alias:S.common.note || ['Note', '備註'], type:'text' }
        ]);
      },
      identities:['loc', 'slot'], carry:['date', 'loc', 'cleaner'],
      hasData:function (r) { return CHECKS.some(function (c) { return check(r[c[0]]); }); },
      clean:function (r, S) {
        var out = { date:S.date(r.date), loc:str(r.loc), slot:S.time(r.slot) || '', cleaner:str(r.cleaner), note:str(r.note) }, places = cleaningPlaces();
        var hit = places.filter(function (p) { return p[0] === out.loc || p[1].toLowerCase() === out.loc.toLowerCase(); })[0]; if (hit) out.loc = hit[0];
        CHECKS.forEach(function (c) { out[c[0]] = check(r[c[0]]); });
        return out;
      },
      problem:function (r) {
        if (!r.date || r.date > today()) return 'date'; if (!r.loc) return 'loc'; if (!/^\d{2}:\d{2}$/.test(r.slot)) return 'slot';
        return CHECKS.some(function (c) { return r[c[0]]; }) ? '' : 'checks';
      },
      invalid:function () { return L('請核對日期（不能是未來）、地點、檢查時間，至少一個項目有 ✓ 或 ✗。', 'Check date (not in the future), location, check time, and at least one ✓ or ✗.', 'ពិនិត្យកាលបរិច្ឆេទ ទីតាំង ម៉ោង និងយ៉ាងហោចណាស់មួយ ✓/✗។'); },
      sheet:function (rows) {
        return [['Date', 'Location', 'Slots', 'Smell', 'Light', 'Floor', 'Door', 'Corner', 'Ceiling', 'Cleaner', 'Note']].concat(rows.map(function (r) {
          return [r.date, r.loc, r.slot].concat(CHECKS.map(function (c) { return r[c[0]] === 'ok' ? 'pass' : r[c[0]] === 'ng' ? 'fail' : ''; }), [r.cleaner, r.note || 'Paper form (reviewed)']);
        }));
      }
    }
  };
  var ORDER = ['temperature', 'cleaning'];
  function guess(name) { var n = String(name || '').toLowerCase(); if (/temp|溫|温|humid|濕|湿/.test(n)) return 'temperature'; if (/clean|清潔|清洁|toilet|廁所|衛生|hygiene/.test(n)) return 'cleaning'; return ''; }
  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]; }); }
  function script(src, test) {
    if (test()) return Promise.resolve();
    return new Promise(function (res, rej) { var s = document.createElement('script'); s.src = src; s.onload = function () { test() ? res() : rej(new Error(src)); }; s.onerror = function () { s.remove(); rej(new Error(L('辨識元件載入失敗', 'Could not load the reader', 'ផ្ទុកមិនបាន'))); }; document.head.appendChild(s); });
  }
  function choose(name) {
    return new Promise(function (res) {
      var dlg = document.createElement('dialog'), gs = guess(name);
      dlg.style.cssText = 'border:0;border-radius:14px;padding:16px;max-width:420px;width:calc(100% - 24px);font:13px/1.45 system-ui,"Noto Sans TC","Noto Sans Khmer",sans-serif;color:#0f172a';
      dlg.innerHTML = '<b style="font-size:15px">📝 ' + esc(L('這張是什麼表？', 'Which form is this?', 'នេះជាទម្រង់អ្វី?')) + '</b><div style="color:#64748b;font-size:12px;margin:4px 0 10px;word-break:break-all">' + esc(name) + '</div><div style="display:grid;gap:6px">' +
        ORDER.map(function (k) { var F = FORMS[k]; return '<button type="button" data-k="' + k + '" style="text-align:left;border:1px solid ' + (k === gs ? '#126B91' : '#cbd5e1') + ';background:' + (k === gs ? '#EDF8FC' : '#fff') + ';border-radius:9px;padding:10px 12px;font-weight:700;cursor:pointer;min-height:42px">' + F.ic + ' ' + esc(L(F.zh, F.en, F.km)) + '</button>'; }).join('') +
        '<button type="button" data-k="" style="border:0;background:none;color:#64748b;padding:8px;cursor:pointer">' + esc(L('取消', 'Cancel', 'បោះបង់')) + '</button></div>';
      dlg.addEventListener('click', function (e) { var b = e.target.closest('[data-k]'); if (!b) return; dlg.close(); dlg.remove(); res(b.getAttribute('data-k') || ''); });
      dlg.addEventListener('cancel', function () { dlg.remove(); res(''); });
      document.body.appendChild(dlg); try { dlg.showModal(); } catch (_) { dlg.setAttribute('open', ''); }
    });
  }
  function workbook(type, rows) {
    var X = g.XLSX, wb = X.utils.book_new(), F = FORMS[type];
    X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet(F.sheet(rows)), F.module === 'cleaning' ? 'Cleaning' : 'Temperature');
    return new Uint8Array(X.write(wb, { type:'array', bookType:'xlsx' }));
  }
  /* 核對畫面先顯示整理好的值（地點名稱→代號、✓→正常）；整理不出來的格子保留原字，讓人看得到再改。 */
  function mergeClean(raw, c) { var o = Object.assign({}, raw); Object.keys(c).forEach(function (k) { var v = c[k]; if (v !== '' && v != null && !(typeof v === 'number' && !isFinite(v))) o[k] = v; }); return o; }
  /* file：照片或 PDF；opt.form 可直接指定；回傳 null（沒存）或 { name, u8, module, form, rows } */
  async function review(file, opt) {
    opt = opt || {};
    var type = opt.form && FORMS[opt.form] ? opt.form : await choose(file.name); if (!type) return null;
    await script(SCAN_SRC, function () { return !!g.VRTLogScan; });
    var S = g.VRTLogScan, F = FORMS[type], got = [];
    var options = {
      L:L, file:file, title:F.ic + ' ' + L(F.zh, F.en, F.km) + ' — ' + L('照片辨識', 'photo read', 'អានរូបថត'), fields:F.fields(S), identities:F.identities, dateOptional:false, partialSave:true,
      smartModule:F.smartModule, smartHint:F.hint, carry:F.carry, hasData:F.hasData,
      blank:function () { return {}; }, prepare:function (r) { return [mergeClean(r, F.clean(r, S))]; },
      normalize:function (r) { return F.clean(r, S); }, valid:function (r) { return !F.problem(r); }, invalid:F.invalid(),
      commit:async function (batch) { batch.forEach(function (b) { got.push(b.row); }); }
    };
    var before = document.querySelectorAll('dialog').length;
    await S.open(options, false);
    var dlg = document.querySelectorAll('dialog')[before];
    if (dlg && dlg.isConnected) await new Promise(function (r) { dlg.addEventListener('close', r, { once:true }); });
    if (!got.length) return null;
    var rows = got.map(function (r) { return F.clean(r, S); }).filter(function (r) { return !F.problem(r); });
    if (!rows.length) return null;
    var first = rows.map(function (r) { return r.date; }).sort()[0];
    return { name:'Paper_' + (type === 'cleaning' ? 'Cleaning' : 'Temperature') + '_' + first + '.xlsx', u8:workbook(type, rows), module:F.module, form:type, rows:rows.length };
  }
  g.GCPaper = { version:'1.0', FORMS:FORMS, ORDER:ORDER, guess:guess, review:review, workbook:workbook, _t:{ check:check, num:num, cleaningPlaces:cleaningPlaces } };
})(window);
