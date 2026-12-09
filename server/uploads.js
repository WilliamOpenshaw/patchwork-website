// Uploads: files are held in memory, checked by their real contents (not just
// the file name), then written to data/uploads with a random name.
// Pictures can go on posts, replies and site content. Posts can also have one
// audio recording or PDF.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const multer = require('multer');
const { UPLOAD_DIR } = require('./db');

const MAX_MB = Number(process.env.MAX_UPLOAD_MB || 8);

const MAX_FILE_MB = Number(process.env.MAX_FILE_MB || 20);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_MB * 1024 * 1024, files: 4, fields: 10, fieldSize: 50 * 1024 },
});

// For new posts: up to 4 pictures and 1 audio/PDF file. The size limit here is
// the bigger one; pictures are held to MAX_MB in checkPostFiles below.
const postUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_MB * 1024 * 1024, files: 5, fields: 20, fieldSize: 50 * 1024 },
}).fields([
  { name: 'images', maxCount: 4 },
  { name: 'file', maxCount: 1 },
]);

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

// Identify an audio recording or PDF from its first bytes.
function sniffFile(buf) {
  if (buf.length < 12) return null;
  const ascii = (a, b) => buf.toString('ascii', a, b);
  if (ascii(0, 5) === '%PDF-') return 'pdf';
  if (ascii(0, 3) === 'ID3') return 'mp3';
  if (buf[0] === 0xff && (buf[1] & 0xe6) === 0xe2) return 'mp3'; // MPEG audio frame without a tag
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WAVE') return 'wav';
  if (ascii(0, 4) === 'OggS') return 'ogg';
  if (ascii(0, 4) === 'fLaC') return 'flac';
  // Phone voice memos and most "audio only" .m4a files.
  if (ascii(4, 8) === 'ftyp' && ['M4A ', 'M4B ', 'mp42', 'isom', 'iso2'].includes(ascii(8, 12))) return 'm4a';
  return null;
}

const FILE_KINDS = { pdf: 'pdf', mp3: 'audio', wav: 'audio', ogg: 'audio', flac: 'audio', m4a: 'audio' };

const badRequest = (message) => Object.assign(new Error(message), { status: 400 });

// Checks a new post's pictures and file before anything is saved.
function checkPostFiles(images, files) {
  for (const f of images || []) {
    if (f.size > MAX_MB * 1024 * 1024) throw badRequest(`Each image must be under ${MAX_MB} MB.`);
  }
  for (const f of files || []) {
    if (!sniffFile(f.buffer)) {
      throw badRequest(`"${f.originalname}" isn't a supported file. Use an audio recording (MP3, M4A, WAV, OGG or FLAC) or a PDF.`);
    }
  }
}

// Saves an already-checked audio/PDF file. Returns its stored name, its kind
// ('audio' or 'pdf'), and a tidied-up version of its original name to show people.
function saveFile(f) {
  const ext = sniffFile(f.buffer);
  if (!ext) throw badRequest('Unsupported file.');
  const name = `${crypto.randomBytes(16).toString('hex')}.${ext}`;
  fs.writeFileSync(path.join(UPLOAD_DIR, name), f.buffer);
  const label = String(f.originalname || '')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/^.*[\\/]/, '')
    .trim()
    .slice(0, 120);
  return { name, kind: FILE_KINDS[ext], label: label || (ext === 'pdf' ? 'Document.pdf' : `Recording.${ext}`) };
}

// Validates every picture first; only writes to disk if all are OK.
function saveImages(files) {
  const checked = (files || []).map((f) => {
    const ext = sniff(f.buffer);
    if (!ext) {
      throw badRequest(`"${f.originalname}" isn't a supported image. Use JPG, PNG, GIF or WebP.`);
    }
    return { buffer: f.buffer, name: `${crypto.randomBytes(16).toString('hex')}.${ext}` };
  });
  for (const f of checked) fs.writeFileSync(path.join(UPLOAD_DIR, f.name), f.buffer);
  return checked.map((f) => f.name);
}

// Removes an uploaded picture or file (only names this file gave out).
function deleteImage(name) {
  if (!name || !/^[a-f0-9]{32}\.(png|jpg|gif|webp|pdf|mp3|wav|ogg|flac|m4a)$/.test(name)) return;
  fs.rm(path.join(UPLOAD_DIR, name), { force: true }, () => {});
}

module.exports = { upload, postUpload, checkPostFiles, saveImages, saveFile, deleteImage, sniff, sniffFile, MAX_MB, MAX_FILE_MB };
