import asyncio, statistics, time
from playwright.async_api import async_playwright

MOVE = open("/workspace/neon-survivor/qa/move.js").read()


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        ctx = await b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2,
                                  is_mobile=True, has_touch=True)
        pg = await ctx.new_page()
        errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        await pg.goto("file:///workspace/neon-survivor/index.html")
        await pg.wait_for_timeout(500)
        await pg.evaluate("() => localStorage.clear()")
        await pg.click("#btnStart")
        await pg.wait_for_timeout(400)
        down = set(); samples = []; lv = 0; deaths = 0
        t0 = time.time()
        while time.time() - t0 < float(__import__("os").environ.get("DUR","50")):
            st = await pg.evaluate("""() => { const g=window.__ns.game, p=g.p;
                return {s:g.state, t:+g.t.toFixed(1), on:g.enemies.filter(e=>!e.dead && Math.abs(e.x-p.x)<195 && Math.abs(e.y-p.y)<422).length,
                        all:g.enemies.length, hp:Math.round(p.hp), max:p.maxHp, lv:g.level, kills:g.kills}; }""")
            if st["s"] == "levelup":
                await pg.wait_for_timeout(420)
                pick = await pg.evaluate("""() => { const g=window.__ns.game; const order={newWeapon:0,weapon:1,passive:2,heal:3,coin:4};
                    let best=0, bv=99; g.choices.forEach((c,i)=>{ const p=order[c.kind]!=null?order[c.kind]:9; if(p<bv){bv=p;best=i;} });
                    return best; }""")
                await pg.click('.card[data-i="%d"]' % pick); lv += 1; continue
            if st["s"] == "over":
                deaths += 1; break
            samples.append(st["on"])
            mv = await pg.evaluate(MOVE)
            want = set()
            if mv["vx"] < -0.25: want.add("a")
            if mv["vx"] > 0.25: want.add("d")
            if mv["vy"] < -0.25: want.add("w")
            if mv["vy"] > 0.25: want.add("s")
            for k in down - want: await pg.keyboard.up(k)
            for k in want - down: await pg.keyboard.down(k)
            down = want
            await pg.wait_for_timeout(200)
        for k in down: await pg.keyboard.up(k)
        st = await pg.evaluate("() => { const g=window.__ns.game; return {t:+g.t.toFixed(1), kills:g.kills, lv:g.level, hp:Math.round(g.p.hp), max:g.p.maxHp, all:g.enemies.length}; }")
        print("final", st, "deaths", deaths, "levelups", lv)
        print("onScreen min/avg/max:", min(samples), round(statistics.mean(samples), 1), max(samples), "n=", len(samples))
        print("errors", errs)
        await pg.screenshot(path="/workspace/neon-survivor/shots/dens-%d.png" % int(time.time()))
        await b.close()

asyncio.run(main())
