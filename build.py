#!/usr/bin/env python3
"""Build Bvh v8 — modular (mac dinh) hoac 1-file (--single-file).

MODULAR (mac dinh) — `python3 build.py`:
  * Tach CSS inline trong src/00_shell.html -> src/00_shell.css (link tuong doi).
  * Sinh src/99_monk_glb.js tu assets/hoathuong2.glb:
    "use strict"; window.MONK_GLB_B64="<base64>"; (~2,15 MB text, < 3,5 MB
    nen day qua connector duoc; KHONG doi code tinh nang, trang chay ngay
    sau khi day — GLB goc la binary nen truoc day KHONG co tren GitHub).
  * Moi src/[0-9]*_*.js duoc them '"use strict";' dau file (neu chua co).
    LY DO (bay 1): ban 1-file cu noi toan bo JS vao 1 <script> voi tien to
    "use strict" duy nhat — tat ca code dang chay strict mode. Tach thanh
    tung <script src> rieng ma khong them prologue se doi ngu nghia chay
    (sloppy mode). Moi file tu mang strict rieng = giu nguyen ngu nghia.
  * Ghi bvh.html + index.html DONG NHAT (cung noi dung): vo mong + cac the
    <script src="src/..."> duong dan tuong doi, DUNG THU TU sap xep nhu
    build cu (01..85), RIENG 99_monk_glb.js NAP DAU TIEN (nhu ban cu: the
    MONK_GLB_B64 dung truoc the bundle) de window.MONK_GLB_B64 san truoc
    khi bat ky test nao chay.
  * Draco: 60_draco_decoder.js giu nguyen JS-only, thanh <script src> rieng;
    KHONG day file .wasm nao.

1-FILE (offline) — `python3 build.py --single-file`:
  * Giu hanh vi build.py cu: noi toan bo JS (kem prologue strict cua tung
    file — thua nhung vo hai, giua script chi la string literal no-op),
    nhung CSS + base64 GLB inline nhu cu. Ghi ra bvh-single.html (KHONG
    ghi de bvh.html modular).

Khong sua code tinh nang nao: chi them prologue strict + tach CSS/GLB
thanh file rieng. Thu tu nap JS khong doi.
"""
import glob, os, base64, sys, re

STRICT = '"use strict";\n'
MONK_JS = 'src/99_monk_glb.js'
# [0-9]* — khớp cả tiền tố 2 chữ số (01..98) lẫn 3 chữ số (100..314, ...);
# loai 99_monk_glb.js (file du lieu GLB, nap rieng dau tien, KHONG duoc noi
# vao bundle JS keo trung lap base64 2,1 MB). Đội 3 (vòng GLB→FBX): glob cũ
# [0-9][0-9] bỏ sót module 94–98 (đã có file nhưng bvh.html committed không nạp)
# và mọi module 3 chữ số; sửa theo tiền lệ 111_secondary.js:446 / 113_aigen.js:532.
# LƯU Ý thứ tự nạp: sorted() xếp theo chuỗi nên 100..109 nạp TRƯỚC 10_pose.js /
# 11_tests.js / 12_ui.js (BVHAPP mới tạo ở 12_ui.js:308) — module 100+ nào deref
# window.BVHAPP ở top-level mà không guard sẽ ném lỗi lúc nạp (xem TEAM-3-REPORT).
# Đội 2 (vòng SỬA 4 LỖI NẠP, 2026-12-06): sắp xếp SỐ HỌC theo số đầu tên file —
# 12_ui.js nạp trước mọi module 100+, khớp thứ tự CaRong.html (01..12..98, 100..314);
# 99_monk_glb.js vẫn nạp đầu riêng, 313/314 vẫn sau 12_ui.js. Đồng số đầu thì
# tie-break theo tên file đầy đủ (vd. 123_qa.js trước 123_qacapture.js).
def _num_key(f):
    m = re.match(r'src/(\d+)_', f)
    return (int(m.group(1)) if m else 10 ** 9, f)
JS_FILES = sorted((f for f in glob.glob('src/[0-9]*_*.js') if f != MONK_JS), key=_num_key)
CSS_FILE = 'src/00_shell.css'
SHELL = 'src/00_shell.html'
ASSET = 'assets/hoathuong2.glb'


