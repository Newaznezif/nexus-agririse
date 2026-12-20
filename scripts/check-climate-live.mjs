import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ts = require('typescript');
require.extensions['.ts'] = (loaded, filename) => {
  const compiled = ts.transpileModule(readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  });
  loaded._compile(compiled.outputText, filename);
};
const { getClimateIndices } = require(fileURLToPath(new URL('../lib/data/climateIndices.ts', import.meta.url)));
const result = await getClimateIndices({
  name: 'Addis Ababa', admin1: 'Addis Ababa', admin2: null,
  latitude: 9.03, longitude: 38.74, coordinateSource: 'default',
});
if (!result.ok) {
  console.error(JSON.stringify({ ok: false, code: result.error.code }));
  process.exitCode = 1;
} else {
  console.log(JSON.stringify({
    ok: true, observedThrough: result.data.observedThrough,
    spi: result.data.scales.map(({ scaleMonths, status }) => ({ scaleMonths, status })),
    spei: result.data.spei.map(({ scaleMonths, status }) => ({ scaleMonths, status })),
  }));
}
