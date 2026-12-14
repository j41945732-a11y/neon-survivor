/* 네온 서바이버 — 게임 데이터 (무기/패시브/적/상점) */
(function (NS) {
  'use strict';

  var L = function (l, arr) { return arr[l - 1] || 0; };

  /* ── 무기 6종 ── */
  var WEAPONS = {
    bolt: {
      id: 'bolt', name: '플라즈마 볼트', icon: '✦', color: '#5ff0ff', max: 8,
      desc: '가장 가까운 적을 자동 조준해 관통 탄을 쏩니다.',
      tagline: '자동 조준',
      stats: function (l) {
        return {
          dmg: 11 + (l - 1) * 5.5,
          cd: 0.62 * Math.pow(0.945, l - 1),
          count: 1 + (l >= 3 ? 1 : 0) + (l >= 5 ? 1 : 0) + (l >= 7 ? 1 : 0),
          pierce: 1 + (l >= 4 ? 1 : 0) + (l >= 6 ? 1 : 0)
        };
      },
      fmt: { dmg: { label: '피해', d: 1 }, cd: { label: '쿨타임', pct: true }, count: { label: '발사 수', d: 0 }, pierce: { label: '관통', d: 0 } }
    },
    orbit: {
      id: 'orbit', name: '회전 레이저 오브', icon: '◉', color: '#8b5cff', max: 8,
      desc: '주변을 도는 레이저 구체가 닿는 적을 계속 깎습니다.',
      tagline: '근접 회전',
      stats: function (l) {
        return {
          dmg: 8 + (l - 1) * 3.6,
          count: 1 + (l >= 3 ? 1 : 0) + (l >= 5 ? 1 : 0) + (l >= 7 ? 1 : 0),
          radius: 58 + (l - 1) * 4,
          tick: Math.max(0.16, 0.42 - l * 0.022)
        };
      },
      fmt: { dmg: { label: '피해', d: 1 }, count: { label: '오브', d: 0 }, radius: { label: '궤도', d: 0 }, tick: { label: '타격 간격', pct: true, invert: true } }
    },
    chain: {
      id: 'chain', name: '연쇄 번개', icon: '⚡', color: '#ffe066', max: 8,
      desc: '가까운 적을 감전시키고 주변 적에게 연쇄됩니다.',
      tagline: '연쇄 감전',
      stats: function (l) {
        return {
          dmg: 15 + (l - 1) * 6.2,
          cd: 2.35 * Math.pow(0.93, l - 1),
          targets: 2 + (l >= 3 ? 1 : 0) + (l >= 5 ? 1 : 0) + (l >= 7 ? 1 : 0) + (l >= 8 ? 1 : 0),
          jump: 190 + (l - 1) * 8
        };
      },
      fmt: { dmg: { label: '피해', d: 1 }, cd: { label: '쿨타임', pct: true }, targets: { label: '연쇄 수', d: 0 }, jump: { label: '연쇄 거리', d: 0 } }
    },
    shock: {
      id: 'shock', name: '충격파 링', icon: '◎', color: '#46f0ff', max: 8,
      desc: '퍼져나가는 충격파로 주변을 밀어내며 타격합니다.',
      tagline: '광역 밀치기',
      stats: function (l) {
        return {
          dmg: 12 + (l - 1) * 4.8,
          cd: 3.0 * Math.pow(0.94, l - 1),
          radius: 96 + (l - 1) * 16
        };
      },
      fmt: { dmg: { label: '피해', d: 1 }, cd: { label: '쿨타임', pct: true }, radius: { label: '범위', d: 0 } }
    },
    missile: {
      id: 'missile', name: '유도 미사일', icon: '➤', color: '#ff7b54', max: 8,
      desc: '적을 추적하는 미사일이 폭발하며 주변을 태웁니다.',
      tagline: '추적 폭발',
      stats: function (l) {
        return {
          dmg: 24 + (l - 1) * 9.5,
          cd: 1.75 * Math.pow(0.94, l - 1),
          count: 1 + (l >= 3 ? 1 : 0) + (l >= 5 ? 1 : 0) + (l >= 7 ? 1 : 0),
          aoe: 46 + (l - 1) * 3.5
        };
      },
      fmt: { dmg: { label: '피해', d: 1 }, cd: { label: '쿨타임', pct: true }, count: { label: '발사 수', d: 0 }, aoe: { label: '폭발 범위', d: 0 } }
    },
    blade: {
      id: 'blade', name: '부메랑 블레이드', icon: '⟁', color: '#b6ff3c', max: 8,
      desc: '던진 칼날이 적을 베고 주인에게 돌아옵니다.',
      tagline: '왕복 베기',
      stats: function (l) {
        return {
          dmg: 14 + (l - 1) * 5.2,
          cd: 1.5 * Math.pow(0.94, l - 1),
          count: 1 + (l >= 3 ? 1 : 0) + (l >= 5 ? 1 : 0) + (l >= 7 ? 1 : 0),
          range: 232 + (l - 1) * 14
        };
      },
      fmt: { dmg: { label: '피해', d: 1 }, cd: { label: '쿨타임', pct: true }, count: { label: '칼날', d: 0 }, range: { label: '사거리', d: 0 } }
    }
  };

  var WEAPON_ORDER = ['bolt', 'orbit', 'chain', 'shock', 'missile', 'blade'];

  /* ── 패시브 ── */
  var PASSIVES = {
    power: { id: 'power', name: '출력 증폭', icon: '⚔', color: '#ff7b54', max: 5, per: '피해 +12%', desc: '모든 무기의 피해가 12% 증가합니다.' },
    haste: { id: 'haste', name: '과부하', icon: '≫', color: '#ffe066', max: 5, per: '공격 속도 +9%', desc: '모든 무기의 공격 속도가 9% 빨라집니다.' },
    swift: { id: 'swift', name: '추진기', icon: '»', color: '#46f0ff', max: 5, per: '이동 +8%', desc: '이동 속도가 8% 증가합니다.' },
    magnet: { id: 'magnet', name: '자력 수집기', icon: '❖', color: '#8b5cff', max: 5, per: '자석 +22%', desc: '경험치 젬을 끌어오는 범위가 22% 넓어집니다.' },
    vitality: { id: 'vitality', name: '장갑 강화', icon: '❤', color: '#ff4d6d', max: 5, per: '최대 체력 +18', desc: '최대 체력이 18 늘고 그만큼 회복됩니다.' }
  };
  var PASSIVE_ORDER = ['power', 'haste', 'swift', 'magnet', 'vitality'];

  /* ── 적 ── */
  var ENEMIES = {
    drone: { key: 'drone', name: '드론', r: 13, hp: 13, speed: 168, dmg: 9, xp: 2, color: '#6ee7ff', shape: 6, coin: 0.14, coinVal: 1 },
    speeder: { key: 'speeder', name: '스피더', r: 11, hp: 10, speed: 182, dmg: 7, xp: 2, color: '#ffd166', shape: 3, coin: 0.14, coinVal: 1, dash: 3 },
    tank: { key: 'tank', name: '탱커', r: 24, hp: 86, speed: 104, dmg: 17, xp: 6, color: '#ff5db1', shape: 8, coin: 0.35, coinVal: 2 },
    sentinel: { key: 'sentinel', name: '센티널', r: 34, hp: 520, speed: 112, dmg: 20, xp: 34, color: '#ff3ec9', shape: 6, coin: 1, coinVal: 9, boss: true },
    warden: { key: 'warden', name: '워든', r: 46, hp: 1500, speed: 98, dmg: 26, xp: 70, color: '#b06bff', shape: 8, coin: 1, coinVal: 15, boss: true, shoots: true },
    overlord: { key: 'overlord', name: '오버로드', r: 56, hp: 3600, speed: 88, dmg: 32, xp: 130, color: '#ff2e63', shape: 12, coin: 1, coinVal: 24, boss: true, shoots: true }
  };

  /* ── 메타 상점 ── */
  var META = [
    { id: 'atk', name: '공격력', icon: '⚔', desc: '모든 피해 +6%', max: 10, cost: function (l) { return Math.round(20 * Math.pow(1.55, l)); } },
    { id: 'hp', name: '최대 체력', icon: '❤', desc: '최대 체력 +12', max: 10, cost: function (l) { return Math.round(18 * Math.pow(1.55, l)); } },
    { id: 'spd', name: '추진 효율', icon: '»', desc: '이동 속도 +4%', max: 8, cost: function (l) { return Math.round(26 * Math.pow(1.6, l)); } },
    { id: 'xp', name: '경험치 회로', icon: '✧', desc: '경험치 획득 +8%', max: 8, cost: function (l) { return Math.round(28 * Math.pow(1.6, l)); } }
  ];

  /* ── 기체 3종 ── */
  var CHARS = {
    vector: {
      id: 'vector', name: '벡터', icon: '▲', cost: 0,
      desc: '균형형 기본 기체', detail: '체력 110 · 이동 100%',
      mod: { hp: 0, spd: 1, dmg: 1 }
    },
    nova: {
      id: 'nova', name: '노바', icon: '➤', cost: 220,
      desc: '빠르지만 무른 정찰 기체', detail: '체력 −18 · 이동 +14% · 공격 속도 +6%',
      mod: { hp: -18, spd: 1.14, dmg: 1, cd: 0.94 }
    },
    titan: {
      id: 'titan', name: '타이탄', icon: '⬢', cost: 420,
      desc: '느리지만 단단한 중장갑 기체', detail: '체력 +55 · 이동 −9% · 피해 +14%',
      mod: { hp: 55, spd: 0.91, dmg: 1.14 }
    }
  };
  var CHAR_ORDER = ['vector', 'nova', 'titan'];

  var CFG = {
    RUN_TIME: 300,          // 5분 생존 시 탈출
    BASE_HP: 110,
    BASE_SPEED: 194,
    PLAYER_R: 13,
    XP_BASE: 8,
    MAX_WEAPONS: 6,
    BOSS_TIMES: [60, 120, 180, 240, 300],
    MAX_ENEMIES: 220
  };

  function xpForLevel(l) { return Math.floor(5 + 3.4 * l + Math.pow(l, 1.5)); }

  /* 다음 레벨 설명 문구 자동 생성 */
  function upgradeText(def, l) {
    var a = def.stats(l), b = def.stats(l + 1), out = [];
    for (var k in def.fmt) {
      if (b[k] == null || a[k] == null) continue;
      var f = def.fmt[k];
      var d = b[k] - a[k];
      if (Math.abs(d) < 0.001) continue;
      var v;
      if (f.pct) {
        var p = (d / a[k]) * 100;
        v = (p > 0 ? '+' : '') + p.toFixed(0) + '%';
        if (f.invert) v = (p > 0 ? '−' : '+') + Math.abs(p).toFixed(0) + '%';
      } else {
        v = (d > 0 ? '+' : '') + d.toFixed(f.d || 0);
      }
      out.push(f.label + ' ' + v);
    }
    if (!out.length) out.push('성능 강화');
    return out.join(' · ');
  }

  NS.Data = {
    WEAPONS: WEAPONS, WEAPON_ORDER: WEAPON_ORDER,
    PASSIVES: PASSIVES, PASSIVE_ORDER: PASSIVE_ORDER,
    ENEMIES: ENEMIES, META: META, CHARS: CHARS, CHAR_ORDER: CHAR_ORDER,
    CFG: CFG, xpForLevel: xpForLevel, upgradeText: upgradeText
  };
})(window.NS = window.NS || {});
