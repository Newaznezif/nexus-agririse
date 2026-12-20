import json
import os
import re
import subprocess
import time
import tempfile
import urllib.request
from urllib.parse import urlparse
from pathlib import Path
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
out = Path(os.environ["AGRIRISE_BROWSER_OUTPUT"]) if "AGRIRISE_BROWSER_OUTPUT" in os.environ else Path(tempfile.mkdtemp(prefix="agririse-browser-"))
out.mkdir(parents=True, exist_ok=True)
print("Browser evidence:", out, flush=True)
windows_browsers = Path.home() / "AppData/Local/ms-playwright"
if windows_browsers.exists():
    os.environ.setdefault("PLAYWRIGHT_BROWSERS_PATH", str(windows_browsers))
base = "http://127.0.0.1:3197"
public = ["/", "/about", "/services", "/pricing", "/contact", "/testimonial", "/login", "/signup"]
workspace = ["/dashboard", "/dashboard/climate", "/dashboard/map", "/dashboard/forecasts", "/dashboard/market", "/dashboard/analytics", "/dashboard/comparison", "/dashboard/insights", "/dashboard/upload", "/dashboard/sources", "/dashboard/audit", "/dashboard/security", "/dashboard/settings"]
sizes = [(1440,900),(1920,1080),(1024,768),(768,1024),(375,812),(430,932)]
shots = out / "viewport-shots"
shots.mkdir(exist_ok=True)
report = {"routes": [], "actions": [], "errors": [], "failed_requests": []}
def action(name, fn):
    try:
        fn()
        report["actions"].append({"name":name,"result":"passed"})
    except Exception as exc:
        report["actions"].append({"name":name,"result":"failed","detail":str(exc)[:350]})
def public_navigation(page):
    for label, target in [("About","/about"),("Services","/services"),("Insights","/#insights"),
                          ("Spotlight","/testimonial"),("Pricing","/pricing"),("Contact","/contact"),("Home","/")]:
        page.get_by_role("navigation",name="Site navigation").get_by_role("link",name=label,exact=True).click()
        page.wait_for_url(base+target,timeout=10000)
def inspect(page, route):
    print("Inspect", route, flush=True)
    result = {"path": route}
    try:
        page.wait_for_timeout(350)
        if urlparse(page.url).path != route:
            raise AssertionError(f"Unexpected route: {page.url}")
        page.locator("h1:visible, h2:visible").first.wait_for()
        result["heading"] = page.locator("h1:visible, h2:visible").all_text_contents()[:4]
        result["controls"] = page.locator("button:visible, select:visible, input:visible").evaluate_all("""els => els.slice(0,65).map(e => ({tag:e.tagName, name:(e.getAttribute('aria-label') || e.innerText || e.getAttribute('placeholder') || e.getAttribute('title') || e.type || '').trim().slice(0,65)}))""")
        result["viewports"] = []
        for w,h in sizes:
            page.set_viewport_size({"width":w,"height":h})
            page.wait_for_timeout(120)
            dimensions = page.evaluate("""() => ({width:document.documentElement.scrollWidth, viewport:innerWidth, height:document.documentElement.scrollHeight, offenders:[...document.querySelectorAll('body *')].filter(e=>{let r=e.getBoundingClientRect();return r.width>0 && r.right>innerWidth+2 && getComputedStyle(e).position!=='fixed' && !e.closest('[class*=overflow-x-auto]')}).slice(0,8).map(e=>e.tagName+'.'+String(e.className).slice(0,65))})""")
            result["viewports"].append({"size":f"{w}x{h}", **dimensions})
            if route in ("/","/contact","/dashboard","/dashboard/map","/dashboard/forecasts","/dashboard/insights"):
                page.screenshot(path=str(shots / f"{route.strip('/').replace('/','-') or 'home'}-{w}.png"),timeout=10000)
        page.set_viewport_size({"width":1440,"height":900})
    except Exception as exc:
        result["error"] = str(exc)[:350]
    report["routes"].append(result)
    (out / "browser-acceptance.json").write_text(json.dumps(report,indent=2),encoding="utf-8")
