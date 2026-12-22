# Add girl (long) / boy (short) hairstyles with shared parallel bangs to the default avatars.
# Run from the repository root: python3 sample/avatars/add-bangs.py
# Idempotent only before first run; re-running adds duplicate targets.
import json, struct, math

def smooth(a,b,x):
    t=max(0.0,min(1.0,(x-a)/(b-a)))
    return t*t*(3-2*t)

def deltas(verts, kind):
    out=[]
    for x,y,z in verts:
        front=smooth(0.08,0.20,z)
        band=(1-smooth(1.18,1.28,y))*smooth(0.92,1.02,y)
        center=1-smooth(0.14,0.24,abs(x))
        back=1-smooth(-0.02,0.10,z)
        low=smooth(1.12,0.98,y)
        if kind=='bangs':
            # Parallel straight fringe, shared by both styles.
            dy=-0.055*front*band*center
            dz=0.012*front*band*center
            dx=0.0
        elif kind=='long':
            # Girl: back and side hair extends downward.
            w=max(back, smooth(0.16,0.26,abs(x)))*low
            dy=-0.16*w
            dz=-0.02*back*low
            dx=0.01*w*(1 if x>0 else -1)
        else:
            # Boy: back and side hair cropped short.
            w=max(back, smooth(0.16,0.26,abs(x)))*low
            dy=0.14*w
            dz=0.01*back*low
            dx=-0.01*w*(1 if x>0 else -1)
        out.append((dx,dy,dz))
    return out

for name in ['voxel','shell','kernel','pixel']:
    path=f'sample/avatars/{name}.vrm'
    data=open(path,'rb').read()
    ln=struct.unpack('<I',data[12:16])[0]
    model=json.loads(data[20:20+ln])
    bin_len=struct.unpack('<I',data[20+ln:24+ln])[0]
    binary=bytearray(data[28+ln:28+ln+bin_len])
    hair=[n for n in model['nodes'] if n.get('name')=='Hair'][0]
    mesh=model['meshes'][hair['mesh']]
    prim=mesh['primitives'][0]
    acc=model['accessors'][prim['attributes']['POSITION']]
    view=model['bufferViews'][acc['bufferView']]
    off=view.get('byteOffset',0)+acc.get('byteOffset',0)
    stride=view.get('byteStride',12)
    verts=[struct.unpack_from('<3f',binary,off+i*stride) for i in range(acc['count'])]
    targets=[]
    for kind in ['bangs','long','short']:
        d=deltas(verts,kind)
        raw=b''.join(struct.pack('<3f',*v) for v in d)
        pad=(4-len(binary)%4)%4
        binary+=b'\0'*pad
        model['bufferViews'].append({'buffer':0,'byteOffset':len(binary),'byteLength':len(raw)})
        binary+=raw
        model['accessors'].append({'bufferView':len(model['bufferViews'])-1,'componentType':5126,
            'count':acc['count'],'type':'VEC3',
            'min':[min(v[i] for v in d) for i in range(3)],
            'max':[max(v[i] for v in d) for i in range(3)]})
        targets.append({'POSITION':len(model['accessors'])-1})
    prim['targets']=targets
    mesh.setdefault('extras',{})['targetNames']=['bangs_parallel','hair_long','hair_short']
    mesh['weights']=[0,0,0]
    hair['weights']=[0,0,0]
    cust=model['extras']['customize']
    if not any(c['id']=='hair' for c in cust['choices']):
        cust['choices'].append({'id':'hair','value':'standardHair','options':[
            {'id':'standardHair','nodes':[]},
            {'id':'girlHair','nodes':[],'morphs':{'bangs_parallel':1,'hair_long':1}},
            {'id':'boyHair','nodes':[],'morphs':{'bangs_parallel':1,'hair_short':1}},
        ]})
    model['buffers'][0]['byteLength']=len(binary)
    js=json.dumps(model,ensure_ascii=False,separators=(',',':')).encode()
    js+=b' '*((4-len(js)%4)%4)
    out=struct.pack('<3I',0x46546c67,2,28+len(js)+len(binary))
    out+=struct.pack('<2I',len(js),0x4e4f534a)+js
    out+=struct.pack('<2I',len(binary),0x004e4942)+bytes(binary)
    open(path,'wb').write(out)
    print(name, len(data),'->',len(out))
