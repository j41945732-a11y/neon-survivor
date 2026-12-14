import asyncio, time, os
from playwright.async_api import async_playwright

URL = "https://j41945732-a11y.github.io/neon-survivor/"
SHOTS = "/workspace/neon-survivor/shots"
UA_M = ("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 "
        "(KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1")

MOVE = """() => { const g=window.__ns.game, p=g.p;
  let vx=0, vy=0, n=0;
  for (const e of g.enemies) { if (e.dead) continue;
    const dx=p.x-e.x, dy=p.y-e.y, d=Math.hypot(dx,dy)||1;
    if (d<290) { const w=Math.pow((290-d)/290,1.6); vx+=dx/d*w; vy+=dy/d*w; n++; } }
  let gx=0, gy=0, gd=1e9;
  for (const gm of g.gems) { const d=Math.hypot(p.x-gm.x,p.y-gm.y); if (d<gd){gd=d;gx=gm.x;gy=gm.y;} }
  if (n < 0.4 && gd < 440) { const dx=gx-p.x, dy=gy-p.y, d=Math.hypot(dx,dy)||1; vx+=dx/d*0.95; vy+=dy/d*0.95; }
  if (n === 0 && gd >= 440) { vx = Math.cos(g.t*0.6); vy = Math.sin(g.t*0.6); }
  return {vx, vy}; }"""

PICK = """() => { const g=window.__ns.game, order={newWeapon:0,weapon:1,passive:2,heal:3,coin:4};
  let best=0, bv=99; g.choices.forEach((c,i)=>{ const p = order[c.kind]!=null?order[c.kind]:9; if(p<bv){bv=p;best=i;} });
  return best; }"""

ST = """() => { const g=window.__ns.game, p=g.p; const sc=document.querySelector('.screen.show');
  return {state:g.state, t:+g.t.toFixed(1), on:g.enemies.filter(e=>!e.dead && Math.abs(e.x-p.x)<innerWidth/2 && Math.abs(e.y-p.y)<innerHeight/2).length,
    kills:g.kills, lv:g.level, coins:g.runCoins, screen: sc?sc.id:null,
    boss:g.boss?{d:Math.round(Math.hypot(g.boss.x-p.x,g.boss.y-p.y)), hp:Math.round(g.boss.hp)}:null}; }"""


class Bot:
    def __init__(self, pg):
        self.pg = pg
        self.d = set()

    async def set(self, vx, vy):
        w = set()
        if vx < -0.25: w.add("a")
        if vx > 0.25: w.add("d")
        if vy < -0.25: w.add("w")
        if vy > 0.25: w.add("s")
        for k in list(self.d - w): await self.pg.keyboard.up(k); self.d.discard(k)
        for k in w - self.d: await self.pg.keyboard.down(k); self.d.add(k)

    async def clear(self):
        for k in list(self.d): await self.pg.keyboard.up(k)
        self.d.clear()


