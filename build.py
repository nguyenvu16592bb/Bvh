import glob, re, os, base64
shell = open('src/00_shell.html').read()
js = '\n'.join(open(f).read() for f in sorted(glob.glob('src/[0-9][0-9]_*.js')))
assert '</script' not in js.lower()
out = shell.replace('/*__JS__*/', '"use strict";\n' + js)
# nhân vật chuẩn (hòa thượng chibi) nhúng sẵn để mọi tính năng + kiểm thử dùng làm mẫu
asset = 'assets/hoathuong2.glb'
if os.path.exists(asset):
    b64 = base64.b64encode(open(asset, 'rb').read()).decode()
    out = out.replace('<script>', '<script>window.MONK_GLB_B64="' + b64 + '";</script>\n<script>', 1)
open('bvh.html', 'w').write(out)
print('bvh.html', len(out)//1024, 'KB,', out.count('\n'), 'dòng')
