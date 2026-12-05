#!/usr/bin/env python3
"""Offline build of the pinned, static Linux amd64 namespace launcher.

Run only in the build confinement. Inputs are release archives; output is a new
private directory. The script does not fetch sources or inherit compiler options.
"""
from pathlib import Path, PurePosixPath
import hashlib, io, json, os, shutil, stat, struct, subprocess, sys, tarfile

SOURCES = {
    'bubblewrap-0.13.1': '0e85c8702248b8dd64144f594147553650cdd0e4c951690345faace79c217c4d',
    'libcap-2.78': '0d621e562fd932ccf67b9660fb018e468a683d7b827541df27813228c996bb11',
}

def unpack(source, destination, name):
    with os.fdopen(os.open(source,os.O_RDONLY|os.O_NONBLOCK|os.O_NOFOLLOW),'rb') as stream:
        info=os.fstat(stream.fileno())
        if not stat.S_ISREG(info.st_mode) or info.st_size>8<<20:raise ValueError('invalid source file')
        raw=stream.read((8<<20)+1)
    if len(raw) > 8 << 20 or hashlib.sha256(raw).hexdigest() != SOURCES[name]:
        raise ValueError('release archive identity mismatch')
    with tarfile.open(fileobj=io.BytesIO(raw),mode='r:xz') as archive:
        members = archive.getmembers()
        if len(members) > 1024 or sum(m.size for m in members) > 8 << 20:
            raise ValueError('release archive budget exceeded')
        seen = set()
        for member in members:
            path = PurePosixPath(member.name)
            if path.is_absolute() or '..' in path.parts or path.parts[0] != name or member.name in seen:
                raise ValueError('noncanonical source member')
            seen.add(member.name)
            target = destination.joinpath(*path.parts)
            if member.isdir():
                target.mkdir(parents=True, exist_ok=True)
                continue
            if member.issym() and member.name in {name+'/LICENSE', name+'/COPYING.LIB'} and member.linkname == 'COPYING':
                body = archive.extractfile(name+'/COPYING').read()
            elif member.isfile():
                body = archive.extractfile(member).read()
            else:
                raise ValueError('unsupported source member')
            target.parent.mkdir(parents=True, exist_ok=True)
            with target.open('xb') as output:
                output.write(body)
            target.chmod(0o755 if member.mode & 0o111 else 0o644)

def static_image(body):
    if len(body) < 64 or body[:7] != b'\x7fELF\x02\x01\x01' or struct.unpack_from('<HH', body, 16) != (2,62):
        raise ValueError('launcher is not static amd64 ET_EXEC')
    offset, = struct.unpack_from('<Q', body, 32)
    width, count = struct.unpack_from('<HH', body, 54)
    if width != 56 or not 1 <= count <= 1024 or offset + width*count > len(body):
        raise ValueError('invalid program table')
    kinds = [struct.unpack_from('<I',body,offset+i*width)[0] for i in range(count)]
    if 1 not in kinds or 2 in kinds or 3 in kinds:
        raise ValueError('launcher has dynamic loading requirements')

def build(archives, output):
    output.mkdir(mode=0o700)
    for name in SOURCES:
        unpack(archives/(name+'.tar.xz'), output, name)
    wrap=output/'bubblewrap-0.13.1';cap=output/'libcap-2.78'
    home=output/'home';home.mkdir(mode=0o700)
    env={'PATH':'/usr/bin:/bin','HOME':str(home),'LANG':'C','LC_ALL':'C','SOURCE_DATE_EPOCH':'1730246400'}
    def run(args):return subprocess.run(args,env=env,cwd=output,check=True,timeout=180)
    run(['/usr/bin/make','-C',str(cap/'libcap'),'-j2','libcap.a','lib=lib','SHARED=no','PTHREADS=no','GOLANG=no','PAM_CAP=no','USE_GPERF=no','INDENT=','CC=/usr/bin/gcc','BUILD_CC=/usr/bin/gcc'])
    (wrap/'config.h').write_text('#define PACKAGE_STRING "bubblewrap 0.13.1"\n')
    binary=output/'bwrap'
    args=['/usr/bin/gcc','-static','-no-pie','-O2','-D_GNU_SOURCE','-D_FILE_OFFSET_BITS=64','-fstack-protector-strong','-Wl,-z,relro,-z,now','-I'+str(cap/'libcap/include'),'-I'+str(wrap),'-ffile-prefix-map='+str(output)+'=/sepia-build','-o',str(binary)]
    args += [str(wrap/n) for n in ['bubblewrap.c','bind-mount.c','network.c','utils.c','chroot_realpath.c','safe_openat.c']]+[str(cap/'libcap/libcap.a')]
    run(args)
    body=binary.read_bytes();static_image(body);binary.chmod(0o555)
    run([str(binary),'--version'])
    licenses=output/'licenses';licenses.mkdir()
    shutil.copyfile(wrap/'COPYING',licenses/'bubblewrap.txt');shutil.copyfile(cap/'License',licenses/'libcap.txt')
    compiler=subprocess.check_output(['/usr/bin/gcc','--version'],env=env,text=True).splitlines()[0]
    manifest={'schema':1,'sources':SOURCES,'binary_sha256':hashlib.sha256(body).hexdigest(),'bytes':len(body),'compiler':compiler,'target':'linux-amd64','static':True}
    (output/'manifest.json').write_text(json.dumps(manifest,indent=2)+'\n')
    print(json.dumps(manifest))

if __name__ == '__main__':
    if len(sys.argv)!=3:raise SystemExit('usage: static-launcher.py <archive directory> <new output directory>')
    build(Path(sys.argv[1]).resolve(),Path(sys.argv[2]).absolute())
