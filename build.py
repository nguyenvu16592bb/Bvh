import glob, re, os
shell = open('src/00_shell.html').read()
js = '\n'.join(open(f).read() for f in sorted(glob.glob('src/[0-9][0-9]_*.js')))
assert '</script' not in js.lower()
out = shell.replace('/*__JS__*/', '"use strict";\n' + js)
open('bvh.html', 'w').write(out)
print('bvh.html', len(out)//1024, 'KB,', out.count('\n'), 'dòng')
