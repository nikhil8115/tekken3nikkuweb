const http = require("http");
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

const PORT = Number(process.env.PORT || 4173);
const HOST = "127.0.0.1";
const ROOT_DIR = __dirname;
const BIOS_DIR = path.join(ROOT_DIR, "bios");
const DISC_DIR = path.join(ROOT_DIR, "disc");

const DEFAULT_CHD_PATHS = [
  process.env.TEKKEN3_CHD,
  path.join(ROOT_DIR, "tekken3.chd"),
  "c:\\Users\\world\\Downloads\\tekken3.chd"
].filter(Boolean);

function resolveChdPath() {
  for (const candidate of DEFAULT_CHD_PATHS) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return candidate;
    }
  }
  return null;
}

function resolveDiscFiles() {
  const cuePath = path.join(DISC_DIR, "tekken3.cue");
  const binPath = path.join(DISC_DIR, "tekken3.bin");
  if (fs.existsSync(cuePath) && fs.existsSync(binPath)) {
    return { cuePath, binPath };
  }
  return null;
}

function resolveBiosFile() {
  if (!fs.existsSync(BIOS_DIR)) return null;
  const files = fs.readdirSync(BIOS_DIR).filter((name) => /\.(bin|rom|img)$/i.test(name));
  if (files.length === 0) return null;
  const preferred = files.find((f) => /scph5501/i.test(f)) || files[0];
  return {
    name: preferred,
    fullPath: path.join(BIOS_DIR, preferred)
  };
}

function computeFileCrc32(filePath) {
  return new Promise((resolve, reject) => {
    let crc = 0;
    const stream = fs.createReadStream(filePath, { highWaterMark: 4 * 1024 * 1024 });
    stream.on("data", (chunk) => {
      crc = zlib.crc32(chunk, crc);
    });
    stream.on("end", () => resolve(crc >>> 0));
    stream.on("error", reject);
  });
}

let cachedZipLayout = null;