with open(out / "browser-server.log","w",encoding="utf-8") as log:
    server = subprocess.Popen(["node", str(root / "node_modules/next/dist/bin/next"), "start", "-p", "3197", "-H", "127.0.0.1"], cwd=root, stdout=log, stderr=subprocess.STDOUT)
    try:
        for _ in range(100):
            try:
                urllib.request.urlopen(base, timeout=2)
                break
            except Exception:
                if server.poll() is not None:
                    raise RuntimeError("Next server exited; inspect browser-server.log")
                time.sleep(.3)
        else:
            raise RuntimeError("Next server startup timed out")
        with sync_playwright() as p:
            browser = p.chromium.launch()
            context = browser.new_context(viewport={"width":1440,"height":900}, reduced_motion="reduce")
            context.set_default_timeout(3500)
            page = context.new_page()
            page.on("pageerror", lambda e: report["errors"].append({"url":page.url,"error":str(e)[:300]}))
            page.on("console", lambda m: report["errors"].append({"url":page.url,"console":m.text[:300]}) if m.type=="error" else None)
            page.on("requestfailed", lambda r: report["failed_requests"].append({"url":r.url.split("?")[0],"failure":r.failure}))
            for route in public:
                try:
                    response = page.goto(base+route, wait_until="domcontentloaded", timeout=30000)
                    inspect(page, route)
                    report["routes"][-1]["status"] = response.status if response else None
                    if route == "/contact":
                        action("contact required validation", lambda: (page.locator("form button[type=submit]").click(), page.locator("form :invalid").first.wait_for()))
                        action("contact subject selection", lambda: page.locator("#contact-subject").select_option(index=1))
                    if route == "/":
                        action("theme toggle round trip", lambda: (page.get_by_role("button",name="Use dark theme").click(),page.get_by_role("button",name="Use light theme").click()))
                        action("language menu open and close", lambda: (page.get_by_role("button",name="Select language").click(),page.get_by_role("button",name="English",exact=True).click()))
                        action("mobile site navigation", lambda: (page.set_viewport_size({"width":375,"height":812}),page.get_by_role("button",name="Open site menu").click(),page.get_by_role("navigation",name="Site menu").get_by_role("link",name="About").click(),page.wait_for_url("**/about"),page.set_viewport_size({"width":1440,"height":900})))
                        action("help guide market question",lambda: (
                            page.goto(base+"/"),
                            page.get_by_role("button",name="Select language").click(),
                            page.get_by_role("button",name="English",exact=True).click(),
                            page.evaluate("window.scrollTo({top: 700, behavior: 'instant'})"),
                            page.get_by_role("button",name="Open help guide").click(timeout=10000),
                            page.get_by_placeholder("Ask about the workspace...").fill("Where are market prices?"),
                            page.get_by_role("button",name="Send question").click(),
                            page.get_by_text("Open Market intelligence",exact=False).wait_for(timeout=5000),
                            page.get_by_role("button",name="Close help guide").last.click()
                        ))
                        action("desktop public navigation",lambda: public_navigation(page))
                        action("home map country control",lambda: (
                            page.get_by_role("button",name="Ethiopia",exact=True).click(),
                            page.get_by_text("Nexus Intelligence Node",exact=True).wait_for()
                        ))
                    if route == "/pricing":
                        action("pricing signup navigation", lambda: (page.get_by_role("link",name="Get Started").click(),page.wait_for_url("**/signup")))
                    if route in ("/login","/signup"):
                        action(route+" empty validation", lambda: (page.locator("form button[type=submit]").first.click(), page.locator("form :invalid").first.wait_for()))
                        action(route+" password visibility", lambda: (page.get_by_role("button",name="Show password",exact=True).click(),page.get_by_role("button",name="Hide password",exact=True).click()))
                except Exception as exc:
                    report["actions"].append({"name":route,"result":"failed","detail":str(exc)[:350]})
            page.goto(base+"/login", wait_until="domcontentloaded")
            action("enter demo workspace", lambda: (page.get_by_role("button",name="Demo Mode",exact=True).click(timeout=10000),page.wait_for_url("**/dashboard",timeout=15000)))
            labels = ["Overview","Climate monitor","Geospatial layers","Weather forecasts","Market intelligence","Analytics","Cross-border intel","AI insights","Upload dataset","Data sources","Audit history","Security alerts","Settings"]
            for route,label in zip(workspace,labels):
                try:
                    if not page.url.split("?")[0].endswith(route):
                        page.locator("aside").get_by_role("link",name=label,exact=False).first.click(timeout=8000)
                        page.wait_for_url("**"+route,timeout=15000)
                    inspect(page,route)
                    if route == "/dashboard":
                        action("overview dataset search",lambda: (page.get_by_placeholder("Search datasets…").fill("maize"),page.get_by_placeholder("Search datasets…").fill("")))
                    if route == "/dashboard/climate":
                        action("climate location selection",lambda: page.locator("select:visible").first.select_option(index=1))
                        action("climate coordinate fields",lambda: (page.get_by_label("Latitude",exact=True).fill("9.02"),page.get_by_label("Longitude",exact=True).fill("38.75")))
                        action("climate source tabs",lambda: (page.get_by_role("button",name="All sources",exact=False).first.click(),page.get_by_role("button",name="Core sources",exact=False).first.click()))
                    if route == "/dashboard/forecasts":
                        action("weather forecast view",lambda: page.get_by_role("heading",name="Weather forecasts").wait_for())
                    if route == "/dashboard/market":
                        action("market commodity maize",lambda: page.get_by_role("button",name="Maize",exact=True).click(timeout=4000))
                        action("market observation period",lambda: page.get_by_label("Observation period").select_option("12"))
                        action("market region and market controls",lambda: (page.get_by_label("Region",exact=True).select_option(index=0),page.get_by_label("Market",exact=True).select_option(index=0)))
                        action("market exchange disclosure",lambda: page.get_by_text("Exchange rates and benchmarks",exact=True).click())
                        action("market refresh",lambda: page.get_by_role("button",name="Re-check feeds").click(timeout=20000))
                        page.screenshot(path=str(out/"market-desktop.png"),full_page=True)
                    if route == "/dashboard/map":
                        action("map zoom and reset",lambda: (page.get_by_role("button",name="Zoom in").click(),page.get_by_role("button",name="Zoom out").click(),page.get_by_role("button",name="Reset the view to all of Ethiopia").click()))
                        action("map layer disclosure",lambda: (page.get_by_text("Additional vector layers",exact=True).click(),page.get_by_text("Additional vector layers",exact=True).click()))
                        action("map region selection",lambda: page.locator("select:visible").last.select_option(index=1))
                        page.set_viewport_size({"width":375,"height":812})
                        action("mobile workspace drawer",lambda: (page.get_by_role("button",name="Open workspace navigation").click(),page.get_by_role("dialog").wait_for(),page.keyboard.press("Escape")))
                        page.screenshot(path=str(out/"map-mobile.png"),full_page=True)
                        page.set_viewport_size({"width":1440,"height":900})
                    if route == "/dashboard/upload":
                        action("demo upload restriction",lambda: page.get_by_role("heading",name="Uploads are unavailable in demo mode").wait_for())
                    if route == "/dashboard/insights":
                        action("insights region selection",lambda: page.get_by_role("button",name="Rwanda",exact=True).click())
                        action("report scope selection",lambda: page.get_by_role("button",name="National",exact=True).click())
                    if route == "/dashboard/settings":
                        action("settings cache notice",lambda: (page.get_by_role("button",name="Clear cache").click(),page.get_by_role("status").filter(has_text=re.compile("Local dashboard cache cleared|No saved dashboard cache")).wait_for()))
                    if route in ("/dashboard/analytics","/dashboard/comparison"):
                        action(route+" chart hover if rendered",lambda: page.locator(".recharts-wrapper:visible").first.hover(timeout=3500))
                    if route == "/dashboard/sources":
                        action("source filters",lambda: (page.get_by_role("button",name="All sources",exact=False).first.click(),page.get_by_role("button",name="Core sources",exact=False).first.click()))
                except Exception as exc:
                    report["actions"].append({"name":route,"result":"failed","detail":str(exc)[:350]})
            # Exercise the successful market-data path with synthetic, browser-only fixtures.
            fixture = context.new_page()
            rows = [
                {"observedOn":f"2025-{m:02d}-01","market":market,"admin1":region,"commodity":"Maize",
                 "unit":"KG","currency":"ETB","price":10+m+offset,"retail":"Retail","priceFlag":""}
                for m in range(1,13) if m != 9 for market,region,offset in [("Market A","Region A",0),("Market B","Region B",3)]
            ]
            def market_fixture(route):
                from urllib.parse import urlparse, parse_qs
                q = parse_qs(urlparse(route.request.url).query)
                mode = q.get("mode",["snapshot"])[0]
                data = ({"series":rows} if mode=="history" else
                        {"asOf":"2025-12","commodities":[]} if mode=="overview" else
                        {"asOfLatestObservation":"2025-12","markets":2,"commodities":1,"rows":rows[-2:],"changes":[]})
                route.fulfill(json={"ok":True,"data":data,"provenance":None,"error":None})
            fixture.route("**/api/data/markets?*",market_fixture)
            # Keep the existing demo session in the same tab; a fresh tab has no demo context.
            page.route("**/api/data/markets?*",market_fixture)
            page.locator("aside").get_by_role("link",name="Market intelligence").first.click()
            page.wait_for_url("**/dashboard/market")
            action("fixture market chart and geography",lambda: (
                page.get_by_role("button",name="Maize",exact=True).click(),
                page.get_by_label("Region",exact=True).select_option("Region A",timeout=15000),
                page.get_by_label("Market",exact=True).select_option("Market A"),
                page.get_by_label("Observation period").select_option("6"),
                page.get_by_text("Observation table",exact=False).click(),
                page.locator("table").filter(has_text="Market A").wait_for(),
                page.locator(".recharts-wrapper").first.wait_for(),
                page.wait_for_function("""() => (document.querySelector('.recharts-line-curve')?.getAttribute('d') || '').split('M').length >= 3""",timeout=10000)
            ))
            page.screenshot(path=str(out/"market-fixture.png"),full_page=True)
            fixture.close()
            browser.close()
    finally:
        server.terminate()
        (out / "browser-acceptance.json").write_text(json.dumps(report,indent=2),encoding="utf-8")
failures = [a for a in report["actions"] if a["result"] == "failed"]
failures += [r for r in report["routes"] if "error" in r]
print(f"Inspected {len(report['routes'])} routes; {len(failures)} action or route failures.", flush=True)
for failure in failures:
    print(json.dumps(failure), flush=True)
raise SystemExit(bool(failures))
