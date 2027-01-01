"""Draws the relief seen from above Cumbaya, looking south, as four halftone layers. Needs dem.npz; run second."""
import math,numpy as np,sys
from PIL import Image
z=np.load("dem.npz");D=z["D"];ox,oy=float(z["ox"]),float(z["oy"]);n=1024
W,H,SS=2400,900,2
LAT,LON,EYE=-0.150,-78.440,3050.0
FOV=100.0;CEN=180.0;EX=3.1;HOR=470  # horizon row
def px(lat,lon): return ((lon+180)/360*n-ox)*256,((1-np.arcsinh(np.tan(np.radians(lat)))/math.pi)/2*n-oy)*256
def samp(A,x,y):
    x=np.clip(x,0,A.shape[1]-1.01);y=np.clip(y,0,A.shape[0]-1.01);i=x.astype(int);j=y.astype(int);u=x-i;v=y-j
    return (A[j,i]*(1-u)+A[j,i+1]*u)*(1-v)+(A[j+1,i]*(1-u)+A[j+1,i+1]*u)*v
mpp=40075016/(n*256)
gy,gx=np.gradient(D/mpp*1.0)
S=np.array([-0.72,-0.12,0.62]);S/=np.linalg.norm(S) # light from the west (x east, y south, z up)
def light(e):
    nx,ny,nz=-gx*e,-gy*e,np.ones_like(gx);l=np.sqrt(nx*nx+ny*ny+1);return (nx*S[0]+ny*S[1]+nz*S[2])/l
Lm=light(2.6)
bands=[(46,110),(27,46),(12,27),(1.2,12)]
C=lambda h:np.array([int(h[i:i+2],16) for i in (1,3,5)],float)
#        shade      mid        lit
pal=[(C("#8d3f74"),C("#e0708a"),C("#ffc2a3")),
     (C("#27506b"),C("#4f9a86"),C("#ffd58a")),
     (C("#0b4a44"),C("#1f8a58"),C("#c5dc4a")),
     (C("#052e29"),C("#0c5b40"),C("#5fae3f"))]
snow=(C("#d9608a"),C("#ffd9d2"),C("#fff8ea"))
ww,hh=W*SS,H*SS
az=np.radians(CEN+(np.arange(ww)/ww-.5)*FOV*-1*-1)
ppd=ww/FOV
yy,xx=np.mgrid[0:hh,0:ww]
a=math.radians(38);cell=5.2*SS
u=(xx*math.cos(a)+yy*math.sin(a))*2*math.pi/cell;v=(-xx*math.sin(a)+yy*math.cos(a))*2*math.pi/cell
dots=(np.sin(u)*np.sin(v)+1)/2
for b,(d0,d1) in enumerate(bands):
    N=int(900+(d1-d0)*14);d=d0*(d1/d0)**(np.arange(N)/(N-1))
    li=np.full((hh,ww),.3,np.float32);al=np.full((hh,ww),0,np.float32);mask=np.zeros((hh,ww),bool)
    for c in range(0,ww):
        la=LAT+d*math.cos(az[c])/110.574;lo=LON+d*math.sin(az[c])/(111.32*math.cos(math.radians(LAT)))
        # azimuth grows to the right when looking south: west is on the right
        X,Y=px(la,lo);h=samp(D,X,Y);l=samp(Lm,X,Y)
        ang=np.degrees(np.arctan((h-EYE-d*d*1e6*.87/(2*6371000))/(d*1000)))*EX
        y=(HOR*SS-ang*ppd)
        m=np.minimum.accumulate(y);prev=np.concatenate([[hh],m[:-1]]);vis=np.nonzero(m<prev-1e-6)[0]
        if len(vis)==0: continue
        ys=np.arange(hh);ym=m[vis][::-1];k=np.searchsorted(ym,ys,side="right")-1
        ok=k>=0;idx=vis[::-1][np.clip(k,0,len(vis)-1)]
        mask[ok,c]=True;li[ok,c]=l[idx[ok]];al[ok,c]=h[idx[ok]]
    s=np.clip((li-.18)/.72,0,1)
    top=np.where(mask.any(0),mask.argmax(0),hh);dep=(yy-top)/ (hh*.42)
    s=np.clip(s*1.05-np.clip(dep,0,1)*[.10,.18,.22,.30][b],0,1)
    edge=.10
    def tone(p):
        lo=np.clip((s*2-dots)/edge*.5+.5,0,1)[...,None];hi=np.clip((s*2-1-dots)/edge*.5+.5,0,1)[...,None]
        t=p[0]*(1-lo)+p[1]*lo;return t*(1-hi)+p[2]*hi
    rgb=tone(pal[b])
    if b<3:
        sn=np.clip((al-(4780+120*np.sin(xx/37.)+260*(li-.5)*-1))/60,0,1)[...,None]*mask[...,None];rgb=rgb*(1-sn)+tone(snow)*sn
    # mist rising from the valleys between bands
    if b<3:
        f=np.clip((yy/SS-[455,500,545][b])/[70,90,110][b],0,1);f=np.clip((f*1.15-dots)/.12*.5+.5,0,1)*np.clip(f*3,0,1)
        rgb=rgb*(1-f[...,None])+C(["#ffc7a0","#ffb59a","#8fc37a"][b])*f[...,None]
    im=np.dstack([rgb,mask*255.]).clip(0,255).astype(np.uint8)
    Image.fromarray(im,"RGBA").resize((W,H),Image.LANCZOS).save(f"relief-{b}.png")
    print(b,mask.mean())
