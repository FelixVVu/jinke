"""Release gate: exercise the shipped review package, real MapLibre and real Explore tiles."""
import asyncio
import functools
import hashlib
import json
import http.server
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import threading
from urllib.parse import urlsplit
from playwright.async_api import async_playwright, expect

class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass

CASES = [
    (('SMIC','中芯国际'), 'candidate:B0FFFV60W5','中芯国际','隔离'),
    (('Hua Hong','华虹'), 'candidate:B0LA7UOCSL','华虹(集团)有限公司','隔离'),
    (('AMD','超威半导体'), 'amd-boyun','AMD（超威半导体）','可靠地图标注'),
    (('USI','环旭'), 'candidate:B001559Z7C','环旭电子股份有限公司(张江厂)','隔离'),
    (('OmniVision','豪威'), 'candidate:B0H3YC7RYM','豪威集团','待核实'),
    (('SAP','思爱普'), 'office-a687151c1b1fc0bded20bdd0','思爱普有限公司','可靠地图标注'),
    (('NVIDIA','英伟达'), 'office-6416a1738f6ca3e36b50c291','英伟达半导体科技(上海)有限公司','可靠地图标注'),
]

async def check(url, cache, workplaces):
    async with async_playwright() as pw:
        browser=await pw.chromium.launch(executable_path=os.environ.get('JINKE_CHROMIUM') or shutil.which('chromium'),args=['--no-sandbox','--enable-unsafe-swiftshader','--use-angle=swiftshader','--disable-dev-shm-usage'])
        page=await browser.new_page(viewport={'width':1500,'height':1000})
        errors=[]; providers=set(); limit=asyncio.Semaphore(5)
        page.on('pageerror',lambda ex:errors.append(str(ex)))
        # Relay public map assets for headless runners behind an HTTPS proxy.
        # Keep the original URLs and bytes; observe the actual MapLibre instance in the test only.
        async def route(r):
            u=r.request.url; host=urlsplit(u).hostname
            if host=='127.0.0.1':return await r.continue_()
            providers.add(host)
            if host not in ('unpkg.com','tiles.openfreemap.org'):return await r.abort()
            file=cache/hashlib.sha256(u.encode()).hexdigest()
            async with limit:
                if not file.exists():
                    res=await asyncio.to_thread(subprocess.run,['curl','-fsSL','--compressed','--max-time','15','-A','Jinke Review Map acceptance test',u],capture_output=True)
                    if res.returncode:return await r.abort()
                    file.write_bytes(res.stdout)
            data=file.read_bytes()
            ct='application/octet-stream'
            if u.endswith('.js'):
                ct='application/javascript'
                data+=b';{const Base=maplibregl.Map;maplibregl.Map=class extends Base {constructor(o){super(o);window.__acceptanceMap=this;}}}'
            elif u.endswith('.css'):ct='text/css'
            elif u.endswith('/planet'):ct='application/json'
            await r.fulfill(body=data,content_type=ct,headers={'access-control-allow-origin':'*'})
        await page.route('**/*',route)
        try:
            await page.goto(url,wait_until='domcontentloaded',timeout=90000)
            await expect(page.locator('#tier-count-mapped')).to_be_attached(timeout=60000)
            await page.locator('[data-limit="all"]').click()
            for k,n in [('verified',9),('mapped',698),('candidate',780)]:
                await expect(page.locator('#tier-count-'+k)).to_have_text(str(n))
            # Before the first search, verify the default-on source, its clusters and each
            # priority workplace. Click a real rendered circle using the browser mouse.
            await expect(page.locator('#tier-count-workplace')).to_have_text('32')
            workplace_box=page.locator('#companyAccess label').filter(has=page.locator('#tier-count-workplace')).locator('input')
            await expect(workplace_box).to_be_checked()
            await page.wait_for_function("window.__acceptanceMap?.getLayer('tier-workplace-point') && window.__acceptanceMap.getSource('tier-workplace')?.loaded()",timeout=90000)
            sites=await page.evaluate("async()=> (await window.__acceptanceMap.getSource('tier-workplace').getData()).features")
            assert len(sites)==32
            assert await page.evaluate("window.__acceptanceMap.getSource('tier-workplace').serialize().cluster")
            for name in ['中芯国际','上海华虹（集团）有限公司','上海华虹宏力半导体制造有限公司','上海华力']:
                record=next(r for r in workplaces if r['company_name']==name)
                pin=next(f for f in sites if f['properties']['id']==record['id'])
                assert pin['geometry']['coordinates']==[record['longitude'],record['latitude']]
            smic=next(r for r in workplaces if r['company_name']=='中芯国际')
            await page.evaluate("p=>window.__acceptanceMap.jumpTo({center:p,zoom:16})",[smic['longitude'],smic['latitude']])
            await page.wait_for_function("""id=>window.__acceptanceMap.queryRenderedFeatures({layers:['tier-workplace-point']}).some(f=>f.properties.id===id)""",arg=smic['id'],timeout=60000)
            xy=await page.evaluate("""p=>{const m=window.__acceptanceMap,q=m.project(p),b=m.getCanvas().getBoundingClientRect();return [b.left+q.x,b.top+q.y]}""",[smic['longitude'],smic['latitude']])
            await page.mouse.click(*xy)
            card=page.locator(f'[data-company-id="{smic["id"]}"]')
            await expect(card).to_contain_text('园区代表点')
            await expect(card).to_contain_text('总部办公、设计与制造')
            await page.locator('.company-drawer-close').click()
            await page.locator('[data-limit="10"]').click()
            await expect(page.locator('#tier-count-workplace')).to_have_text('3')
            for box in await page.locator('#companyAccess fieldset input').all():await box.uncheck()
            master=page.locator('#showCompanyOffices');await master.uncheck()
            await page.locator('#companyInventorySearch').click()
            field=page.locator('#companyDrawerSearch')
            for queries,id,name,status in CASES:
                for query in queries:
                    await field.fill(query)
                    card=page.locator(f'[data-company-id="{id}"][data-match="name"]')
                    await expect(card.locator('strong')).to_have_text(name)
                    await expect(card.locator('.company-review-badge')).to_contain_text(status)
                    await card.click()
                    await expect(card).to_have_attribute('aria-pressed','true')
                    await expect(master).not_to_be_checked()
            for query in ['Hua Hong Grace','Shanghai Huali','SMIC','华虹集团']:
                await field.fill(query)
                await expect(page.locator('[data-company-id^="workplace-"][data-match="name"]').first).to_contain_text('有据企业工作地点')
            await field.fill('华虹')
            await expect(page.locator('[data-match="address"]').first).to_contain_text('地址 / 地区匹配')
            await field.fill('AMD')
            await expect(page.locator('[data-company-id="amd-huanke"]')).to_contain_text('未上图')
            await field.press('Escape')
            await expect(page.locator('#basemap')).to_have_value('explore')
            # Actual decoded streets are required: a successful style JSON alone is insufficient.
            await page.wait_for_function("window.__acceptanceMap?.getLayer('tier-selected') && window.__acceptanceMap.querySourceFeatures('openfreemap',{sourceLayer:'transportation'}).length>0",timeout=90000)
            assert not any('cartocdn' in (p or '') for p in providers),providers
            assert not errors,errors
            print('PASS: 14 bilingual searches, exact identities and statuses, hidden layers, address-only matches, inventory counts, decoded Explore streets.',flush=True)
        except Exception:
            print('Browser errors:',errors,'Controls:',await page.locator('#companyAccessStatus').all_text_contents(),'Drawer:',await page.locator('.company-drawer-count').all_text_contents(),flush=True)
            raise
        finally:
            await page.unroute_all(behavior='ignoreErrors')
            await browser.close()

if __name__=='__main__':
    dist=Path(sys.argv[1]).resolve()
    assert 'tiers-v1' in (dist/'index.html').read_text()
    with tempfile.TemporaryDirectory() as tmp:
        cache=Path(os.environ.get('JINKE_ACCEPTANCE_CACHE',tmp));cache.mkdir(exist_ok=True)
        with http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Quiet,directory=dist)) as server:
            threading.Thread(target=server.serve_forever,daemon=True).start()
            asyncio.run(check(f'http://127.0.0.1:{server.server_port}/',cache,json.loads((dist/'data/company-access-review/tiers/workplaces.json').read_text())))
