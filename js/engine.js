/* 네온 서바이버 — 캔버스 엔진 */
(function (NS) {
  'use strict';
  var D = NS.Data, CFG = D.CFG, TAU = Math.PI * 2;

  function rnd(a, b) { if (b === undefined) { b = a; a = 0; } return a + Math.random() * (b - a); }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function d2(ax, ay, bx, by) { var dx = ax - bx, dy = ay - by; return dx * dx + dy * dy; }
  function wrapAng(a) { while (a > Math.PI) a -= TAU; while (a < -Math.PI) a += TAU; return a; }

  function Game(canvas) {
    this.cv = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.dpr = 1; this.W = 360; this.H = 640;
    this.state = 'idle';           // idle | play | levelup | pause | over
    this.meta = null;
    this.keys = {};
    this.joy = { active: false, id: null, ox: 0, oy: 0, dx: 0, dy: 0 };
    this.shakeOn = true;
    this.fps = 0;
    this._frames = 0; this._fpsT = 0;
    this.cam = { x: 0, y: 0 };
    this.shake = { x: 0, y: 0, mag: 0 };
    this.dust = [];
    this._raf = 0; this._last = 0;
    this.resetRun(true);
    this.resize();
    this.bindInput();
    var self = this;
    this._loop = function (ts) { self.loop(ts); };
    this._raf = requestAnimationFrame(this._loop);
  }

  /* ───────────── 화면 ───────────── */
  Game.prototype.resize = function () {
    var r = this.cv.getBoundingClientRect();
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.W = Math.max(1, Math.round(r.width));
    this.H = Math.max(1, Math.round(r.height));
    this.cv.width = Math.round(this.W * this.dpr);
    this.cv.height = Math.round(this.H * this.dpr);
    this.vignette = null;
  };

  /* ───────────── 입력 ───────────── */
  Game.prototype.bindInput = function () {
    var self = this;
    var cv = this.cv;

    window.addEventListener('keydown', function (e) {
      var k = e.key.toLowerCase();
      self.keys[k] = true;
      if (k === 'escape' || k === 'p') {
        if (self.state === 'play' || self.state === 'pause') { e.preventDefault(); self.togglePause(); }
      }
      if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].indexOf(k) >= 0) e.preventDefault();
    }, { passive: false });
    window.addEventListener('keyup', function (e) { self.keys[e.key.toLowerCase()] = false; });
    window.addEventListener('blur', function () { self.keys = {}; self.joy.active = false; });

    function pos(ev) {
      var r = cv.getBoundingClientRect();
      return { x: ev.clientX - r.left, y: ev.clientY - r.top };
    }
    cv.addEventListener('pointerdown', function (ev) {
      if (self.state !== 'play') return;
      if (self.joy.active) return;
      var p = pos(ev);
      self.joy.active = true; self.joy.id = ev.pointerId;
      self.joy.ox = p.x; self.joy.oy = p.y; self.joy.dx = 0; self.joy.dy = 0;
      self.hideHint();
      try { cv.setPointerCapture(ev.pointerId); } catch (e) { }
      ev.preventDefault();
    }, { passive: false });
    cv.addEventListener('pointermove', function (ev) {
      if (!self.joy.active || ev.pointerId !== self.joy.id) return;
      var p = pos(ev);
      var dx = p.x - self.joy.ox, dy = p.y - self.joy.oy;
      var len = Math.hypot(dx, dy), max = 56;
      if (len > max) {
        // 기준점을 살짝 끌고 가서 아주 멀리 드래그해도 반응이 끊기지 않게
        self.joy.ox += dx * (1 - max / len) * 0.85;
        self.joy.oy += dy * (1 - max / len) * 0.85;
        dx = p.x - self.joy.ox; dy = p.y - self.joy.oy;
        len = Math.hypot(dx, dy) || 1;
        dx = dx / len * max; dy = dy / len * max;
      }
      self.joy.dx = dx / max; self.joy.dy = dy / max;
      ev.preventDefault();
    }, { passive: false });
    function endJoy(ev) {
      if (ev && ev.pointerId != null && ev.pointerId !== self.joy.id) return;
      self.joy.active = false; self.joy.id = null; self.joy.dx = 0; self.joy.dy = 0;
    }
    cv.addEventListener('pointerup', endJoy);
    cv.addEventListener('pointercancel', endJoy);
    cv.addEventListener('contextmenu', function (e) { e.preventDefault(); });

    document.addEventListener('visibilitychange', function () {
      if (document.hidden && self.state === 'play') self.togglePause();
    });
  };

  Game.prototype.hideHint = function () {
    this.hintGone = true;
    var h = document.getElementById('hint');
    if (h) h.classList.add('gone');
  };

  /* ───────────── 상태 전환 ───────────── */
  Game.prototype.resetRun = function (keepMeta) {
    this.t = 0; this.kills = 0; this.level = 1; this.xp = 0;
    this.xpNext = D.xpForLevel(1);
    this.enemies = []; this.bullets = []; this.ebullets = [];
    this.gems = []; this.coins = []; this.parts = []; this.texts = [];
    this.fx = []; this.blades = [];
    this.enemyId = 1; this.pendingLevels = 0;
    this.runCoins = 0; this.spawnT = 0.6; this.wave = 0; this.bossIdx = 0; this.clusterT = 7; this.insideT = 2.5;
    this.boss = null; this.orbAngle = 0; this.grid = new Map();
    this.passives = {};
    this.weapons = [{ id: 'bolt', lvl: 1, t: 0 }];
    this.choices = null;
    this.shake.mag = 0; this.hurtFlash = 0; this.lvFlash = 0;
    this.p = {
      x: 0, y: 0, vx: 0, vy: 0, r: CFG.PLAYER_R,
      hp: 110, maxHp: 110, speed: CFG.BASE_SPEED, invuln: 0, aim: -Math.PI / 2, trail: 0
    };
    this.cam.x = 0; this.cam.y = 0;
    this.mod = { dmg: 1, cd: 1, spd: 1, xp: 1, magnet: 96 };
    if (!keepMeta) this.meta = this.meta || null;
  };

  Game.prototype.startRun = function (meta) {
    this.meta = meta || this.meta || { coins: 0, upgrades: {}, chars: { vector: true }, char: 'vector' };
    this.resetRun();
    this.recalc(true);
    this.state = 'play';
    this.joy.active = false;
    this._last = 0;
    for (var i = 0; i < 5; i++) this.spawnOne();
    this.onState && this.onState('play');
  };

  Game.prototype.recalc = function (fresh) {
    var m = this.meta || {}, u = m.upgrades || {}, pv = this.passives;
    var ch = D.CHARS[m.char || 'vector'] || D.CHARS.vector;
    var hpBefore = this.p.maxHp;
    this.mod.dmg = (1 + 0.06 * (u.atk || 0)) * (ch.mod.dmg || 1) * (1 + 0.12 * (pv.power || 0));
    this.mod.cd = (ch.mod.cd || 1) * (1 - 0.09 * Math.min(4, pv.haste || 0));
    this.mod.spd = CFG.BASE_SPEED * (1 + 0.04 * (u.spd || 0)) * (ch.mod.spd || 1) * (1 + 0.08 * (pv.swift || 0));
    this.mod.xp = (1 + 0.08 * (u.xp || 0));
    this.mod.magnet = 112 * (1 + 0.22 * (pv.magnet || 0));
    this.p.maxHp = Math.round(CFG.BASE_HP + 12 * (u.hp || 0) + (ch.mod.hp || 0) + 18 * (pv.vitality || 0));
    this.p.speed = this.mod.spd;
    if (fresh) this.p.hp = this.p.maxHp;
    else if (this.p.maxHp > hpBefore) this.p.hp += (this.p.maxHp - hpBefore);
    this.p.hp = Math.min(this.p.hp, this.p.maxHp);
  };

  Game.prototype.togglePause = function () {
    if (this.state === 'play') {
      this.state = 'pause'; this.joy.active = false;
      this.onState && this.onState('pause');
    } else if (this.state === 'pause') {
      this.state = 'play'; this._last = 0;
      this.onState && this.onState('play');
    }
  };

  Game.prototype.endRun = function (reason) {
    if (this.state === 'over') return;
    this.state = 'over';
    this.joy.active = false;
    var bonus = Math.floor(this.t / 4) + (reason === 'clear' ? 80 : 0);
    var earned = Math.floor(this.runCoins) + bonus;
    this.result = {
      reason: reason, time: this.t, kills: this.kills, level: this.level,
      coins: earned, pickupCoins: Math.floor(this.runCoins), bonus: bonus
    };
    NS.Audio.sfx(reason === 'clear' ? 'clear' : 'over');
    NS.Audio.stopBgm();
    this.onRunEnd && this.onRunEnd(this.result);
  };

  /* ───────────── 메인 루프 ───────────── */
  Game.prototype.loop = function (ts) {
    this._raf = requestAnimationFrame(this._loop);
    var now = ts / 1000;
    var dt = this._last ? now - this._last : 0.016;
    this._last = now;
    if (dt > 0.08) dt = 0.08;
    if (dt <= 0) dt = 0.001;

    // 실제 프레임 레이트 (클램프 전 실시간 기준)
    if (!this._fpsLast) this._fpsLast = ts;
    this._frames++;
    var realDt = (ts - this._fpsLast) / 1000;
    if (realDt >= 0.5) {
      this.fps = Math.round(this._frames / realDt);
      this._frames = 0; this._fpsLast = ts;
      this.onFps && this.onFps(this.fps);
    }
    this.frameMs = this.frameMs ? this.frameMs * 0.9 + (dt * 1000) * 0.1 : dt * 1000;

    if (this.state === 'play') this.update(dt);
    else if (this.state === 'idle' || this.state === 'over') this.updateIdle(dt);

    this.render(dt);
  };

  Game.prototype.updateIdle = function (dt) {
    this.t += 0;
    // 배경 먼지
    for (var i = 0; i < this.dust.length; i++) {
      var d = this.dust[i];
      d.x += d.vx * dt; d.y += d.vy * dt;
      if (d.x < -20) d.x = this.W + 20; if (d.x > this.W + 20) d.x = -20;
      if (d.y < -20) d.y = this.H + 20; if (d.y > this.H + 20) d.y = -20;
    }
  };

  /* ───────────── 업데이트 ───────────── */
  Game.prototype.update = function (dt) {
    this.t += dt;
    this.updatePlayer(dt);
    this.updateWeapons(dt);
    this.updateBullets(dt);
    this.updateBlades(dt);
    this.buildGrid();
    this.updateEnemies(dt);
    this.updateEnemyBullets(dt);
    this.updatePickups(dt);
    this.updateFx(dt);
    this.updateSpawn(dt);
    this.updateParticles(dt);
    this.updateCamera(dt);

    if (this.shake.mag > 0) {
      this.shake.mag = Math.max(0, this.shake.mag - dt * 26);
      if (!this.shakeOn) this.shake.mag = 0;
    }
    if (this.hurtFlash > 0) this.hurtFlash -= dt;
    if (this.lvFlash > 0) this.lvFlash -= dt;

    if (this.p.hp <= 0) this.endRun('dead');
    else if (this.t >= CFG.RUN_TIME) this.endRun('clear');
  };

  Game.prototype.updatePlayer = function (dt) {
    var p = this.p, mx = 0, my = 0, K = this.keys;
    if (this.joy.active) { mx = this.joy.dx; my = this.joy.dy; }
    if (K['w'] || K['arrowup']) my -= 1;
    if (K['s'] || K['arrowdown']) my += 1;
    if (K['a'] || K['arrowleft']) mx -= 1;
    if (K['d'] || K['arrowright']) mx += 1;
    var len = Math.hypot(mx, my);
    if (len > 1) { mx /= len; my /= len; }

    var tx = mx * p.speed, ty = my * p.speed;
    var k = Math.min(1, dt * 16);
    p.vx += (tx - p.vx) * k;
    p.vy += (ty - p.vy) * k;
    p.x += p.vx * dt; p.y += p.vy * dt;

    // 가장 가까운 적을 바라봄
    var near = this.nearestEnemy(p.x, p.y, 700);
    var moving = Math.hypot(p.vx, p.vy) > 12;
    var want = near ? Math.atan2(near.y - p.y, near.x - p.x) : (moving ? Math.atan2(p.vy, p.vx) : p.aim);
    p.aim += wrapAng(want - p.aim) * Math.min(1, dt * 9);

    if (p.invuln > 0) p.invuln -= dt;

    // 엔진 잔상
    p.trail -= dt;
    if (moving && p.trail <= 0) {
      p.trail = 0.045;
      this.addParticle(p.x - Math.cos(p.aim) * 8, p.y - Math.sin(p.aim) * 8,
        -p.vx * 0.12 + rnd(-16, 16), -p.vy * 0.12 + rnd(-16, 16), rnd(0.2, 0.42), rnd(1.6, 3.2), '#3ad7ff', 0.55);
    }
  };

  Game.prototype.nearestEnemy = function (x, y, maxD) {
    var best = null, bd = maxD * maxD, arr = this.enemies;
    for (var i = 0; i < arr.length; i++) {
      var e = arr[i]; if (e.dead) continue;
      var d = d2(x, y, e.x, e.y);
      if (d < bd) { bd = d; best = e; }
    }
    return best;
  };

  Game.prototype.nearestEnemies = function (n, maxD) {
    var p = this.p, arr = this.enemies, list = [], md = maxD * maxD;
    for (var i = 0; i < arr.length; i++) {
      var e = arr[i]; if (e.dead) continue;
      var d = d2(p.x, p.y, e.x, e.y);
      if (d < md) list.push({ e: e, d: d });
    }
    list.sort(function (a, b) { return a.d - b.d; });
    var out = [];
    for (var j = 0; j < Math.min(n, list.length); j++) out.push(list[j].e);
    return out;
  };

  /* ── 무기 ── */
  Game.prototype.updateWeapons = function (dt) {
    var p = this.p, self = this;
    this.orbAngle += dt * 2.7;

    for (var i = 0; i < this.weapons.length; i++) {
      var w = this.weapons[i], def = D.WEAPONS[w.id], st = def.stats(w.lvl);
      if (w.id === 'orbit') { this.updateOrbs(st); continue; }
      w.t -= dt;
      if (w.t > 0) continue;
      var fired = this.fire(w, st);
      var cd = st.cd * this.mod.cd;
      w.t = fired ? cd : Math.min(0.12, cd);
    }
  };

  Game.prototype.updateOrbs = function (st) {
    var p = this.p, arr = this.enemies, n = st.count;
    var R = st.radius;
    for (var k = 0; k < n; k++) {
      var a = this.orbAngle + (TAU / n) * k;
      var ox = p.x + Math.cos(a) * R, oy = p.y + Math.sin(a) * R;
      for (var i = 0; i < arr.length; i++) {
        var e = arr[i]; if (e.dead) continue;
        if (d2(ox, oy, e.x, e.y) < (e.r + 12) * (e.r + 12)) {
          var cd = e.cd && e.cd.orb;
          if (!cd || cd <= 0) {
            if (!e.cd) e.cd = {};
            e.cd.orb = st.tick;
            this.hitEnemy(e, st.dmg, { color: '#a98bff' });
          }
        }
      }
    }
  };

  Game.prototype.fire = function (w, st) {
    var p = this.p, self = this;
    switch (w.id) {
      case 'bolt': {
        var list = this.nearestEnemies(st.count, 520);
        if (!list.length) return false;
        for (var i = 0; i < st.count; i++) {
          var t = list[i % list.length];
          var a = Math.atan2(t.y - p.y, t.x - p.x) + rnd(-0.05, 0.05);
          this.bullets.push({
            x: p.x + Math.cos(a) * 14, y: p.y + Math.sin(a) * 14,
            vx: Math.cos(a) * 700, vy: Math.sin(a) * 700,
            r: 7, dmg: st.dmg, pierce: st.pierce, life: 1.1, color: '#5ff0ff',
            type: 'bolt', hit: {}, trail: []
          });
        }
        NS.Audio.sfx('shoot');
        return true;
      }
      case 'chain': {
        var start = this.nearestEnemy(p.x, p.y, 520);
        if (!start) return false;
        var pts = [{ x: p.x, y: p.y }], hitList = [], cur = start;
        for (var n = 0; n < st.targets && cur; n++) {
          pts.push({ x: cur.x, y: cur.y });
          hitList.push(cur);
          this.hitEnemy(cur, st.dmg, { color: '#ffe066' });
          // 다음 대상
          var next = null, nd = st.jump * st.jump;
          for (var i2 = 0; i2 < this.enemies.length; i2++) {
            var e2 = this.enemies[i2];
            if (e2.dead || hitList.indexOf(e2) >= 0) continue;
            var dd = d2(cur.x, cur.y, e2.x, e2.y);
            if (dd < nd) { nd = dd; next = e2; }
          }
          cur = next;
        }
        this.fx.push({ type: 'bolt', pts: pts, life: 0.18, max: 0.18 });
        NS.Audio.sfx('zap');
        return true;
      }
      case 'shock': {
        if (!this.nearestEnemy(p.x, p.y, st.radius + 40)) return false;
        this.fx.push({
          type: 'ring', x: p.x, y: p.y, r: 12, r1: st.radius, life: 0.46, max: 0.46,
          dmg: st.dmg, hit: {}, color: '#46f0ff'
        });
        NS.Audio.sfx('shock');
        if (this.shakeOn) this.shake.mag = Math.max(this.shake.mag, 3);
        return true;
      }
      case 'missile': {
        var list2 = this.nearestEnemies(st.count, 800);
        if (!list2.length) return false;
        for (var m = 0; m < st.count; m++) {
          var tt = list2[m % list2.length];
          var ang = Math.atan2(tt.y - p.y, tt.x - p.x) + rnd(-0.6, 0.6);
          this.bullets.push({
            x: p.x, y: p.y, vx: Math.cos(ang) * 280, vy: Math.sin(ang) * 280,
            r: 6, dmg: st.dmg, pierce: 1, life: 2.4, color: '#ff9a6b', aoe: st.aoe,
            type: 'missile', speed: 380, hit: {}
          });
        }
        NS.Audio.sfx('launch');
        return true;
      }
      case 'blade': {
        var list3 = this.nearestEnemies(st.count, 620);
        if (!list3.length) return false;
        for (var b = 0; b < st.count; b++) {
          var tb = list3[b % list3.length];
          var ab = Math.atan2(tb.y - p.y, tb.x - p.x) + (b - (st.count - 1) / 2) * 0.5;
          this.blades.push({
            x: p.x, y: p.y, a: ab, t: 0, phase: 1, dmg: st.dmg,
            range: st.range, speed: 560, r: 12, hit: {}, ret: 0, spin: rnd(0, TAU)
          });
        }
        NS.Audio.sfx('blade');
        return true;
      }
    }
    return false;
  };

  /* ── 탄 ── */
  Game.prototype.updateBullets = function (dt) {
    var arr = this.bullets;
    for (var i = arr.length - 1; i >= 0; i--) {
      var b = arr[i];
      b.life -= dt;
      if (b.type === 'missile') {
        var tgt = this.nearestEnemy(b.x, b.y, 620);
        if (tgt) {
          var want = Math.atan2(tgt.y - b.y, tgt.x - b.x);
          var cur = Math.atan2(b.vy, b.vx);
          cur += clamp(wrapAng(want - cur), -6.5 * dt, 6.5 * dt);
          var sp = Math.min(b.speed, Math.hypot(b.vx, b.vy) * (1 + dt * 1.6));
          b.vx = Math.cos(cur) * sp; b.vy = Math.sin(cur) * sp;
        }
        if (Math.random() < 0.6) {
          this.addParticle(b.x, b.y, rnd(-20, 20), rnd(-20, 20), rnd(0.2, 0.4), rnd(1.5, 3), '#ff9a6b', 0.6);
        }
      }
      b.x += b.vx * dt; b.y += b.vy * dt;

      // 적 충돌
      var hits = this.gridQuery(b.x, b.y, b.r + 30);
      for (var j = 0; j < hits.length; j++) {
        var e = hits[j];
        if (e.dead || b.hit[e.id]) continue;
        if (d2(b.x, b.y, e.x, e.y) < (e.r + b.r) * (e.r + b.r)) {
          b.hit[e.id] = 1;
          if (b.type === 'missile') {
            this.explode(b.x, b.y, b.aoe, b.dmg, '#ff9a6b');
            b.life = -1;
            break;
          }
          this.hitEnemy(e, b.dmg, { color: b.color });
          b.pierce--;
          if (b.pierce <= 0) { b.life = -1; break; }
        }
      }
      if (b.life <= 0 || Math.abs(b.x - this.p.x) > 1600 || Math.abs(b.y - this.p.y) > 1600) {
        if (b.type === 'missile' && b.life <= 0) this.explode(b.x, b.y, b.aoe, b.dmg * 0.55, '#ff9a6b');
        arr.splice(i, 1);
      }
    }
  };

  Game.prototype.explode = function (x, y, r, dmg, color) {
    var list = this.gridQuery(x, y, r + 30);
    for (var i = 0; i < list.length; i++) {
      var e = list[i]; if (e.dead) continue;
      if (d2(x, y, e.x, e.y) < (r + e.r) * (r + e.r)) this.hitEnemy(e, dmg, { color: color });
    }
    this.fx.push({ type: 'boom', x: x, y: y, r: r, life: 0.3, max: 0.3, color: color });
    for (var k = 0; k < 12; k++) {
      var a = rnd(0, TAU), sp = rnd(60, 300);
      this.addParticle(x, y, Math.cos(a) * sp, Math.sin(a) * sp, rnd(0.2, 0.5), rnd(2, 4.5), color, 0.9);
    }
    NS.Audio.sfx('boom');
    if (this.shakeOn) this.shake.mag = Math.max(this.shake.mag, 5);
  };

  Game.prototype.updateBlades = function (dt) {
    var arr = this.blades, p = this.p;
    for (var i = arr.length - 1; i >= 0; i--) {
      var b = arr[i];
      b.spin += dt * 22;
      if (b.phase === 1) {
        b.x += Math.cos(b.a) * b.speed * dt;
        b.y += Math.sin(b.a) * b.speed * dt;
        b.t += b.speed * dt;
        if (b.t >= b.range) { b.phase = 0; b.hit = {}; }
      } else {
        var ang = Math.atan2(p.y - b.y, p.x - b.x);
        b.x += Math.cos(ang) * b.speed * 1.15 * dt;
        b.y += Math.sin(ang) * b.speed * 1.15 * dt;
        if (d2(b.x, b.y, p.x, p.y) < 26 * 26) { arr.splice(i, 1); continue; }
      }
      var hits = this.gridQuery(b.x, b.y, b.r + 28);
      for (var j = 0; j < hits.length; j++) {
        var e = hits[j];
        if (e.dead || b.hit[e.id]) continue;
        if (d2(b.x, b.y, e.x, e.y) < (e.r + b.r) * (e.r + b.r)) {
          b.hit[e.id] = 1;
          this.hitEnemy(e, b.dmg, { color: '#b6ff3c' });
        }
      }
    }
  };

  /* ── 적 ── */
  Game.prototype.buildGrid = function () {
    var g = this.grid, cell = 80;
    g.clear();
    for (var i = 0; i < this.enemies.length; i++) {
      var e = this.enemies[i]; if (e.dead) continue;
      var k = ((e.x / cell) | 0) + ',' + ((e.y / cell) | 0);
      var b = g.get(k);
      if (b) b.push(e); else g.set(k, [e]);
    }
  };

  Game.prototype.gridQuery = function (x, y, r) {
    var g = this.grid, cell = 80, out = [];
    if (!g) return this.enemies;
    var x0 = ((x - r) / cell) | 0, x1 = ((x + r) / cell) | 0;
    var y0 = ((y - r) / cell) | 0, y1 = ((y + r) / cell) | 0;
    for (var cx = x0; cx <= x1; cx++) for (var cy = y0; cy <= y1; cy++) {
      var b = g.get(cx + ',' + cy);
      if (b) for (var i = 0; i < b.length; i++) out.push(b[i]);
    }
    return out;
  };

  Game.prototype.spawnEnemy = function (type, x, y, hpMul) {
    var base = D.ENEMIES[type];
    var e = {
      id: this.enemyId++, def: base, x: x, y: y, r: base.r,
      hp: base.hp * (base.boss ? 1 : hpMul), maxHp: base.hp * (base.boss ? 1 : hpMul),
      speed: base.speed, dmg: base.dmg, xp: base.xp, color: base.color,
      rot: rnd(0, TAU), flash: 0, cd: {}, dashT: 0, dashCd: rnd(1, 3), dead: false,
      shootT: 2, vx: 0, vy: 0, spawnFx: 0
    };
    if (base.boss) {
      e.hp = e.maxHp = base.hp * (1 + this.bossIdx * 0.35);
      this.boss = e;
      this.onBoss && this.onBoss(base.name, 1);
    }
    this.enemies.push(e);
    return e;
  };

  Game.prototype.spawnOne = function () {
    var p = this.p, t = this.t;
    var hw = this.W / 2 + rnd(16, 60), hh = this.H / 2 + rnd(16, 60);
    var side;
    // 달리는 방향 앞쪽에서 자주 등장 (도망쳐도 빈 화면이 되지 않게)
    if (Math.random() < 0.55) {
      if (Math.abs(p.vx) > Math.abs(p.vy)) side = p.vx > 0 ? 1 : 0;
      else side = p.vy > 0 ? 3 : 2;
    } else {
      side = Math.floor(rnd(0, 4));
    }
    var x, y;
    if (side === 0) { x = p.x - hw; y = p.y + rnd(-hh, hh); }
    else if (side === 1) { x = p.x + hw; y = p.y + rnd(-hh, hh); }
    else if (side === 2) { x = p.x + rnd(-hw, hw); y = p.y - hh; }
    else { x = p.x + rnd(-hw, hw); y = p.y + hh; }
    var roll = Math.random(), type = 'drone';
    if (t > 150) { if (roll < 0.28) type = 'tank'; else if (roll < 0.62) type = 'speeder'; }
    else if (t > 70) { if (roll < 0.14) type = 'tank'; else if (roll < 0.5) type = 'speeder'; }
    else if (t > 25) { if (roll < 0.34) type = 'speeder'; }
    var hpMul = 1 + t * 0.011;
    this.spawnEnemy(type, x, y, hpMul);
  };

  Game.prototype.updateSpawn = function (dt) {
    // 웨이브
    var wv = Math.floor(this.t / 30);
    if (wv > this.wave && this.t < CFG.RUN_TIME - 3) {
      this.wave = wv;
      if (wv > 0) {
        this.banner && this.banner('WAVE ' + (wv + 1));
        NS.Audio.sfx('wave');
        for (var i = 0; i < 3 + wv; i++) this.spawnOne();
      }
    }
    // 보스
    var times = [60, 120, 180, 240];
    if (this.bossIdx < times.length && this.t >= times[this.bossIdx] && !this.boss) {
      var kinds = ['sentinel', 'warden', 'sentinel', 'overlord'];
      var k = kinds[this.bossIdx];
      var a = rnd(0, TAU), R = Math.max(this.W, this.H) * 0.55;
      var b = this.spawnEnemy(k, this.p.x + Math.cos(a) * R, this.p.y + Math.sin(a) * R, 1);
      if (this.bossIdx === 2) { b.hp = b.maxHp = b.maxHp * 1.5; }
      this.onBoss && this.onBoss(b.def.name, 1);
      this.banner && this.banner(b.def.name, 'warning');
      NS.Audio.sfx('boss');
      if (this.shakeOn) this.shake.mag = 10;
      this.bossIdx++;
    }
    // 일반 스폰
    this.spawnT -= dt;
    if (this.spawnT <= 0 && this.enemies.length < CFG.MAX_ENEMIES) {
      var interval = Math.max(0.17, 0.55 - this.t * 0.0013);
      this.spawnT = interval * rnd(0.75, 1.25);
      var batch = 1 + Math.floor(this.t / 45);
      for (var n = 0; n < batch && this.enemies.length < CFG.MAX_ENEMIES; n++) this.spawnOne();
    }
    // 무리 스폰 (압박)
    this.clusterT -= dt;
    if (this.clusterT <= 0) {
      this.clusterT = rnd(8, 13);
      var base = rnd(0, TAU), rad = Math.max(this.W, this.H) * 0.46;
      var cnt = 3 + Math.min(4, Math.floor(this.t / 70));
      for (var q = 0; q < cnt; q++) {
        var a2 = base + (q - cnt / 2) * 0.2;
        this.spawnEnemy(this.t > 60 && Math.random() < 0.4 ? 'speeder' : 'drone',
          this.p.x + Math.cos(a2) * rad, this.p.y + Math.sin(a2) * rad, 1 + this.t * 0.011);
      }
    }
    // 화면 안쪽 잠입 스폰 (가운데가 벼지 않게)
    this.insideT -= dt;
    if (this.insideT <= 0) {
      this.insideT = rnd(2.2, 3.8);
      var ia = rnd(0, TAU), ir = rnd(200, 330);
      var ix = this.p.x + Math.cos(ia) * ir, iy = this.p.y + Math.sin(ia) * ir;
      var ie = this.spawnEnemy(this.t > 45 && Math.random() < 0.3 ? 'speeder' : 'drone', ix, iy, 1 + this.t * 0.011);
      ie.spawnFx = 0.45;
      var extra2 = 1 + (this.t > 90 ? 1 : 0);
      for (var q2 = 0; q2 < extra2; q2++) {
        this.spawnEnemy('drone', ix + rnd(-60, 60), iy + rnd(-60, 60), 1 + this.t * 0.011).spawnFx = 0.45;
      }
    }
  };

  Game.prototype.updateEnemies = function (dt) {
    var p = this.p, arr = this.enemies, cell = 80, g = this.grid;
    for (var i = arr.length - 1; i >= 0; i--) {
      var e = arr[i];
      if (e.dead) { arr.splice(i, 1); continue; }
      if (e.flash > 0) e.flash -= dt;
      if (e.spawnFx > 0) e.spawnFx -= dt;
      for (var key in e.cd) if (e.cd[key] > 0) e.cd[key] -= dt;

      var dx = p.x - e.x, dy = p.y - e.y;
      var dist = Math.hypot(dx, dy) || 1;
      var nx = dx / dist, ny = dy / dist;
      var sp = e.speed;
      if (dist > 520 && !e.def.boss) sp *= 1.55;

      if (e.def.dash) {
        e.dashCd -= dt;
        if (e.dashT > 0) { e.dashT -= dt; sp *= 2.15; }
        else if (e.dashCd <= 0 && dist < 330) { e.dashT = 0.5; e.dashCd = rnd(2.6, 4.2); }
      }
      if (e.def.key === 'sentinel' || e.def.key === 'warden' || e.def.key === 'overlord') {
        // 보스: 천천히 접근, 일정 간격 사격
        e.shootT -= dt;
        if (e.shootT <= 0 && dist < 900) {
          e.shootT = e.def.key === 'overlord' ? 1.9 : 2.6;
          var n = e.def.key === 'overlord' ? 10 : 7;
          for (var s = 0; s < n; s++) {
            var sa = (TAU / n) * s + rnd(0, 0.2);
            this.ebullets.push({
              x: e.x, y: e.y, vx: Math.cos(sa) * 165, vy: Math.sin(sa) * 165,
              r: 7, dmg: 11, life: 4.2, color: '#ff6bd6'
            });
          }
          NS.Audio.sfx('eshoot');
        }
        sp *= 0.9;
      }

      var tx = e.x + nx * sp * dt, ty = e.y + ny * sp * dt;

      // 분리(겹침 방지)
      var sep = 0;
      var x0 = ((e.x - 60) / cell) | 0, x1 = ((e.x + 60) / cell) | 0;
      var y0 = ((e.y - 60) / cell) | 0, y1 = ((e.y + 60) / cell) | 0;
      for (var cx = x0; cx <= x1; cx++) for (var cy = y0; cy <= y1; cy++) {
        var bucket = g.get(cx + ',' + cy);
        if (!bucket) continue;
        for (var j = 0; j < bucket.length; j++) {
          var o = bucket[j];
          if (o === e || o.dead) continue;
          var ox = e.x - o.x, oy = e.y - o.y;
          var md = e.r + o.r;
          var dd = ox * ox + oy * oy;
          if (dd < md * md && dd > 0.01) {
            var dl = Math.sqrt(dd);
            var push = (md - dl) / md * (o.def.boss ? 1.6 : 1);
            tx += (ox / dl) * push * 1.5;
            ty += (oy / dl) * push * 1.5;
            sep++;
            if (sep > 4) break;
          }
        }
      }

      e.x = tx; e.y = ty;
      e.rot += dt * (e.def.boss ? 0.6 : 1.4);

      // 플레이어 접촉
      if (dist < e.r + p.r) {
        if (p.invuln <= 0) this.hurtPlayer(e.dmg);
        // 밀어내기
        e.x -= nx * 26; e.y -= ny * 26;
      }
      // 너무 멀면 제거
      if (dist > 1500 && !e.def.boss) { arr.splice(i, 1); continue; }
    }
  };

  Game.prototype.updateEnemyBullets = function (dt) {
    var arr = this.ebullets, p = this.p;
    for (var i = arr.length - 1; i >= 0; i--) {
      var b = arr[i];
      b.x += b.vx * dt; b.y += b.vy * dt; b.life -= dt;
      if (d2(b.x, b.y, p.x, p.y) < (b.r + p.r) * (b.r + p.r)) {
        if (p.invuln <= 0) this.hurtPlayer(b.dmg);
        arr.splice(i, 1); continue;
      }
      if (b.life <= 0) arr.splice(i, 1);
    }
  };

  Game.prototype.hurtPlayer = function (dmg) {
    var p = this.p;
    p.hp -= dmg; p.invuln = 0.85;
    this.hurtFlash = 0.35;
    if (this.shakeOn) this.shake.mag = Math.max(this.shake.mag, 7);
    NS.Audio.sfx('hurt');
    this.addText(p.x, p.y - 20, '-' + Math.round(dmg), { color: '#ff4d6d', size: 15 });
    for (var i = 0; i < 8; i++) {
      var a = rnd(0, TAU), sp = rnd(50, 200);
      this.addParticle(p.x, p.y, Math.cos(a) * sp, Math.sin(a) * sp, rnd(0.2, 0.4), rnd(2, 4), '#ff4d6d', 0.9);
    }
    var fl = document.getElementById('flash');
    if (fl) { fl.classList.add('on'); setTimeout(function () { fl.classList.remove('on'); }, 130); }
  };

  Game.prototype.hitEnemy = function (e, dmg, opt) {
    if (e.dead) return;
    var crit = Math.random() < 0.09;
    var d = dmg * this.mod.dmg * (crit ? 1.9 : 1);
    e.hp -= d;
    e.flash = 0.1;
    this.addText(e.x + rnd(-6, 6), e.y - e.r * 0.6, Math.round(d), {
      color: crit ? '#ffe066' : (opt && opt.color) || '#ffffff',
      size: crit ? 15 : 11, crit: crit
    });
    if (Math.random() < 0.7) {
      var a = rnd(0, TAU), sp = rnd(40, 180);
      this.addParticle(e.x, e.y, Math.cos(a) * sp, Math.sin(a) * sp, rnd(0.12, 0.3), rnd(1.5, 3), opt && opt.color || '#fff', 0.9);
    }
    NS.Audio.sfx('hit');
    if (e.hp <= 0) this.killEnemy(e);
  };

  Game.prototype.killEnemy = function (e) {
    if (e.dead) return;
    e.dead = true;
    this.kills++;
    var n = Math.min(5, 1 + Math.floor(e.def.xp / 2));
    for (var i = 0; i < n; i++) {
      this.gems.push({
        x: e.x + rnd(-10, 10), y: e.y + rnd(-10, 10),
        val: Math.max(1, Math.round(e.def.xp / n)), vx: rnd(-40, 40), vy: rnd(-40, 40),
        r: 5, life: 0, pull: false
      });
    }
    if (Math.random() < e.def.coin) {
      this.coins.push({ x: e.x, y: e.y, val: e.def.coinVal, vx: rnd(-30, 30), vy: rnd(-30, 30), r: 7, life: 0, pull: false });
    }
    var cnt = e.def.boss ? 34 : 8;
    for (var k = 0; k < cnt; k++) {
      var a = rnd(0, TAU), sp = rnd(50, e.def.boss ? 420 : 220);
      this.addParticle(e.x, e.y, Math.cos(a) * sp, Math.sin(a) * sp,
        rnd(0.25, e.def.boss ? 1 : 0.6), rnd(2, e.def.boss ? 6 : 4), e.def.color, 1);
    }
    this.fx.push({ type: 'dead', x: e.x, y: e.y, r: e.r, life: 0.32, max: 0.32, color: e.def.color });
    NS.Audio.sfx(e.def.boss ? 'bossdie' : 'kill');
    if (this.shakeOn && (e.def.boss || e.r > 20)) this.shake.mag = Math.max(this.shake.mag, e.def.boss ? 14 : 3);
    if (e.def.boss) {
      this.boss = null;
      this.onBoss && this.onBoss(null, 0);
      this.banner && this.banner('BREAK', 'down');
      // 보스 코인 다량
      for (var c = 0; c < 6; c++) {
        this.coins.push({ x: e.x + rnd(-30, 30), y: e.y + rnd(-30, 30), val: Math.round(e.def.coinVal / 3), vx: rnd(-60, 60), vy: rnd(-60, 60), r: 8, life: 0, pull: false });
      }
    }
  };

  /* ── 픽업 ── */
  Game.prototype.updatePickups = function (dt) {
    var p = this.p, mag = this.mod.magnet, i;
    for (i = this.gems.length - 1; i >= 0; i--) {
      var g = this.gems[i];
      g.life += dt;
      var d = Math.hypot(p.x - g.x, p.y - g.y);
      if (g.life > 2.2) g.pull = true;
      if (d < mag || g.pull) {
        g.pull = true;
        g.sp = Math.min(1000, (g.sp || 260) + dt * 1100);
        var a = Math.atan2(p.y - g.y, p.x - g.x);
        g.x += Math.cos(a) * g.sp * dt; g.y += Math.sin(a) * g.sp * dt;
      } else {
        g.x += g.vx * dt; g.y += g.vy * dt;
        g.vx *= 0.9; g.vy *= 0.9;
      }
      if (d < 22) {
        this.xp += g.val * this.mod.xp;
        this.gems.splice(i, 1);
        NS.Audio.sfx('pickup');
        this.checkLevel();
      }
    }
    for (i = this.coins.length - 1; i >= 0; i--) {
      var c = this.coins[i];
      c.life += dt;
      var dc = Math.hypot(p.x - c.x, p.y - c.y);
      if (dc < 320 || c.pull) {
        c.pull = true;
        c.sp = Math.min(1000, (c.sp || 300) + dt * 1100);
        var ac = Math.atan2(p.y - c.y, p.x - c.x);
        c.x += Math.cos(ac) * c.sp * dt; c.y += Math.sin(ac) * c.sp * dt;
      } else {
        c.x += c.vx * dt; c.y += c.vy * dt; c.vx *= 0.9; c.vy *= 0.9;
      }
      if (dc < 24) {
        this.runCoins += c.val;
        this.coins.splice(i, 1);
        NS.Audio.sfx('coin');
        this.addText(p.x, p.y - 26, '+' + c.val, { color: '#ffd166', size: 11 });
      }
    }
  };

  Game.prototype.checkLevel = function () {
    if (this.xp >= this.xpNext) {
      this.xp -= this.xpNext;
      this.level++;
      this.xpNext = D.xpForLevel(this.level);
      this.pendingLevels++;
      this.lvFlash = 0.5;
      NS.Audio.sfx('levelup');
      for (var i = 0; i < 14; i++) {
        var a = rnd(0, TAU), sp = rnd(60, 240);
        this.addParticle(this.p.x, this.p.y, Math.cos(a) * sp, Math.sin(a) * sp, rnd(0.3, 0.7), rnd(2, 4), '#46f0ff', 1);
      }
    }
    if (this.pendingLevels > 0 && this.state === 'play') this.openLevelUp();
  };

  Game.prototype.buildChoices = function () {
    var pool = [], self = this;
    var owned = {};
    for (var i = 0; i < this.weapons.length; i++) owned[this.weapons[i].id] = this.weapons[i];

    // 신규 무기
    if (this.weapons.length < CFG.MAX_WEAPONS) {
      for (var k = 0; k < D.WEAPON_ORDER.length; k++) {
        var id = D.WEAPON_ORDER[k];
        if (owned[id]) continue;
        var def = D.WEAPONS[id];
        pool.push({
          kind: 'newWeapon', id: id, w: 90, color: def.color, icon: def.icon,
          name: def.name, badge: '신규 무기', desc: def.desc
        });
      }
    }
    // 무기 강화
    for (var j = 0; j < this.weapons.length; j++) {
      var w = this.weapons[j], wd = D.WEAPONS[w.id];
      if (w.lvl >= wd.max) continue;
      pool.push({
        kind: 'weapon', id: w.id, w: 92, color: wd.color, icon: wd.icon,
        name: wd.name, badge: 'Lv.' + w.lvl + ' → ' + (w.lvl + 1),
        desc: D.upgradeText(wd, w.lvl)
      });
    }
    // 패시브
    for (var m = 0; m < D.PASSIVE_ORDER.length; m++) {
      var pid = D.PASSIVE_ORDER[m], pdef = D.PASSIVES[pid];
      var lv = this.passives[pid] || 0;
      if (lv >= pdef.max) continue;
      pool.push({
        kind: 'passive', id: pid, w: 72, color: pdef.color, icon: pdef.icon,
        name: pdef.name, badge: lv === 0 ? '패시브' : 'Lv.' + lv + ' → ' + (lv + 1),
        desc: pdef.desc
      });
    }
    // 회복 / 코인
    if (this.p.hp < this.p.maxHp * 0.65) {
      pool.push({ kind: 'heal', id: 'heal', w: 55, color: '#ff4d6d', icon: '✚', name: '응급 수리', badge: '회복', desc: '체력을 최대치의 40% 회복합니다.' });
    }
    pool.push({ kind: 'coin', id: 'coin', w: 26, color: '#ffd166', icon: '◈', name: '보너스 코인', badge: '+15', desc: '코인 15개를 즉시 획득합니다.' });

    var out = [], used = {};
    for (var n = 0; n < 3 && pool.length; n++) {
      var total = 0;
      for (var q = 0; q < pool.length; q++) if (!used[pool[q].kind + pool[q].id]) total += pool[q].w;
      var roll = Math.random() * total, pick = null;
      for (var r = 0; r < pool.length; r++) {
        var it = pool[r];
        if (used[it.kind + it.id]) continue;
        roll -= it.w;
        if (roll <= 0) { pick = it; break; }
      }
      if (!pick) continue;
      used[pick.kind + pick.id] = 1;
      out.push(pick);
    }
    // 3장 미만이면 중복 허용 보충
    var guard = 0;
    while (out.length < 3 && guard++ < 20) {
      var extra = pool[Math.floor(Math.random() * pool.length)];
      if (!extra) break;
      out.push({ kind: extra.kind, id: extra.id, color: extra.color, icon: extra.icon, name: extra.name, badge: extra.badge, desc: extra.desc });
    }
    return out;
  };

  Game.prototype.openLevelUp = function () {
    if (this.state !== 'play') return;
    this.state = 'levelup';
    this.joy.active = false;
    this.choices = this.buildChoices();
    this.onLevelUp && this.onLevelUp(this.choices, this.level);
  };

  Game.prototype.applyChoice = function (choice) {
    if (!choice) return;
    if (choice.kind === 'newWeapon') {
      this.weapons.push({ id: choice.id, lvl: 1, t: 0.2 });
    } else if (choice.kind === 'weapon') {
      for (var i = 0; i < this.weapons.length; i++) {
        if (this.weapons[i].id === choice.id) { this.weapons[i].lvl++; break; }
      }
    } else if (choice.kind === 'passive') {
      this.passives[choice.id] = (this.passives[choice.id] || 0) + 1;
      this.recalc(false);
    } else if (choice.kind === 'heal') {
      this.p.hp = Math.min(this.p.maxHp, this.p.hp + this.p.maxHp * 0.4);
    } else if (choice.kind === 'coin') {
      this.runCoins += 15;
    }
    this.pendingLevels = Math.max(0, this.pendingLevels - 1);
    this.xp = Math.max(0, this.xp);
    NS.Audio.sfx('select');
    this.choices = null;
    if (this.pendingLevels > 0) {
      this.state = 'play';
      this.openLevelUp();
    } else {
      this.state = 'play';
      this._last = 0;
      this.onState && this.onState('play');
    }
  };

  /* ── 파티클/텍스트/이펙트 ── */
  Game.prototype.addParticle = function (x, y, vx, vy, life, size, color, alpha) {
    if (this.parts.length > 460) return;
    this.parts.push({ x: x, y: y, vx: vx, vy: vy, life: life, max: life, size: size, color: color, a: alpha == null ? 1 : alpha });
  };

  Game.prototype.addText = function (x, y, txt, opt) {
    if (this.texts.length > 46) this.texts.shift();
    this.texts.push({
      x: x, y: y, txt: txt, life: 0.62, max: 0.62,
      color: (opt && opt.color) || '#fff', size: (opt && opt.size) || 12, crit: !!(opt && opt.crit),
      vx: rnd(-14, 14), vy: -46
    });
  };

  Game.prototype.updateParticles = function (dt) {
    var i;
    for (i = this.parts.length - 1; i >= 0; i--) {
      var p = this.parts[i];
      p.life -= dt;
      if (p.life <= 0) { this.parts.splice(i, 1); continue; }
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.vx *= 0.94; p.vy *= 0.94;
    }
    for (i = this.texts.length - 1; i >= 0; i--) {
      var t = this.texts[i];
      t.life -= dt;
      if (t.life <= 0) { this.texts.splice(i, 1); continue; }
      t.y += t.vy * dt; t.vy *= 0.9; t.x += t.vx * dt;
    }
    for (i = this.enemies.length - 1; i >= 0; i--) if (this.enemies[i].dead) this.enemies.splice(i, 1);
  };

  Game.prototype.updateFx = function (dt) {
    var p = this.p;
    for (var i = this.fx.length - 1; i >= 0; i--) {
      var f = this.fx[i];
      f.life -= dt;
      if (f.type === 'ring') {
        var prog = 1 - f.life / f.max;
        f.r = lerp(12, f.r1, prog);
        var list = this.gridQuery(f.x, f.y, f.r + 24);
        for (var j = 0; j < list.length; j++) {
          var e = list[j];
          if (e.dead || f.hit[e.id]) continue;
          var dd = Math.hypot(e.x - f.x, e.y - f.y);
          if (Math.abs(dd - f.r) < e.r + 15) {
            f.hit[e.id] = 1;
            this.hitEnemy(e, f.dmg, { color: f.color });
            var a = Math.atan2(e.y - f.y, e.x - f.x);
            e.x += Math.cos(a) * 16; e.y += Math.sin(a) * 16;
          }
        }
      }
      if (f.life <= 0) this.fx.splice(i, 1);
    }
  };

  Game.prototype.updateCamera = function (dt) {
    var p = this.p;
    var k = Math.min(1, dt * 7);
    this.cam.x += (p.x + p.vx * 0.12 - this.cam.x) * k;
    this.cam.y += (p.y + p.vy * 0.12 - this.cam.y) * k;
    if (this.shake.mag > 0) {
      this.shake.x = rnd(-1, 1) * this.shake.mag;
      this.shake.y = rnd(-1, 1) * this.shake.mag;
    } else { this.shake.x = 0; this.shake.y = 0; }
  };

  Game.prototype.banner = function (text, kind) {
    var b = document.getElementById('banner');
    if (!b) return;
    b.textContent = text;
    b.classList.remove('show');
    void b.offsetWidth;
    b.classList.add('show');
  };

  /* ───────────── 렌더 ───────────── */
  Game.prototype.render = function (dt) {
    var c = this.ctx, W = this.W, H = this.H;
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    var camx = this.cam.x + this.shake.x, camy = this.cam.y + this.shake.y;
    var ox = W / 2 - camx, oy = H / 2 - camy;
    this.ox = ox; this.oy = oy;

    this.drawBackground(c, W, H, camx, camy);

    if (this.state !== 'idle') {
      this.drawGems(c, ox, oy, W, H);
      this.drawCoins(c, ox, oy, W, H);
      this.drawFx(c, ox, oy);
      this.drawEnemies(c, ox, oy, W, H);
      this.drawBullets(c, ox, oy);
      this.drawBlades(c, ox, oy);
      this.drawPlayer(c, ox, oy);
      this.drawParticles(c, ox, oy);
      this.drawTexts(c, ox, oy);
    }
    this.drawJoystick(c);
    this.drawOverlayVignette(c, W, H);
  };

  Game.prototype.drawBackground = function (c, W, H, camx, camy) {
    if (!this.bgCache || this.bgCache.w !== W || this.bgCache.h !== H) this.buildBgCache(W, H);
    c.drawImage(this.bgCache.cv, 0, 0, W, H);

    // 그리드 (카메라를 따라 흐름)
    var step = 74;
    var wl = camx - W / 2, wt = camy - H / 2;
    var x0 = Math.floor(wl / step) * step, y0 = Math.floor(wt / step) * step;
    c.lineWidth = 1;
    c.strokeStyle = 'rgba(70,240,255,0.045)';
    c.beginPath();
    for (var gx = x0; gx <= camx + W / 2 + step; gx += step) {
      var sx1 = Math.round(gx - camx + W / 2);
      c.moveTo(sx1 + 0.5, 0); c.lineTo(sx1 + 0.5, H);
    }
    for (var gy = y0; gy <= camy + H / 2 + step; gy += step) {
      var sy1 = Math.round(gy - camy + H / 2);
      c.moveTo(0, sy1 + 0.5); c.lineTo(W, sy1 + 0.5);
    }
    c.stroke();

    // 주요 격자
    var big = step * 4;
    var bx0 = Math.floor(wl / big) * big, by0 = Math.floor(wt / big) * big;
    c.strokeStyle = 'rgba(70,240,255,0.10)';
    c.beginPath();
    for (var bx = bx0; bx <= camx + W / 2 + big; bx += big) {
      var sxb = Math.round(bx - camx + W / 2);
      c.moveTo(sxb + 0.5, 0); c.lineTo(sxb + 0.5, H);
    }
    for (var by = by0; by <= camy + H / 2 + big; by += big) {
      var syb = Math.round(by - camy + H / 2);
      c.moveTo(0, syb + 0.5); c.lineTo(W, syb + 0.5);
    }
    c.stroke();
  };

  Game.prototype.buildBgCache = function (W, H) {
    var cv = document.createElement('canvas');
    cv.width = Math.max(1, W); cv.height = Math.max(1, H);
    var g = cv.getContext('2d');
    var grd = g.createLinearGradient(0, 0, W * 0.4, H);
    grd.addColorStop(0, '#08021a');
    grd.addColorStop(0.55, '#05010f');
    grd.addColorStop(1, '#0a0320');
    g.fillStyle = grd;
    g.fillRect(0, 0, W, H);
    var t = performance.now() * 0.00004 + 0.8;
    g.globalCompositeOperation = 'lighter';
    var g1 = g.createRadialGradient(W * (0.3 + Math.sin(t) * 0.05), H * 0.25, 10, W * 0.3, H * 0.25, W * 0.8);
    g1.addColorStop(0, 'rgba(70,0,140,0.30)');
    g1.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = g1; g.fillRect(0, 0, W, H);
    var g2 = g.createRadialGradient(W * 0.8, H * 0.78, 10, W * 0.8, H * 0.78, W * 0.75);
    g2.addColorStop(0, 'rgba(0,120,160,0.18)');
    g2.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = g2; g.fillRect(0, 0, W, H);
    this.bgCache = { cv: cv, w: W, h: H };
  };

  /* 색상별 글로우 스프라이트 캐시 */
  var glowCache = {};
  function glowSprite(color) {
    if (glowCache[color]) return glowCache[color];
    var S = 64, cv = document.createElement('canvas');
    cv.width = S; cv.height = S;
    var g = cv.getContext('2d');
    var rg = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
    rg.addColorStop(0, color);
    rg.addColorStop(0.35, color.replace(/rgba\(([^)]+)\)/, function (m, inner) {
      var p = inner.split(','); return 'rgba(' + p[0] + ',' + p[1] + ',' + p[2] + ',0.45)';
    }));
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = rg; g.beginPath(); g.arc(S / 2, S / 2, S / 2, 0, Math.PI * 2); g.fill();
    glowCache[color] = cv;
    return cv;
  }
  function drawGlow(c, spr, x, y, r, alpha) {
    c.globalAlpha = alpha == null ? 1 : alpha;
    c.drawImage(spr, x - r, y - r, r * 2, r * 2);
    c.globalAlpha = 1;
  }

  Game.prototype.drawPlayer = function (c, ox, oy) {
    var p = this.p, x = p.x + ox, y = p.y + oy;
    c.save();
    c.translate(x, y);
    // 오라
    c.globalCompositeOperation = 'lighter';
    drawGlow(c, glowSprite('rgba(70,240,255,1)'), 0, 0, 44, 0.75);
    c.globalCompositeOperation = 'source-over';

    var blink = p.invuln > 0 && Math.floor(p.invuln * 20) % 2 === 0;
    c.rotate(p.aim + Math.PI / 2);
    c.globalAlpha = blink ? 0.45 : 1;
    // 기체
    c.beginPath();
    c.moveTo(0, -17); c.lineTo(11, 12); c.lineTo(0, 6); c.lineTo(-11, 12);
    c.closePath();
    var bg = c.createLinearGradient(0, -17, 0, 12);
    bg.addColorStop(0, '#e9ffff');
    bg.addColorStop(0.5, '#46f0ff');
    bg.addColorStop(1, '#1a6fa8');
    c.fillStyle = bg;
    c.fill();
    c.lineWidth = 1.6; c.strokeStyle = '#d6fbff'; c.stroke();
    // 코어
    c.beginPath(); c.arc(0, 1, 2.6, 0, TAU); c.fillStyle = '#fff'; c.fill();
    c.globalAlpha = 1;
    c.restore();

    // 회전 오브
    for (var i = 0; i < this.weapons.length; i++) {
      var w = this.weapons[i];
      if (w.id !== 'orbit') continue;
      var st = D.WEAPONS.orbit.stats(w.lvl);
      var n = st.count;
      for (var k = 0; k < n; k++) {
        var a = this.orbAngle + (TAU / n) * k;
        var ox2 = p.x + Math.cos(a) * st.radius + ox;
        var oy2 = p.y + Math.sin(a) * st.radius + oy;
        c.save();
        c.globalCompositeOperation = 'lighter';
        drawGlow(c, glowSprite('rgba(190,150,255,1)'), ox2, oy2, 19, 0.95);
        c.fillStyle = '#e8dcff';
        c.beginPath(); c.arc(ox2, oy2, 3.6, 0, TAU); c.fill();
        c.restore();
      }
      // 궤도 링
      c.beginPath();
      c.arc(x, y, st.radius, 0, TAU);
      c.strokeStyle = 'rgba(139,92,255,0.18)'; c.lineWidth = 1; c.stroke();
    }
  };

  function rgbaFromHex(hex, a) {
    var h = hex.replace('#', '');
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    var n = parseInt(h, 16);
    return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')';
  }

  Game.prototype.drawEnemies = function (c, ox, oy, W, H) {
    var arr = this.enemies;
    for (var i = 0; i < arr.length; i++) {
      var e = arr[i];
      if (e.dead) continue;
      var x = e.x + ox, y = e.y + oy;
      if (x < -80 || x > W + 80 || y < -80 || y > H + 80) continue;
      var flash = e.flash > 0;
      c.save();
      c.translate(x, y);
      c.rotate(e.rot);
      var col = flash ? '#ffffff' : e.color;
      c.beginPath();
      var n = e.def.shape, r = e.r;
      for (var k = 0; k < n; k++) {
        var a = (TAU / n) * k - Math.PI / 2;
        var rr = (e.def.boss && k % 2 === 0) ? r * 1.18 : r;
        var px = Math.cos(a) * rr, py = Math.sin(a) * rr;
        if (k === 0) c.moveTo(px, py); else c.lineTo(px, py);
      }
      c.closePath();
      if (flash) {
        c.fillStyle = 'rgba(255,255,255,0.92)';
      } else {
        c.fillStyle = rgbaFromHex(e.color, e.def.boss ? 0.3 : 0.2);
      }
      c.fill();
      c.lineWidth = e.def.boss ? 3.2 : 2;
      c.strokeStyle = col;
      c.stroke();
      if (e.def.boss) {
        c.beginPath(); c.arc(0, 0, r * 0.45, 0, TAU);
        c.strokeStyle = col; c.lineWidth = 1.5; c.stroke();
      }
      // 눈
      c.globalCompositeOperation = 'lighter';
      c.beginPath(); c.arc(0, 0, Math.max(2, r * 0.2), 0, TAU);
      c.fillStyle = col; c.fill();
      c.restore();

      // 글로우 (형태 뒤에 네온 번짐)
      c.save();
      c.globalCompositeOperation = 'lighter';
      drawGlow(c, glowSprite(rgbaFromHex(e.color, 1)), x, y, e.r * (e.def.boss ? 3.2 : 2.3), flash ? 0.9 : 0.42);
      if (e.spawnFx > 0) {
        c.globalAlpha = Math.min(1, e.spawnFx * 2.2);
        c.strokeStyle = e.color; c.lineWidth = 2;
        c.beginPath(); c.arc(x, y, e.r + (1 - e.spawnFx / 0.45) * 34, 0, TAU); c.stroke();
        c.globalAlpha = 1;
      }
      c.restore();

      // 탱커 체력바
      if (e.maxHp > 60 && !e.def.boss && e.hp < e.maxHp) {
        var bw = e.r * 2;
        c.fillStyle = 'rgba(0,0,0,0.5)';
        c.fillRect(x - bw / 2, y - e.r - 9, bw, 3);
        c.fillStyle = e.color;
        c.fillRect(x - bw / 2, y - e.r - 9, bw * (e.hp / e.maxHp), 3);
      }
    }
  };

  Game.prototype.drawBullets = function (c, ox, oy) {
    var arr = this.bullets;
    c.save();
    c.globalCompositeOperation = 'lighter';
    for (var i = 0; i < arr.length; i++) {
      var b = arr[i], x = b.x + ox, y = b.y + oy;
      if (b.type === 'bolt') {
        c.strokeStyle = 'rgba(120,240,255,0.75)';
        c.lineWidth = 4;
        c.beginPath();
        c.moveTo(x, y);
        c.lineTo(x - b.vx * 0.014, y - b.vy * 0.014);
        c.stroke();
        c.strokeStyle = '#eaffff'; c.lineWidth = 1.6;
        c.beginPath(); c.moveTo(x, y); c.lineTo(x - b.vx * 0.014, y - b.vy * 0.014); c.stroke();
      } else {
        c.fillStyle = 'rgba(255,140,90,0.9)';
        c.beginPath(); c.arc(x, y, b.r, 0, TAU); c.fill();
        c.fillStyle = '#fff6ef';
        c.beginPath(); c.arc(x, y, b.r * 0.4, 0, TAU); c.fill();
      }
    }
    // 적탄
    var eb = this.ebullets;
    var ebSpr = glowSprite('rgba(255,150,230,1)');
    for (var j = 0; j < eb.length; j++) {
      var e2 = eb[j], ex = e2.x + ox, ey = e2.y + oy;
      drawGlow(c, ebSpr, ex, ey, 14, 0.95);
      c.fillStyle = '#ffd9f4';
      c.beginPath(); c.arc(ex, ey, 3, 0, TAU); c.fill();
    }
    c.restore();
  };

  Game.prototype.drawBlades = function (c, ox, oy) {
    var arr = this.blades;
    for (var i = 0; i < arr.length; i++) {
      var b = arr[i], x = b.x + ox, y = b.y + oy;
      c.save();
      c.translate(x, y);
      c.rotate(b.spin);
      c.beginPath();
      c.moveTo(0, -14); c.lineTo(5, 0); c.lineTo(0, 14); c.lineTo(-5, 0);
      c.closePath();
      c.fillStyle = '#b6ff3c';
      c.globalAlpha = 0.9;
      c.fill();
      c.globalAlpha = 1;
      c.strokeStyle = '#eaffc4'; c.lineWidth = 1.4; c.stroke();
      c.restore();
    }
  };

  Game.prototype.drawGems = function (c, ox, oy, W, H) {
    var arr = this.gems;
    c.save();
    c.globalCompositeOperation = 'lighter';
    var pulse = 0.7 + Math.sin(performance.now() * 0.006) * 0.3;
    for (var i = 0; i < arr.length; i++) {
      var g = arr[i], x = g.x + ox, y = g.y + oy;
      if (x < -30 || x > W + 30 || y < -30 || y > H + 30) continue;
      c.beginPath();
      c.moveTo(x, y - 5); c.lineTo(x + 4, y); c.lineTo(x, y + 5); c.lineTo(x - 4, y);
      c.closePath();
      c.fillStyle = 'rgba(120,240,255,' + (0.55 + pulse * 0.35) + ')';
      c.fill();
    }
    c.restore();
  };

  Game.prototype.drawCoins = function (c, ox, oy, W, H) {
    var arr = this.coins;
    c.save();
    c.globalCompositeOperation = 'lighter';
    var cspr = glowSprite('rgba(255,209,102,1)');
    for (var i = 0; i < arr.length; i++) {
      var g = arr[i], x = g.x + ox, y = g.y + oy;
      if (x < -30 || x > W + 30 || y < -30 || y > H + 30) continue;
      drawGlow(c, cspr, x, y, 16, 0.9);
      c.fillStyle = '#fff2c4';
      c.beginPath(); c.arc(x, y, 3.4, 0, TAU); c.fill();
    }
    c.restore();
  };

  Game.prototype.drawParticles = function (c, ox, oy) {
    var arr = this.parts;
    c.save();
    c.globalCompositeOperation = 'lighter';
    for (var i = 0; i < arr.length; i++) {
      var p = arr[i];
      var a = Math.max(0, p.life / p.max) * p.a;
      c.globalAlpha = a;
      c.fillStyle = p.color;
      var s = p.size * (0.4 + a * 0.8);
      c.fillRect(p.x + ox - s / 2, p.y + oy - s / 2, s, s);
    }
    c.globalAlpha = 1;
    c.restore();
  };

  Game.prototype.drawTexts = function (c, ox, oy) {
    var arr = this.texts;
    c.save();
    c.textAlign = 'center';
    for (var i = 0; i < arr.length; i++) {
      var t = arr[i];
      var a = Math.min(1, t.life / t.max * 1.8);
      c.globalAlpha = a;
      c.font = '900 ' + t.size + 'px -apple-system,system-ui,"Apple SD Gothic Neo",sans-serif';
      c.fillStyle = 'rgba(0,0,0,0.55)';
      c.fillText(t.txt, t.x + ox + 1, t.y + oy + 1);
      c.fillStyle = t.color;
      c.fillText(t.txt, t.x + ox, t.y + oy);
    }
    c.globalAlpha = 1;
    c.restore();
  };

  Game.prototype.drawFx = function (c, ox, oy) {
    var arr = this.fx;
    c.save();
    c.globalCompositeOperation = 'lighter';
    for (var i = 0; i < arr.length; i++) {
      var f = arr[i], a = f.life / f.max;
      if (f.type === 'bolt') {
        c.globalAlpha = Math.min(1, a * 1.6);
        for (var pass = 0; pass < 2; pass++) {
          c.lineWidth = pass === 0 ? 7 : 2;
          c.strokeStyle = pass === 0 ? 'rgba(255,224,102,0.35)' : '#fffbe6';
          c.beginPath();
          for (var k = 0; k < f.pts.length - 1; k++) {
            var p1 = f.pts[k], p2 = f.pts[k + 1];
            c.moveTo(p1.x + ox, p1.y + oy);
            var segs = 4;
            for (var s = 1; s <= segs; s++) {
              var tt = s / segs;
              var jx = s === segs ? 0 : rnd(-7, 7), jy = s === segs ? 0 : rnd(-7, 7);
              c.lineTo(lerp(p1.x, p2.x, tt) + ox + jx, lerp(p1.y, p2.y, tt) + oy + jy);
            }
          }
          c.stroke();
        }
        c.globalAlpha = 1;
      } else if (f.type === 'ring' || f.type === 'boom' || f.type === 'dead') {
        var rr = f.type === 'ring' ? f.r : lerp(f.r * 0.4, f.r * 1.5, 1 - a);
        c.globalAlpha = a * (f.type === 'ring' ? 0.85 : 0.7);
        c.strokeStyle = f.color || '#46f0ff';
        c.lineWidth = f.type === 'ring' ? 3 + a * 3 : 2 + a * 4;
        c.beginPath(); c.arc(f.x + ox, f.y + oy, Math.max(1, rr), 0, TAU); c.stroke();
        if (f.type === 'boom') {
          c.globalAlpha = a * 0.35;
          c.fillStyle = f.color;
          c.beginPath(); c.arc(f.x + ox, f.y + oy, rr * 0.8, 0, TAU); c.fill();
        }
        c.globalAlpha = 1;
      }
    }
    c.restore();
  };

  Game.prototype.drawJoystick = function (c) {
    if (!this.joy.active) return;
    var j = this.joy, ox = j.ox, oy = j.oy;
    var dx = j.dx * 56, dy = j.dy * 56;
    c.save();
    c.globalCompositeOperation = 'lighter';
    c.strokeStyle = 'rgba(70,240,255,0.35)';
    c.lineWidth = 2;
    c.beginPath(); c.arc(ox, oy, 58, 0, TAU); c.stroke();
    c.strokeStyle = 'rgba(70,240,255,0.16)';
    c.beginPath(); c.arc(ox, oy, 44, 0, TAU); c.stroke();
    var g = glowSprite('rgba(180,250,255,1)');
    c.globalCompositeOperation = 'lighter';
    drawGlow(c, g, ox + dx, oy + dy, 30, 0.8);
    c.globalCompositeOperation = 'source-over';
    c.fillStyle = 'rgba(235,255,255,0.9)';
    c.beginPath(); c.arc(ox + dx, oy + dy, 9, 0, TAU); c.fill();
    c.restore();
  };

  Game.prototype.drawOverlayVignette = function (c, W, H) {
    if (!this.vignette || this.vignette.w !== W || this.vignette.h !== H) {
      var cv = document.createElement('canvas');
      cv.width = W; cv.height = H;
      var g2 = cv.getContext('2d');
      var rg = g2.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.32, W / 2, H / 2, Math.max(W, H) * 0.78);
      rg.addColorStop(0, 'rgba(0,0,0,0)');
      rg.addColorStop(1, 'rgba(0,0,0,0.62)');
      g2.fillStyle = rg; g2.fillRect(0, 0, W, H);
      this.vignette = { cv: cv, w: W, h: H };
    }
    c.drawImage(this.vignette.cv, 0, 0);
    if (this.state === 'play' && this.p.hp / this.p.maxHp < 0.34) {
      var pulse = 0.18 + Math.sin(performance.now() * 0.008) * 0.1;
      c.fillStyle = 'rgba(255,20,60,' + Math.max(0, pulse) + ')';
      c.fillRect(0, 0, W, H);
    }
    if (this.hurtFlash > 0) {
      c.fillStyle = 'rgba(255,40,70,' + (this.hurtFlash * 0.5) + ')';
      c.fillRect(0, 0, W, H);
    }
  };

  NS.Game = Game;
})(window.NS = window.NS || {});
