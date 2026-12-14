/* 네온 서바이버 — Web Audio 합성음 (외부 음원 없음) */
(function (NS) {
  'use strict';
  var A = { ready: false, muted: false, bgmWanted: true };
  var ac = null, master = null, sfxBus = null, musGain = null;
  var noiseBuf = null;
  var music = { on: false, step: 0, next: 0, timer: null };
  var lastAt = {};

  A.init = function () {
    if (ac) { if (ac.state === 'suspended') ac.resume(); return; }
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try { ac = new AC(); } catch (e) { return; }
    master = ac.createGain();
    master.gain.value = A.muted ? 0 : 0.85;
    var comp = ac.createDynamicsCompressor();
    comp.threshold.value = -16; comp.knee.value = 24; comp.ratio.value = 5;
    comp.attack.value = 0.004; comp.release.value = 0.22;
    master.connect(comp); comp.connect(ac.destination);
    sfxBus = ac.createGain(); sfxBus.gain.value = 0.75; sfxBus.connect(master);
    musGain = ac.createGain(); musGain.gain.value = 0.0; musGain.connect(master);
    A.ready = true;
    A._noise();
  };

  A._noise = function () {
    if (!ac || noiseBuf) return noiseBuf;
    var len = ac.sampleRate * 1.2;
    noiseBuf = ac.createBuffer(1, len, ac.sampleRate);
    var d = noiseBuf.getChannelData(0);
    for (var i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return noiseBuf;
  };

  A.setMuted = function (m) {
    A.muted = !!m;
    if (master && ac) master.gain.setTargetAtTime(A.muted ? 0 : 0.85, ac.currentTime, 0.02);
  };

  A.setBgm = function (on) {
    A.bgmWanted = !!on;
    if (on) A.startBgm(); else A.stopBgm();
  };

  function now() { return ac ? ac.currentTime : 0; }
  function rate(name, ms) {
    var t = performance.now();
    if (lastAt[name] && t - lastAt[name] < ms) return false;
    lastAt[name] = t; return true;
  }

  function tone(o) {
    if (!ac || A.muted) return;
    var t0 = o.at != null ? o.at : now();
    var osc = ac.createOscillator(), g = ac.createGain();
    osc.type = o.type || 'square';
    osc.frequency.setValueAtTime(o.f, t0);
    if (o.f2) osc.frequency.exponentialRampToValueAtTime(Math.max(20, o.f2), t0 + (o.dur || 0.15));
    var pk = (o.gain == null ? 0.2 : o.gain);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(pk, t0 + (o.atk || 0.004));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + (o.dur || 0.15));
    var out = g;
    if (o.filter) {
      var bq = ac.createBiquadFilter();
      bq.type = 'lowpass'; bq.frequency.setValueAtTime(o.filter, t0);
      g.connect(bq); out = bq;
    }
    osc.connect(g); out.connect(o.bus || sfxBus);
    osc.start(t0); osc.stop(t0 + (o.dur || 0.15) + 0.02);
  }

  function noise(o) {
    if (!ac || A.muted || !noiseBuf) return;
    var t0 = o.at != null ? o.at : now();
    var s = ac.createBufferSource(); s.buffer = noiseBuf;
    s.playbackRate.value = o.rate || 1;
    var bq = ac.createBiquadFilter();
    bq.type = o.type || 'bandpass';
    bq.frequency.setValueAtTime(o.f || 1200, t0);
    if (o.f2) bq.frequency.exponentialRampToValueAtTime(Math.max(60, o.f2), t0 + o.dur);
    bq.Q.value = o.q || 1.2;
    var g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(o.gain == null ? 0.2 : o.gain, t0 + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + (o.dur || 0.2));
    s.connect(bq); bq.connect(g); g.connect(o.bus || sfxBus);
    s.start(t0); s.stop(t0 + (o.dur || 0.2) + 0.02);
  }

  /* ── 효과음 ── */
  var SFX = {
    shoot: function () { if (!rate('shoot', 55)) return; tone({ f: 880, f2: 420, dur: 0.07, type: 'square', gain: 0.055 }); },
    shootSoft: function () { if (!rate('shootSoft', 70)) return; tone({ f: 660, f2: 300, dur: 0.06, type: 'triangle', gain: 0.05 }); },
    hit: function () { if (!rate('hit', 42)) return; noise({ f: 2600, f2: 900, dur: 0.05, gain: 0.07, q: 0.9 }); },
    kill: function () {
      if (!rate('kill', 60)) return;
      noise({ f: 1500, f2: 180, dur: 0.16, gain: 0.11, type: 'lowpass', q: 0.8 });
      tone({ f: 220, f2: 60, dur: 0.14, type: 'sawtooth', gain: 0.05 });
    },
    boom: function () { noise({ f: 900, f2: 60, dur: 0.4, gain: 0.22, type: 'lowpass', q: 0.7 }); tone({ f: 120, f2: 40, dur: 0.35, type: 'sawtooth', gain: 0.09 }); },
    pickup: function () { if (!rate('pickup', 40)) return; tone({ f: 1180, f2: 1560, dur: 0.05, type: 'sine', gain: 0.05 }); },
    coin: function () { if (!rate('coin', 60)) return;
      tone({ f: 1320, dur: 0.06, type: 'triangle', gain: 0.07 });
      tone({ f: 1760, dur: 0.08, type: 'triangle', gain: 0.06, at: now() + 0.05 }); },
    levelup: function () {
      var t = now();
      [523.25, 659.25, 783.99, 1046.5].forEach(function (f, i) {
        tone({ f: f, dur: 0.26, type: 'triangle', gain: 0.11, at: t + i * 0.075 });
        tone({ f: f * 2, dur: 0.12, type: 'sine', gain: 0.035, at: t + i * 0.075 });
      });
    },
    select: function () { tone({ f: 740, dur: 0.07, type: 'square', gain: 0.06 }); tone({ f: 1108, dur: 0.1, type: 'square', gain: 0.05, at: now() + 0.05 }); },
    hurt: function () { if (!rate('hurt', 120)) return;
      noise({ f: 700, f2: 90, dur: 0.22, gain: 0.2, type: 'lowpass' });
      tone({ f: 160, f2: 70, dur: 0.24, type: 'sawtooth', gain: 0.1 }); },
    boss: function () {
      var t = now();
      for (var i = 0; i < 3; i++) {
        tone({ f: 86, f2: 150, dur: 0.5, type: 'sawtooth', gain: 0.14, at: t + i * 0.42, filter: 700 });
        tone({ f: 172, f2: 300, dur: 0.5, type: 'square', gain: 0.05, at: t + i * 0.42, filter: 900 });
      }
    },
    ui: function () { if (!rate('ui', 50)) return; tone({ f: 520, f2: 700, dur: 0.05, type: 'square', gain: 0.05 }); },
    zap: function () {
      if (!rate('zap', 90)) return;
      noise({ f: 3200, f2: 600, dur: 0.18, gain: 0.09, q: 2.4 });
      tone({ f: 900, f2: 180, dur: 0.16, type: 'sawtooth', gain: 0.05 });
    },
    shock: function () {
      if (!rate('shock', 140)) return;
      tone({ f: 220, f2: 60, dur: 0.3, type: 'sine', gain: 0.16 });
      noise({ f: 400, f2: 1200, dur: 0.22, gain: 0.07, q: 0.8 });
    },
    launch: function () { if (!rate('launch', 90)) return; noise({ f: 2400, f2: 500, dur: 0.12, gain: 0.07, q: 1.5 }); tone({ f: 320, f2: 900, dur: 0.1, type: 'triangle', gain: 0.05 }); },
    blade: function () { if (!rate('blade', 90)) return; tone({ f: 1400, f2: 700, dur: 0.09, type: 'triangle', gain: 0.05 }); },
    wave: function () {
      var t = now();
      [330, 415, 495].forEach(function (f, i) { tone({ f: f, dur: 0.16, type: 'square', gain: 0.06, at: t + i * 0.08, filter: 2200 }); });
    },
    eshoot: function () { if (!rate('eshoot', 160)) return; tone({ f: 300, f2: 140, dur: 0.12, type: 'sawtooth', gain: 0.05, filter: 1200 }); },
    bossdie: function () {
      noise({ f: 1200, f2: 40, dur: 1.0, gain: 0.3, type: 'lowpass', q: 0.6 });
      tone({ f: 160, f2: 30, dur: 0.9, type: 'sawtooth', gain: 0.15 });
    },
    deny: function () { tone({ f: 200, f2: 120, dur: 0.14, type: 'square', gain: 0.07 }); },
    over: function () {
      var t = now();
      [392, 329.6, 261.6, 196].forEach(function (f, i) {
        tone({ f: f, dur: 0.5, type: 'sawtooth', gain: 0.09, at: t + i * 0.17, filter: 1200 });
      });
    },
    clear: function () {
      var t = now();
      [523, 659, 784, 1046, 1318].forEach(function (f, i) {
        tone({ f: f, dur: 0.4, type: 'triangle', gain: 0.1, at: t + i * 0.11 });
      });
    }
  };

  A.sfx = function (name) {
    if (!ac || A.muted) return;
    if (ac.state === 'suspended') { try { ac.resume(); } catch (e) { } }
    var fn = SFX[name];
    if (fn) { try { fn(); } catch (e) { } }
  };

  /* ── BGM: 신스웨이브 루프 ── */
  var BPM = 122, SCALE = [0, 3, 5, 7, 10, 12, 15];
  var BASS = [0, 0, 3, 3, 5, 5, 3, 8];
  function hz(semi) { return 55 * Math.pow(2, semi / 12); }

  function kick(t) {
    if (!ac || A.muted) return;
    var o = ac.createOscillator(), g = ac.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(118, t);
    o.frequency.exponentialRampToValueAtTime(42, t + 0.13);
    g.gain.setValueAtTime(0.5, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
    o.connect(g); g.connect(musGain); o.start(t); o.stop(t + 0.22);
  }
  function hat(t) {
    if (!ac || A.muted || !noiseBuf) return;
    var s = ac.createBufferSource(); s.buffer = noiseBuf; s.playbackRate.value = 1.7;
    var bq = ac.createBiquadFilter(); bq.type = 'highpass'; bq.frequency.value = 7200;
    var g = ac.createGain();
    g.gain.setValueAtTime(0.09, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
    s.connect(bq); bq.connect(g); g.connect(musGain); s.start(t); s.stop(t + 0.06);
  }
  function bass(t, semi) {
    if (!ac || A.muted) return;
    var o = ac.createOscillator(), g = ac.createGain(), bq = ac.createBiquadFilter();
    o.type = 'sawtooth'; o.frequency.value = hz(semi);
    bq.type = 'lowpass'; bq.frequency.setValueAtTime(320, t);
    bq.frequency.exponentialRampToValueAtTime(180, t + 0.2); bq.Q.value = 4;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.22, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
    o.connect(bq); bq.connect(g); g.connect(musGain); o.start(t); o.stop(t + 0.24);
  }
  function arp(t, semi, dur) {
    if (!ac || A.muted) return;
    var o = ac.createOscillator(), g = ac.createGain(), bq = ac.createBiquadFilter();
    o.type = 'square'; o.frequency.value = hz(semi + 24);
    bq.type = 'lowpass'; bq.frequency.value = 2600;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.055, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(bq); bq.connect(g); g.connect(musGain); o.start(t); o.stop(t + dur + 0.02);
  }

  function scheduler() {
    if (!ac || !music.on) return;
    var spb = 60 / BPM / 4;
    while (music.next < ac.currentTime + 0.18) {
      var s = music.step % 32, t = music.next;
      if (s % 8 === 0 || s === 22) kick(t);
      if (s % 4 === 2) hat(t);
      if (s % 2 === 0) bass(t, BASS[(s / 2) % 8] - 12);
      if (s % 2 === 1) arp(t, SCALE[(s * 3 + (s > 16 ? 2 : 0)) % SCALE.length], spb * 0.9);
      if (s % 16 === 14) arp(t, SCALE[4] + 12, spb * 1.6);
      music.step++; music.next += spb;
    }
  }

  A.startBgm = function () {
    if (!A.bgmWanted) return;
    if (!ac) return;
    if (ac.state === 'suspended') { try { ac.resume(); } catch (e) { } }
    if (!music.on) {
      music.on = true; music.step = 0; music.next = ac.currentTime + 0.08;
      music.timer = setInterval(scheduler, 30);
    }
    musGain.gain.setTargetAtTime(0.16, ac.currentTime, 0.6);
  };
  A.stopBgm = function () {
    if (!ac || !musGain) return;
    musGain.gain.setTargetAtTime(0.0, ac.currentTime, 0.25);
  };
  A.bgmTempo = function (fast) {
    BPM = fast ? 138 : 122;
  };

  NS.Audio = A;
})(window.NS = window.NS || {});
