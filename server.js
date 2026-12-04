// Testimonial collector: a public submission page plus a password-protected admin page.
// Configure with environment variables (see README.md).

const express = require("express");
const multer = require("multer");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const PORT = process.env.PORT || 3000;
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, "data"));
const UPLOAD_DIR = path.join(DATA_DIR, "uploads");
const DB_FILE = path.join(DATA_DIR, "submissions.json");
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "";
const MAX_UPLOAD_MB = Number(process.env.MAX_UPLOAD_MB || 200);

fs.mkdirSync(UPLOAD_DIR, { recursive: true });
if (!fs.existsSync(DB_FILE)) fs.writeFileSync(DB_FILE, "[]");

// ---- tiny JSON "database" with serialized writes ----
let writing = Promise.resolve();
function readAll() {
  try { return JSON.parse(fs.readFileSync(DB_FILE, "utf8")); } catch { return []; }
}
function mutate(fn) {
  writing = writing.then(() => {
    const rows = readAll();
    const out = fn(rows);
    const tmp = DB_FILE + ".tmp";
    fs.writeFileSync(tmp, JSON.stringify(out, null, 2));
    fs.renameSync(tmp, DB_FILE);
  });
  return writing;
}

// ---- uploads ----
const EXT = {
  "audio/webm": ".webm", "audio/ogg": ".ogg", "audio/mp4": ".m4a", "audio/mpeg": ".mp3",
  "audio/wav": ".wav", "audio/x-wav": ".wav", "audio/aac": ".aac", "audio/x-m4a": ".m4a",
  "video/mp4": ".mp4", "video/webm": ".webm", "video/quicktime": ".mov", "video/ogg": ".ogv",
  "video/x-matroska": ".mkv", "video/3gpp": ".3gp", "video/x-msvideo": ".avi"
};
const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOAD_DIR,
    filename: (req, file, cb) => {
      const base = file.mimetype.split(";")[0];
      cb(null, crypto.randomUUID() + (EXT[base] || path.extname(file.originalname).slice(0, 6) || ""));
    }
  }),
  limits: { fileSize: MAX_UPLOAD_MB * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => {
    const ok = /^(audio|video)\//.test(file.mimetype);
    cb(ok ? null : new Error("Only audio or video files are accepted."), ok);
  }
});

// ---- simple per-IP rate limit (10 submissions per hour) ----
const hits = new Map();
function rateLimit(req, res, next) {
  const ip = req.ip;
  const now = Date.now();
  const recent = (hits.get(ip) || []).filter(t => now - t < 3600_000);
  if (recent.length >= 10) return res.status(429).json({ error: "Too many submissions. Please try again later." });
  recent.push(now);
  hits.set(ip, recent);
  next();
}

// ---- admin auth (HTTP Basic, any username) ----
function requireAdmin(req, res, next) {
  if (!ADMIN_PASSWORD) return res.status(503).send("Admin is disabled. Set the ADMIN_PASSWORD environment variable and restart.");
  const [scheme, encoded] = (req.headers.authorization || "").split(" ");
  if (scheme === "Basic" && encoded) {
    const pass = Buffer.from(encoded, "base64").toString().split(":").slice(1).join(":");
    const a = crypto.createHash("sha256").update(pass).digest();
    const b = crypto.createHash("sha256").update(ADMIN_PASSWORD).digest();
    if (crypto.timingSafeEqual(a, b)) return next();
  }
  res.set("WWW-Authenticate", 'Basic realm="Testimonials admin"').status(401).send("Password required.");
}

const app = express();
app.set("trust proxy", 1);
app.use(express.static(path.join(__dirname, "public"), { index: "index.html", extensions: ["html"] }));

app.get("/api/config", (req, res) => res.json({ maxUploadMB: MAX_UPLOAD_MB }));

// Counts only (no names or content), for notification checks. ?since=<ISO time>, up to 7 days back.
app.get("/api/new-count", (req, res) => {
  const since = Date.parse(req.query.since || "");
  if (isNaN(since) || since < Date.now() - 7 * 86400_000) return res.status(400).json({ error: "Pass ?since= as an ISO time within the last 7 days." });
  const rows = readAll().filter(r => Date.parse(r.createdAt) > since);
  const kinds = { text: 0, audio: 0, video: 0 };
  rows.forEach(r => { if (r.kind in kinds) kinds[r.kind]++; });
  res.json({ since: new Date(since).toISOString(), count: rows.length, ...kinds });
});

app.post("/api/testimonials", rateLimit, (req, res) => {
  upload.single("media")(req, res, async err => {
    const cleanup = () => req.file && fs.unlink(req.file.path, () => {});
    if (err) {
      cleanup();
      const msg = err.code === "LIMIT_FILE_SIZE" ? `That file is too large (limit ${MAX_UPLOAD_MB} MB).` : err.message;
      return res.status(400).json({ error: msg });
    }
    const name = String(req.body.name || "").trim().slice(0, 120);
    const kind = String(req.body.kind || "");
    const text = String(req.body.text || "").trim().slice(0, 5000);
    const role = String(req.body.role || "").trim().slice(0, 160);
    const consent = req.body.consent === "yes";

    let problem = "";
    if (!name) problem = "Please enter your name.";
    else if (!["text", "audio", "video"].includes(kind)) problem = "Please choose how to share your testimonial.";
    else if (kind === "text" && text.length < 5) problem = "Please write a few words.";
    else if (kind !== "text" && !req.file) problem = "Please add a recording or video.";
    else if (!consent) problem = "Please confirm we may share your testimonial.";
    if (problem) { cleanup(); return res.status(400).json({ error: problem }); }

    const row = {
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
      name, role, kind,
      text: kind === "text" ? text : "",
      file: req.file ? path.basename(req.file.path) : null,
      mime: req.file ? req.file.mimetype : null,
      size: req.file ? req.file.size : 0,
      consent
    };
    try {
      await mutate(rows => [row, ...rows]);
      res.json({ ok: true });
    } catch (e) {
      cleanup();
      console.error(e);
      res.status(500).json({ error: "Could not save. Please try again." });
    }
  });
});

app.get("/admin", requireAdmin, (req, res) => res.sendFile(path.join(__dirname, "admin", "admin.html")));
app.get("/api/admin/testimonials", requireAdmin, (req, res) => res.json(readAll()));
app.delete("/api/admin/testimonials/:id", requireAdmin, async (req, res) => {
  let removed = null;
  await mutate(rows => rows.filter(r => (r.id === req.params.id ? ((removed = r), false) : true)));
  if (removed && removed.file) fs.unlink(path.join(UPLOAD_DIR, removed.file), () => {});
  res.json({ ok: !!removed });
});
app.get("/media/:file", requireAdmin, (req, res) => {
  const file = path.basename(req.params.file);
  const full = path.join(UPLOAD_DIR, file);
  if (!fs.existsSync(full)) return res.sendStatus(404);
  if (req.query.download) res.attachment(file);
  res.sendFile(full);
});

app.listen(PORT, () => {
  console.log(`Testimonials running on http://localhost:${PORT}`);
  console.log(`Admin page: http://localhost:${PORT}/admin ${ADMIN_PASSWORD ? "" : "(disabled until ADMIN_PASSWORD is set)"}`);
});
