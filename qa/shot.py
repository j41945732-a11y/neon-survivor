import asyncio, json, os, sys, time
from playwright.async_api import async_playwright

URL = os.environ.get("NS_URL", "file:///workspace/neon-survivor/index.html")
SHOTS = "/workspace/neon-survivor/shots"
UA_M = ("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 "
        "(KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1")
MOVE = open("/workspace/neon-survivor/qa/move.js").read()

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        ctx = await b.new_context(viewport={"width":390,"height":844}, device_scale_factor=2,
            is_mobile=True, has_touch=True, locale="ko-KR", timezone_id="Asia/Seoul", user_agent=UA_M)
        pg = await ctx.new_page()
        errs=[]
        pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.on("console", lambda m: errs.append(m.type+": "+m.text) if m.type=="error" else None)
        await pg.goto(URL, wait_until="load")
        await pg.wait_for_timeout(700)
        await pg.evaluate("() => localStorage.clear()")
        await pg.reload(wait_until="load")
        await pg.wait_for_timeout(600)
        await pg.click("#btnStart")
        t0=time.time(); levelups=0
        while time.time()-t0 < float(os.environ.get("NS_DUR","22")):
            st = await pg.evaluate("() => ({s:window.__ns.game.state, t:window.__ns.game.t, n:window.__ns.game.enemies.length})")
            if st["s"]=="levelup":
                await pg.screenshot(path=f"{SHOTS}/mobile-levelup.png")
                await pg.click('.card[data-i="0"]'); levelups+=1
                await pg.wait_for_timeout(150); continue
            mv = await pg.evaluate(MOVE)
            await pg.keyboard.up("w"); await pg.keyboard.up("a"); await pg.keyboard.up("s"); await pg.keyboard.up("d")
            if mv["vx"]<-0.25: await pg.keyboard.down("a")
            if mv["vx"]>0.25: await pg.keyboard.down("d")
            if mv["vy"]<-0.25: await pg.keyboard.down("w")
            if mv["vy"]>0.25: await pg.keyboard.down("s")
            await pg.wait_for_timeout(120)
        await pg.keyboard.up("w"); await pg.keyboard.up("a"); await pg.keyboard.up("s"); await pg.keyboard.up("d")
        st = await pg.evaluate("""() => { const g=window.__ns.game; return {t:+g.t.toFixed(1), kills:g.kills, lvl:g.level,
            enemies:g.enemies.length, weapons:g.weapons.map(w=>w.id+':'+w.lvl), fps:g.fps, hp:+g.p.hp.toFixed(0)}; }""")
        print("state:", st, "levelups:", levelups, "errors:", errs)
        # 레벨업 상태면 정리 후 촬영
        for _ in range(6):
            st2 = await pg.evaluate("() => window.__ns.game.state")
            if st2 == "levelup":
                await pg.wait_for_timeout(450)
                await pg.screenshot(path=f"{SHOTS}/mobile-levelup.png")
                await pg.click('.card[data-i="0"]')
                await pg.wait_for_timeout(250)
            else:
                break
        await pg.wait_for_timeout(500)
        await pg.screenshot(path=f"{SHOTS}/mobile-action.png")
        await pg.screenshot(path=f"{SHOTS}/mobile-action-full.png", full_page=False)
        await b.close()

asyncio.run(main())
