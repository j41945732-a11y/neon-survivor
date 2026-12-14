import asyncio, json, os, sys, time
from playwright.async_api import async_playwright

URL = os.environ.get("NS_URL", "http://127.0.0.1:8123/index.html")
SHOTS = os.environ.get("NS_SHOTS", "/workspace/neon-survivor/shots")
DUR = float(os.environ.get("NS_DUR", "70"))
QUICK = os.environ.get("NS_QUICK", "") == "1"
os.makedirs(SHOTS, exist_ok=True)

UA_M = ("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 "
        "(KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1")

STATE_JS = """() => { const g=window.__ns.game, p=g.p;
  return {state:g.state, t:+g.t.toFixed(2), hp:+p.hp.toFixed(1), maxHp:p.maxHp, kills:g.kills, level:g.level,
          xp:+g.xp.toFixed(1), xpNext:g.xpNext, enemies:g.enemies.length, bullets:g.bullets.length,
          gems:g.gems.length, coinsRun:g.runCoins, weapons:g.weapons.map(w=>w.id+':'+w.lvl),
          passives:g.passives, boss: g.boss? {name:g.boss.def.name, hp:Math.round(g.boss.hp), max:Math.round(g.boss.maxHp)}:null,
          fps:g.fps, choices: g.choices? g.choices.map(c=>({k:c.kind,i:c.id,n:c.name})) : null,
          screen: window.__ns.meta && document.querySelector('.screen.show') ? document.querySelector('.screen.show').id : null,
          coinsMeta: window.__ns.meta.coins, upgrades: window.__ns.meta.upgrades}; }"""

MOVE_JS = """() => { const g=window.__ns.game, p=g.p;
  let vx=0, vy=0, n=0, near=1e9;
  for (const e of g.enemies) { if (e.dead) continue;
    const dx=p.x-e.x, dy=p.y-e.y, d=Math.hypot(dx,dy)||1;
    if (d<300) { const w=Math.pow((300-d)/300,1.6); vx+=dx/d*w; vy+=dy/d*w; n++; }
    if (d<near) near=d; }
  let gx=0, gy=0, gd=1e9;
  for (const gm of g.gems) { const d=Math.hypot(p.x-gm.x,p.y-gm.y); if (d<gd){gd=d;gx=gm.x;gy=gm.y;} }
  for (const c of g.coins) { const d=Math.hypot(p.x-c.x,p.y-c.y); if (d<gd-40){gd=d;gx=c.x;gy=c.y;} }
  if (n < 0.35 && gd < 420) { const dx=gx-p.x, dy=gy-p.y, d=Math.hypot(dx,dy)||1; vx+=dx/d*0.9; vy+=dy/d*0.9; }
  if (n === 0 && gd >= 420) { vx = Math.cos(g.t*0.7); vy = Math.sin(g.t*0.7); }
  return {vx, vy, near:+near.toFixed(0), n}; }"""


class Keys:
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