def ensure_strict(path):
    """Them '"use strict";' dau file neu chua co. Tra ve True neu da them."""
    src = open(path, encoding='utf-8').read()
    if src.startswith(STRICT):
        return False
    open(path, 'w', encoding='utf-8').write(STRICT + src)
    return True


def build_monk_js():
    """Sinh src/99_monk_glb.js tu GLB goc (base64)."""
    if not os.path.exists(ASSET):
        raise SystemExit(f'THIEU {ASSET} — khong sinh duoc {MONK_JS}')
    b64 = base64.b64encode(open(ASSET, 'rb').read()).decode()
    open(MONK_JS, 'w', encoding='utf-8').write(
        STRICT + 'window.MONK_GLB_B64="' + b64 + '";\n')
    return len(b64)


def split_css(shell):
    """Tach <style>...</style> trong shell -> src/00_shell.css + the <link>.
    Tra ve shell da tach. Neu shell da co <link> thi chi dam bao file CSS
    ton tai (doc tu lan tach truoc — khong mat CSS)."""
    m = re.search(r'<style>(.*?)</style>', shell, re.S)
    if m:
        open(CSS_FILE, 'w', encoding='utf-8').write(m.group(1))
        return shell[:m.start()] + '<link rel="stylesheet" href="src/00_shell.css">' + shell[m.end():]
    if '<link rel="stylesheet" href="src/00_shell.css">' in shell:
        assert os.path.exists(CSS_FILE), f'thieu {CSS_FILE}'
        return shell
    raise SystemExit('shell khong co <style> lan <link> CSS — khong biet CSS o dau')


def inline_css(shell):
    """Nguoc lai split_css: thay the <link> bang <style> noi dung CSS
    (cho ban 1-file offline)."""
    css = open(CSS_FILE, encoding='utf-8').read()
    tag = '<link rel="stylesheet" href="src/00_shell.css">'
    assert tag in shell, 'shell khong co the <link> CSS'
    return shell.replace(tag, '<style>' + css + '</style>', 1)


def write_pair(name, content):
    open(name, 'w', encoding='utf-8').write(content)
    print(f'{name} {len(content.encode()) // 1024} KB, {content.count(chr(10))} dong')


def main():
    single = '--single-file' in sys.argv
    shell = open(SHELL, encoding='utf-8').read()
    assert '/*__JS__*/' in shell, 'shell thieu cho /*__JS__*/'
    assert shell.count('<script>') == 1, 'shell phai chi co 1 the <script> inline'

    # 1. strict prologue cho tung module (giu nguyen ngu nghia ban cu)
    added = [f for f in JS_FILES if ensure_strict(f)]
    print(f'strict prologue: them moi vao {len(added)} file, {len(JS_FILES) - len(added)} file da co')

    # 2. MONK_GLB_B64 thanh file rieng (nap dau tien o ca 2 ban)
    b64len = build_monk_js()
    print(f'{MONK_JS} {os.path.getsize(MONK_JS) // 1024} KB (base64 {b64len} ky tu)')

    if single:
        # --- ban 1-file (offline), giu hanh vi build.py cu ---
        js = '\n'.join(open(f, encoding='utf-8').read() for f in JS_FILES)
        assert '</script' not in js.lower()
        shell1 = shell
        if '<style>' not in shell1:
            shell1 = inline_css(shell1)
        out = shell1.replace('/*__JS__*/', STRICT.rstrip('\n') + '\n' + js)
        b64 = base64.b64encode(open(ASSET, 'rb').read()).decode()
        out = out.replace('<script>', '<script>window.MONK_GLB_B64="' + b64 + '";</script>\n<script>', 1)
        write_pair('bvh-single.html', out)
        print('1-file: ghi bvh-single.html (khong ghi de bvh.html modular)')
    else:
        # --- ban modular (mac dinh) ---
        shell_m = split_css(shell)
        tags = [f'<script src="{MONK_JS}"></script>'] + \
               [f'<script src="{f}"></script>' for f in JS_FILES]
        block = '<script>\n/*__JS__*/\n</script>'
        assert block in shell_m, 'khong tim thay khoi <script>/*__JS__*/</script>'
        out = shell_m.replace(block, '\n'.join(tags))
        write_pair('bvh.html', out)
        write_pair('index.html', out)
        assert open('bvh.html', 'rb').read() == open('index.html', 'rb').read()
        print('modular: bvh.html == index.html (dong nhat tung byte)')


if __name__ == '__main__':
    main()
