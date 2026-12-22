# Add girl/boy bangs morph choices to the default avatars.
# Run from the repository root: python3 sample/avatars/add-bangs.py
# Idempotent only before first run; re-running adds duplicate targets.
import json, struct, math

def smooth(a,b,x):
    t=max(0.0,min(1.0,(x-a)/(b-a)))
    return t*t*(3-2*t)

def deltas(verts, kind):
    out=[]
    for x,y,z in verts:
        # front fringe region: front of head, around forehead height
        front=smooth(0.08,0.20,z)
        band=smooth(1.28,1.18,y)*smooth(0.92,1.02,y) if y<1.18 else smooth(1.28,1.18,y)
        # band: full below 1.18 down to 1.02, fade above 1.18..1.28 and below 0.92..1.02
        band=(1-smooth(1.18,1.28,y))*smooth(0.92,1.02,y)
        center=1-smooth(0.14,0.24,abs(x))
        w=front*band
        if kind=='girl':
            # straight fringe: extend front centre downward, slightly forward
            dy=-0.055*w*center
            dz=0.012*w*center
            dx=0.0
        else:
            # boy: raise fringe, sweep to the right (side part), shorter on left
            dy=0.05*w*(0.6+0.4*center)
            dx=0.045*w*smooth(-0.2,0.2,x)
            dz=-0.01*w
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
    for kind in ['girl','boy']:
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
    mesh.setdefault('extras',{})['targetNames']=['bangs_girl','bangs_boy']
    mesh['weights']=[0,0]
    hair['weights']=[0,0]
    cust=model['extras']['customize']
    if not any(c['id']=='hair' for c in cust['choices']):
        cust['choices'].append({'id':'hair','value':'standardHair','options':[
            {'id':'standardHair','nodes':[]},
            {'id':'girlHair','nodes':[],'morphs':{'bangs_girl':1}},
            {'id':'boyHair','nodes':[],'morphs':{'bangs_boy':1}},
        ]})
    model['buffers'][0]['byteLength']=len(binary)
    js=json.dumps(model,ensure_ascii=False,separators=(',',':')).encode()
    js+=b' '*((4-len(js)%4)%4)
    out=struct.pack('<3I',0x46546c67,2,28+len(js)+len(binary))
    out+=struct.pack('<2I',len(js),0x4e4f534a)+js
    out+=struct.pack('<2I',len(binary),0x004e4942)+bytes(binary)
    open(path,'wb').write(out)
    print(name, len(data),'->',len(out))
