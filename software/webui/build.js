// Baut die Weboberfläche als eine einzige HTML-Datei (JS und CSS inline),
// komprimiert sie mit gzip und schreibt sie als C-Header in die Firmware.
const esbuild = require('esbuild');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const header = path.join(__dirname, '../IRT-ESP/src/webh/index.html.gz.h');

const out = esbuild.buildSync({
    entryPoints: [path.join(__dirname, 'src/main.jsx')],
    bundle: true,
    minify: true,
    write: false,
    outdir: 'out',
    target: 'es2017',
    jsx: 'automatic',
    jsxImportSource: 'preact',
    legalComments: 'none',
});
const file = (ext) => out.outputFiles.find((f) => f.path.endsWith(ext)).text;
const js = file('.js');
if (js.includes('</script')) throw new Error('</script im Bundle');

const icon = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Ctext y='14' font-size='14'%3E%F0%9F%94%A5%3C/text%3E%3C/svg%3E";
const html = `<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark"><title>IRT-ESP</title><link rel="icon" href="${icon}"><style>${file('.css')}</style></head><body><div id="app"></div><script>${js}</script></body></html>`;

const gz = zlib.gzipSync(html, { level: 9 });
fs.mkdirSync(path.join(__dirname, 'dist'), { recursive: true });
fs.writeFileSync(path.join(__dirname, 'dist/index.html'), html);

const bytes = [...gz].map((b, i) => (i % 32 ? '' : '\n') + '0x' + b.toString(16).padStart(2, '0')).join(',');
fs.mkdirSync(path.dirname(header), { recursive: true });
fs.writeFileSync(header, `#define index_html_gz_len ${gz.length}\nconst uint8_t index_html_gz[] PROGMEM = {${bytes}\n};\n`);

console.log(`Weboberfläche: ${html.length} Bytes, gzip ${gz.length} Bytes -> ${path.relative(process.cwd(), header)}`);