async function getStoreZipLayout() {
  const disc = resolveDiscFiles();
  if (!disc) return null;

  const cueStat = fs.statSync(disc.cuePath);
  const binStat = fs.statSync(disc.binPath);
  const metaPath = path.join(DISC_DIR, "tekken3.zipmeta.json");

  if (cachedZipLayout && cachedZipLayout.binSize === binStat.size && cachedZipLayout.binMtime === binStat.mtimeMs) {
    return cachedZipLayout;
  }

  let binCrc = null;
  if (fs.existsSync(metaPath)) {
    try {
      const saved = JSON.parse(fs.readFileSync(metaPath, "utf8"));
      if (saved.binSize === binStat.size && saved.binMtime === binStat.mtimeMs && typeof saved.binCrc === "number") {
        binCrc = saved.binCrc >>> 0;
      }
    } catch (_) {}
  }

  if (binCrc === null) {
    console.log("Indexing tekken3.bin CRC32 for streaming ZIP...");
    binCrc = await computeFileCrc32(disc.binPath);
    fs.writeFileSync(
      metaPath,
      JSON.stringify({ binSize: binStat.size, binMtime: binStat.mtimeMs, binCrc }, null, 2)
    );
  }

  const cueBuf = fs.readFileSync(disc.cuePath);
  const cueCrc = zlib.crc32(cueBuf) >>> 0;

  const entries = [
    { name: "tekken3.cue", size: cueStat.size, crc: cueCrc, filePath: disc.cuePath },
    { name: "tekken3.bin", size: binStat.size, crc: binCrc, filePath: disc.binPath }
  ];

  let offset = 0;
  const localHeaders = [];
  const centralHeaders = [];

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, "utf8");
    const lfh = Buffer.alloc(30 + nameBuf.length);
    lfh.writeUInt32LE(0x04034b50, 0);
    lfh.writeUInt16LE(20, 4);
    lfh.writeUInt16LE(0, 6);
    lfh.writeUInt16LE(0, 8);
    lfh.writeUInt16LE(0, 10);
    lfh.writeUInt16LE(0x5421, 12);
    lfh.writeUInt32LE(entry.crc >>> 0, 14);
    lfh.writeUInt32LE(entry.size >>> 0, 18);
    lfh.writeUInt32LE(entry.size >>> 0, 22);
    lfh.writeUInt16LE(nameBuf.length, 26);
    lfh.writeUInt16LE(0, 28);
    nameBuf.copy(lfh, 30);

    const cdh = Buffer.alloc(46 + nameBuf.length);
    cdh.writeUInt32LE(0x02014b50, 0);
    cdh.writeUInt16LE(20, 4);
    cdh.writeUInt16LE(20, 6);
    cdh.writeUInt16LE(0, 8);
    cdh.writeUInt16LE(0, 10);
    cdh.writeUInt16LE(0, 12);
    cdh.writeUInt16LE(0x5421, 14);
    cdh.writeUInt32LE(entry.crc >>> 0, 16);
    cdh.writeUInt32LE(entry.size >>> 0, 20);
    cdh.writeUInt32LE(entry.size >>> 0, 24);
    cdh.writeUInt16LE(nameBuf.length, 28);
    cdh.writeUInt16LE(0, 30);
    cdh.writeUInt16LE(0, 32);
    cdh.writeUInt16LE(0, 34);
    cdh.writeUInt16LE(0, 36);
    cdh.writeUInt32LE(0, 38);
    cdh.writeUInt32LE(offset >>> 0, 42);
    nameBuf.copy(cdh, 46);

    localHeaders.push({ header: lfh, filePath: entry.filePath, size: entry.size });
    centralHeaders.push(cdh);
    offset += lfh.length + entry.size;
  }

  const centralDir = Buffer.concat(centralHeaders);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDir.length >>> 0, 12);
  eocd.writeUInt32LE(offset >>> 0, 16);
  eocd.writeUInt16LE(0, 20);

  const tail = Buffer.concat([centralDir, eocd]);
  const totalSize = offset + tail.length;

  cachedZipLayout = {
    binSize: binStat.size,
    binMtime: binStat.mtimeMs,
    totalSize,
    parts: [
      { type: "buf", data: localHeaders[0].header },
      { type: "file", filePath: localHeaders[0].filePath, size: localHeaders[0].size },
      { type: "buf", data: localHeaders[1].header },
      { type: "file", filePath: localHeaders[1].filePath, size: localHeaders[1].size },
      { type: "buf", data: tail }
    ]
  };
  return cachedZipLayout;
}

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".chd": "application/octet-stream",
  ".bin": "application/octet-stream",
  ".cue": "text/plain; charset=utf-8",
  ".zip": "application/zip"
};

function setCommonHeaders(res) {
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
  res.setHeader("Cross-Origin-Embedder-Policy", "require-corp");
  res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
  res.setHeader("Cache-Control", "no-store");
}

function streamFile(req, res, filePath, contentType) {
  const stat = fs.statSync(filePath);
  const total = stat.size;
  const range = req.headers.range;

  res.setHeader("Accept-Ranges", "bytes");
  res.setHeader("Content-Type", contentType);

  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (!match) {
      res.writeHead(416, { "Content-Range": `bytes */${total}` });
      res.end();
      return;
    }
    const start = match[1] ? Number(match[1]) : 0;
    const end = match[2] ? Math.min(Number(match[2]), total - 1) : total - 1;
    if (start > end || start >= total) {
      res.writeHead(416, { "Content-Range": `bytes */${total}` });
      res.end();
      return;
    }
    res.writeHead(206, {
      "Content-Range": `bytes ${start}-${end}/${total}`,
      "Content-Length": end - start + 1
    });
    if (req.method === "HEAD") {
      res.end();
      return;
    }
    fs.createReadStream(filePath, { start, end }).pipe(res);
    return;
  }

  res.writeHead(200, { "Content-Length": total });
  if (req.method === "HEAD") {
    res.end();
    return;
  }
  fs.createReadStream(filePath).pipe(res);
}

