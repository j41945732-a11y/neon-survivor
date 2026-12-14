/* 네온 서바이버 — UI / 저장 / 상점 */
(function (NS) {
  'use strict';
  var D = NS.Data, KEY = 'neon-survivor.v1';
  var game = null, meta = null, screen = 'title';
  var $ = function (id) { return document.getElementById(id); };
  var hudSig = '';
  var hintTimer = 0;

  function defaults() {
    return {
      coins: 0, upgrades: {}, chars: { vector: true }, char: 'vector',
      best: 0, bestKills: 0, runs: 0, wins: 0,
      settings: { sound: true, bgm: true, shake: true }
    };
  }
  function load() {
    var m = defaults();
    try {
      var raw = localStorage.getItem(KEY);
      if (raw) {
        var d = JSON.parse(raw);
        if (d && typeof d === 'object') {
          m.coins = Math.max(0, d.coins | 0);
          m.upgrades = d.upgrades && typeof d.upgrades === 'object' ? d.upgrades : {};
          m.chars = d.chars && typeof d.chars === 'object' ? d.chars : {};
          m.chars.vector = true;
          m.char = d.char || 'vector';
          m.best = d.best || 0;
          m.bestKills = d.bestKills || 0;
          m.runs = d.runs || 0;
          m.wins = d.wins || 0;
          m.settings = d.settings || m.settings;
        }
      }
    } catch (e) { }
    if (!D.CHARS[m.char]) m.char = 'vector';
    if (!m.chars[m.char]) m.char = 'vector';
    return m;
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(meta)); } catch (e) { }
  }

  /* ── 화면 전환 ── */
  var SCREENS = ['screenTitle', 'screenHelp', 'screenShop', 'screenLevelup', 'screenPause', 'screenOver'];
  function show(id) {
    for (var i = 0; i < SCREENS.length; i++) {
      var el = $(SCREENS[i]);
      if (el) el.classList.toggle('show', SCREENS[i] === id);
    }
    screen = id || 'none';
    var hud = $('hud');
    if (hud) hud.classList.toggle('hidden', !(id === null));
  }

  function fmtTime(s) {
    s = Math.max(0, Math.floor(s));
    var m = Math.floor(s / 60), r = s % 60;
    return m + ':' + (r < 10 ? '0' : '') + r;
  }

  function toast(msg) {
    var t = $('toast');
    if (!t) return;
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { t.classList.remove('show'); }, 1500);
  }

  /* ── 타이틀 ── */
  function renderTitle() {
    var ch = D.CHARS[meta.char] || D.CHARS.vector;
    $('pilotIcon').textContent = ch.icon;
    $('pilotName').textContent = ch.name;
    $('pilotBest').textContent = '최고 ' + fmtTime(meta.best);
    $('titleCoins').textContent = '◈ ' + meta.coins;
    syncToggles();
  }

  function syncToggles() {
    var s = meta.settings;
    setTgl('tglSound', s.sound, '🔊 사운드', '🔇 사운드');
    setTgl('tglSound2', s.sound, '🔊 사운드', '🔇 사운드');
    setTgl('tglShake', s.shake, '〰 화면 흔들림', '〰 흔들림 꺼짐');
    setTgl('tglShake2', s.shake, '〰 흔들림', '〰 흔들림 꺼짐');
    setTgl('tglBgm', s.bgm, '♫ BGM', '♫ BGM 꺼짐');
    var b = $('btnSound');
    if (b) b.textContent = s.sound ? '🔊' : '🔇';
  }
  function setTgl(id, on, onTxt, offTxt) {
    var el = $(id);
    if (!el) return;
    el.classList.toggle('on', !!on);
    el.setAttribute('aria-pressed', on ? 'true' : 'false');
    el.textContent = on ? onTxt : offTxt;
  }

  /* ── 상점 ── */
  function renderShop() {
    $('shopCoins').textContent = '◈ ' + meta.coins;
    var list = $('upgradeList');
    list.innerHTML = '';
    D.META.forEach(function (u) {
      var lv = meta.upgrades[u.id] | 0;
      var maxed = lv >= u.max;
      var cost = u.cost(lv);
      var row = document.createElement('div');
      row.className = 'up';
      var pips = '';
      for (var i = 0; i < u.max; i++) pips += '<i class="' + (i < lv ? 'on' : '') + '"></i>';
      row.innerHTML =
        '<div class="up-ic">' + u.icon + '</div>' +
        '<div class="up-body">' +
        '<div class="up-name"><span>' + u.name + '</span><small>Lv.' + lv + '/' + u.max + '</small></div>' +
        '<div class="up-desc">' + u.desc + '</div>' +
        '<div class="pips">' + pips + '</div>' +
        '</div>' +
        '<button class="up-btn" data-up="' + u.id + '"' + (maxed || meta.coins < cost ? ' disabled' : '') + '>' +
        (maxed ? 'MAX' : '◈ ' + cost) + '</button>';
      list.appendChild(row);
    });

    var cl = $('charList');
    cl.innerHTML = '';
    D.CHAR_ORDER.forEach(function (id) {
      var c = D.CHARS[id];
      var owned = !!meta.chars[id];
      var sel = meta.char === id;
      var div = document.createElement('div');
      div.className = 'ch' + (sel ? ' sel' : '') + (owned ? '' : ' lock');
      div.innerHTML =
        '<div class="ch-ic">' + c.icon + '</div>' +
        '<div class="ch-body"><div class="ch-name">' + c.name + (sel ? ' · 사용 중' : '') + '</div>' +
        '<div class="ch-desc">' + c.detail + '</div></div>' +
        (owned
          ? '<div class="ch-tag">' + (sel ? '장착됨' : '선택') + '</div>'
          : '<div class="ch-tag buy">◈ ' + c.cost + '</div>');
      div.addEventListener('click', function () { pickChar(id); });
      cl.appendChild(div);
    });
  }

  function pickChar(id) {
    var c = D.CHARS[id];
    if (!meta.chars[id]) {
      if (meta.coins < c.cost) { NS.Audio.sfx('deny'); toast('코인이 부족합니다 (' + c.cost + ' 필요)'); return; }
      if (!confirm(c.name + ' 기체를 ' + c.cost + ' 코인에 해금할까요?')) return;
      meta.coins -= c.cost;
      meta.chars[id] = true;
      NS.Audio.sfx('coin');
      toast(c.name + ' 해금 완료!');
    }
    meta.char = id;
    NS.Audio.sfx('select');
    save(); renderShop(); renderTitle();
  }

  function buyUpgrade(id) {
    var u = null;
    for (var i = 0; i < D.META.length; i++) if (D.META[i].id === id) u = D.META[i];
    if (!u) return;
    var lv = meta.upgrades[id] | 0;
    if (lv >= u.max) return;
    var cost = u.cost(lv);
    if (meta.coins < cost) { NS.Audio.sfx('deny'); toast('코인이 부족합니다'); return; }
    meta.coins -= cost;
    meta.upgrades[id] = lv + 1;
    NS.Audio.sfx('select');
    toast(u.name + ' Lv.' + (lv + 1) + ' 강화!');
    save(); renderShop(); renderTitle();
  }

  /* ── HUD ── */
  function updateHud() {
    if (!game || game.state === 'idle' || game.state === 'over') return;
    var p = game.p;
    $('hudTimer').textContent = fmtTime(game.t);
    $('hudKills').textContent = '☠ ' + game.kills;
    $('hudCoins').textContent = '◈ ' + Math.floor(game.runCoins);
    var hpPct = Math.max(0, p.hp / p.maxHp) * 100;
    $('hpFill').style.width = hpPct + '%';
    $('hpText').textContent = Math.max(0, Math.ceil(p.hp)) + ' / ' + p.maxHp;
    var xpPct = Math.min(100, game.xp / game.xpNext * 100);
    $('xpFill').style.width = xpPct + '%';
    $('hudLevel').textContent = 'Lv.' + game.level;
    $('xpText').textContent = Math.floor(game.xp) + '/' + game.xpNext;

    var bw = $('bossWrap');
    if (game.boss && !game.boss.dead) {
      bw.classList.remove('hidden');
      $('bossName').textContent = game.boss.def.name;
      var bp = Math.max(0, game.boss.hp / game.boss.maxHp) * 100;
      $('bossFill').style.width = bp + '%';
      $('bossHp').textContent = Math.ceil(bp) + '%';
    } else {
      bw.classList.add('hidden');
    }

    // 무기 슬롯 (변경 시에만 다시 그림)
    var sig = game.weapons.map(function (w) { return w.id + w.lvl; }).join('|') + '#';
    for (var k in game.passives) sig += k + game.passives[k];
    if (sig !== hudSig) {
      hudSig = sig;
      var wb = $('weaponBar');
      wb.innerHTML = '';
      game.weapons.forEach(function (w) {
        var def = D.WEAPONS[w.id];
        var d = document.createElement('div');
        d.className = 'wslot';
        d.style.color = def.color;
        d.title = def.name + ' Lv.' + w.lvl;
        d.innerHTML = def.icon + '<em>' + w.lvl + '</em>';
        wb.appendChild(d);
      });
      D.PASSIVE_ORDER.forEach(function (pid) {
        var lv = game.passives[pid] || 0;
        if (!lv) return;
        var pd = D.PASSIVES[pid];
        var d2 = document.createElement('div');
        d2.className = 'wslot pas';
        d2.style.color = pd.color;
        d2.title = pd.name + ' Lv.' + lv;
        d2.textContent = pd.icon;
        wb.appendChild(d2);
      });
    }

    if (!game.hintGone && game.t > 5) game.hideHint();
  }

  /* ── 레벨업 ── */
  function showLevelUp(choices, level) {
    $('lvBadge').textContent = 'Lv.' + level;
    var box = $('cards');
    box.innerHTML = '';
    choices.forEach(function (c, i) {
      var b = document.createElement('button');
      b.className = 'card';
      b.style.setProperty('--c', c.color);
      b.setAttribute('data-i', i);
      b.innerHTML =
        '<div class="card-ic">' + c.icon + '</div>' +
        '<div class="card-body">' +
        '<div class="card-top"><span class="card-name">' + c.name + '</span>' +
        '<span class="card-kind">' + c.badge + '</span></div>' +
        '<div class="card-desc">' + c.desc + '</div>' +
        '</div>' +
        '<span class="card-key">' + (i + 1) + '</span>';
      b.addEventListener('click', function () { choose(i); });
      box.appendChild(b);
    });
    show('screenLevelup');
  }
  function choose(i) {
    if (game.state !== 'levelup' || !game.choices) return;
    var c = game.choices[i];
    if (!c) return;
    game.applyChoice(c);
    if (game.state === 'levelup' && game.choices) {
      showLevelUp(game.choices, game.level);
    } else {
      show(null);
    }
  }

  /* ── 결과 ── */
  function runEnded(r) {
    meta.coins += r.coins;
    meta.runs = (meta.runs || 0) + 1;
    var isBest = r.time > (meta.best || 0);
    if (isBest) meta.best = r.time;
    if (r.kills > (meta.bestKills || 0)) meta.bestKills = r.kills;
    if (r.reason === 'clear') meta.wins = (meta.wins || 0) + 1;
    save();

    $('overTitle').textContent = r.reason === 'clear' ? '탈출 성공!' : (r.reason === 'quit' ? '철수 완료' : '생존 실패');
    $('overSub').textContent = r.reason === 'clear'
      ? '5분을 버텼습니다. 네온 밖으로 나왔습니다.'
      : (r.reason === 'quit' ? '모은 코인은 그대로 남습니다.' : '신호가 끊겼습니다. 코인은 남습니다.');
    $('overTime').textContent = fmtTime(r.time);
    $('overKills').textContent = r.kills;
    $('overLevel').textContent = 'Lv.' + r.level;
    $('overCoins').textContent = '+' + r.coins;
    $('overNew').classList.toggle('hidden', !isBest || r.time < 5);
    show('screenOver');
    NS.Audio.stopBgm();
  }

  /* ── 시작/종료 버튼 ── */
  function startGame() {
    NS.Audio.init();
    NS.Audio.setMuted(!meta.settings.sound);
    NS.Audio.bgmTempo(false);
    if (meta.settings.bgm) NS.Audio.startBgm(); else NS.Audio.stopBgm();
    game.shakeOn = !!meta.settings.shake;
    hudSig = '';
    game.startRun(meta);
    show(null);
  }

  function toTitle() {
    game.state = 'idle';
    game.resetRun();
    game.justIdle = true;
    renderTitle();
    show('screenTitle');
    NS.Audio.stopBgm();
  }

  /* ── 초기화 ── */
  function init() {
    meta = load();
    game = new NS.Game(document.getElementById('game'));
    NS.game = game;
    window.__ns = { game: game, meta: meta, save: save, start: startGame };

    if (/[?&]fps=1/.test(location.search)) $('fps').classList.remove('hidden');

    game.onLevelUp = function (choices, level) { showLevelUp(choices, level); };
    game.onRunEnd = function (r) { runEnded(r); };
    game.onState = function (s) {
      if (s === 'play') { if (screen === 'screenPause') show(null); }
      if (s === 'pause') {
        $('pauseStat').textContent = '생존 ' + fmtTime(game.t) + ' · Lv.' + game.level + ' · 처치 ' + game.kills;
        show('screenPause');
      }
    };
    game.onFps = function (f) {
      var el = $('fps');
      if (el && !el.classList.contains('hidden')) el.textContent = f + ' fps';
    };
    game.onBoss = function (name, pct) {
      if (name) { $('bossName').textContent = name; $('bossWrap').classList.remove('hidden'); }
    };

    renderTitle();
    show('screenTitle');
    NS.Audio.setMuted(!meta.settings.sound);
    if (!meta.settings.bgm) NS.Audio.setBgm(false);

    // 버튼
    $('btnStart').addEventListener('click', function () { NS.Audio.sfx('ui'); startGame(); });
    $('btnShopOpen').addEventListener('click', function () { NS.Audio.sfx('ui'); renderShop(); show('screenShop'); });
    $('btnHelpOpen').addEventListener('click', function () { NS.Audio.sfx('ui'); show('screenHelp'); });
    $('btnHelpClose').addEventListener('click', function () { NS.Audio.sfx('ui'); show('screenTitle'); });
    $('btnShopBack').addEventListener('click', function () { NS.Audio.sfx('ui'); show('screenTitle'); });
    $('btnResume').addEventListener('click', function () { NS.Audio.sfx('ui'); game.togglePause(); });
    $('btnRestart').addEventListener('click', function () { NS.Audio.sfx('ui'); startGame(); });
    $('btnQuit').addEventListener('click', function () { NS.Audio.sfx('ui'); game.endRun('quit'); });
    $('btnRetry').addEventListener('click', function () { NS.Audio.sfx('ui'); startGame(); });
    $('btnShopFromOver').addEventListener('click', function () { NS.Audio.sfx('ui'); renderShop(); show('screenShop'); });
    $('btnTitle').addEventListener('click', function () { NS.Audio.sfx('ui'); toTitle(); });
    $('btnPause').addEventListener('click', function () { NS.Audio.sfx('ui'); game.togglePause(); });

    $('btnSound').addEventListener('click', function () { toggleSetting('sound'); });
    $('tglSound').addEventListener('click', function () { toggleSetting('sound'); });
    $('tglSound2').addEventListener('click', function () { toggleSetting('sound'); });
    $('tglShake').addEventListener('click', function () { toggleSetting('shake'); });
    $('tglShake2').addEventListener('click', function () { toggleSetting('shake'); });
    $('tglBgm').addEventListener('click', function () { toggleSetting('bgm'); });

    $('upgradeList').addEventListener('click', function (e) {
      var t = e.target;
      if (t && t.getAttribute && t.getAttribute('data-up')) buyUpgrade(t.getAttribute('data-up'));
    });

    window.addEventListener('keydown', function (e) {
      if (game.state === 'levelup') {
        var n = parseInt(e.key, 10);
        if (n >= 1 && n <= 3) { e.preventDefault(); choose(n - 1); }
      }
    });

    window.addEventListener('resize', function () {
      clearTimeout(init._rz);
      init._rz = setTimeout(function () { game.resize(); }, 120);
    });

    function tick() {
      requestAnimationFrame(tick);
      if (game.state === 'play' || game.state === 'pause' || game.state === 'levelup') updateHud();
    }
    tick();
  }

  function toggleSetting(key) {
    meta.settings[key] = !meta.settings[key];
    if (key === 'sound') NS.Audio.setMuted(!meta.settings.sound);
    if (key === 'shake') game.shakeOn = !!meta.settings.shake;
    if (key === 'bgm') {
      if (meta.settings.bgm) { NS.Audio.setBgm(true); if (game.state === 'play') NS.Audio.startBgm(); }
      else NS.Audio.setBgm(false);
    }
    NS.Audio.sfx('ui');
    syncToggles();
    save();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})(window.NS = window.NS || {});
