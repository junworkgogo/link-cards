// 資料層：正式用 Firebase，本機試玩用 localStorage。兩者提供同一組方法
(function () {
  const cfg = window.LINK_CONFIG.firebase, ROOT = 'links';
  const load = src => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => no(new Error('連線元件載入失敗')); document.head.appendChild(s); });

  async function fire() {
    const v = 'https://www.gstatic.com/firebasejs/10.12.2/firebase-';
    await load(v + 'app-compat.js'); await Promise.all([load(v + 'auth-compat.js'), load(v + 'database-compat.js')]);
    firebase.initializeApp(cfg);
    const uid = (await firebase.auth().signInAnonymously()).user.uid;
    const db = firebase.database(), r = p => db.ref(ROOT + '/' + p);
    let pres = null, met = false; // met：至少連上過一次，之後斷線才顯示「重新連線中」
    const arm = () => { const p = r(pres); p.onDisconnect().set(false); p.set(true).catch(() => {}); };
    const api = {
      local: false, online: true, keep: localStorage, tag: '',
      now: () => firebase.database.ServerValue.TIMESTAMP,
      get: async p => (await r(p).get()).val(),
      on(p, cb, err) { const q = r(p), f = s => cb(s.val()); q.on('value', f, err); return () => q.off('value', f); },
      update: m => { const o = {}; for (const k in m) o[k] = m[k]; return r('').update ? db.ref(ROOT).update(o) : null; },
      tx: async (p, fn) => (await r(p).transaction(fn, undefined, false)).committed,
      register: (acc, pin, info, claim) => api.update({ ['accounts/' + acc]: info, ['secrets/' + acc]: pin, ['sess/' + uid]: { acc, pin }, ...claim }),
      login: (acc, pin) => r('sess/' + uid).set({ acc, pin }),
      setPin: (acc, pin) => api.update({ ['secrets/' + acc]: pin, ['sess/' + uid]: { acc, pin }, [`accounts/${acc}/reset`]: null }),
      logout: () => api.update({ ['sess/' + uid]: null, ['adminKey/' + uid]: null }).catch(() => {}),
      // 管理密碼：'ok' 這台驗證過、'enter' 要輸入、'set' 還沒設過
      adminState: async () => { try { await r('accounts').get(); return 'ok'; } catch (e) { return await api.get('adminSet') ? 'enter' : 'set'; } },
      adminSetPw: pw => api.update({ adminPw: pw, adminSet: true, ['adminKey/' + uid]: pw }),
      adminEnter: pw => r('adminKey/' + uid).set(pw),
      roomSecret: (id, pw) => ({ ['roomPw/' + id]: pw, ['roomKey/' + id + '/' + uid]: pw }),
      unlock: (id, pw) => r('roomKey/' + id + '/' + uid).set(pw),
      presence(p) { if (pres && pres !== p) r(pres).onDisconnect().cancel(); pres = p; if (p) arm(); }
    };
    db.ref('.info/connected').on('value', s => { if (s.val() && pres) arm(); met = met || !!s.val(); api.online = !!s.val() || !met; window.dispatchEvent(new Event('netchange')); });
    return api;
  }

  function local() {
    const K = 'links-local', bus = new BroadcastChannel(K), subs = new Set();
    const read = () => JSON.parse(localStorage.getItem(K) || '{}');
    const at = (t, p) => p.split('/').reduce((o, k) => (o == null ? null : o[k] ?? null), t);
    const put = (t, p, v) => {
      const ks = p.split('/'), last = ks.pop(), trail = []; let o = t;
      for (const k of ks) { trail.push([o, k]); if (o[k] == null || typeof o[k] !== 'object') o[k] = {}; o = o[k]; }
      if (v == null) { delete o[last]; while (trail.length) { const [a, k] = trail.pop(); if (Object.keys(a[k]).length) break; delete a[k]; } } else o[last] = v;
    };
    const fan = () => { const t = read(); subs.forEach(s => { const j = JSON.stringify(at(t, s.p)); if (j !== s.j) { s.j = j; s.cb(JSON.parse(j)); } }); };
    const write = t => { localStorage.setItem(K, JSON.stringify(t)); bus.postMessage(1); fan(); };
    bus.onmessage = fan;
    const tag = new URLSearchParams(location.search).get('u') || '';
    { // 舊的試玩帳號沒有登記頭像，補登記一次
      const t = read(); if (t.accounts && !t.avatars) { t.avatars = {}; for (const k in t.accounts) t.avatars[t.accounts[k].av] ??= k; localStorage.setItem(K, JSON.stringify(t)); }
    }
    let pres = null;
    const setPres = v => { if (!pres) return; const t = read(), seat = pres.replace(/\/on$/, ''); if (at(t, seat)) { put(t, pres, v); write(t); } };
    addEventListener('pagehide', () => setPres(false)); addEventListener('pageshow', () => setPres(true));
    const api = {
      local: true, online: true, keep: sessionStorage, tag, now: () => Date.now(),
      get: async p => at(read(), p),
      on(p, cb) { const s = { p, cb, j: undefined }; subs.add(s); const v = at(read(), p); s.j = JSON.stringify(v); queueMicrotask(() => subs.has(s) && cb(v)); return () => subs.delete(s); },
      async update(m) {
        const t = read();
        // 跟正式規則一樣：頭像、暱稱已經是別人的就整筆擋下
        for (const k in m) if (/^avatars\//.test(k) && m[k] && at(t, k) && at(t, k) !== m[k]) throw new Error('denied');
        for (const k in m) put(t, k, m[k]); write(t);
      },
      async tx(p, fn) { const t = read(), v = fn(at(t, p)); if (v === undefined) return false; put(t, p, v); write(t); return true; },
      async register(acc, pin, info, claim) { if (at(read(), 'accounts/' + acc)) throw new Error('denied'); return api.update({ ['accounts/' + acc]: info, ['secrets/' + acc]: pin, ...claim }); },
      async setPin(acc, pin) { const t = read(); if (at(t, 'secrets/' + acc) || !at(t, `accounts/${acc}/reset`)) throw new Error('denied'); return api.update({ ['secrets/' + acc]: pin, [`accounts/${acc}/reset`]: null }); },
      async login(acc, pin) { if (at(read(), 'secrets/' + acc) !== pin) throw new Error('denied'); },
      async logout() { sessionStorage.removeItem('links-adminkey' + tag); },
      async adminState() { const pw = at(read(), 'adminPw'); return !pw ? 'set' : sessionStorage.getItem('links-adminkey' + tag) === pw ? 'ok' : 'enter'; },
      async adminSetPw(pw) { if (at(read(), 'adminPw')) throw new Error('denied'); sessionStorage.setItem('links-adminkey' + tag, pw); return api.update({ adminPw: pw, adminSet: true }); },
      async adminEnter(pw) { if (at(read(), 'adminPw') !== pw) throw new Error('denied'); sessionStorage.setItem('links-adminkey' + tag, pw); },
      roomSecret: (id, pw) => ({ ['roomPw/' + id]: pw }),
      async unlock(id, pw) { if (at(read(), 'roomPw/' + id) !== pw) throw new Error('denied'); },
      presence(p) { pres = p; if (p) setPres(true); }
    };
    return api;
  }
  window.openStore = async () => cfg ? fire() : local();
})();
