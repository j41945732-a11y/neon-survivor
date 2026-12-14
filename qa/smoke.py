import asyncio, json, sys, os
from playwright.async_api import async_playwright

URL = os.environ.get("NS_URL", "http://127.0.0.1:8123/index.html")
UA = ("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 "
      "(KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1")
SHOTS = os.environ.get("NS_SHOTS", "/workspace/neon-survivor/shots")
os.makedirs(SHOTS, exist_ok=True)

async def main():
    logs, errors = [], []
    async with async_playwright() as p:
        b = await p.chromium.launch()
        ctx = await b.new_context(viewport={"width":390,"height":844}, device_scale_factor=2,
            is_mobile=True, has_touch=True, locale="ko-KR", timezone_id="Asia/Seoul", user_agent=UA)
        pg = await ctx.new_page()
        pg.on("console", lambda m: (logs.append((m.type, m.text)), errors.append(m.text) if m.type=="error" else None))
        pg.on("pageerror", lambda e: errors.append("PAGEERROR: "+str(e)))
        await pg.goto(URL, wait_until="load")
        await pg.wait_for_timeout(1200)
        await pg.screenshot(path=f"{SHOTS}/smoke-title.png")
        st = await pg.evaluate("() => ({state: window.__ns && window.__ns.game.state, hasGame: !!window.__ns})")
        print("state after load:", st)
        await pg.click("#btnStart")
        await pg.wait_for_timeout(600)
        print("after start:", await pg.evaluate("() => window.__ns.game.state"))
        # move via keyboard
        await pg.keyboard.down("d")
        await pg.wait_for_timeout(1200)
        await pg.keyboard.up("d")
        await pg.wait_for_timeout(4000)
        info = await pg.evaluate("""() => { const g=window.__ns.game; return {state:g.state, t:+g.t.toFixed(2), enemies:g.enemies.length,
            bullets:g.bullets.length, kills:g.kills, xp:+g.xp.toFixed(1), level:g.level, gems:g.gems.length,
            fps:g.fps, hp:+g.p.hp.toFixed(0)}; }""")
        print("after 5s:", info)
        await pg.screenshot(path=f"{SHOTS}/smoke-play.png")
        await pg.wait_for_timeout(4000)
        info = await pg.evaluate("""() => { const g=window.__ns.game; return {state:g.state, t:+g.t.toFixed(2), enemies:g.enemies.length,
            kills:g.kills, level:g.level, xp:+g.xp.toFixed(1), hp:+g.p.hp.toFixed(0), fps:g.fps, choices: g.choices && g.choices.map(c=>c.name)}; }""")
        print("after 9s:", info)
        await pg.screenshot(path=f"{SHOTS}/smoke-play2.png")
        print("errors:", errors[:10])
        print("console:", logs[-10:])
        await b.close()

asyncio.run(main())
