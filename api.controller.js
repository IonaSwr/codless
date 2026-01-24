const express = require("express");
const fs = require("fs");
const path = require("path");

const router = express.Router();

const ROOT = process.cwd();
const UP = path.join(ROOT, "uploads");
fs.mkdirSync(UP, { recursive: true });

const safeName = (s) => String(s || "file").replace(/[^\w.\-() ]+/g, "_").slice(0, 140);
const baseOnly = (s) => path.basename(String(s || ""));

function sniffMime(name) {
  const ext = path.extname(name).toLowerCase();
  return (
    [".jpg", ".jpeg"].includes(ext) ? "image/jpeg" :
    ext === ".png" ? "image/png" :
    ext === ".gif" ? "image/gif" :
    ext === ".webp" ? "image/webp" :
    ext === ".svg" ? "image/svg+xml" :
    ext === ".mp4" ? "video/mp4" :
    ext === ".webm" ? "video/webm" :
    ext === ".ogg" ? "video/ogg" :
    ext === ".mov" ? "video/quicktime" :
    "application/octet-stream"
  );
}

function readReq(req, limit = 200 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;

    req.on("data", (c) => {
      size += c.length;
      if (size > limit) {
        reject(new Error("Payload too large"));
        try { req.destroy(); } catch {}
        return;
      }
      chunks.push(c);
    });

    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
    req.on("aborted", () => reject(new Error("Request aborted")));
  });
}

function parseMultipart(buffer, contentType) {
  const m = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(contentType || "");
  const boundary = m && (m[1] || m[2]);
  if (!boundary) throw new Error("Missing boundary");

  const b = Buffer.from("--" + boundary);
  const files = [];

  let start = buffer.indexOf(b);
  while (start >= 0) {
    const next = buffer.indexOf(b, start + b.length);
    if (next < 0) break;

    let part = buffer.slice(start + b.length, next);
    if (part.slice(0, 2).toString() === "\r\n") part = part.slice(2);
    if (part.slice(0, 2).toString() === "--") break;

    const sep = part.indexOf(Buffer.from("\r\n\r\n"));
    if (sep < 0) { start = next; continue; }

    const headers = part.slice(0, sep).toString();
    let body = part.slice(sep + 4);
    if (body.slice(-2).toString() === "\r\n") body = body.slice(0, -2);

    const field = /name="([^"]+)"/i.exec(headers)?.[1];
    const filename = /filename="([^"]+)"/i.exec(headers)?.[1];
    if (field === "files" && filename) {
      const ct = /content-type:\s*([^\r\n]+)/i.exec(headers)?.[1];
      files.push({ filename, type: ct, data: body });
    }

    start = next;
  }

  return files;
}

router.all("/", async (req, res) => {
  try {
    // DELETE /api?file=NAME
    if (req.method === "DELETE") {
      const file = req.query.file;
      if (!file) return res.status(400).json({ ok:false, error:"missing file" });

      const filePath = path.join(UP, baseOnly(file));
      if (!fs.existsSync(filePath)) return res.status(404).json({ ok:false, error:"not found" });

      fs.unlinkSync(filePath);
      return res.json({ ok:true });
    }

    // POST /api (upload)
    if (req.method === "POST") {
      const ct = req.headers["content-type"] || "";
      if (!ct.includes("multipart/form-data")) {
        return res.status(400).json({ ok:false, error:"multipart required" });
      }

      const buf = await readReq(req);
      const parts = parseMultipart(buf, ct);

      const uploaded = [];
      for (const f of parts) {
        const name = Date.now() + "_" + safeName(f.filename);
        fs.writeFileSync(path.join(UP, name), f.data);
        uploaded.push({ name, mime: f.type || sniffMime(name), size: f.data.length });
      }
      return res.json({ ok:true, uploaded });
    }

    // GET /api?file=NAME (&download=1)
    const file = req.query.file;
    if (file) {
      const filePath = path.join(UP, baseOnly(file));
      if (!fs.existsSync(filePath)) return res.status(404).send("Not found");
      if (req.query.download === "1") return res.download(filePath);
      return res.sendFile(filePath);
    }

    // GET /api (list)
    const items = fs.readdirSync(UP).map((name) => {
      const p = path.join(UP, name);
      const st = fs.statSync(p);
      return { name, mime: sniffMime(name), size: st.size, mtime: st.mtimeMs };
    }).sort((a,b) => b.mtime - a.mtime);

    res.json(items);
  } catch (e) {
    res.status(500).json({ ok:false, error:String(e.message || e) });
  }
});

module.exports = router;