async def play_mobile(p):
    b = await p.chromium.launch()
    ctx = await b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2,
                              is_mobile=True, has_touch=True, locale="ko-KR",
                              timezone_id="Asia/Seoul", user_agent=UA_M)
    pg = await ctx.new_page()
    errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.on("console", lambda m: errs.append(m.text) if m.type == "error" else None)
    await pg.goto(URL, wait_until="networkidle")
    await pg.evaluate("() => localStorage.clear()")
    await pg.reload(wait_until="load")
    await pg.wait_for_timeout(900)
    await pg.screenshot(path=f"{SHOTS}/mobile-title.png")
    await pg.click("#btnStart")
    await pg.wait_for_timeout(500)

    bot = Bot(pg)
    got = {"play": False, "levelup": False, "pause": False, "boss": False}
    t0 = time.time()
    while time.time() - t0 < 50:
        s = await pg.evaluate(ST)
        if s["state"] == "levelup":
            await bot.clear()
            await pg.wait_for_timeout(620)
            if not got["levelup"]:
                await pg.screenshot(path=f"{SHOTS}/mobile-levelup.png")
                got["levelup"] = True
            pick = await pg.evaluate(PICK)
            await pg.click('.card[data-i="%d"]' % pick)
            await pg.wait_for_timeout(260)
            continue
        if s["state"] != "play":
            break
        mv = await pg.evaluate(MOVE)
        await bot.set(mv["vx"], mv["vy"])
        if not got["play"] and s["t"] > 32 and s["on"] >= 12:
            await pg.screenshot(path=f"{SHOTS}/mobile-play.png")
            got["play"] = True
            print("play shot", s)
        if not got["pause"] and s["t"] > 45:
            await bot.clear()
            await pg.click("#btnPause")
            await pg.wait_for_timeout(400)
            await pg.screenshot(path=f"{SHOTS}/mobile-pause.png")
            await pg.click("#btnResume")
            await pg.wait_for_timeout(300)
            got["pause"] = True
        await pg.wait_for_timeout(130)
    if not got["play"]:
        await pg.screenshot(path=f"{SHOTS}/mobile-play.png")
    await bot.clear()

    # 보스 컷
    await pg.evaluate("() => { const g=window.__ns.game; if (g.t < 59.2) g.t = 59.2; g.p.hp = g.p.maxHp; g.p.invuln = 30; }")
    t1 = time.time()
    boss_shot = False
    while time.time() - t1 < 15:
        s = await pg.evaluate(ST)
        if s["state"] == "levelup":
            await pg.wait_for_timeout(500); await pg.click('.card[data-i="0"]'); await pg.wait_for_timeout(200); continue
        if s["boss"] and s["boss"]["d"] < 320:
            await pg.wait_for_timeout(250)
            await pg.screenshot(path=f"{SHOTS}/mobile-boss.png")
            boss_shot = True
            print("boss shot", s["boss"])
            break
        await pg.wait_for_timeout(150)

    # 사망 → 결과
    t2 = time.time()
    while time.time() - t2 < 25:
        s = await pg.evaluate(ST)
        if s["state"] == "over": break
        if s["state"] == "levelup":
            await pg.wait_for_timeout(450); await pg.click('.card[data-i="0"]'); await pg.wait_for_timeout(200); continue
        await pg.evaluate("() => { window.__ns.game.p.hp = 1; window.__ns.game.p.invuln = 0; }")
        await pg.wait_for_timeout(250)
    await pg.wait_for_timeout(400)
    await pg.screenshot(path=f"{SHOTS}/mobile-over.png")

    # 클리어 결과 (같은 런의 지표 유지, 시간만 5분으로)
    await pg.click("#btnRetry")
    await pg.wait_for_timeout(700)
    bot2 = Bot(pg)
    t3 = time.time()
    while time.time() - t3 < 26:
        s = await pg.evaluate(ST)
        if s["state"] == "levelup":
            await bot2.clear()
            pick = await pg.evaluate(PICK)
            await pg.click('.card[data-i="%d"]' % pick)
            await pg.wait_for_timeout(250)
            continue
        if s["state"] != "play": break
        mv = await pg.evaluate(MOVE)
        await bot2.set(mv["vx"], mv["vy"])
        await pg.wait_for_timeout(130)
    await bot2.clear()
    await pg.evaluate("() => { const g=window.__ns.game; g.bossIdx = 4; g.p.hp = g.p.maxHp; g.t = 299.4; }")
    t4 = time.time()
    while time.time() - t4 < 6:
        s = await pg.evaluate(ST)
        if s["state"] == "over": break
        await pg.wait_for_timeout(150)
    await pg.wait_for_timeout(1700)
    await pg.screenshot(path=f"{SHOTS}/mobile-clear.png")
    print("clear", await pg.evaluate("() => ({t: document.getElementById('overTime').textContent, k: document.getElementById('overKills').textContent, c: document.getElementById('overCoins').textContent})"))

    # 상점 (코인 시드 후)
    await pg.evaluate("() => { const k='neon-survivor.v1'; const m=JSON.parse(localStorage.getItem(k)||'{}'); m.coins=Math.max(400, m.coins||0); localStorage.setItem(k, JSON.stringify(m)); }")
    await pg.reload(wait_until="load")
    await pg.wait_for_timeout(700)
    await pg.click("#btnShopOpen")
    await pg.wait_for_timeout(450)
    await pg.screenshot(path=f"{SHOTS}/mobile-shop.png")
    print("errors", errs)
    await b.close()


async def play_desktop(p):
    b = await p.chromium.launch()
    ctx = await b.new_context(viewport={"width": 1440, "height": 900}, locale="ko-KR", timezone_id="Asia/Seoul")
    pg = await ctx.new_page()
    errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    await pg.goto(URL, wait_until="networkidle")
    await pg.evaluate("() => localStorage.clear()")
    await pg.reload(wait_until="load")
    await pg.wait_for_timeout(700)
    await pg.screenshot(path=f"{SHOTS}/desktop-title.png")
    await pg.click("#btnStart")
    await pg.wait_for_timeout(400)
    bot = Bot(pg)
    got = {"play": False, "levelup": False}
    t0 = time.time()
    while time.time() - t0 < 26:
        s = await pg.evaluate(ST)
        if s["state"] == "levelup":
            await bot.clear()
            await pg.wait_for_timeout(620)
            if not got["levelup"]:
                await pg.screenshot(path=f"{SHOTS}/desktop-levelup.png"); got["levelup"] = True
            pick = await pg.evaluate(PICK)
            await pg.click('.card[data-i="%d"]' % pick)
            await pg.wait_for_timeout(260)
            continue
        if s["state"] != "play": break
        mv = await pg.evaluate(MOVE)
        await bot.set(mv["vx"], mv["vy"])
        if not got["play"] and s["t"] > 12:
            await pg.screenshot(path=f"{SHOTS}/desktop-play.png"); got["play"] = True
        await pg.wait_for_timeout(130)
    await bot.clear()
    print("desktop errors", errs)
    await b.close()


async def main():
    async with async_playwright() as p:
        await play_mobile(p)
        await play_desktop(p)

asyncio.run(main())
