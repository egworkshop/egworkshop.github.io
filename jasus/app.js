'use strict';
/* مين الجاسوس — host-authoritative P2P party game over PeerJS/WebRTC. */
(function () {
  // ---------- constants ----------
  var ALPH = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  var HOST_PREFIX = 'egws-jasus-';
  var MIN_PLAYERS = 3, MAX_PLAYERS = 4;
  var DISCUSS_MS = 180000, GUESS_MS = 60000, REVOTE_MS = 60000;
  var PEER_OPTS = { debug: 0 }; // default PeerJS cloud (0.peerjs.com); TURN slot: add config.iceServers here if needed

  var PACKS = [
    { name: 'أكل مصري 🍲', words: ['كشري','فول','طعمية','ملوخية','محشي','فتة','حواوشي','رقاق','شاورما','كبدة إسكندراني','بسبوسة','أم علي','عصير قصب','بليلة','ممبار','عاشوراء','بطاطس محمرة','مكرونة بالبشاميل','سمك مشوي'] },
    { name: 'أماكن 📍', words: ['الأهرامات','الكورنيش','قهوة بلدي','مول','نادي','سينما','ستاد','شاطئ','مترو','كوبري','سوق','فرن بلدي','صيدلية','عيادة دكتور','كوافير','جيم','مكتبة','محطة قطر','كشك سجاير','حديقة حيوان'] },
    { name: 'مشاهير 🌟', words: ['محمد صلاح','عمرو دياب','عادل إمام','أحمد حلمي','منى زكي','تامر حسني','شيرين','محمد رمضان','أم كلثوم','عبد الحليم حافظ','أبو تريكة','ميسي','كريستيانو','يسرا','سمير غانم','دنيا سمير غانم','محمد هنيدي','علاء ولي الدين','إيمي سمير غانم','أحمد السقا'] },
    { name: 'مواصلات 🚌', words: ['ميكروباص','توكتوك','مترو','أوتوبيس','تاكسي','أوبر','ترام','قطر','معدية','عجلة','موتوسيكل','كريم','إسعاف','مطافي','اتوبيس النقل العام','عبارة','طيارة','قطار كهربائي','مونوريل','تروسيكل'] },
    { name: 'كورة ⚽', words: ['ضربة جزاء','أوفسايد','قلب دفاع','حكم','دكة البدلاء','شوط إضافي','ضربة ركنية','جون','تسلل','فاول','حارس مرمى','جناح','كابتن الفريق','كورة ثابتة','بلنتي','ضربة حرة','مدرب','جمهور','كأس','دوري'] },
    { name: 'في البيت 🏠', words: ['ريموت','سخان','غسالة','بوتاجاز','تلاجة','مكنسة','مراية','سرير','دولاب','شفاط','مروحة','مكواة','طاسة','كوباية','فرشة','وسادة','بطانية','مطبخ','حمام','بلكونة'] }
  ];

  // ---------- tiny helpers ----------
  function $(id) { return document.getElementById(id); }
  function show(id) { $(id).classList.remove('hidden'); }
  function hide(id) { $(id).classList.add('hidden'); }
  function setText(id, t) { $(id).textContent = t; }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function rnd(n) { return Math.floor(Math.random() * n); }
  function mkCode() { var s = ''; for (var i = 0; i < 4; i++) s += ALPH[rnd(ALPH.length)]; return s; }
  function mkId() { return 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
  function shuffle(a) { for (var i = a.length - 1; i > 0; i--) { var j = rnd(i + 1); var t = a[i]; a[i] = a[j]; a[j] = t; } return a; }
  function lsGet(k) { try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : null; } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function lsDel(k) { try { localStorage.removeItem(k); } catch (e) {} }
  function mmss(ms) { ms = Math.max(0, ms); var s = Math.ceil(ms / 1000); return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2); }

  // ---------- sound (unlocked on first tap) ----------
  var actx = null;
  function beep(f, d) {
    try {
      if (!actx) return;
      var o = actx.createOscillator(), g = actx.createGain();
      o.frequency.value = f; o.type = 'sine';
      g.gain.setValueAtTime(0.12, actx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, actx.currentTime + d);
      o.connect(g); g.connect(actx.destination);
      o.start(); o.stop(actx.currentTime + d);
    } catch (e) {}
  }
  document.addEventListener('pointerdown', function () {
    if (!actx) { try { actx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) {} }
    if (actx && actx.state === 'suspended') actx.resume();
  }, { passive: true });

  // ---------- wake lock ----------
  var wakeLock = null, wantWake = false;
  function requestWake() {
    wantWake = true;
    if (wakeLock) return;
    try {
      if (navigator.wakeLock && navigator.wakeLock.request) {
        navigator.wakeLock.request('screen').then(function (l) { wakeLock = l; l.addEventListener('release', function () { wakeLock = null; }); }).catch(function () {});
      }
    } catch (e) {}
  }
  function releaseWake() { wantWake = false; try { if (wakeLock) wakeLock.release(); } catch (e) {} wakeLock = null; }
  document.addEventListener('visibilitychange', function () { if (!document.hidden && wantWake) requestWake(); });

  // ---------- app state ----------
  var me = { pid: null, name: '', isHost: false, code: '' };
  var peer = null;
  var connToHost = null;
  var joined = false;          // true only after join-ok; watchdog waits for approval silently
  var lastFromHost = 0;       // last time we heard anything from host
  var S = null;               // latest state mirror from host
  var myRole = null;          // {category, word|null, packName}
  var guessList = null;
  var localEndAt = 0;         // local timer end
  var tickInt = null;
  var pingInt = null;
  var reconnectInt = null;
  var mode = '';              // 'create' | 'join'

  // host-side
  var H = null;               // {conns:{pid:conn}, players:[{pid,name,score,connected}], pack, round, pending:[{pid,name,conn}], timerInt}

  var SCREENS = ['scr-home', 'scr-name', 'scr-lobby', 'scr-reveal', 'scr-hints', 'scr-discuss', 'scr-vote', 'scr-guess', 'scr-waitguess', 'scr-result'];
  function go(id) { SCREENS.forEach(function (s) { (s === id) ? show(s) : hide(s); }); window.scrollTo(0, 0); }

  // =========================================================
  //  HOST
  // =========================================================
  function hostStart(codeToTry) {
    me.isHost = true;
    me.pid = 'host';
    var code = codeToTry || mkCode();
    me.code = code;
    var p = new Peer(HOST_PREFIX + code, PEER_OPTS);
    peer = p;
    p.on('open', function () {
      var snap = lsGet('jasus-host');
      if (snap && snap.code === code && snap.players) {
        H = { conns: {}, players: snap.players.map(function (pl) { pl.connected = false; return pl; }), pack: snap.pack || 0, round: null, pending: [], timerInt: null };
        var meP = hPlayer('host'); if (meP) meP.connected = true;
      } else {
        H = { conns: {}, players: [{ pid: 'host', name: me.name, score: 0, connected: true }], pack: 0, round: null, pending: [], timerInt: null };
      }
      lsSet('jasus-host', { code: code, players: H.players, pack: H.pack, ts: Date.now() });
      go('scr-lobby');
      hBroadcast();
    });
    p.on('error', function (err) {
      if (err && err.type === 'unavailable-id' && !codeToTry) { hostStart(mkCode()); return; }
      if (err && err.type === 'unavailable-id' && codeToTry) {
        if (resumeTries < 3) { resumeTries++; setText('connState', 'جاري استرجاع الغرفة…'); setTimeout(function () { hostStart(codeToTry); }, 2500); return; }
        setText('connState', 'مش قادر أرجع الغرفة، اعمل غرفة جديدة'); resumeTries = 0; return;
      }
      if (err && (err.type === 'network' || err.type === 'server-error')) { setText('connState', 'مشكلة في الشبكة، جرب تاني'); }
    });
    p.on('connection', function (conn) {
      conn.on('data', function (msg) { hostOnData(conn, msg); });
      conn.on('close', function () { hostOnClose(conn); });
    });
  }

  function hPlayer(pid) { for (var i = 0; i < H.players.length; i++) if (H.players[i].pid === pid) return H.players[i]; return null; }
  function hSave() { lsSet('jasus-host', { code: me.code, players: H.players, pack: H.pack, ts: Date.now() }); }
  var resumeTries = 0;

  function hostOnClose(conn) {
    var pid = conn._jasusPid;
    if (!pid) return;
    var pl = hPlayer(pid);
    if (pl && H.conns[pid] === conn) { pl.connected = false; delete H.conns[pid]; hAfterDrop(pid); hBroadcast(); hSave(); }
  }

  function hAfterDrop(pid) {
    var r = H.round;
    if (!r) return;
    var alive = H.players.filter(function (p) { return p.connected; });
    if (alive.length < MIN_PLAYERS) { hEndToLobby('رجعتوا قليلين، الجولة وقفت'); return; }
    if (r.phase === 'hints' && r.order[r.idx] === pid) hAdvanceTurn();
    if ((r.phase === 'vote' || r.phase === 'revote') && !r.votes[pid]) hMaybeResolveVote();
    if (r.phase === 'spyguess' && r.spyPid === pid) hResolveGuess(null);
  }

  function hostOnData(conn, msg) {
    if (!msg || typeof msg !== 'object' || typeof msg.t !== 'string') return;
    var pid = conn._jasusPid;
    switch (msg.t) {
      case 'join': {
        var name = (typeof msg.name === 'string' ? msg.name : '').trim().slice(0, 16);
        if (!name) { try { conn.send({ t: 'join-no', reason: 'الاسم مش مظبوط' }); } catch (e) {} return; }
        if (msg.rejoin && typeof msg.pid === 'string') {
          var ex = hPlayer(msg.pid);
          if (ex) {
            ex.connected = true; ex.name = name;
            H.conns[ex.pid] = conn; conn._jasusPid = ex.pid;
            try { conn.send({ t: 'join-ok', pid: ex.pid, code: me.code }); } catch (e) {}
            hSendRole(ex.pid);
            hBroadcast();
            return;
          }
        }
        // new join needs host approval (dedupe by remote peer id: same phone retrying)
        H.pending = H.pending.filter(function (p) { return p.conn.open && p.conn.peer !== conn.peer; });
        for (var i2 = 0; i2 < H.players.length; i2++) {
          var c2 = H.conns[H.players[i2].pid];
          if (c2 && c2.peer === conn.peer) { try { conn.send({ t: 'join-ok', pid: H.players[i2].pid, code: me.code }); } catch (e) {} return; }
        }
        if (H.pending.length >= 3) { try { conn.send({ t: 'join-no', reason: 'جرب تاني' }); } catch (e) {} return; }
        H.pending.push({ pid: mkId(), name: name, conn: conn, ts: Date.now() });
        showApproval();
        return;
      }
      case 'ping': { try { conn.send({ t: 'pong' }); } catch (e) {} return; }
      case 'ready': {
        var r0 = H.round;
        if (!r0 || r0.phase !== 'reveal' || !pid) return;
        r0.ready[pid] = true;
        hBroadcast();
        var allReady = H.players.every(function (p) { return !p.connected || r0.ready[p.pid]; });
        if (allReady) hStartHints();
        return;
      }
      case 'turn-done': {
        var r1 = H.round;
        if (!r1 || r1.phase !== 'hints' || pid !== r1.order[r1.idx]) return;
        hAdvanceTurn();
        return;
      }
      case 'vote': {
        var r2 = H.round;
        if (!r2 || (r2.phase !== 'vote' && r2.phase !== 'revote') || !pid) return;
        if (r2.votes[pid]) return;
        var target = typeof msg.target === 'string' ? msg.target : '';
        if (!hPlayer(target) || target === pid) return;
        if (r2.phase === 'revote' && r2.tied.indexOf(target) < 0) return;
        r2.votes[pid] = target;
        hBroadcast();
        hMaybeResolveVote();
        return;
      }
      case 'guess': {
        var r3 = H.round;
        if (!r3 || r3.phase !== 'spyguess' || pid !== r3.spyPid) return;
        var w = typeof msg.word === 'string' ? msg.word : '';
        if (r3.wordList.indexOf(w) < 0) return;
        hResolveGuess(w);
        return;
      }
    }
  }

  function showApproval() {
    // drop stale/closed pending entries
    H.pending = H.pending.filter(function (p) { return p.conn.open && Date.now() - (p.ts || 0) < 120000; });
    var p = H.pending[0];
    if (!p) { hide('toast'); return; }
    setText('toastName', p.name + ' عايز يدخل اللعبة');
    show('toast');
  }
  $('toastOk').addEventListener('click', function () {
    var p = H.pending.shift();
    while (p && !p.conn.open) p = H.pending.shift(); // skip entries whose phone already left
    if (p) {
      if (H.players.filter(function (x) { return x.connected; }).length >= MAX_PLAYERS) {
        try { p.conn.send({ t: 'join-no', reason: 'الغرفة مليانة (4)' }); } catch (e) {}
        try { p.conn.close(); } catch (e) {}
      } else {
        H.players.push({ pid: p.pid, name: p.name, score: 0, connected: true });
        H.conns[p.pid] = p.conn; p.conn._jasusPid = p.pid;
        try { p.conn.send({ t: 'join-ok', pid: p.pid, code: me.code }); } catch (e) {}
        // close any leftover pending entries from the same phone (retries before approval)
        H.pending = H.pending.filter(function (x) { if (x.conn.peer === p.conn.peer) { try { x.conn.close(); } catch (e) {} return false; } return true; });
        hBroadcast(); hSave();
      }
    }
    showApproval();
  });
  $('toastNo').addEventListener('click', function () {
    var p = H.pending.shift();
    while (p && !p.conn.open) p = H.pending.shift();
    if (p) { try { p.conn.send({ t: 'join-no', reason: 'الهوست رفض' }); } catch (e) {} try { p.conn.close(); } catch (e) {} }
    showApproval();
  });

  function hSend(pid, msg) {
    if (pid === 'host') { hostSelfMsg(msg); return; }
    var c = H.conns[pid];
    if (c && c.open) { try { c.send(msg); } catch (e) {} }
  }

  // messages the host sends to itself as a player
  function hostSelfMsg(msg) { onData(msg); }

  function hBroadcast() {
    H.players.forEach(function (p) { if (p.connected) hSend(p.pid, hStateFor(p.pid)); });
  }

  function hStateFor(pid) {
    var r = H.round;
    var st = {
      t: 'state',
      code: me.code,
      players: H.players.map(function (p) { return { pid: p.pid, name: p.name, score: p.score, connected: p.connected }; }),
      pack: H.pack,
      phase: r ? r.phase : 'lobby'
    };
    if (r) {
      st.roundN = r.n;
      st.category = r.category;
      st.packName = r.packName;
      st.order = r.order; st.idx = r.idx; st.readyCount = Object.keys(r.ready).length;
      st.votesIn = Object.keys(r.votes).length;
      st.votersTotal = H.players.filter(function (p) { return p.connected; }).length;
      st.tied = r.tied;
      if (r.endsAt) st.endsIn = Math.max(0, r.endsAt - Date.now());
      if (r.phase === 'result') {
        st.winner = r.winner; st.revealWord = r.word;
        var sp = hPlayer(r.spyPid); st.spyName = sp ? sp.name : '?';
        st.ejectedName = r.ejectedName || null;
        st.guessWord = r.guessWord || null;
        st.roundNote = r.note || null;
      }
    }
    return st;
  }

  function hSendRole(pid) {
    var r = H.round;
    if (!r || r.phase === 'lobby') return;
    if (pid === r.spyPid) {
      hSend(pid, { t: 'role', category: r.category, packName: r.packName, word: null });
      if (r.phase === 'spyguess') hSend(pid, { t: 'guesslist', words: r.wordList });
    } else {
      hSend(pid, { t: 'role', category: r.category, packName: r.packName, word: r.word });
    }
  }

  function hStartRound() {
    var alive = H.players.filter(function (p) { return p.connected; });
    if (alive.length < MIN_PLAYERS) return;
    H.roundSeq = (H.roundSeq || 0) + 1;
    var pack = PACKS[H.pack] || PACKS[0];
    var word = pack.words[rnd(pack.words.length)];
    var spy = alive[rnd(alive.length)];
    H.round = {
      phase: 'reveal', packName: pack.name, category: pack.name, word: word,
      wordList: pack.words.slice(), spyPid: spy.pid,
      order: shuffle(alive.map(function (p) { return p.pid; })), idx: 0,
      ready: {}, votes: {}, tied: [], endsAt: 0, winner: null, note: null, n: H.roundSeq
    };
    hBroadcast();
    H.players.forEach(function (p) { if (p.connected) hSendRole(p.pid); });
    requestWake();
  }

  function hStartHints() {
    var r = H.round; if (!r) return;
    r.phase = 'hints'; r.idx = 0;
    hBroadcast();
  }

  function hAdvanceTurn() {
    var r = H.round; if (!r || r.phase !== 'hints') return;
    // skip disconnected players
    do { r.idx++; } while (r.idx < r.order.length && !isConnected(r.order[r.idx]));
    if (r.idx >= r.order.length) {
      r.phase = 'discuss'; r.endsAt = Date.now() + DISCUSS_MS;
      hArmTimer(DISCUSS_MS, function () { hStartVote([]); });
    }
    hBroadcast();
  }
  function isConnected(pid) { var p = hPlayer(pid); return !!(p && p.connected); }

  function hArmTimer(ms, onEnd) {
    var r = H.round;
    if (H.timerInt) { clearInterval(H.timerInt); H.timerInt = null; }
    H.timerInt = setInterval(function () {
      if (!H.round || H.round !== r) { clearInterval(H.timerInt); H.timerInt = null; return; }
      var left = r.endsAt - Date.now();
      if (left <= 0) { clearInterval(H.timerInt); H.timerInt = null; onEnd(); }
      else hBroadcast(); // keeps timers in sync
    }, 5000);
  }

  function hStartVote(tied) {
    var r = H.round; if (!r) return;
    if (H.timerInt) { clearInterval(H.timerInt); H.timerInt = null; }
    r.votes = {}; r.tied = tied || [];
    r.phase = tied.length ? 'revote' : 'vote';
    r.endsAt = Date.now() + (tied.length ? REVOTE_MS : DISCUSS_MS);
    hArmTimer(0, function () { hResolveVote(); }); // safety: resolve even if someone never votes
    hBroadcast();
  }

  function hMaybeResolveVote() {
    var r = H.round; if (!r || (r.phase !== 'vote' && r.phase !== 'revote')) return;
    var voters = H.players.filter(function (p) { return p.connected; });
    if (Object.keys(r.votes).length >= voters.length) hResolveVote();
  }

  function hResolveVote() {
    var r = H.round; if (!r) return;
    if (H.timerInt) { clearInterval(H.timerInt); H.timerInt = null; }
    var counts = {};
    Object.keys(r.votes).forEach(function (v) { var tg = r.votes[v]; counts[tg] = (counts[tg] || 0) + 1; });
    var max = 0, tops = [];
    Object.keys(counts).forEach(function (k) { if (counts[k] > max) { max = counts[k]; tops = [k]; } else if (counts[k] === max) tops.push(k); });
    if (tops.length === 0) { // nobody voted (everyone dropped?) -> spy survives
      hRoundOver('spy', null, 'محدش صوّت');
      return;
    }
    if (tops.length > 1) {
      if (r.phase === 'vote') { hStartVote(tops); return; } // first tie -> revote among tied
      hRoundOver('spy', null, 'تعادل مرتين، محدش طلع'); // second tie -> spy wins
      return;
    }
    var ejected = tops[0];
    var ep = hPlayer(ejected);
    r.ejectedName = ep ? ep.name : '?';
    if (ejected === r.spyPid) {
      r.phase = 'spyguess'; r.endsAt = Date.now() + GUESS_MS;
      hArmTimer(0, function () { hResolveGuess(null); });
      hBroadcast();
      hSend(r.spyPid, { t: 'guesslist', words: r.wordList });
    } else {
      hRoundOver('spy', ejected, null);
    }
  }

  function hResolveGuess(word) {
    var r = H.round; if (!r || r.phase !== 'spyguess') return;
    if (H.timerInt) { clearInterval(H.timerInt); H.timerInt = null; }
    r.guessWord = word;
    if (word === r.word) hRoundOver('spy', r.spyPid, 'الجاسوس خمّن الكلمة وسرق الفوز! 😈');
    else hRoundOver('citizens', r.spyPid, word ? 'الجاسوس خمّن غلط' : 'الجاسوس مخمّنش في الوقت');
  }

  function hRoundOver(winner, ejected, note) {
    var r = H.round; if (!r) return;
    if (H.timerInt) { clearInterval(H.timerInt); H.timerInt = null; }
    r.phase = 'result'; r.winner = winner; r.note = note;
    H.players.forEach(function (p) {
      if (winner === 'spy' && p.pid === r.spyPid) p.score += 2;
      if (winner === 'citizens' && p.pid !== r.spyPid) p.score += 1;
    });
    releaseWake();
    hBroadcast(); hSave();
  }

  function hEndToLobby(note) {
    if (H && H.timerInt) { clearInterval(H.timerInt); H.timerInt = null; }
    if (H) H.round = null;
    releaseWake();
    if (H) { hBroadcast(); hSave(); }
  }

  $('btnStart').addEventListener('click', hStartRound);
  $('btnToVote').addEventListener('click', function () { hStartVote([]); });
  $('btnNext').addEventListener('click', function () { hEndToLobby(); });
  $('btnTurnDone').addEventListener('click', function () {
    if (me.isHost) hAdvanceTurn(); else sendHost({ t: 'turn-done' });
  });

  // =========================================================
  //  PLAYER (joiner)
  // =========================================================
  function playerJoin(code, rejoin) {
    me.isHost = false;
    me.code = code;
    var p = new Peer(null, PEER_OPTS);
    peer = p;
    p.on('open', function () {
      setText('connState', 'جاري الاتصال بالغرفة…');
      connectToHost(rejoin);
    });
    p.on('error', function (err) {
      if (err && (err.type === 'network' || err.type === 'server-error')) setText('connState', 'مشكلة في الشبكة، جرب تاني');
      if (err && err.type === 'peer-unavailable') setText('connState', 'الكود ده مش شغال، اتأكد منه');
    });
  }

  function connectToHost(rejoin) {
    if (!peer || peer.destroyed) return;
    if (connToHost) { try { connToHost.close(); } catch (e) {} connToHost = null; }
    var c = peer.connect(HOST_PREFIX + me.code, { reliable: true });
    connToHost = c;
    c.on('open', function () {
      lastFromHost = Date.now();
      c.send({ t: 'join', pid: me.pid, name: me.name, rejoin: !!rejoin });
      setText('connState', 'مستني موافقة الهوست…');
      startPing();
    });
    c.on('data', onData);
    c.on('close', function () { if (connToHost === c) onHostLost(); });
    c.on('error', function () {});
  }

  var refused = false;
  function onHostLost() {
    if (refused) return;
    show('banner');
    if (reconnectInt) return;
    reconnectInt = setInterval(function () {
      if (connToHost && connToHost.open) { stopReconnect(); return; }
      try { connectToHost(true); } catch (e) {}
    }, 3000);
  }
  function stopReconnect() { hide('banner'); if (reconnectInt) { clearInterval(reconnectInt); reconnectInt = null; } }

  function startPing() {
    if (pingInt) clearInterval(pingInt);
    pingInt = setInterval(function () {
      if (connToHost && connToHost.open) {
        try { connToHost.send({ t: 'ping' }); } catch (e) {}
        if (joined && Date.now() - lastFromHost > 15000) onHostLost();
      }
    }, 5000);
  }

  function sendHost(msg) { if (connToHost && connToHost.open) { try { connToHost.send(msg); } catch (e) {} } }

  // =========================================================
  //  CLIENT message handling (both host-as-player and joiner)
  // =========================================================
  function onData(msg) {
    if (!msg || typeof msg !== 'object') return;
    lastFromHost = Date.now();
    switch (msg.t) {
      case 'pong': return;
      case 'join-ok':
        me.pid = msg.pid; me.code = msg.code || me.code;
        joined = true;
        lsSet('jasus-player', { pid: me.pid, name: me.name, code: me.code });
        stopReconnect();
        go('scr-lobby'); renderLobby();
        return;
      case 'join-no':
        refused = true;
        setText('connState', msg.reason || 'مش قادر تدخل');
        return;
      case 'role':
        myRole = { category: msg.category, packName: msg.packName, word: msg.word };
        if (S && S.phase === 'reveal') renderReveal();
        if (S && (S.phase === 'hints')) renderHints();
        return;
      case 'guesslist':
        guessList = msg.words || [];
        if (S && S.phase === 'spyguess') renderGuess();
        return;
      case 'state':
        S = msg;
        if (!me.isHost) render();
        else render(); // host renders from broadcast too
        return;
    }
  }

  // =========================================================
  //  RENDERING
  // =========================================================
  function myPlayer() { if (!S) return null; for (var i = 0; i < S.players.length; i++) if (S.players[i].pid === me.pid) return S.players[i]; return null; }
  function pName(pid) { if (!S) return '?'; for (var i = 0; i < S.players.length; i++) if (S.players[i].pid === pid) return S.players[i].name; return '?'; }

  var lastPhase = '', lastRoundN = 0;
  function render() {
    if (!S) return;
    if (S.phase === 'reveal' && S.roundN !== lastRoundN) { revealed = false; iAmReady = false; myVote = null; votePhaseKey = ''; guessList = null; lastRoundN = S.roundN; }
    var phaseChanged = S.phase !== lastPhase;
    lastPhase = S.phase;
    if (phaseChanged && S.phase === 'result') beep(S.winner === 'spy' ? 220 : 520, 0.4);
    if (S.phase === 'lobby') { releaseWake(); renderLobby(); go('scr-lobby'); return; }
    requestWake();
    switch (S.phase) {
      case 'reveal': renderReveal(); go('scr-reveal'); break;
      case 'hints': renderHints(); go('scr-hints'); break;
      case 'discuss': renderDiscuss(); go('scr-discuss'); break;
      case 'vote': case 'revote': renderVote(); go('scr-vote'); break;
      case 'spyguess':
        if (myRole && myRole.word === null) { renderGuess(); go('scr-guess'); }
        else { renderWaitGuess(); go('scr-waitguess'); }
        break;
      case 'result': renderResult(); go('scr-result'); break;
    }
  }

  function renderLobby() {
    if (!S) { return; }
    setText('lobCode', S.code || me.code);
    var n = S.players.filter(function (p) { return p.connected; }).length;
    setText('lobCount', String(n));
    var ul = $('lobPlayers'); ul.textContent = '';
    S.players.forEach(function (p) {
      var li = el('li', p.connected ? '' : 'off');
      li.appendChild(el('span', '', p.name + (p.pid === me.pid ? ' (انت)' : '')));
      if (p.pid === 'host') li.appendChild(el('span', 'badge', 'هوست'));
      if (!p.connected) li.appendChild(el('span', 'dim', 'فصل'));
      ul.appendChild(li);
    });
    var pl = $('packList'); pl.textContent = '';
    PACKS.forEach(function (pk, i) {
      var b = el('button', 'pack' + (i === (S.pack || 0) ? ' sel' : ''), pk.name);
      b.type = 'button';
      b.disabled = !me.isHost;
      b.addEventListener('click', function () {
        if (!me.isHost) return;
        H.pack = i; hSave(); hBroadcast();
      });
      pl.appendChild(b);
    });
    if (me.isHost) {
      show('packCard'); hide('lobWait'); show('btnStart');
      var btn = $('btnStart');
      btn.disabled = n < MIN_PLAYERS;
      btn.textContent = n < MIN_PLAYERS ? 'ابدأ الجولة (محتاجين 3 على الأقل)' : 'ابدأ الجولة 🎮';
    } else {
      show('packCard'); hide('btnStart'); show('lobWait');
    }
  }

  var revealed = false, iAmReady = false;
  function renderReveal() {
    if (!myRole) return;
    setText('revCat', 'الحزمة: ' + (myRole.category || ''));
    setText('revCount', 'جاهزين: ' + (S.readyCount || 0) + ' من ' + S.players.filter(function (p) { return p.connected; }).length);
    if (iAmReady) { hide('btnShow'); show('revSecret'); hide('btnReady'); setText('revCount', 'مستنيين الباقي… ' + $('revCount').textContent); }
    if (!revealed) return;
    show('revSecret'); hide('btnShow');
    if (myRole.word === null) { setText('revWord', 'انت الجاسوس 🕵️'); $('revWord').style.color = 'var(--acc2)'; }
    else { setText('revWord', myRole.word); $('revWord').style.color = 'var(--ink)'; }
  }
  $('btnShow').addEventListener('click', function () { revealed = true; renderReveal(); });
  $('btnHide').addEventListener('click', function () { revealed = false; hide('revSecret'); show('btnShow'); });
  $('btnReady').addEventListener('click', function () {
    iAmReady = true;
    if (me.isHost) { H.round.ready['host'] = true; hBroadcast(); var r0 = H.round; var all = H.players.every(function (p) { return !p.connected || r0.ready[p.pid]; }); if (all) hStartHints(); }
    else sendHost({ t: 'ready' });
    renderReveal();
  });

  function renderHints() {
    setText('hintCat', 'الحزمة: ' + (S.category || ''));
    if (myRole && myRole.word) { setText('hintWord', 'الكلمة: ' + myRole.word); show('hintWord'); }
    else if (myRole) { setText('hintWord', 'انت الجاسوس 🕵️ — موّه!'); show('hintWord'); }
    else hide('hintWord');
    var cur = S.order[S.idx];
    setText('hintTurn', cur === me.pid ? 'دورك انت! قول تلميح 🎤' : 'الدور على: ' + pName(cur));
    var ul = $('hintOrder'); ul.textContent = '';
    S.order.forEach(function (pid, i) {
      var li = el('li', '');
      var nm = pName(pid);
      li.appendChild(el('span', '', (i < S.idx ? '✅ ' : i === S.idx ? '🎤 ' : '⏳ ') + nm + (pid === me.pid ? ' (انت)' : '')));
      ul.appendChild(li);
    });
    if (cur === me.pid) show('btnTurnDone'); else hide('btnTurnDone');
  }

  function startLocalTimer(endsIn, elId, onZero) {
    localEndAt = Date.now() + (endsIn || 0);
    if (tickInt) clearInterval(tickInt);
    tickInt = setInterval(function () {
      var left = localEndAt - Date.now();
      setText(elId, mmss(left));
      if (left <= 0 && onZero) { clearInterval(tickInt); tickInt = null; onZero(); }
    }, 250);
    setText(elId, mmss(endsIn || 0));
  }

  function renderDiscuss() {
    startLocalTimer(S.endsIn, 'discTimer', null);
    if (me.isHost) { show('btnToVote'); hide('discWait'); } else { hide('btnToVote'); show('discWait'); }
  }

  var myVote = null, votePhaseKey = '';
  function renderVote() {
    var key = S.phase + '|' + (S.tied || []).join(',');
    if (votePhaseKey !== key) { votePhaseKey = key; myVote = null; }
    setText('voteNote', S.phase === 'revote' ? 'تعادل! صوّت تاني بس على دول بس:' : 'اختار واحد:');
    var box = $('voteBtns'); box.textContent = '';
    var cands = S.players.filter(function (p) {
      if (p.pid === me.pid || !p.connected) return false;
      if (S.phase === 'revote' && (S.tied || []).indexOf(p.pid) < 0) return false;
      return true;
    });
    cands.forEach(function (p) {
      var b = el('button', 'btn' + (myVote === p.pid ? ' primary' : ''), p.name);
      b.type = 'button';
      b.addEventListener('click', function () {
        if (myVote) return;
        myVote = p.pid;
        if (me.isHost) { hostOnData({ _jasusPid: 'host' }, { t: 'vote', target: p.pid }); }
        else sendHost({ t: 'vote', target: p.pid });
        renderVote();
      });
      box.appendChild(b);
    });
    setText('voteCount', 'صوّت: ' + (S.votesIn || 0) + ' من ' + (S.votersTotal || 0) + (myVote ? ' — انت صوّتت ✅' : ''));
  }

  function renderGuess() {
    startLocalTimer(S.endsIn, 'guessTimer', null);
    var g = $('guessGrid'); g.textContent = '';
    (guessList || []).forEach(function (w) {
      var b = el('button', 'btn', w); b.type = 'button';
      b.addEventListener('click', function () {
        g.textContent = '';
        setText('guessTimer', '✅');
        if (me.isHost) hostOnData({ _jasusPid: 'host' }, { t: 'guess', word: w });
        else sendHost({ t: 'guess', word: w });
      });
      g.appendChild(b);
    });
  }
  function renderWaitGuess() { startLocalTimer(S.endsIn, 'waitGuessTimer', null); }

  function renderResult() {
    releaseWake();
    var spyWon = S.winner === 'spy';
    setText('resTitle', spyWon ? 'الجاسوس كسب! 😈' : 'المواطنين كسبوا! 🎉');
    var d = [];
    if (S.ejectedName) d.push('اللي طلع بالتصويت: ' + S.ejectedName);
    d.push('الجاسوس كان: ' + (S.spyName || '?'));
    if (S.guessWord) d.push('تخمين الجاسوس: ' + S.guessWord);
    if (S.roundNote) d.push(S.roundNote);
    setText('resDetail', d.join(' · '));
    setText('resWord', 'الكلمة كانت: ' + (S.revealWord || ''));
    var ul = $('scoreList'); ul.textContent = '';
    S.players.slice().sort(function (a, b) { return b.score - a.score; }).forEach(function (p) {
      var li = el('li', '');
      li.appendChild(el('span', '', p.name + (p.pid === me.pid ? ' (انت)' : '')));
      li.appendChild(el('span', 'badge', String(p.score)));
      ul.appendChild(li);
    });
    if (me.isHost) { show('btnNext'); hide('resWait'); } else { hide('btnNext'); show('resWait'); }
  }

  // =========================================================
  //  ENTRY FLOW
  // =========================================================
  $('btnCreate').addEventListener('click', function () { mode = 'create'; hide('joinCodeBox'); setText('connState', ''); go('scr-name'); });
  $('btnJoin').addEventListener('click', function () { mode = 'join'; show('joinCodeBox'); setText('connState', ''); go('scr-name'); });
  $('btnBackName').addEventListener('click', function () { go('scr-home'); });

  $('btnGo').addEventListener('click', function () {
    var name = $('inpName').value.trim().slice(0, 16);
    if (!name) { setText('connState', 'اكتب اسمك الأول'); return; }
    me.name = name;
    if (mode === 'create') {
      setText('connState', 'جاري إنشاء الغرفة…');
      refused = false;
      var hs = lsGet('jasus-host');
      if (hs && hs.code && hs.ts && Date.now() - hs.ts < 6 * 3600 * 1000) hostStart(hs.code);
      else { lsDel('jasus-host'); hostStart(); }
    } else {
      refused = false;
      var code = $('inpCode').value.trim().toUpperCase();
      if (!/^[A-Z2-9]{4}$/.test(code)) { setText('connState', 'الكود 4 حروف/أرقام'); return; }
      var saved = lsGet('jasus-player');
      if (saved && saved.code === code && saved.name === name) me.pid = saved.pid; else me.pid = mkId();
      setText('connState', 'جاري الاتصال…');
      playerJoin(code, !!(saved && saved.code === code));
    }
  });

  // resume previous session
  (function () {
    var saved = lsGet('jasus-player');
    if (saved && saved.code && saved.name) {
      show('resumeBox');
      $('btnResume').addEventListener('click', function () {
        me.name = saved.name; me.pid = saved.pid;
        mode = 'join'; go('scr-name'); hide('joinCodeBox');
        refused = false;
        setText('connState', 'جاري الرجوع للغرفة…');
        playerJoin(saved.code, true);
      });
    }
  })();
})();
