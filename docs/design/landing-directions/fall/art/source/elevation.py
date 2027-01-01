"""Downloads the public elevation tiles (Terrain Tiles) south of Quito into dem.npz. Run first, in this folder."""
import math,os,urllib.request,numpy as np
from PIL import Image
from concurrent.futures import ThreadPoolExecutor
Z=10
def xy(lat,lon):
    n=2**Z; return (lon+180)/360*n, (1-math.asinh(math.tan(math.radians(lat)))/math.pi)/2*n
x0,y0=xy(0.15,-79.35); x1,y1=xy(-1.75,-77.75)
xs=range(int(x0),int(x1)+1); ys=range(int(y0),int(y1)+1)
os.makedirs("dem",exist_ok=True)
def get(t):
    f=f"dem/{t[0]}_{t[1]}.png"
    if not os.path.exists(f):
        urllib.request.urlretrieve(f"https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{Z}/{t[0]}/{t[1]}.png",f)
    a=np.asarray(Image.open(f).convert("RGB")).astype(float); return a[...,0]*256+a[...,1]+a[...,2]/256-32768
T=[(x,y) for y in ys for x in xs]
with ThreadPoolExecutor(8) as p: R=list(p.map(get,T))
D=np.vstack([np.hstack(R[i*len(xs):(i+1)*len(xs)]) for i in range(len(ys))])
np.savez_compressed("dem.npz",D=D,ox=xs[0],oy=ys[0],Z=Z); print(D.shape,D.min(),D.max())
def h(lat,lon):
    x,y=xy(lat,lon); return D[int((y-ys[0])*256),int((x-xs[0])*256)]
print("Cotopaxi",h(-0.6806,-78.4378),"Cumbaya",h(-0.1965,-78.4359),"Antisana",h(-0.4811,-78.1411))