async function streamStoreZip(req, res) {
  const layout = await getStoreZipLayout();
  if (!layout) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Extracted disc files not found");
    return;
  }

  res.setHeader("Content-Type", "application/zip");
  res.writeHead(200, { "Content-Length": layout.totalSize });
  if (req.method === "HEAD") {
    res.end();
    return;
  }

  for (const part of layout.parts) {
    if (res.destroyed) return;
    if (part.type === "buf") {
      res.write(part.data);
    } else {
      await new Promise((resolve, reject) => {
        const s = fs.createReadStream(part.filePath, { highWaterMark: 2 * 1024 * 1024 });
        s.on("data", (chunk) => {
          if (!res.write(chunk)) {
            s.pause();
            res.once("drain", () => s.resume());
          }
        });
        s.on("end", resolve);
        s.on("error", reject);
      });
    }
  }
  res.end();
}

const server = http.createServer(async (req, res) => {
  setCommonHeaders(res);

  const reqUrl = new URL(req.url, `http://${HOST}:${PORT}`);
  const pathname = decodeURIComponent(reqUrl.pathname);

  if (pathname === "/api/status") {
    const chdPath = resolveChdPath();
    const disc = resolveDiscFiles();
    const bios = resolveBiosFile();
    const payload = {
      romFound: Boolean(disc || chdPath),
      discReady: Boolean(disc),
      romName: disc ? "tekken3.cue + tekken3.bin" : chdPath ? path.basename(chdPath) : null,
      romSize: disc ? fs.statSync(disc.binPath).size : chdPath ? fs.statSync(chdPath).size : 0,
      chdFound: Boolean(chdPath),
      biosFound: Boolean(bios),
      biosName: bios ? bios.name : null
    };
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify(payload));
    return;
  }

  if (pathname === "/rom/tekken3.zip") {
    await streamStoreZip(req, res);
    return;
  }

  if (pathname === "/rom/tekken3.cue" || pathname === "/rom/tekken3.bin") {
    const disc = resolveDiscFiles();
    if (!disc) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Disc files not found");
      return;
    }
    const target = pathname.endsWith(".cue") ? disc.cuePath : disc.binPath;
    const type = pathname.endsWith(".cue") ? "text/plain; charset=utf-8" : "application/octet-stream";
    streamFile(req, res, target, type);
    return;
  }

  if (pathname === "/rom/tekken3.chd") {
    const chdPath = resolveChdPath();
    if (!chdPath) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("tekken3.chd not found");
      return;
    }
    streamFile(req, res, chdPath, "application/octet-stream");
    return;
  }

  if (pathname.startsWith("/bios/")) {
    const bios = resolveBiosFile();
    const requestedName = path.basename(pathname);
    if (!bios || bios.name !== requestedName) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("BIOS file not found");
      return;
    }
    streamFile(req, res, bios.fullPath, "application/octet-stream");
    return;
  }

  const relativePath = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
  const safePath = path.normalize(path.join(ROOT_DIR, relativePath));
  if (!safePath.startsWith(ROOT_DIR)) {
    res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Forbidden");
    return;
  }

  if (!fs.existsSync(safePath) || fs.statSync(safePath).isDirectory()) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not found");
    return;
  }

  const ext = path.extname(safePath).toLowerCase();
  streamFile(req, res, safePath, MIME_TYPES[ext] || "application/octet-stream");
});

getStoreZipLayout()
  .catch((err) => console.warn("ZIP pre-index warning:", err.message))
  .finally(() => {
    server.listen(PORT, HOST, () => {
      const disc = resolveDiscFiles();
      const chdPath = resolveChdPath();
      console.log(`Tekken 3 Web Arcade running at http://${HOST}:${PORT}`);
      console.log(`Disc CUE/BIN: ${disc ? disc.cuePath : "NOT EXTRACTED"}`);
      console.log(`CHD source: ${chdPath || "NOT FOUND"}`);
    });
  });
