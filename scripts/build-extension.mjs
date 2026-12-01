// Membuat public/aibot-extension.zip yang siap dipakai (dijalankan `npm run build`, juga oleh Vercel).
// config.js di dalam zip dibuat dari env: API_KEY dan URL deployment.
// PERHATIAN: zip ini publik, jadi siapa pun yang men-download-nya memegang API_KEY.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { deflateRawSync } from 'node:zlib';

if (existsSync('.env')) await import('dotenv/config');

const FILES = ['manifest.json', 'background.js', 'content.js', 'style.css'];
const OUT = 'public/aibot-extension.zip';

const apiKey = process.env.API_KEY;
if (!apiKey) {
  console.error('build-extension: env API_KEY wajib diisi (dipakai extension untuk memanggil API).');
  process.exit(1);
}

// Urutan: override manual → domain produksi Vercel → URL deployment ini → server lokal.
const host = process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL;
const apiBaseUrl = (
  process.env.EXTENSION_API_BASE_URL ||
  (host ? `https://${host}` : `http://localhost:${process.env.PORT || 8080}`)
).replace(/\/+$/, '');

const config =
  '// Dibuat otomatis oleh scripts/build-extension.mjs\n' +
  `var AIBOT_CONFIG = ${JSON.stringify({ apiBaseUrl, apiKey }, null, 2)};\n`;

const entries = [
  ...FILES.map((name) => ({ name, data: readFileSync(`extension/${name}`) })),
  { name: 'config.js', data: Buffer.from(config) },
];

mkdirSync('public', { recursive: true });
writeFileSync(OUT, zip(entries));
console.log(`build-extension: ${OUT} (${entries.length} file, apiBaseUrl=${apiBaseUrl})`);

/** Zip sederhana (deflate) tanpa dependency tambahan. */
function zip(files) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const { name, data } of files) {
    const nameBuf = Buffer.from(name);
    const packed = deflateRawSync(data);
    const crc = crc32(data);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // versi minimal
    local.writeUInt16LE(0x0800, 6); // nama file UTF-8
    local.writeUInt16LE(8, 8); // deflate
    local.writeUInt16LE(0, 10); // jam
    local.writeUInt16LE(0x21, 12); // tanggal: 1980-01-01
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    locals.push(local, nameBuf, packed);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    local.copy(central, 8, 6, 30); // flag, metode, waktu, crc, ukuran, panjang nama
    central.writeUInt32LE(offset, 42);
    centrals.push(central, nameBuf);

    offset += local.length + nameBuf.length + packed.length;
  }
  const centralSize = centrals.reduce((n, b) => n + b.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, ...centrals, end]);
}

function crc32(buf) {
  let c = -1;
  for (const byte of buf) {
    c ^= byte;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ -1) >>> 0;
}
