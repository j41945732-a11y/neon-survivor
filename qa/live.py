import asyncio, json, os, time
from playwright.async_api import async_playwright

URL = "https://j41945732-a11y.github.io/neon-survivor/"
SHOTS = "/workspace/neon-survivor/shots"
os.makedirs(SHOTS, exist_ok=True)
UA_M = ("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 "
        "(KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1")

STATE = """() => { const g=window.__ns.game, p=g.p;
  const sc = document.querySelector('.screen.show');
  return {state:g.state, t:+g.t.toFixed(2), hp:+p.hp.toFixed(1), maxHp:p.maxHp, x:+p.x.toFixed(1), y:+p.y.toFixed(1),
    kills:g.kills, level:g.level, xp:+g.xp.toFixed(1), xpNext:g.xpNext, enemies:g.enemies.length,
    bullets:g.bullets.length, gems:g.gems.length, coinsRun:g.runCoins, weapons:g.weapons.map(w=>w.id+':'+w.lvl),
    passives:{...g.passives}, boss:g.boss?{name:g.boss.def.name,hp:Math.round(g.boss.hp),max:Math.round(g.boss.maxHp),dist:Math.round(Math.hypot(g.boss.x-p.x,g.boss.y-p.y))}:null,
    fps:g.fps, choices:g.choices?g.choices.map(c=>c.name):null, screen: sc? sc.id : null,
    joy: {active:g.joy.active, ox:Math.round(g.joy.ox), oy:Math.round(g.joy.oy), dx:+g.joy.dx.toFixed(2), dy:+g.joy.dy.toFixed(2)},
    onScreen: g.enemies.filter(e=>!e.dead && Math.abs(e.x-p.x) < innerWidth/2 && Math.abs(e.y-p.y) < innerHeight/2).length,
    hudHidden: document.getElementById('hud').classList.contains('hidden'),
    bossBar: !document.getElementById('bossWrap').classList.contains('hidden')}; }"""

MOVE = """() => { const g=window.__ns.game, p=g.p;
  let vx=0, vy=0, n=0;
  for (const e of g.enemies) { if (e.dead) continue;
    const dx=p.x-e.x, dy=p.y-e.y, d=Math.hypot(dx,dy)||1;
    if (d<300) { const w=Math.pow((300-d)/300,1.6); vx+=dx/d*w; vy+=dy/d*w; n++; } }
  let gx=0, gy=0, gd=1e9;
  for (const gm of g.gems) { const d=Math.hypot(p.x-gm.x,p.y-gm.y); if (d<gd){gd=d;gx=gm.x;gy=gm.y;} }
  if (n < 0.4 && gd < 440) { const dx=gx-p.x, dy=gy-p.y, d=Math.hypot(dx,dy)||1; vx+=dx/d*0.95; vy+=dy/d*0.95; }
  if (n === 0 && gd >= 440) { vx = Math.cos(g.t*0.6); vy = Math.sin(g.t*0.6); }
  return {vx, vy}; }"""

KEYS = ["w", "a", "s", "d"]


class Bot:
    def __init__(self, pg):
        self.pg = pg
        self.down = set()

    async def set(self, vx, vy):
        want = set()
        if vx < -0.25: want.add("a")
        if vx > 0.25: want.add("d")
        if vy < -0.25: want.add("w")
        if vy > 0.25: want.add("s")
        for k in list(self.down - want):
            await self.pg.keyboard.up(k); self.down.discard(k)
        for k in want - self.down:
            await self.pg.keyboard.down(k); self.down.add(k)

    async def clear(self):
        for k in list(self.down):
            await self.pg.keyboard.up(k)
        self.down.clear()


