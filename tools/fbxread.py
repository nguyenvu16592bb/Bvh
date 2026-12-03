# Đọc FBX nhị phân (7.x) — dùng để đối chiếu cấu trúc và kiểm thử file do bvh.html xuất ra
import struct, zlib, sys
def read(path):
    b = open(path, 'rb').read()
    assert b[:21] == b'Kaydara FBX Binary  \x00', 'không phải FBX nhị phân'
    ver = struct.unpack_from('<I', b, 23)[0]; big = ver >= 7500
    def prop(o):
        t = chr(b[o]); o += 1
        if t == 'Y': return struct.unpack_from('<h', b, o)[0], o + 2
        if t == 'C': return bool(b[o]), o + 1
        if t == 'I': return struct.unpack_from('<i', b, o)[0], o + 4
        if t == 'F': return struct.unpack_from('<f', b, o)[0], o + 4
        if t == 'D': return struct.unpack_from('<d', b, o)[0], o + 8
        if t == 'L': return struct.unpack_from('<q', b, o)[0], o + 8
        if t in 'SR':
            n = struct.unpack_from('<I', b, o)[0]; v = b[o + 4:o + 4 + n]
            return (v.decode('utf8', 'replace') if t == 'S' else v), o + 4 + n
        if t in 'fdlib':
            n, enc, cl = struct.unpack_from('<III', b, o); o += 12; raw = b[o:o + cl]; o += cl
            if enc == 1: raw = zlib.decompress(raw)
            fmt = {'f': 'f', 'd': 'd', 'l': 'q', 'i': 'i', 'b': 'B'}[t]
            return list(struct.unpack('<%d%s' % (n, fmt), raw)), o
        raise ValueError('kiểu thuộc tính lạ %r tại %d' % (t, o - 1))
    def node(o):
        if big: end, np_, pl = struct.unpack_from('<QQQ', b, o); o += 24
        else: end, np_, pl = struct.unpack_from('<III', b, o); o += 12
        if end == 0: return None, o
        nl = b[o]; name = b[o + 1:o + 1 + nl].decode(); o += 1 + nl
        props = []
        for _ in range(np_):
            v, o = prop(o); props.append(v)
        kids = []
        while o < end:
            k, o2 = node(o)
            if k is None: o = o2; break
            kids.append(k); o = o2
        return (name, props, kids), end
    o = 27; top = []
    while o < len(b):
        n, o = node(o)
        if n is None: break
        top.append(n)
    return ver, top
def dump(n, d=0, maxk=6, out=None):
    name, props, kids = n
    ps = []
    for p in props[:6]:
        if isinstance(p, list): ps.append(f'[{len(p)}]{p[:4]}')
        elif isinstance(p, bytes): ps.append(f'raw{len(p)}')
        else: ps.append(repr(p)[:40])
    print('  ' * d + name, ', '.join(ps))
    for k in kids[:maxk]: dump(k, d + 1, maxk)
    if len(kids) > maxk: print('  ' * (d + 1) + f'... (+{len(kids) - maxk})')
if __name__ == '__main__':
    ver, top = read(sys.argv[1]); print('version', ver)
    for n in top: dump(n, 0, int(sys.argv[2]) if len(sys.argv) > 2 else 6)
