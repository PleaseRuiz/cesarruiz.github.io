import math,io,urllib.request,sys,numpy as np
from PIL import Image
from concurrent.futures import ThreadPoolExecutor
Z=11;n=2**Z
tx=lambda lon:int((lon+180)/360*n); ty=lambda la:int((1-math.asinh(math.tan(math.radians(la)))/math.pi)/2*n)
x0,x1,y0,y1=tx(-123.05),tx(-121.35),ty(38.65),ty(36.95)
def g(a):
    x,y=a; b=urllib.request.urlopen(f'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{Z}/{x}/{y}.png',timeout=60).read()
    return a,np.asarray(Image.open(io.BytesIO(b)).convert('RGB')).astype(float)
W=(x1-x0+1)*256;H=(y1-y0+1)*256;E=np.zeros((H,W),np.float32)
with ThreadPoolExecutor(6) as p:
    for (x,y),r in p.map(g,[(x,y) for x in range(x0,x1+1) for y in range(y0,y1+1)]):
        E[(y-y0)*256:(y-y0+1)*256,(x-x0)*256:(x-x0+1)*256]=r[...,0]*256+r[...,1]+r[...,2]/256-32768
np.save(sys.argv[1],E); print(E.shape,E.min(),E.max(),(x0,x1,y0,y1))
