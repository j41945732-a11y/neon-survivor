import asyncio, time
from playwright.async_api import async_playwright

URL = "https://j41945732-a11y.github.io/neon-survivor/"
SHOTS = "/workspace/neon-survivor/shots"
UA_M = ("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 "
        "(KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1")

# 젬을 향해 파고드는 플레이 (화면이 가장 붐비는 순간을 잡기 위한 실제 플레이)
MOVE = """() => { const g=window.__ns.game, p=g.p;
  let gx=null, gy=null, gd=1e9;
  for (const gm of g.gems) { const d=Math.hypot(p.x-gm.x,p.y-gm.y); if (d<gd){gd=d;gx=gm.x;gy=gm.y;} }
  let vx=0, vy=0;
  if (gx !== null) { const dx=gx-p.x, dy=gy-p.y, d=Math.hypot(dx,dy)||1; vx=dx/d; vy=dy/d; }
  else { vx = Math.cos(g.t*0.8); vy = Math.sin(g.t*0.8); }
  // 너무 가까운 적은 살짝 피함
  let ax=0, ay=0;
  for (const e of g.enemies) { if (e.dead) continue; const dx=p.x-e.x, dy=p.y-e.y, d=Math.hypot(dx,dy)||1;
    if (d<70) { ax+=dx/d*(70-d)/70; ay+=dy/d*(70-d)/70; } }
  return {vx: vx + ax*1.4, vy: vy + ay*1.4}; }"""

PICK = """() => { const g=window.__ns.game, order={newWeapon:0,weapon:1,passive:2,heal:3,coin:4};
  let best=0, bv=99; g.choices.forEach((c,i)=>{ const p = order[c.kind]!=null?order[c.kind]:9; if(p<bv){bv=p;best=i;} });
  return best; }"""

ST = """() => { const g=window.__ns.game, p=g.p;
  return {state:g.state, t:+g.t.toFixed(1), on:g.enemies.filter(e=>!e.dead && Math.abs(e.x-p.x)<innerWidth/2 && Math.abs(e.y-p.y)<innerHeight/2).length,
    kills:g.kills, lv:g.level, hp:Math.round(p.hp), all:g.enemies.length}; }"""


class Bot:
    def __init__(self, pg):
        self.pg = pg; self.d = set()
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


async def main():
    async with async_playwright() as p:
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
        await pg.wait_for_timeout(800)
        await pg.click("#btnStart")
        await pg.wait_for_timeout(400)
        bot = Bot(pg)
        best = 0
        t0 = time.time()
        shot = False
        while time.time() - t0 < 70:
            s = await pg.evaluate(ST)
            if s["state"] == "levelup":
                await bot.clear()
                pick = await pg.evaluate(PICK)
                await pg.click('.card[data-i="%d"]' % pick)
                await pg.wait_for_timeout(240)
                continue
            if s["state"] != "play":
                print("ended", s); break
            if s["on"] > best: best = s["on"]
            if not shot and s["t"] > 22 and s["on"] >= 14:
                await pg.screenshot(path=f"{SHOTS}/mobile-play.png")
                shot = True
                print("shot at", s)
                break
            mv = await pg.evaluate(MOVE)
            await bot.set(mv["vx"], mv["vy"])
            await pg.wait_for_timeout(120)
        await bot.clear()
        print("best onscreen", best, "errors", errs)
        await b.close()

asyncio.run(main())
