/**
 * Nhập bộ concept + ảnh từ scripts/concepts-manifest.json (marker chạy đúng 1 lần).
 * Gọi ở 2 chỗ: khi boot server, và sau khi khôi phục sao lưu — bản sao lưu chụp
 * trước đợt concept không có dữ liệu lẫn marker, nếu không nhập lại thì trang
 * /concept trống cho tới lần restart kế tiếp.
 */
const fs = require('fs');
const path = require('path');

function ensureConcepts() {
  const { get, run, setting, setSetting } = require('./db');
  if (setting('concepts_import_v1')) return;
  try {
    const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'scripts', 'concepts-manifest.json'), 'utf8'));
    for (const c of manifest) {
      if (get('SELECT id FROM albums WHERE slug = ?', c.slug)) continue;
      const a = run(
        "INSERT INTO albums(slug, name, tag, [desc], category, grp, sort_order, visible) VALUES(?,?,?,?,'concept',?,?,1)",
        c.slug, c.name, c.grp, c.desc, c.grp, c.sort
      );
      c.images.forEach((im, i) => run(
        'INSERT INTO images(album_id, file, thumb, alt, sort_order, is_cover, w, h) VALUES(?,?,?,?,?,?,?,?)',
        a.lastInsertRowid, im.file, im.thumb, c.name, i, i === 0 ? 1 : 0, im.w, im.h
      ));
    }
    setSetting('concepts_import_v1', '1');
    console.log('[init] Đã nhập ' + manifest.length + ' bộ concept từ manifest');
  } catch (e) {
    console.error('[init] Lỗi nhập concept:', e.message);
  }
}

/* Kho báo giá (ẩn, gửi link cho khách): nhập từ scripts/bao-gia-manifest.json một lần (marker baogia_import_v1).
   category 'baogia', nhóm 'Báo giá' để quản lý chung trong Admin → Concept (thêm/xoá/kéo thả ảnh như concept).
   Nhãn từng trang (Package 1, Combo VIP 2...) lưu ở images.alt. */
function ensureBaoGia() {
  importBaoGia();
  addBaoGiaPages();
  tidyKho2027();
}

/* Một lần (marker kho_2027_v1), anh Thắng chốt 09/12/2026:
   - Kho báo giá sang năm 2027: đổi đuôi địa chỉ hạng mục …-2026 thành …-2027 (link cũ tự chuyển, xem src/routes/public.js).
   - Thứ tự hạng mục concept: Studio → Ngoại cảnh → Áo dài → Editorial (dùng lại các số thứ tự đang có,
     hạng mục khác không bị đụng). Sau này kéo thả trong admin vẫn đổi được như thường. */
const CONCEPT_ORDER = ['studio-phim-truong', 'ngoai-canh', 'ao-dai', 'editorial-tap-chi'];
function tidyKho2027() {
  const { all, get, run, setting, setSetting } = require('./db');
  if (setting('kho_2027_v1')) return;
  try {
    for (const a of all("SELECT id, slug FROM albums WHERE category = 'baogia' AND slug LIKE '%-2026'")) {
      const slug = a.slug.replace(/-2026$/, '-2027');
      if (!get('SELECT 1 FROM albums WHERE slug = ?', slug)) run('UPDATE albums SET slug = ? WHERE id = ?', slug, a.id);
    }
    const rows = CONCEPT_ORDER.map(s => get("SELECT id, sort_order FROM albums WHERE slug = ? AND category = 'concept'", s)).filter(Boolean);
    const slots = rows.map(r => r.sort_order).sort((x, y) => x - y);
    rows.forEach((r, i) => run('UPDATE albums SET sort_order = ? WHERE id = ?', slots[i], r.id));
    setSetting('kho_2027_v1', '1');
    console.log('[init] Kho 2027: đổi địa chỉ báo giá + thứ tự hạng mục concept');
  } catch (e) {
    console.error('[init] Lỗi cập nhật kho 2027:', e.message);
  }
}

function importBaoGia() {
  const { get, run, setting, setSetting } = require('./db');
  if (setting('baogia_import_v1')) return;
  try {
    const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'scripts', 'bao-gia-manifest.json'), 'utf8'));
    const base = get('SELECT COALESCE(MAX(sort_order),0) m FROM albums').m;
    for (const c of manifest) {
      if (get('SELECT id FROM albums WHERE slug = ?', c.slug)) continue;
      const a = run(
        "INSERT INTO albums(slug, name, tag, [desc], category, grp, sort_order, visible) VALUES(?,?,?,?,'baogia','Báo giá',?,1)",
        c.slug, c.name, 'Báo giá', c.desc, base + c.sort
      );
      c.images.forEach((im, i) => run(
        'INSERT INTO images(album_id, file, thumb, alt, sort_order, is_cover, w, h) VALUES(?,?,?,?,?,?,?,?)',
        a.lastInsertRowid, im.file, im.thumb, im.label, i, i === 0 ? 1 : 0, im.w, im.h
      ));
    }
    setSetting('baogia_import_v1', '1');
    console.log('[init] Đã nhập ' + manifest.length + ' hạng mục báo giá từ manifest');
  } catch (e) {
    console.error('[init] Lỗi nhập báo giá:', e.message);
  }
}

/* Trang báo giá bổ sung sau đợt nhập đầu (VD 'Bổ sung & in ấn' vào Dịch vụ khác): thêm vào CUỐI hạng mục
   đã có, chỉ trang chưa có (so theo file), một lần (marker baogia_pages_v2). Không đụng thứ tự / ảnh đã sửa trong admin. */
const OLD_DESC = { 'dich-vu-khac-2027': 'Gói đồng hành và chụp ảnh gia đình.' };
function addBaoGiaPages() {
  const { get, run, setting, setSetting } = require('./db');
  if (setting('baogia_pages_v2')) return;
  try {
    const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'scripts', 'bao-gia-manifest.json'), 'utf8'));
    let added = 0;
    for (const c of manifest) {
      const a = get("SELECT id, [desc] d FROM albums WHERE slug = ? AND category = 'baogia'", c.slug);
      if (!a) continue;
      if (OLD_DESC[c.slug] && a.d === OLD_DESC[c.slug]) run('UPDATE albums SET [desc] = ? WHERE id = ?', c.desc, a.id);
      for (const im of c.images) {
        if (get('SELECT 1 FROM images WHERE album_id = ? AND file = ?', a.id, im.file)) continue;
        const next = get('SELECT COALESCE(MAX(sort_order), -1) + 1 n FROM images WHERE album_id = ?', a.id).n;
        run('INSERT INTO images(album_id, file, thumb, alt, sort_order, is_cover, w, h) VALUES(?,?,?,?,?,0,?,?)',
          a.id, im.file, im.thumb, im.label, next, im.w, im.h);
        added++;
      }
    }
    setSetting('baogia_pages_v2', '1');
    if (added) console.log('[init] Đã thêm ' + added + ' trang báo giá mới');
  } catch (e) {
    console.error('[init] Lỗi thêm trang báo giá:', e.message);
  }
}

module.exports = { ensureConcepts, ensureBaoGia };