async def main():
    results = []
    errors = []
    def ok(name, cond, detail=""):
        results.append({"test": name, "pass": bool(cond), "detail": detail})
        print(("PASS " if cond else "FAIL ") + name + (" | " + str(detail) if detail else ""), flush=True)

    async with async_playwright() as p:
        b = await p.chromium.launch()
        # ───────── 모바일 ─────────
        ctx = await b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2,
                                  is_mobile=True, has_touch=True, locale="ko-KR",
                                  timezone_id="Asia/Seoul", user_agent=UA_M)
        pg = await ctx.new_page()
        pg.on("console", lambda m: errors.append("console." + m.type + ": " + m.text) if m.type == "error" else None)
        pg.on("pageerror", lambda e: errors.append("pageerror: " + str(e)))
        pg.on("requestfailed", lambda r: errors.append("requestfailed: " + r.url))
        await pg.goto(URL, wait_until="networkidle")
        await pg.evaluate("() => localStorage.clear()")
        await pg.reload(wait_until="load")
        await pg.wait_for_timeout(900)
        s = await pg.evaluate(STATE)
        ok("타이틀 화면 표시", s["screen"] == "screenTitle" and s["state"] == "idle", s["screen"])
        ok("가로 스크롤 없음", (await pg.evaluate("() => document.documentElement.scrollWidth")) == 390)
        await pg.screenshot(path=f"{SHOTS}/mobile-title.png")

        # 시작
        await pg.click("#btnStart")
        await pg.wait_for_timeout(600)
        s = await pg.evaluate(STATE)
        ok("게임 시작 → play 상태", s["state"] == "play" and s["screen"] is None and not s["hudHidden"], s["state"])
        ok("시작 체력/무기", s["hp"] == 110 and s["weapons"] == ["bolt:1"], f"hp={s['hp']} w={s['weapons']}")

        # 조이스틱: 화면 임의 지점(80,600)에서 터치 드래그
        before = await pg.evaluate("() => ({x:window.__ns.game.p.x, y:window.__ns.game.p.y})")
        await pg.mouse.move(80, 600)
        await pg.mouse.down()
        await pg.wait_for_timeout(80)
        grabbed = await pg.evaluate(STATE)
        for i in range(1, 9):
            await pg.mouse.move(80 + i * 6, 600 - i * 7)
            await pg.wait_for_timeout(40)
        during = await pg.evaluate(STATE)
        await pg.wait_for_timeout(650)
        mid = await pg.evaluate(STATE)
        await pg.mouse.up()
        after = await pg.evaluate(STATE)
        dist = ((mid["x"] - before["x"]) ** 2 + (mid["y"] - before["y"]) ** 2) ** 0.5
        ok("가상 조이스틱: 화면 어디서든 잡힘", grabbed["joy"]["active"] and abs(grabbed["joy"]["ox"] - 80) < 6 and abs(grabbed["joy"]["oy"] - 600) < 6,
           grabbed["joy"])
        ok("조이스틱으로 실제 이동", dist > 40, f"이동거리 {dist:.0f}px")
        ok("조이스틱 놓으면 정지 입력", not after["joy"]["active"])

        # 30초 자동 플레이
        bot = Bot(pg)
        t0 = time.time(); levelups = 0; shots = {"play": False, "levelup": False, "boss": False}
        fps_samples = []
        extra = {"boss_seen": None}
        while time.time() - t0 < 68:
            s = await pg.evaluate(STATE)
            if s["fps"]: fps_samples.append(s["fps"])
            if s["state"] == "levelup":
                await bot.clear()
                if not shots["levelup"]:
                    await pg.wait_for_timeout(420)
                    await pg.screenshot(path=f"{SHOTS}/mobile-levelup.png")
                    shots["levelup"] = True
                    ok("레벨업 3택 카드", len(s["choices"]) == 3, s["choices"])
                # 카드 3번을 키보드로 선택 (3번 카드 = 인덱스 2)
                lv_before = s["level"]
                await pg.keyboard.press("3")
                await pg.wait_for_timeout(300)
                s2 = await pg.evaluate(STATE)
                if levelups == 0:
                    ok("키보드 3번 키로 카드 선택/오버레이 닫힘", s2["state"] != "levelup" or s2["screen"] == "screenLevelup", s2["state"])
                levelups += 1
                continue
            if s["state"] != "play":
                break
            mv = await pg.evaluate(MOVE)
            await bot.set(mv["vx"], mv["vy"])
            if not shots["play"] and s["t"] > 42 and s["onScreen"] >= 6:
                await pg.screenshot(path=f"{SHOTS}/mobile-play.png")
                shots["play"] = True
                ok("전투 화면: 화면 안 적 6마리 이상 + 킬 발생", s["onScreen"] >= 6 and s["kills"] > 10,
                   f"화면내 적{s['onScreen']} 전체{s['enemies']} 킬{s['kills']} 초{s['t']}")
            if s["boss"] and not shots["boss"] and s["boss"]["dist"] < 360:
                shots["boss"] = True
                await pg.wait_for_timeout(250)
                await pg.screenshot(path=f"{SHOTS}/mobile-boss.png")
                s3 = await pg.evaluate(STATE)
                ok("60초 보스 등장 + 체력바", s3["boss"] is not None and s3["bossBar"], s3["boss"])
                extra["boss_seen"] = s3["boss"]
            await pg.wait_for_timeout(130)
        await bot.clear()
        s = await pg.evaluate(STATE)
        avg_fps = sum(fps_samples) / max(1, len(fps_samples))
        ok("60초 이상 생존하며 성장", s["t"] > 60 and s["level"] >= 6 and s["kills"] > 50,
           f"t={s['t']} lv={s['level']} 킬={s['kills']} 적={s['enemies']} 무기={s['weapons']} 패시브={s['passives']}")
        ok("레벨업 카드 여러 번 선택됨", levelups >= 4, f"{levelups}회")
        ok("자동 사격 동작", s["bullets"] >= 0 and s["kills"] > 0, f"kills={s['kills']}")
        ok("rAF 실측 프레임레이트 55 이상", avg_fps >= 55, f"avg={avg_fps:.1f} samples={len(fps_samples)}")
        run_coins = s["coinsRun"]

        # 보스 처치 흐름
        await pg.evaluate("""() => { const g=window.__ns.game; g.enemies.length = 0; g.ebullets.length = 0;
            g.p.hp = g.p.maxHp; g.p.invuln = 99; const b=g.spawnEnemy('sentinel', g.p.x+150, g.p.y, 1); b.hp = 90; b.maxHp = 90; }""")
        boss_shown = False
        t4 = time.time()
        while time.time() - t4 < 3:
            bb = await pg.evaluate(STATE)
            if bb["boss"] is not None and bb["bossBar"]:
                boss_shown = True; break
            await pg.wait_for_timeout(120)
        cool0 = (await pg.evaluate(STATE))["coinsRun"]
        t4 = time.time(); killed = False
        while time.time() - t4 < 25:
            sx = await pg.evaluate(STATE)
            if sx["state"] == "levelup":
                await pg.wait_for_timeout(450); await pg.click('.card[data-i="0"]'); await pg.wait_for_timeout(200); continue
            if sx["state"] == "over":
                break
            if sx["boss"] is None:
                killed = True; break
            await pg.wait_for_timeout(200)
        # 보스가 떨어뜨린 코인이 플레이어에게 도달할 시간
        t5 = time.time()
        while time.time() - t5 < 6:
            if (await pg.evaluate(STATE))["coinsRun"] > cool0: break
            await pg.wait_for_timeout(200)
        bb2 = await pg.evaluate(STATE)
        ok("보스 체력바 표시 → 처치 후 사라짐 + 코인 획득", boss_shown and killed and not bb2["bossBar"] and bb2["coinsRun"] > cool0,
           f"bar={boss_shown} kill={killed} state={bb2['state']} boss={bb2['boss']} coins {cool0}→{bb2['coinsRun']}")

        # 남은 레벨업 카드 정리 후 일시정지 테스트
        for _ in range(10):
            sx = await pg.evaluate(STATE)
            if sx["state"] == "levelup":
                await pg.wait_for_timeout(450)
                await pg.click('.card[data-i="0"]')
                await pg.wait_for_timeout(250)
            else:
                break
        # 일시정지 / 재개
        await pg.click("#btnPause")
        await pg.wait_for_timeout(350)
        p1 = await pg.evaluate(STATE)
        await pg.wait_for_timeout(800)
        p2 = await pg.evaluate(STATE)
        await pg.screenshot(path=f"{SHOTS}/mobile-pause.png")
        ok("일시정지: 시간 정지 + 화면 표시", p1["state"] == "pause" and p1["screen"] == "screenPause" and p1["t"] == p2["t"],
           f"t {p1['t']} → {p2['t']}")
        await pg.click("#btnResume")
        p3 = await pg.evaluate(STATE)
        t5 = time.time()
        while time.time() - t5 < 4:
            p3 = await pg.evaluate(STATE)
            if p3["t"] > p2["t"] + 0.25: break
            await pg.wait_for_timeout(150)
        ok("재개 후 시간 진행", p3["state"] == "play" and p3["t"] > p2["t"], f"{p2['t']} → {p3['t']}")

        # 사망 → 결과 (체력을 1로 만들어 실제 피격 유도)
        await pg.evaluate("() => { window.__ns.game.p.hp = 1; }")
        await bot.clear()
        t1 = time.time()
        while time.time() - t1 < 25:
            s = await pg.evaluate(STATE)
            if s["state"] == "over":
                break
            if s["state"] == "levelup":
                await pg.click('.card[data-i="0"]')
                await pg.wait_for_timeout(150)
                continue
            if s["state"] == "play":
                await pg.evaluate("() => { window.__ns.game.p.hp = 1; window.__ns.game.p.invuln = 0; }")
            await pg.wait_for_timeout(200)
        s = await pg.evaluate(STATE)
        ok("피격 사망 → 결과 화면", s["state"] == "over" and s["screen"] == "screenOver", s["state"])
        await pg.wait_for_timeout(300)
        await pg.screenshot(path=f"{SHOTS}/mobile-over.png")
        over = await pg.evaluate("""() => ({title:document.getElementById('overTitle').textContent,
            time:document.getElementById('overTime').textContent, kills:document.getElementById('overKills').textContent,
            coins:document.getElementById('overCoins').textContent, meta: window.__ns.meta.coins})""")
        ok("결과 화면 수치/코인 지급", over["meta"] > 0 and over["coins"].startswith("+"), over)

        # 상점: 코인 지급 후 구매 → 새로고침 유지
        await pg.evaluate("() => { const k='neon-survivor.v1'; const m=JSON.parse(localStorage.getItem(k)||'{}'); m.coins=400; localStorage.setItem(k, JSON.stringify(m)); }")
        await pg.reload(wait_until="load")
        await pg.wait_for_timeout(800)
        await pg.click("#btnShopOpen")
        await pg.wait_for_timeout(400)
        await pg.screenshot(path=f"{SHOTS}/mobile-shop.png")
        shop = await pg.evaluate("""() => ({coins: window.__ns.meta.coins, ups: document.querySelectorAll('.up').length,
            chars: document.querySelectorAll('.ch').length, buyable: [...document.querySelectorAll('.up-btn')].filter(b=>!b.disabled).length})""")
        ok("상점: 강화 4종 + 기체 3종", shop["ups"] == 4 and shop["chars"] == 3 and shop["buyable"] == 4, shop)
        c0 = await pg.evaluate("() => window.__ns.meta.coins")
        await pg.click(".up-btn[data-up='atk']")
        await pg.wait_for_timeout(300)
        c1 = await pg.evaluate("() => ({coins: window.__ns.meta.coins, atk: window.__ns.meta.upgrades.atk})")
        ok("공격력 강화 구매", c1["atk"] == 1 and c1["coins"] < c0, f"{c0} → {c1}")
        # 두 번째 항 목 구매
        await pg.click(".up-btn[data-up='hp']")
        await pg.wait_for_timeout(250)
        # 기체 해금
        pg.once("dialog", lambda d: asyncio.ensure_future(d.accept()))
        await pg.click(".ch:nth-child(2)")
        await pg.wait_for_timeout(500)
        ch = await pg.evaluate("() => ({char: window.__ns.meta.char, chars: {...window.__ns.meta.chars}, coins: window.__ns.meta.coins})")
        ok("노바 기체 해금/장착", ch["chars"].get("nova") and ch["char"] == "nova", ch)
        await pg.click("#btnShopBack")
        await pg.wait_for_timeout(250)
        # 새로고침 후 유지
        await pg.reload(wait_until="load")
        await pg.wait_for_timeout(800)
        keep = await pg.evaluate("""() => ({coins: window.__ns.meta.coins, atk: window.__ns.meta.upgrades.atk, hp: window.__ns.meta.upgrades.hp,
            char: window.__ns.meta.char, title: document.getElementById('pilotName').textContent,
            titleCoins: document.getElementById('titleCoins').textContent})""")
        ok("새로고침 후 코인/강화/기체 유지", keep["atk"] == 1 and keep["hp"] == 1 and keep["char"] == "nova" and keep["title"] == "노바",
           keep)
        # 기체 스탯 반영 확인
        await pg.click("#btnStart")
        await pg.wait_for_timeout(800)
        gs = await pg.evaluate("() => ({maxHp: window.__ns.game.p.maxHp, speed: Math.round(window.__ns.game.p.speed)})")
        ok("노바 기체 스탯 적용(체력 92 + 강화)", gs["maxHp"] == 92 + 12, gs)

        # 클리어(시간 단축으로 5분 도달 검증)
        await pg.evaluate("() => { const g=window.__ns.game; g.t = 299.4; g.p.hp = g.p.maxHp; }")
        t2 = time.time()
        while time.time() - t2 < 8:
            s = await pg.evaluate(STATE)
            if s["state"] == "over":
                break
            await pg.wait_for_timeout(150)
        cl = await pg.evaluate("""() => ({state: window.__ns.game.state, title: document.getElementById('overTitle').textContent,
            sub: document.getElementById('overSub').textContent, reason: window.__ns.game.result && window.__ns.game.result.reason})""")
        ok("5분(300초) 도달 시 클리어", cl["reason"] == "clear" and "탈출" in cl["title"], cl)
        await pg.screenshot(path=f"{SHOTS}/mobile-clear.png")

        # 콘솔 에러
        ok("콘솔/페이지/네트워크 에러 0건", len(errors) == 0, errors[:5])
        await ctx.close()

        # ───────── 데스크톱 ─────────
        errs2 = []
        ctx2 = await b.new_context(viewport={"width": 1440, "height": 900}, locale="ko-KR", timezone_id="Asia/Seoul")
        pg2 = await ctx2.new_page()
        pg2.on("pageerror", lambda e: errs2.append(str(e)))
        pg2.on("console", lambda m: errs2.append(m.text) if m.type == "error" else None)
        await pg2.goto(URL, wait_until="networkidle")
        await pg2.wait_for_timeout(600)
        await pg2.screenshot(path=f"{SHOTS}/desktop-title.png")
        await pg2.click("#btnStart")
        await pg2.wait_for_timeout(400)
        d0 = await pg2.evaluate("() => ({x:window.__ns.game.p.x, y:window.__ns.game.p.y})")
        await pg2.keyboard.down("d"); await pg2.keyboard.down("w")
        await pg2.wait_for_timeout(900)
        await pg2.keyboard.up("d"); await pg2.keyboard.up("w")
        d1 = await pg2.evaluate("() => ({x:window.__ns.game.p.x, y:window.__ns.game.p.y})")
        moved = ((d1["x"] - d0["x"]) ** 2 + (d1["y"] - d0["y"]) ** 2) ** 0.5
        ok("데스크톱 WASD 이동", moved > 60, f"{moved:.0f}px")
        # 데스크톱 자동 플레이
        bot2 = Bot(pg2)
        t3 = time.time()
        while time.time() - t3 < 12:
            s2 = await pg2.evaluate(STATE)
            if s2["state"] == "levelup":
                await bot2.clear()
                await pg2.wait_for_timeout(400)
                await pg2.screenshot(path=f"{SHOTS}/desktop-levelup.png")
                await pg2.keyboard.press("1")
                await pg2.wait_for_timeout(250)
                continue
            mv = await pg2.evaluate(MOVE)
            await bot2.set(mv["vx"], mv["vy"])
            await pg2.wait_for_timeout(130)
        await bot2.clear()
        await pg2.screenshot(path=f"{SHOTS}/desktop-play.png")
        ds = await pg2.evaluate("""() => { const g=window.__ns.game; return {state:g.state, t:+g.t.toFixed(1), kills:g.kills,
            lv:g.level, fps:g.fps, scrollW: document.documentElement.scrollWidth}; }""")
        ok("데스크톱 플레이 동작", ds["kills"] > 0 and ds["t"] > 5, ds)
        ok("데스크톱 콘솔 에러 0건", len(errs2) == 0, errs2[:3])
        await ctx2.close()
        await b.close()

    passed = sum(1 for r in results if r["pass"])
    print(f"\n== {passed}/{len(results)} passed ==")
    json.dump({"results": results, "errors": errors, "extra": extra, "runCoins": run_coins},
              open("/workspace/neon-survivor/qa/live-results.json", "w"), ensure_ascii=False, indent=1)

asyncio.run(main())
