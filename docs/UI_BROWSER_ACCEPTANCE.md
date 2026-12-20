# Local UI browser acceptance

## Method

The existing `ui/workspace-usability` implementation at
`178139702bb499b323f10724d021ca34ccd5b4d6` was reviewed against its parent.
The review covered the 28 changed files, including the public pages, workspace
shell, shared controls, data presentation and comparison tests.

The application was built locally and served with Next.js on loopback.
Python Playwright drove the installed Chromium browser. The workspace was
opened through Demo Mode. The browser script records navigation, visible
controls, document widths, console errors and failed requests, with screenshots
for representative routes. Run it after `npm run build` with Python Playwright
and its Chromium browser already available.

```text
python scripts/browser-acceptance.py
```

Set `AGRIRISE_BROWSER_OUTPUT` to choose the evidence directory. Otherwise the
script uses a temporary directory. It does not install packages or change
application settings. Market success-path fixtures are intercepted in the
browser only and never enter the application or its data store.

## Coverage

All 20 requested routes were visited at 1440×900, 1920×1080, 1024×768,
768×1024, 375×812 and 430×932. The final run found no document-level horizontal
overflow at these sizes. The home, contact, overview, map, market and insights
layouts were also visually inspected at the six sizes.

The final Chromium run completed 120 route/viewport checks and 35 interaction
checks with zero recorded action failures. Browser console output included 21
HTTP 502 resource errors and 7 DNS errors during external-data requests.
No uncaught page errors were recorded.

TypeScript, the production build and ESLint completed successfully. ESLint
reported 26 warnings and no errors. The comparison presentation tests passed
3/3, climate tests passed 7/7 and vegetation tests passed 25/25.

| Routes | Interaction evidence |
| --- | --- |
| Home, about, services, pricing, contact, spotlight | Site navigation, mobile menu, pricing signup link, theme and language menus, help guide, contact validation and subject selection |
| Login, signup | Required-field validation and password visibility |
| Overview | Demo entry, dataset search and workspace navigation |
| Climate | Location selection, coordinate fields and source tabs |
| Map | Zoom, reset, layer disclosure, region selection and mobile navigation dialog |
| Market intelligence | Commodity, region, market and period selection, refresh and exchange disclosure; browser-only fixtures exercised chart and observation table |
| Analytics, comparison | Chart hover |
| Insights | Region and report-scope selection |
| Upload | Demo-mode restriction |
| Sources | Core and all-source filters |
| Audit, security | Planned-module states |
| Settings | Local cache action and confirmation |

## Corrections

The mobile header, pricing cards and report action layout were adjusted to
avoid overflow. Login and signup now render when authentication is
unconfigured and explain unavailable authentication actions. The overview
avoids querying stored sync status in demo mode. The home map uses an existing
local outline and keyboard-accessible country controls.

Market Intelligence now exposes commodity, region, market and survey-period
filters, a chart and an observation table. Secondary exchange information
loads when opened. Published units and source attribution remain separate.
The stored-analysis panel no longer generates charts, signatures or
recommendations from unsupported assumptions. The help guide directs users to
available views without asserting unverified prices or privacy guarantees.

## Limitations

External publishers returned network failures or HTTP 502 in this environment.
The live market, climate, satellite and map data paths could therefore be
observed in their unavailable states. The successful market chart and table
were verified with browser-only fixtures. External translation could not be
verified. Authentication, persistent uploads, authenticated report generation
and account operations require configured services and credentials. Demo mode
does not establish those workflows. No production deployment was tested.

## Final code review

The final review removed unused state and imports, narrowed upload and translation
types, labeled stored demo analyses, and corrected a nested main landmark.
The updated local build was tested again with the browser procedure above.

The 26 remaining lint warnings comprise 13 explicit-any warnings in existing
data, service and chart code, 8 unused-variable warnings in existing modules,
and 5 image optimization warnings for existing public-page images. They were
left outside this UI correction scope. The warnings do not establish runtime
correctness for those modules. No API routes, dependency files or environment
configuration changed in this branch.
