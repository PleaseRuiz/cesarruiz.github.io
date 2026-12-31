import numpy as np,pickle,sys,math
from PIL import Image,ImageDraw,ImageFilter
import shapely
E=np.load(sys.argv[1]); H,W=E.shape; n=2**11; X0,Y0=323,785
def px(c):
    lon,la=c[:,0],np.clip(c[:,1],-85,85)
    return np.stack([((lon+180)/360*n-X0)*256,((1-np.arcsinh(np.tan(np.radians(la)))/math.pi)/2*n-Y0)*256],1)
def blur(a,s):
    k=np.exp(-np.arange(-3*s,3*s+1)**2/(2*s*s)); k/=k.sum()
    for ax in(0,1): a=np.apply_along_axis(lambda v:np.convolve(np.pad(v,3*s,mode='edge'),k,'valid'),ax,a)
    return a
K=2; m=Image.new('L',(W*K,H*K),0); dr=ImageDraw.Draw(m)
from collections import Counter
w=pickle.load(open(sys.argv[2],'rb')); print(Counter((s,c) for _,s,c in w).most_common(12))
g=[(shapely.from_wkb(a),s,c) for a,s,c in w]
box=shapely.box(-123.5,36.6,-121.0,39)
for a,s,c in g:
    if a.geom_type in('Polygon','MultiPolygon') and c not in('swimming_pool',) and s!='human_made':
        a=shapely.intersection(shapely.make_valid(a),box)
        for p in getattr(a,'geoms',[a]):
            if p.geom_type!='Polygon' or p.area<1e-6: continue
            l=Image.new('L',(1,1)) ; pts=px(np.array(p.exterior.coords))*K
            if not len(p.interiors): dr.polygon([tuple(q) for q in pts],fill=255); continue
            x0,y0=np.floor(pts.min(0)).astype(int); x1,y1=np.ceil(pts.max(0)).astype(int)+1
            x0,y0=max(x0,0),max(y0,0); x1,y1=min(x1,W*K),min(y1,H*K)
            if x1<=x0 or y1<=y0: continue
            t=Image.new('L',(int(x1-x0),int(y1-y0)),0); d2=ImageDraw.Draw(t); o=np.array([x0,y0])
            d2.polygon([tuple(q) for q in pts-o],fill=255)
            for r in p.interiors: d2.polygon([tuple(q) for q in px(np.array(r.coords))*K-o],fill=0)
            m.paste(255,(int(x0),int(y0)),t)
M=np.asarray(m.resize((W,H),Image.LANCZOS)).astype(float)/255
E=np.clip(E,-120,1400); L=blur(np.maximum(E,0),1)
gy,gx=np.gradient(L*2.6/60.)
nz=1/np.sqrt(gx**2+gy**2+1); az,al=math.radians(315),math.radians(42)
sh=(-gx*math.sin(az)*math.cos(al)+gy*math.cos(az)*math.cos(al)+math.sin(al))*nz
sh=np.clip(sh/math.sin(al),.35,1.4)
def ramp(v,st):
    xs=[s[0] for s in st]; return np.stack([np.interp(v,xs,[int(s[1][i:i+2],16) for s in st]) for i in(0,2,4)],-1)
land=ramp(L,[(0,'e9ebe4'),(30,'e3e6d8'),(120,'d3d8b4'),(350,'b9c58f'),(700,'93ad78'),(1300,'dcdccb')])
land=np.clip(land*(0.35+0.65*sh)[...,None],0,255)
LA=np.degrees(np.arctan(np.sinh(math.pi*(1-2*(Y0+np.arange(H)/256)/n)))); LO=(X0+np.arange(W)/256)/n*360-180
sea=LO[None,:]<np.interp(LA,[36.9,37.45,37.82,37.9],[-121.5,-122.3,-122.49,-122.65])[:,None]
E=np.where(sea&(M>.5),-55,E)
D=blur(np.where(M>.5,np.maximum(-E,0),0),6)
M=np.where(sea&(LO[None,:]<-123.19),1,M); wat=ramp(D,[(0,'79bdd0'),(10,'5fabc4'),(40,'4597b5'),(110,'3480a3')])
out=land*(1-M[...,None])+wat*M[...,None]
yy,xx=np.mgrid[0:H,0:W]; e=np.minimum.reduce([xx,W-1-xx,yy,H-1-yy])/260.; e=np.clip(e,0,1); e=(e*e*(3-2*e))[...,None]
out=out*e+np.array([0x45,0x97,0xb5])*(1-e)
im=Image.fromarray(out.astype(np.uint8)); im.save(sys.argv[3],quality=84,optimize=True,progressive=True)
lon=lambda x:x/n*360-180; lat=lambda y:math.degrees(math.atan(math.sinh(math.pi*(1-2*y/n))))
print([lon(323),lat(785),lon(334),lat(798)]); im.resize((W//3,H//3)).save(sys.argv[4])
