// Image uploads: files are held in memory, checked by their real contents
// (not just the file name), then written to data/uploads with a random name.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const multer = require('multer');
const { UPLOAD_DIR } = require('./db');

const MAX_MB = Number(process.env.MAX_UPLOAD_MB || 8);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_MB * 1024 * 1024, files: 4, fields: 10, fieldSize: 50 * 1024 },
});

// Identify image type from its first bytes. SVG is deliberately not allowed
// (it can contain scripts).
function sniff(buf) {
  if (buf.length < 12) return null;
  if (buf[0] === 0x89 && buf.toString('ascii', 1, 4) === 'PNG') return 'png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.toString('ascii', 0, 4) === 'GIF8') return 'gif';
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  return null;
}

// Validates every file first; only writes to disk if all are OK.
function saveImages(files) {
  const checked = (files || []).map((f) => {
    const ext = sniff(f.buffer);
    if (!ext) {
      const err = new Error(`"${f.originalname}" isn't a supported image. Use JPG, PNG, GIF or WebP.`);
      err.status = 400;
      throw err;
    }
    return { buffer: f.buffer, name: `${crypto.randomBytes(16).toString('hex')}.${ext}` };
  });
  for (const f of checked) fs.writeFileSync(path.join(UPLOAD_DIR, f.name), f.buffer);
  return checked.map((f) => f.name);
}

function deleteImage(name) {
  if (!name || !/^[a-f0-9]{32}\.(png|jpg|gif|webp)$/.test(name)) return;
  fs.rm(path.join(UPLOAD_DIR, name), { force: true }, () => {});
}

module.exports = { upload, saveImages, deleteImage, MAX_MB };
