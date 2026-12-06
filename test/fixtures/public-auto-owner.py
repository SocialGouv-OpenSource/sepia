"""Dedicated public-auto qualification boundary, never shipped in the product.
Only the pinned strict binary runs before its native bootstrap. The test runner
still uses its ordinary filesystem/PID confinement. The caller must put this
owner in a disposable network namespace and a bounded systemd unit first.
"""
import contextlib, hashlib, json, os, re, selectors, shlex, signal, socket, stat, struct, subprocess, threading, time
from pathlib import Path

if not __debug__:
 raise RuntimeError("public auto fixture requires validation assertions")

class AutoOwner:
 def __init__(self, binary, digest, shared):
  self.binary=Path(binary).resolve();assert hashlib.sha256(self.binary.read_bytes()).hexdigest()==digest
  self.shared=Path(shared).resolve();self.shared.mkdir(mode=0o700,parents=True,exist_ok=True)
  self.address=str(self.shared/'owner.sock');self.records=[];self.children=[];self.threads=[];self.closed=False;self.count=0;self.lock=threading.Lock()
 def __enter__(self):
  self.server=socket.socket(socket.AF_UNIX);self.server.bind(self.address);self.server.listen(4);self.server.settimeout(.2)
  self.listener=threading.Thread(target=self.accept,daemon=True);self.listener.start();return self
 def accept(self):
  while not self.closed:
   try:conn,_=self.server.accept()
   except socket.timeout:continue
   except OSError:return
   with self.lock:self.count+=1;n=self.count
   if n>32:conn.close();continue
   t=threading.Thread(target=self.handle,args=(conn,),daemon=True);self.threads.append(t);t.start()
 def packet(self,conn,tag,data):conn.sendall(struct.pack('>BI',tag,len(data))+data)
 def inspect_scope(self,child):
  # Metadata for this exact child we spawned; no unit/process enumeration.
  env={'PATH':'/usr/bin:/bin','XDG_RUNTIME_DIR':'/run/user/'+str(os.getuid())}
  def call(args):
   result=subprocess.run(['/usr/bin/busctl','--user',*args],capture_output=True,env=env,timeout=2)
   return shlex.split(result.stdout.decode()) if result.returncode==0 else []
  unit=call(['call','org.freedesktop.systemd1','/org/freedesktop/systemd1','org.freedesktop.systemd1.Manager','GetUnitByPID','u',str(child.pid)])
  if len(unit)!=2:return None
  group=call(['get-property','org.freedesktop.systemd1',unit[1],'org.freedesktop.systemd1.Scope','ControlGroup'])
  if len(group)!=2:return None
  relative=group[1];name=Path(relative).name
  if not re.fullmatch(r'sepia-strict-[a-f0-9]{32}\.scope',name):return None
  assert relative.startswith('/') and str(Path(relative))==relative and '..' not in Path(relative).parts
  path=Path('/sys/fs/cgroup'+relative)
  limits={n:(path/n).read_text().strip() for n in ['memory.max','memory.swap.max','pids.max','cpu.max']}
  assert limits=={'memory.max':'4294967296','memory.swap.max':'0','pids.max':'1024','cpu.max':'200000 100000'}
  return {'path':str(path),'limits':limits}
 def provider_limits(self,record):
  path=Path(record['path'])
  try:
   names=list(path.iterdir());assert len(names)<=1100
   for child in names:
    if not re.fullmatch(r'provider-[a-f0-9]{32}',child.name):continue
    try:
     if 'populated 1' not in (child/'cgroup.events').read_text():continue
     limits={n:(child/n).read_text().strip() for n in ['memory.max','memory.swap.max','pids.max','cpu.max']}
    except FileNotFoundError:continue
    assert limits=={'memory.max':'536870912','memory.swap.max':'0','pids.max':'64','cpu.max':'100000 100000'}
    seen=record.setdefault('providers',{})
    seen[child.name]=limits
  except FileNotFoundError:pass
 def synthetic_json(self,path):
  fd=os.open(path,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK)
  try:
   info=os.fstat(fd);assert stat.S_ISREG(info.st_mode) and info.st_uid==os.getuid() and info.st_nlink==1 and info.st_size<=65536
   body=os.read(fd,65537);assert len(body)<=65536
   return json.loads(body)
  finally:os.close(fd)
 def handle(self,conn):
  child=None;record=None
  try:
   conn.settimeout(10);body=bytearray()
   while not body.endswith(b'\n'):
    chunk=conn.recv(1)
    if not chunk:raise ConnectionError('empty request')
    body.extend(chunk)
    if len(body)>8192:raise ValueError('request bound')
   request=json.loads(body);assert set(request)=={'cwd','home','args'}
   home=Path(request['home']);cwd=Path(request['cwd']);assert home.is_relative_to(self.shared) and home.resolve()==home and cwd==home/'project' and cwd.resolve()==cwd
   args=request['args'];assert isinstance(args,list) and len(args)<=8 and all(isinstance(a,str) and len(a)<=4096 and '\0' not in a for a in args)
   data=home/'data/sepia';assert data.resolve()==data and (data/'agent').resolve()==data/'agent'
   config=self.synthetic_json(data/'sandbox.json');assert config['cgroup']=='auto'
   assert all(Path(p['path']).is_relative_to(home) and Path(p['path']).resolve()==Path(p['path']) and p['selection']==['seed.txt'] for p in config['projects'])
   provider=config['provider'];assert provider['credential']=='fixture' and provider['model']['baseUrl'].startswith('http://127.0.0.1:')
   if (data/'agent/auth.json').exists():assert self.synthetic_json(data/'agent/auth.json')=={'fixture':{'type':'api_key','key':'SYNTHETIC_PUBLIC_PROVIDER_KEY'}}
   else:assert args[:2]==['self','sessions']
   env={'HOME':str(home),'XDG_DATA_HOME':str(home/'data'),'SEPIA_SANDBOX':'required','SEPIA_LANGUAGE':'en','NODE_OPTIONS':'--require /no/ambient/code.cjs','PATH':'/no/ambient/programs'}
   child=subprocess.Popen(["/usr/bin/setpriv","--pdeathsig","KILL",str(self.binary),*args],cwd=cwd,env=env,stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.PIPE)
   self.children.append(child);conn.settimeout(None);selector=selectors.DefaultSelector();selector.register(conn,selectors.EVENT_READ,0)
   for tag,stream in [(1,child.stdout),(2,child.stderr)]:selector.register(stream,selectors.EVENT_READ,tag)
   start=time.monotonic();size=0;next_probe=0;streams=2
   while streams:
    if time.monotonic()-start>180:raise TimeoutError('public runtime deadline')
    if record is None and child.poll() is None and time.monotonic()>next_probe:
     record=self.inspect_scope(child);next_probe=time.monotonic()+.1
    if record is not None:self.provider_limits(record)
    for key,_ in selector.select(.1):
     if key.data==0:
      if not conn.recv(1):raise ConnectionError('owner disconnected')
      child.terminate()
     else:
      chunk=os.read(key.fileobj.fileno(),65536)
      if not chunk:selector.unregister(key.fileobj);streams-=1;continue
      size+=len(chunk)
      if size>2<<20:raise ValueError('output bound')
      self.packet(conn,key.data,chunk)
   code=child.wait(timeout=35);assert record is not None,'public auto scope never observed'
   for _ in range(100):
    if not Path(record['path']).exists():break
    time.sleep(.02)
   record['collected']=not Path(record['path']).exists();record['exit']=code;assert record['collected']
   self.records.append(record);self.packet(conn,3,str(code if code>=0 else 128-code).encode())
  except Exception as error:
   self.records.append({'failure':type(error).__name__})
   with contextlib.suppress(Exception):self.packet(conn,2,b'PUBLIC_AUTO_FIXTURE_REFUSED\n');self.packet(conn,3,b'78')
  finally:
   if child is not None and child.poll() is None:
    child.terminate()
    try:child.wait(timeout=35)
    except subprocess.TimeoutExpired:child.kill();child.wait()
   conn.close()
 def __exit__(self,*_):
  self.closed=True;self.server.close();self.listener.join(timeout=2)
  for child in self.children:
   if child.poll() is None:child.terminate()
  for thread in self.threads:thread.join(timeout=40)
  assert not any(t.is_alive() for t in self.threads),'fixture did not settle'
 def client(self,path):
  Path(path).write_text("#!/usr/bin/python3\n"+CLIENT.replace('ADDRESS',repr(self.address)))
  Path(path).chmod(0o700)

CLIENT = r"""import os,socket,json,struct,sys,signal
s=socket.socket(socket.AF_UNIX);s.settimeout(220);s.connect(ADDRESS)
s.sendall((json.dumps({'cwd':os.getcwd(),'home':os.environ['HOME'],'args':sys.argv[1:]})+'\n').encode())
def stop(*_):
 try:s.sendall(b'x')
 except OSError:pass
signal.signal(signal.SIGTERM,stop);signal.signal(signal.SIGINT,stop)
def read(n):
 b=b''
 while len(b)<n:
  x=s.recv(n-len(b))
  if not x:raise RuntimeError('fixture ended')
  b+=x
 return b
while True:
 tag,n=struct.unpack('>BI',read(5));assert n<=65536
 b=read(n)
 if tag==3:sys.exit(int(b))
 os.write(tag,b)
"""
