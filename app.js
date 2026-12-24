(async function () {
const $ = (s, r = document) => r.querySelector(s), app = $('#app'), bar = $('#bar'), dlg = $('#dlg');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const AV = 17, SEATS = 20, img = n => `avatars/${String(n).padStart(2, '0')}.webp`;
const face = (n, c = '') => `<span class="face ${c}"><img src="${img(n)}" alt=""></span>`;
const keyOf = n => btoa(String.fromCharCode(...new TextEncoder().encode(n.normalize('NFKC').trim().toLowerCase()))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), b => 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join('');
let tt; const toast = m => { const t = $('#toast'); t.textContent = m; t.className = 'on'; clearTimeout(tt); tt = setTimeout(() => t.className = '', 2800); };

// 牌背圖案：月亮（心事）、營火（靠近）
const PIX = {
  heart: ['....####....', '..####......', '.####.......', '.###......#.', '####.....###', '####......#.', '####........', '#####.......', '.#####....#.', '.##########.', '..########..', '....####....'],
  close: ['.....#......', '.....##.....', '....###..#..', '..#.####.#..', '..#######...', '.#########..', '.####.####..', '.###..####..', '.###...###..', '..##..###...', '#..######..#', '.####..####.']
};
const pix = d => `<svg class="pix" viewBox="0 0 12 12" shape-rendering="crispEdges" aria-hidden="true">${PIX[d].map((r, y) => [...r].map((c, x) => c === '#' ? `<rect x="${x}" y="${y}" width="1.02" height="1.02"/>` : '').join('')).join('')}</svg>`;

let S; try { S = await openStore(); } catch (e) { app.innerHTML = '<p class="loading">連不上伺服器，請檢查網路後重新整理</p>'; return; }
const mk = k => 'links-' + k + S.tag;
let me = JSON.parse(S.keep.getItem(mk('me')) || 'null'), roomId = null, room = null, seat = null, rooms = null, off = [], shown = '', tab = me ? 'in' : 'new', pickAv = 1, picked = false, sending = false, admin = false, setAcc = null, lastCard = '', busy = false;
const stop = () => { off.forEach(f => f()); off = []; };
const saveMe = m => { me = m; m ? S.keep.setItem(mk('me'), JSON.stringify(m)) : S.keep.removeItem(mk('me')); };
const seatsOf = r => Object.entries(r?.seats || {}).filter(([, s]) => s && s.acc).map(([i, s]) => ({ i, ...s })).sort((a, b) => a.i - b.i);
const live = r => seatsOf(r).filter(s => s.on);
const isHost = () => room && seat != null && String(room.hs) === seat;
const playing = r => !!r?.game;
const R = p => `rooms/${roomId}/${p}`;
async function guard(fn, msg = '沒有成功，請再試一次') { if (busy) return; busy = true; try { return await fn(); } catch (e) { console.warn(e); toast(msg); } finally { busy = false; } }
function paint(html, name) { if (html === shown) return false; shown = html; app.className = name; app.innerHTML = html; return true; }

// ---------- 上方列 ----------
function drawBar() {
  bar.innerHTML = `<b class="brand ${roomId ? 'inroom' : ''}">連結卡牌</b>${S.local ? '<span class="tag">本機試玩</span>' : ''}${S.online ? '' : '<span class="tag">重新連線中</span>'}<span class="sp"></span>` +
    (me ? `<button class="me" data-a="profile" ${roomId ? 'disabled' : ''}>${face(me.av)}<span>${esc(me.name)}</span></button>` : '') +
    (roomId ? '<button class="btn" data-a="rules">玩法</button><button class="btn" data-a="leave">離開房間</button>' : me ? '<button class="btn" data-a="logout">登出</button>' : '');
}
addEventListener('netchange', drawBar);

// ---------- 登入 ----------
// 頭像一人一個：taken = { 頭像編號: 帳號 }。17 位都被選走後才開放重複
let taken = {};
const allAv = Array.from({ length: AV }, (_, k) => k + 1), avFull = () => allAv.every(n => taken[n]);
const freeAv = own => avFull() ? allAv : allAv.filter(n => !taken[n] || taken[n] === own);
const setTaken = v => { taken = Object.fromEntries(Object.entries(v || {}).filter(([, a]) => a)); };
// 別台裝置可能換過頭像，以伺服器為準
let realAv = null;
function watchMe() {
  realAv = null;
  off.push(S.on('accounts/' + me.acc, a => {
    if (!a || !me) return;
    realAv = a.av; if (a.av !== me.av) { saveMe({ ...me, av: a.av }); drawBar(); }
    fixSeat();
  }, () => {}));
}
function fixSeat() { // 座位上的頭像跟帳號不同就更新
  const s = room?.seats?.[seat]; if (s && s.acc === me.acc && realAv && s.av !== realAv) S.update({ [R(`seats/${seat}/av`)]: realAv }).catch(() => {});
}
const syncMe = async () => { const a = await S.get('accounts/' + me.acc); if (a && a.av !== me.av) saveMe({ ...me, av: a.av }); };
const avGrid = (sel, own) => `<div class="avgrid" role="radiogroup" aria-label="選擇頭像">${freeAv(own).map(n => `<button type="button" role="radio" aria-checked="${n === sel}" aria-label="頭像 ${n}" data-av="${n}"><img src="${img(n)}" alt=""></button>`).join('')}</div>`;
function login() {
  stop(); roomId = room = seat = null; drawBar();
  if (tab === 'set') return paint(`<section class="panel login"><h1>${esc(setAcc.name)}，設一組新密碼</h1><p class="hint setnote">你的密碼已經重設，頭像和暱稱都還在</p><form id="sf" autocomplete="off"><label>新的四位數密碼<input name="p" class="pin" type="password" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" required placeholder="0000" autocomplete="off"></label><p class="err" role="alert"></p><button class="btn main">存好，進入大廳</button><button type="button" class="btn" data-tab="in">返回</button></form></section>`, 'p-login');
  const isNew = tab === 'new';
  paint(`<section class="panel login ${isNew ? 'wide' : ''}">
    <h1>${isNew ? '先選一個自己' : '歡迎回來'}</h1>
    <div class="tabs"><button data-tab="new" aria-pressed="${isNew}">第一次來</button><button data-tab="in" aria-pressed="${!isNew}">我有帳號</button></div>
    <form id="lf" autocomplete="off">
      ${isNew ? `<div id="avbox">${avGrid(pickAv)}</div><p class="hint" id="avfull" ${avFull() ? '' : 'hidden'}>17 位都有人選了，可以跟別人選一樣的</p>` : ''}
      <div class="row"><label>暱稱<input name="n" maxlength="10" required placeholder="最多 10 個字"></label>
      <label>四位數密碼<input name="p" class="pin" type="password" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" required placeholder="0000" autocomplete="off"></label></div>
      <p class="err" id="lerr" role="alert"></p>
      <button class="btn main">${isNew ? '建立帳號，進入大廳' : '登入'}</button>
      <p class="hint">${isNew ? '密碼請不要跟提款卡或手機一樣' : '忘記密碼的話，請找管理員重設'}</p>
    </form></section>`, 'p-login');
  if (isNew) off.push(S.on('avatars', v => { setTaken(v); syncAv(); }, () => {}));
}
// 別人一選走，畫面上那位就消失；剛好是我正選著的，就換成下一位並提示
function syncAv() {
  const box = $('#avbox'); if (!box || sending) return;
  const f = freeAv(); if (!f.includes(pickAv)) { if (picked) $('#lerr').textContent = '你選的這位剛剛被選走了，換一位吧'; pickAv = f[0]; picked = false; }
  box.innerHTML = avGrid(pickAv); $('#avfull').hidden = !avFull();
}
async function submitLogin(f) {
  const name = f.n.value.trim(), pin = f.p.value, err = m => $('#lerr').textContent = m;
  if (!name) return err('請填暱稱');
  if (!/^\d{4}$/.test(pin)) return err('密碼要剛好 4 個數字');
  const acc = keyOf(name); err('');
  if (busy) return; busy = true;
  const want = pickAv; let lost = false, ok = false;
  sending = tab === 'new'; // 從按下送出就鎖住選的頭像，等伺服器確定結果才更新畫面
  try {
    const old = await S.get('accounts/' + acc);
    if (tab === 'new') {
      if (old) return err('這個暱稱有人用了，換一個，或改按「我有帳號」');
      const info = { name, av: want };
      setTaken(await S.get('avatars')); lost = !freeAv().includes(want);
      if (!lost) try { await S.register(acc, pin, info, taken[want] ? {} : { ['avatars/' + want]: acc }); }
      catch (e) { setTaken(await S.get('avatars')); if (freeAv().includes(want)) throw e; lost = true; }
      if (lost) return;
      saveMe({ acc, ...info });
    } else {
      if (!old) return err('找不到這個暱稱，第一次來請先建立帳號');
      if (old.reset) { setAcc = { acc, name: old.name, av: old.av }; tab = 'set'; return login(); }
      try { await S.login(acc, pin); } catch (e) { return err('密碼不對，再試一次'); }
      saveMe({ acc, name: old.name, av: old.av });
    }
    ok = true; sending = false; enter();
  } catch (e) { console.warn(e); err('連線沒有成功，請再試一次'); } finally { busy = sending = false; if (!ok) { if (lost) picked = true; syncAv(); } }
}

async function submitSet(f) {
  const pin = f.p.value; if (!/^\d{4}$/.test(pin)) return $('.err', f).textContent = '密碼要剛好 4 個數字';
  await guard(async () => { await S.setPin(setAcc.acc, pin); saveMe(setAcc); setAcc = null; tab = 'in'; enter(); }, '沒有存成功，請再試一次');
}

// ---------- 大廳 ----------
function enter() {
  const want = new URLSearchParams(location.hash.slice(1)).get('r') || S.keep.getItem(mk('room'));
  lobby(); if (want) join(want, true);
}
function lobby() {
  stop(); roomId = room = seat = null; lastCard = ''; S.presence(null); S.keep.removeItem(mk('room'));
  if (location.hash) history.replaceState(null, '', location.pathname + location.search);
  drawBar(); rooms = null; admin = false; drawLobby(); watchMe();
  off.push(S.on('admin', v => { admin = v ? v === me.acc : S.local; drawLobby(); }, () => {}));
  off.push(S.on('rooms', v => { rooms = v || {}; drawLobby(); sweep(); }, () => { toast('登入過期了，請重新登入'); saveMe(null); tab = 'in'; login(); }));
}
// 沒人的舊房間，超過 12 小時順手清掉
const swept = new Set();
function sweep() {
  for (const [id, r] of Object.entries(rooms)) if (!swept.has(id) && !live(r).length && Date.now() - (r.last || 0) > 432e5) {
    swept.add(id); S.update({ ['rooms/' + id]: null }).then(() => r.lock && S.update({ ['roomPw/' + id]: null, ['roomKey/' + id]: null })).catch(() => {});
  }
}
function drawLobby() {
  if (roomId) return;
  const list = Object.entries(rooms || {}).filter(([, r]) => live(r).length).sort((a, b) => (b[1].at || 0) - (a[1].at || 0));
  paint(`<section class="lobby"><div class="head"><h1>大廳</h1><span class="sp"></span>${admin ? '<button class="btn" data-a="members">會員管理</button>' : ''}<button class="btn main" data-a="create">開房間</button></div>
    ${rooms === null ? '<p class="empty">讀取房間中</p>' : list.length ? `<ul class="rooms">${list.map(([id, r]) => {
      const ss = seatsOf(r), full = ss.length >= SEATS;
      return `<li><button data-join="${id}" ${full ? 'disabled' : ''}><span class="rn">${r.lock ? LOCK : ''}<b>${esc(r.name)}</b></span>
        <span class="rf">${ss.slice(0, 6).map(s => face(s.av, 's')).join('')}${ss.length > 6 ? `<i>+${ss.length - 6}</i>` : ''}</span>
        <span class="ri"><span>${ss.length}/${SEATS} 人</span><span>${esc(DECKS[r.deck]?.name)}</span><span class="${playing(r) ? 'go' : ''}">${full ? '客滿' : playing(r) ? '進行中' : '等待中'}</span></span></button></li>`;
    }).join('')}</ul>` : '<p class="empty">現在沒有房間<br>你來開第一間吧</p>'}</section>`, 'p-lobby');
}
const LOCK = '<svg class="lock" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" role="img" aria-label="需要密碼"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>';
function modal(html) { dlg.innerHTML = html; if (!dlg.open) dlg.showModal(); }
const askCreate = () => modal(`<form id="cf" autocomplete="off"><h2>開房間</h2>
  <label>房間名稱<input name="n" maxlength="16" required value="${esc(me.name)}的房間"></label>
  <fieldset><legend>誰可以進來</legend><label class="opt"><input type="radio" name="k" value="0" checked>公開</label><label class="opt"><input type="radio" name="k" value="1">要密碼</label></fieldset>
  <label id="pwl" hidden>房間密碼<input name="w" maxlength="12" placeholder="最多 12 個字"></label>
  <p class="err" role="alert"></p><div class="acts"><button type="button" class="btn" data-a="close">取消</button><button class="btn main">開好了，進去</button></div></form>`);
async function create(f) {
  const name = f.n.value.trim(), lock = f.k.value === '1', pw = f.w.value.trim(), err = $('.err', f);
  if (!name) return err.textContent = '請填房間名稱';
  if (lock && !pw) return err.textContent = '請設定房間密碼';
  await guard(async () => {
    await syncMe(); const id = newId(), t = S.now();
    await S.update({ ...(lock ? S.roomSecret(id, pw) : {}), ['rooms/' + id]: { name, lock, hs: '0', deck: 'heart', at: t, last: t, seats: { 0: { acc: me.acc, name: me.name, av: me.av, on: true } } } });
    dlg.close(); sit(id, '0');
  }, '房間沒有開成功，請再試一次');
}
async function join(id, quiet) {
  if (!/^[a-z0-9]{6}$/.test(id)) return;
  await guard(async () => {
    const r = await S.get('rooms/' + id);
    if (!r) { S.keep.removeItem(mk('room')); if (!quiet || location.hash) toast('這個房間已經關了'); return; }
    const mine = seatsOf(r).find(s => s.acc === me.acc);
    if (mine) return sit(id, mine.i);
    if (r.lock) return modal(`<form id="pf" data-id="${id}" autocomplete="off"><h2>${esc(r.name)}</h2><label>房間密碼<input name="w" maxlength="12" required autofocus></label><p class="err" role="alert"></p><div class="acts"><button type="button" class="btn" data-a="close">取消</button><button class="btn main">進去</button></div></form>`);
    await claim(id, r);
  }, '沒有進到房間，請再試一次');
}
async function unlock(f) {
  const id = f.dataset.id; if (busy) return; busy = true;
  try {
    try { await S.unlock(id, f.w.value.trim()); } catch (e) { $('.err', f).textContent = '房間密碼不對'; return; }
    const r = await S.get('rooms/' + id); dlg.close(); r ? await claim(id, r) : toast('這個房間已經關了');
  } catch (e) { toast('沒有進到房間，請再試一次'); } finally { busy = false; }
}
async function claim(id, r) {
  await syncMe(); const used = new Set(seatsOf(r).map(s => s.i));
  for (let i = 0; i < SEATS; i++) {
    if (used.has(String(i))) continue;
    if (await S.tx(`rooms/${id}/seats/${i}`, c => c ? undefined : { acc: me.acc, name: me.name, av: me.av, on: true })) return sit(id, String(i));
  }
  toast('房間坐滿了');
}

// ---------- 房間 ----------
function sit(id, i) {
  stop(); roomId = id; seat = i; room = null; lastCard = ''; shown = '';
  S.keep.setItem(mk('room'), id); history.replaceState(null, '', '#r=' + id); drawBar();
  S.presence(R(`seats/${i}/on`));
  off.push(S.on('rooms/' + id, v => {
    if (!v || !v.seats || v.seats[seat]?.acc !== me.acc) { const kicked = v && v.hs != null; if (dlg.open) dlg.close(); lobby(); toast(kicked ? '你已經離開這個房間' : '房間已經解散了'); return; }
    room = v; draw(); fixSeat(); syncHostDlg(); watchHost();
  }, () => lobby()));
  watchMe();
}
let hostT; function watchHost() {
  clearTimeout(hostT); const h = room.seats[room.hs]; if (h && h.on) return;
  hostT = setTimeout(() => { if (room && live(room)[0]?.i === seat) S.update({ [R('hs')]: seat }).catch(() => {}); }, h ? 8000 : 300);
}
setInterval(() => { if (isHost() && S.online) S.update({ [R('last')]: S.now() }).catch(() => {}); }, 6e5);
function draw() { playing(room) ? drawGame() : drawWait(); }
const deckBtn = d => { const k = DECKS[d]; return `<button class="deckpick ${d}" data-deck="${d}" aria-pressed="${room.deck === d}" ${isHost() ? '' : 'disabled'}><span class="mini">${pix(d)}</span><span><b>${k.name}</b><small>${k.sub}</small><small>${k.cards.length} 張</small></span></button>`; };
function drawWait() {
  const ss = seatsOf(room), by = Object.fromEntries(ss.map(s => [s.i, s])), n = live(room).length, host = by[room.hs];
  lastCard = '';
  paint(`<section class="wait"><div class="head"><h1>${room.lock ? LOCK : ''}${esc(room.name)}</h1><span class="cnt">${ss.length}/${SEATS} 人</span><span class="sp"></span><button class="btn" data-a="invite">複製邀請連結</button></div>
    <div class="cols"><ol class="seats">${Array.from({ length: SEATS }, (_, i) => { const s = by[i]; return s ? `<li class="${s.on ? '' : 'away'} ${s.i === seat ? 'mine' : ''}"><img src="${img(s.av)}" alt=""><span>${esc(s.name)}</span>${String(room.hs) === s.i ? '<em>房主</em>' : isHost() ? `<button class="kick" data-kick="${s.i}" aria-label="請 ${esc(s.name)} 離開">×</button>` : ''}${s.on ? '' : '<em class="gray">離線</em>'}</li>` : '<li class="none"></li>'; }).join('')}</ol>
    <aside class="panel"><h2>選擇牌組</h2>${deckBtn('heart')}${deckBtn('close')}
    ${isHost() ? `<button class="btn main big" data-a="start" ${n < 2 ? 'disabled' : ''}>開始</button>${n < 2 ? '<p class="hint">至少要 2 個人才能開始</p>' : ''}<button class="endb" data-a="hostset">交出房主或解散房間</button>` : `<p class="waiting">等 ${esc(host?.name || '房主')} 選牌組、按開始</p>`}</aside></div></section>`, 'p-wait');
}

// ---------- 抽卡 ----------
function shuffle(a) { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = crypto.getRandomValues(new Uint32Array(1))[0] % (i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; }
// 前 6 張比較好開口，先洗在上面；「靠近」最後 3 張是收尾題，固定壓底
function stack(d) { const all = DECKS[d].cards.map((_, i) => i), tail = d === 'close' ? 3 : 0; return [...shuffle(all.slice(0, 6)), ...shuffle(all.slice(6, all.length - tail)), ...all.slice(all.length - tail)]; }
const nextSeat = t => { const l = live(room); return (l.find(s => +s.i > +t) || l[0] || { i: t }).i; };
const begin = (deck, phase) => S.update({ [R('game')]: { deck, order: stack(deck), pos: 0, phase, turn: phase === 'open' ? seat : nextSeat(room.game?.turn ?? seat), by: seat, seq: Date.now() }, [R('deck')]: deck, [R('last')]: S.now() });
const step = fn => { const seq = room.game.seq; return guard(async () => { await S.tx(R('game'), g => { if (!g) return g; if (g.seq !== seq) return undefined; const n = fn({ ...g }); return n && { ...n, by: seat, seq: g.seq + 1 }; }); }); };
const flip = () => step(g => ({ ...g, phase: 'answer', pos: g.pos + 1 }));
const pass = () => step(g => g.phase !== 'draw' && g.pos >= g.order.length ? { ...g, phase: 'end' } : { ...g, phase: 'draw', turn: nextSeat(g.turn) });

function neighbours(text, t) {
  const l = seatsOf(room).filter(s => s.on || s.i === t), k = l.findIndex(s => s.i === t); if (k < 0 || l.length < 2) return '';
  const L = l[(k - 1 + l.length) % l.length], Rr = l[(k + 1) % l.length];
  return /左邊的人/.test(text) ? `<p class="who">左邊是${face(L.av, 's')}${esc(L.name)}</p>` : /右邊的人/.test(text) ? `<p class="who">右邊是${face(Rr.av, 's')}${esc(Rr.name)}</p>` : '';
}
function drawGame() {
  const g = room.game, d = g.deck, D = DECKS[d], left = g.order.length - g.pos, ss = seatsOf(room), cur = room.seats[g.turn], mine = String(g.turn) === seat, gone = !cur || !cur.on, nm = esc(cur?.name || '這個人');
  if (g.phase === 'open') { lastCard = '';
    return paint(`<section class="opening"><div class="words">${OPENING.map((p, i) => `<p style="--d:${i * .5}s">${esc(p).replace(/\n/g, '<br>')}</p>`).join('')}</div>${isHost() ? '<button class="btn main big" data-a="first">準備好了，開始抽</button>' : `<p class="waiting">等 ${esc(room.seats[room.hs]?.name || '房主')} 開始</p>`}</section>`, 'p-open'); }
  if (g.phase === 'end') { lastCard = ''; const o = d === 'heart' ? 'close' : 'heart';
    return paint(`<section class="opening"><div class="words"><h1>「${D.name}」抽完了</h1><p>謝謝你們願意說，也願意聽</p></div><div class="crowd">${ss.map(s => `<img src="${img(s.av)}" alt="${esc(s.name)}">`).join('')}</div>${isHost() ? `<div class="acts"><button class="btn" data-a="back">回到房間</button><button class="btn main" data-a="other">接著抽「${DECKS[o].name}」</button></div>` : `<p class="waiting">等 ${esc(room.seats[room.hs]?.name || '房主')} 決定要不要繼續</p>`}</section>`, 'p-open'); }
  const ans = g.phase === 'answer', n = g.order[g.pos - 1], text = ans ? D.cards[n] : '', id = ans ? g.deck + g.pos + '-' + g.seq : '';
  const say = ans ? (mine ? '輪到你回答' : `${nm} 正在回答`) : (mine ? '輪到你，點最上面那張牌' : `等 ${nm} 抽牌`);
  const layers = Array.from({ length: Math.max(0, left - 1) }, (_, i) => `<i style="--i:${i}"></i>`).join('');
  const html = `<section class="table ${d}">
    <div class="say ${mine ? 'you' : ''}" role="status">${cur ? face(cur.av) : ''}<b>${say}</b></div>
    <div class="felt"><div class="pilebox"><div class="pile" style="--n:${left}">${layers}${left ? `<button class="top" data-a="flip" ${mine && !ans ? '' : 'disabled'} aria-label="抽最上面那張牌">${pix(d)}<span>${D.name}</span></button>` : '<span class="nil">抽完了</span>'}</div><p class="left">剩 <b>${left}</b> 張</p></div>
      <div class="slot">${ans ? `<article class="card ${id !== lastCard ? 'deal' : ''}"><div class="back">${pix(d)}</div><div class="front"><small>${D.name}</small><p class="q">${esc(text)}</p>${neighbours(text, String(g.turn))}</div></article>` : '<p class="ph">牌會翻在這裡</p>'}</div></div>
    <div class="ctl">${mine && ans ? `<button class="btn" data-a="pass">跳過</button><button class="btn main" data-a="pass">${left ? '答完了，換下一位' : '答完了，結束這副牌'}</button>` : gone ? `<button class="btn" data-a="pass">${nm} 離線了，換下一位</button>` : ''}</div>
    <ol class="line">${ss.map(s => `<li class="${s.i === String(g.turn) ? 'now' : ''} ${s.on ? '' : 'away'}" ${s.i === String(g.turn) ? 'aria-current="true"' : ''}><img src="${img(s.av)}" alt=""><span>${esc(s.name)}</span></li>`).join('')}</ol>
    ${isHost() ? '<div class="links"><button class="endb" data-a="askback">結束這一局</button><button class="endb" data-a="hostset">交出房主或解散房間</button></div>' : ''}</section>`;
  if (paint(html, 'p-game')) { const w = $('.line .now'), L = $('.line'); if (w) L.scrollLeft = w.offsetLeft - L.clientWidth / 2 + w.clientWidth / 2; }
  lastCard = id;
}
async function leave(to) {
  await guard(async () => {
    const id = roomId, r = room, i = seat, others = seatsOf(r).filter(s => s.i !== i), on = others.filter(s => s.on), rest = on.length ? on : others;
    if (rest.length && r.game && String(r.game.turn) === i) await S.tx(`rooms/${id}/game`, g => { if (!g) return g; const fin = g.phase === 'answer' && g.pos >= g.order.length; return { ...g, turn: (rest.find(s => +s.i > +i) || rest[0]).i, phase: g.phase === 'answer' ? (fin ? 'end' : 'draw') : g.phase, by: i, seq: g.seq + 1 }; });
    stop(); S.presence(null);
    if (!rest.length) await S.update(String(r.hs) === i ? { ['rooms/' + id]: null, ...(r.lock ? { ['roomPw/' + id]: null, ['roomKey/' + id]: null } : {}) } : { [`rooms/${id}/seats/${i}`]: null });
    else {
      if (String(r.hs) === i) await S.update({ [`rooms/${id}/hs`]: (others.find(s => s.i === to) || rest[0]).i });
      await S.update({ [`rooms/${id}/seats/${i}`]: null });
    }
  }); lobby();
}
// 房主：交給別人，或解散。離線的人不能選（不然會被自動接走），只有大家都離線、房主又要離開時例外
const heirs = leaving => { const o = seatsOf(room).filter(s => s.i !== seat), on = o.some(s => s.on); return o.map(s => ({ ...s, ok: s.on || !!(leaving && !on) })); };
const heirSig = leaving => JSON.stringify(heirs(leaving).map(s => [s.i, s.acc, s.ok, s.on]));
function hostDlg(leaving, keep, msg = '') {
  const o = heirs(leaving), can = o.some(s => s.ok), pick = keep === undefined ? o.find(s => s.ok)?.acc : keep;
  modal(`<form id="hf"><h2>${leaving ? '離開前，房主交給誰？' : '房主設定'}</h2>${o.length ? `<div class="pick" role="radiogroup" aria-label="交給誰當房主">${o.map(s => `<label class="${s.ok ? '' : 'no'}"><input type="radio" name="to" value="${s.i}" data-acc="${esc(s.acc)}" ${s.ok ? '' : 'disabled'} ${s.ok && s.acc === pick ? 'checked' : ''}>${face(s.av, 's')}<span>${esc(s.name)}</span>${s.on ? '' : '<small>離線</small>'}</label>`).join('')}</div>` : '<p class="hint">房間裡還沒有其他人可以接手</p>'}
    ${o.length && !can ? '<p class="hint">其他人都離線了，等有人上線才能交出房主</p>' : ''}<p class="err" role="alert">${msg}</p>
    <div class="stackacts">${can ? `<button class="btn main">${leaving ? '交給這位，我離開' : '交給這位'}</button>` : ''}<button type="button" class="btn" data-a="disband">解散房間</button><button type="button" class="btn" data-a="close">取消</button></div></form>`);
  Object.assign($('#hf').dataset, { leaving: leaving ? '1' : '', sig: heirSig(leaving) });
}
// 視窗開著時有人進出，名單跟著更新；選的人不能接手了就請房主重選
function syncHostDlg() {
  const f = dlg.open && $('#hf'); if (!f) return;
  if (!isHost()) return dlg.close();
  if (f.dataset.sig === heirSig(f.dataset.leaving)) return;
  const acc = $('input:checked', f)?.dataset.acc, still = heirs(f.dataset.leaving).some(s => s.acc === acc && s.ok), top = $('.pick', f)?.scrollTop || 0;
  hostDlg(f.dataset.leaving, still ? acc : null, still ? '' : acc ? '你選的人現在不能接手，請重新選一位' : $('.err', f).textContent);
  const p = $('#hf .pick'); if (p) p.scrollTop = top;
}
async function giveHost(f) {
  const c = $('input:checked', f), go = f.dataset.leaving; if (!isHost()) return dlg.close();
  if (!c) return $('.err', f).textContent = '請先選一位';
  const s = heirs(go).find(s => s.i === c.value && s.acc === c.dataset.acc && s.ok); if (!s) return syncHostDlg();
  dlg.close(); if (go) return leave(s.i);
  await guard(async () => { await S.update({ [R('hs')]: s.i }); toast(`房主交給 ${s.name} 了`); });
}
async function disband(b) {
  if (!b.dataset.sure) { b.dataset.sure = 1; b.disabled = true; b.textContent = '所有人都會離開'; setTimeout(() => { b.disabled = false; b.textContent = '再按一次，確定解散'; }, 1000); return; }
  if (!isHost()) return dlg.close();
  const id = roomId, lock = room.lock; let ok = false;
  await guard(async () => { S.presence(null); await S.update({ ['rooms/' + id]: null, ...(lock ? { ['roomPw/' + id]: null, ['roomKey/' + id]: null } : {}) }); ok = true; }, '沒有解散成功，請再試一次');
  if (!ok) S.presence(R(`seats/${seat}/on`));
}
// 會員管理：只有管理員看得到（試玩版每個人都看得到）
const pwOk = p => p.length >= 8 && /[0-9]/.test(p) && /[A-Za-z]/.test(p);
function adminDlg(first) {
  modal(`<form id="mf" autocomplete="off" data-first="${first ? 1 : ''}"><h2>${first ? '先設一組管理密碼' : '輸入管理密碼'}</h2>
    ${first ? '<p class="hint">跟登入用的四位數密碼分開，只有打開會員管理時才會用到</p>' : ''}
    <label>管理密碼<input name="p" type="password" maxlength="64" required autocomplete="off" ${first ? 'placeholder="至少 8 個字，要有英文和數字"' : ''}></label>
    ${first ? '<label>再輸入一次<input name="q" type="password" maxlength="64" required autocomplete="off"></label>' : ''}
    <p class="err" role="alert"></p><div class="acts"><button type="button" class="btn" data-a="close">取消</button><button class="btn main">${first ? '設好，打開會員管理' : '打開會員管理'}</button></div></form>`);
}
async function submitAdmin(f) {
  const p = f.p.value, first = f.dataset.first, err = m => $('.err', f).textContent = m; if (busy) return;
  if (first && !pwOk(p)) return err('至少 8 個字，而且要有英文和數字');
  if (first && p !== f.q.value) return err('兩次輸入的不一樣');
  busy = true; err('');
  try { await (first ? S.adminSetPw(p) : S.adminEnter(p)); } catch (e) { console.warn(e); return err(first ? '沒有設成功，請關掉視窗再試一次' : '管理密碼不對'); } finally { busy = false; }
  await members();
}
async function members(note = '') {
  await guard(async () => {
    const st = await S.adminState(); if (st !== 'ok') return adminDlg(st === 'set');
    const l = Object.entries(await S.get('accounts') || {}).map(([acc, a]) => ({ acc, ...a })).sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant'));
    modal(`<h2>會員管理</h2><p class="hint">重設後，請對方到「我有帳號」輸入原本的暱稱和任意 4 個數字，就能設新密碼</p><ul class="mem">${l.map(a => `<li>${face(a.av, 's')}<span>${esc(a.name)}</span>${a.acc === me.acc ? '<small>你自己</small>' : a.reset ? '<small>等對方設新密碼</small>' : `<button class="btn" data-a="resetpin" data-acc="${esc(a.acc)}">重設密碼</button>`}</li>`).join('')}</ul><p class="err" role="status">${esc(note)}</p><div class="acts"><button class="btn main" data-a="close">好了</button></div>`);
  }, '讀不到會員名單，請再試一次');
}
async function resetPin(b) {
  if (!b.dataset.sure) { b.dataset.sure = 1; b.disabled = true; b.textContent = '確定重設'; setTimeout(() => { b.disabled = false; }, 1000); return; } // 停一秒，避免連點直接重設
  const acc = b.dataset.acc, name = b.previousElementSibling.textContent, top = $('.mem', dlg).scrollTop; let ok = false;
  await guard(async () => { await S.update({ ['secrets/' + acc]: null, [`accounts/${acc}/reset`]: true }); ok = true; }, '沒有重設成功，請再試一次');
  if (ok) { await members(`${name} 的密碼已重設`); const m = $('.mem', dlg); if (m) m.scrollTop = top; }
}
const RULES = `<h2>玩法</h2><ol class="rules"><li>房主選一副牌，按開始</li><li>輪到的人點牌堆最上面那張，題目會同時出現在每個人的畫面</li><li>誰抽到，誰回答，其他人聽就好</li><li>不想答就按「跳過」，直接換下一位</li><li>答完按「換下一位」，牌抽完就結束</li></ol><p class="hint">今天聽到的事不外傳，也不在事後追問</p><div class="acts"><button class="btn main" data-a="close">知道了</button></div>`;

// ---------- 操作 ----------
const ACT = {
  members: () => members(), resetpin: resetPin, create: askCreate, close: () => dlg.close(), disband, hostset: () => hostDlg(false),
  leave: () => isHost() && seatsOf(room).length > 1 ? hostDlg(true) : leave(),
  logout: async () => { await S.logout(); stop(); saveMe(null); tab = 'in'; login(); },
  rules: () => modal(RULES),
  profile: async () => { try { await syncMe(); setTaken(await S.get('avatars')); } catch (e) { return toast('連線沒有成功，請再試一次'); } pickAv = me.av; modal(`<form id="af"><h2>換頭像</h2>${avGrid(pickAv, me.acc)}<p class="err" role="alert"></p><div class="acts"><button type="button" class="btn" data-a="close">取消</button><button class="btn main">換這個</button></div></form>`); },
  invite: async () => { const u = location.origin + location.pathname + '#r=' + roomId; try { await navigator.clipboard.writeText(u); toast(room.lock ? '連結複製好了，記得把房間密碼也給對方' : '連結複製好了'); } catch (e) { modal(`<h2>邀請連結</h2><input readonly value="${esc(u)}"><div class="acts"><button class="btn main" data-a="close">好</button></div>`); $('input', dlg).select(); } },
  start: () => guard(() => begin(room.deck, 'open')),
  first: () => step(g => ({ ...g, phase: 'draw' })), flip, pass,
  other: () => guard(() => begin(room.game.deck === 'heart' ? 'close' : 'heart', 'draw')),
  askback: () => modal('<h2>結束這一局？</h2><p>所有人會回到房間，牌重新洗過</p><div class="acts"><button class="btn" data-a="close">繼續玩</button><button class="btn main" data-a="back">結束這一局</button></div>'),
  back: () => { if (dlg.open) dlg.close(); return guard(() => S.update({ [R('game')]: null })); }
};
document.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b || b.disabled) return; const x = b.dataset;
  if (x.a) ACT[x.a](b);
  else if (x.tab) { tab = x.tab; login(); }
  else if (x.av) { pickAv = +x.av; picked = true; b.parentElement.querySelectorAll('[data-av]').forEach(o => o.setAttribute('aria-checked', o === b)); }
  else if (x.join) join(x.join);
  else if (x.deck) guard(() => S.update({ [R('deck')]: x.deck }));
  else if (x.kick) guard(() => S.update({ [R('seats/' + x.kick)]: null }));
});
document.addEventListener('change', e => { if (e.target.name === 'k') { const l = $('#pwl'); l.hidden = e.target.value !== '1'; if (!l.hidden) $('input', l).focus(); } });
document.addEventListener('submit', e => {
  e.preventDefault(); const f = e.target;
  if (f.id === 'lf') submitLogin(f); else if (f.id === 'sf') submitSet(f); else if (f.id === 'mf') submitAdmin(f); else if (f.id === 'cf') create(f); else if (f.id === 'pf') unlock(f); else if (f.id === 'hf') giveHost(f);
  else if (f.id === 'af') guard(async () => {
    const to = pickAv; await syncMe();
    if (to === me.av) { drawBar(); return dlg.close(); }
    setTaken(await S.get('avatars'));
    if (!freeAv(me.acc).includes(to)) { await ACT.profile(); $('.err', dlg).textContent = '你選的這位剛剛被選走了，換一位吧'; return; }
    await S.update({ [`accounts/${me.acc}/av`]: to, ...(taken[to] ? {} : { ['avatars/' + to]: me.acc }), ...(taken[me.av] === me.acc ? { ['avatars/' + me.av]: null } : {}) });
    saveMe({ ...me, av: to }); drawBar(); dlg.close();
  });
});
// 停在大廳時貼上邀請連結（只有 # 後面不同，頁面不會重新載入）也直接進房
addEventListener('hashchange', () => {
  const want = new URLSearchParams(location.hash.slice(1)).get('r'); if (!want || !me || roomId) return;
  history.replaceState(null, '', location.pathname + location.search);
  if (dlg.open) dlg.close();
  join(want);
});
me ? enter() : login();
})();