async def run(p, mobile=True, label="mobile"):
    errs, warns = [], []
    b = await p.chromium.launch()
    ctx = await b.new_context(
        viewport={"width": 390, "height": 844} if mobile else {"width": 1440, "height": 900},
        device_scale_factor=2 if mobile else 1, is_mobile=mobile, has_touch=mobile,
        locale="ko-KR", timezone_id="Asia/Seoul", user_agent=UA_M if mobile else None)
    pg = await ctx.new_page()
    pg.on("console", lambda m: errs.append("CONSOLE " + m.type + ": " + m.text) if m.type == "error" else None)
    pg.on("pageerror", lambda e: errs.append("PAGEERROR: " + str(e)))
    pg.on("requestfailed", lambda r: warns.append("REQFAIL " + r.url))
    await pg.goto(URL, wait_until="load")
    await pg.wait_for_timeout(1000)
    report = {"label": label, "steps": []}

    def log(**kw):
        report["steps"].append(kw)
        print(json.dumps(kw, ensure_ascii=False), flush=True)

    st = await pg.evaluate(STATE_JS)
    log(step="load", state=st["state"], screen=st["screen"], fps=st["fps"])

    if mobile:
        await pg.screenshot(path=f"{SHOTS}/mobile-title.png")
    else:
        await pg.screenshot(path=f"{SHOTS}/desktop-title.png")

    # 시작
    await pg.click("#btnStart")
    await pg.wait_for_timeout(500)
    st = await pg.evaluate(STATE_JS)
    log(step="start", state=st["state"], screen=st["screen"], hp=st["hp"], maxHp=st["maxHp"])

    keys = Keys(pg)
    t0 = time.time()
    levelups = 0
    got_play = got_levelup = got_boss = False
    checkpoints = {}
    while time.time() - t0 < DUR:
        st = await pg.evaluate(STATE_JS)
        if st["state"] == "levelup":
            if not got_levelup:
                await pg.wait_for_timeout(450)
                if mobile:
                    await pg.screenshot(path=f"{SHOTS}/mobile-levelup.png")
                got_levelup = True
            n = len(st["choices"] or [])
            log(step="levelup", t=st["t"], level=st["level"], choices=st["choices"])
            await keys.clear()
            await pg.click('.card[data-i="0"]')
            await pg.wait_for_timeout(220)
            levelups += 1
            continue
        if st["state"] in ("over",):
            log(step="over_during_play", t=st["t"], hp=st["hp"])
            break
        mv = await pg.evaluate(MOVE_JS)
        await keys.set(mv["vx"], mv["vy"])
        if not got_play and st["t"] > 6:
            got_play = True
            if mobile:
                await pg.screenshot(path=f"{SHOTS}/mobile-play.png")
            else:
                await pg.screenshot(path=f"{SHOTS}/desktop-play.png")
            log(step="play_shot", t=st["t"], enemies=st["enemies"], kills=st["kills"], fps=st["fps"])
        if st["boss"] and not got_boss:
            got_boss = True
            await pg.wait_for_timeout(300)
            if mobile:
                await pg.screenshot(path=f"{SHOTS}/mobile-boss.png")
            log(step="boss", boss=st["boss"], t=st["t"])
        await pg.wait_for_timeout(140)

    await keys.clear()
    st = await pg.evaluate(STATE_JS)
    log(step="play_end", t=st["t"], hp=st["hp"], kills=st["kills"], level=st["level"], enemies=st["enemies"],
        weapons=st["weapons"], passives=st["passives"], xp=st["xp"], xpNext=st["xpNext"], coinsRun=st["coinsRun"], fps=st["fps"], state=st["state"])

    if st["state"] == "play":
        # 일시정지 / 재개 검증
        await pg.click("#btnPause")
        await pg.wait_for_timeout(300)
        s2 = await pg.evaluate(STATE_JS)
        paused_t = s2["t"]
        await pg.wait_for_timeout(700)
        s3 = await pg.evaluate(STATE_JS)
        if mobile:
            await pg.screenshot(path=f"{SHOTS}/mobile-pause.png")
        log(step="pause", state=s2["state"], screen=s2["screen"], t_frozen=(s3["t"] == paused_t))
        await pg.click("#btnResume")
        await pg.wait_for_timeout(400)
        s4 = await pg.evaluate(STATE_JS)
        log(step="resume", state=s4["state"], t=s4["t"], screen=s4["screen"])
        # 그만두기 → 결과
        await pg.click("#btnPause")
        await pg.wait_for_timeout(200)
        await pg.click("#btnQuit")
        await pg.wait_for_timeout(400)
        s5 = await pg.evaluate(STATE_JS)
        log(step="quit_result", state=s5["state"], screen=s5["screen"], coinsMeta=s5["coinsMeta"])

    if mobile:
        await pg.screenshot(path=f"{SHOTS}/mobile-over.png")
    # 상점 열기 (결과 화면에서)
    if await pg.query_selector("#btnShopFromOver") and await pg.is_visible("#btnShopFromOver"):
        await pg.click("#btnShopFromOver")
    else:
        await pg.click("#btnTitle")
        await pg.wait_for_timeout(300)
        await pg.click("#btnShopOpen")
    await pg.wait_for_timeout(400)
    if mobile:
        await pg.screenshot(path=f"{SHOTS}/mobile-shop.png")
    shopinfo = await pg.evaluate("""() => ({coins: window.__ns.meta.coins,
        ups: [...document.querySelectorAll('.up')].length,
        chars: [...document.querySelectorAll('.ch')].length,
        buyable: [...document.querySelectorAll('.up-btn')].filter(b=>!b.disabled).length})""")
    log(step="shop", **shopinfo)

    # 가장 싼 업그레이드 구매
    before = await pg.evaluate("() => ({coins: window.__ns.meta.coins, ups: {...window.__ns.meta.upgrades}})")
    btns = await pg.query_selector_all(".up-btn")
    bought = None
    for b_ in btns:
        if not await b_.is_disabled():
            await b_.click()
            bought = await b_.get_attribute("data-up")
            break
    await pg.wait_for_timeout(300)
    after = await pg.evaluate("() => ({coins: window.__ns.meta.coins, ups: {...window.__ns.meta.upgrades}})")
    log(step="buy", bought=bought, coinsBefore=before["coins"], coinsAfter=after["coins"], upsAfter=after["ups"])

    # 새로고침 후 유지
    await pg.reload(wait_until="load")
    await pg.wait_for_timeout(900)
    persist = await pg.evaluate("""() => ({coins: window.__ns.meta.coins, ups: {...window.__ns.meta.upgrades},
        titleCoins: document.getElementById('titleCoins').textContent, best: window.__ns.meta.best})""")
    log(step="persist", **persist)

    # 캐릭터 선택 유지 확인 (코인 충분할 때만 해금 시도)
    await pg.evaluate("() => { localStorage.setItem('neon-survivor.v1', JSON.stringify(Object.assign(JSON.parse(localStorage.getItem('neon-survivor.v1')||'{}'), {coins: 500}))); }")
    await pg.reload(wait_until="load")
    await pg.wait_for_timeout(700)
    await pg.click("#btnShopOpen")
    await pg.wait_for_timeout(300)
    pg.once("dialog", lambda d: asyncio.ensure_future(d.accept()))
    await pg.click(".ch:nth-child(2)")
    await pg.wait_for_timeout(500)
    ch = await pg.evaluate("() => ({char: window.__ns.meta.char, chars: window.__ns.meta.chars, coins: window.__ns.meta.coins})")
    log(step="char_unlock", **ch)
    await pg.click("#btnShopBack")
    await pg.wait_for_timeout(200)
    await pg.click("#btnStart")
    await pg.wait_for_timeout(900)
    ch2 = await pg.evaluate("() => ({char: window.__ns.meta.char, maxHp: window.__ns.game.p.maxHp, speed: Math.round(window.__ns.game.p.speed)})")
    log(step="char_applied", **ch2)

    report["errors"] = errs
    report["warns"] = warns
    print("ERRORS:", json.dumps(errs, ensure_ascii=False))
    print("WARNS:", json.dumps(warns, ensure_ascii=False))
    await b.close()
    return report


async def main():
    async with async_playwright() as p:
        rep = await run(p, mobile=True, label="mobile")
        with open("/workspace/neon-survivor/qa/playtest-mobile.json", "w") as f:
            json.dump(rep, f, ensure_ascii=False, indent=1)

asyncio.run(main())
