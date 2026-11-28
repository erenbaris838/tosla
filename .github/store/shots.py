"""Store screenshots for Tosla. Env: APP, OUT, LANGS."""
import asyncio, os
from playwright.async_api import async_playwright
APP = os.environ.get('APP', 'http://localhost:8765/')
OUT = os.environ.get('OUT', 'shots')
LANGS = os.environ.get('LANGS', 'en,tr,de,es,fr,it,pt,ru,ja,zh').split(',')
SIZE = tuple(int(x) for x in os.environ.get('SIZE', '1920x1080').split('x'))
SCENES = [('1-action', 'action'), ('2-lobby', 'lobby'), ('3-round', 'round'), ('4-menu', 'menu'), ('5-champ', 'champ')]
ARGS = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']
async def main():
    os.makedirs(OUT, exist_ok=True)
    async with async_playwright() as p:
        b = await p.chromium.launch(args=ARGS)
        for lang in LANGS:
            for fname, scene in SCENES:
                ctx = await b.new_context(viewport={'width': SIZE[0], 'height': SIZE[1]}, device_scale_factor=1, locale=lang)
                pg = await ctx.new_page()
                errs = []
                pg.on('pageerror', lambda e: errs.append(str(e)))
                await pg.goto(APP + '?shots=1&lang=' + lang)
                await pg.wait_for_function('window.__tosla')
                await pg.wait_for_timeout(500)
                await pg.evaluate(f"() => window.__tosla.scene('{scene}')")
                await pg.wait_for_timeout(2600 if scene != 'champ' else 3200)
                await pg.evaluate("() => window.__tosla.freeze(true)")
                await pg.wait_for_timeout(400)
                path = os.path.join(OUT, f'{lang}-{fname}.png')
                await pg.screenshot(path=path)
                print(path, errs)
                if errs: raise SystemExit('page errors: ' + '; '.join(errs))
                await ctx.close()
        await b.close()
asyncio.run(main())
