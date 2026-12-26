"""Draws the invented clouds and exports every layer as WebP into the folder above. Run last."""
import math,numpy as np
from PIL import Image
W,H,SS=2000,420,2
def bake(seed,out,n,pal,by):
    r=np.random.default_rng(seed);ww,hh=W*SS,H*SS
    yy,xx=np.mgrid[0:hh,0:ww].astype(np.float32)
    Zt=np.full((hh,ww),-1e9,np.float32);nx=np.zeros((hh,ww),np.float32);ny=np.zeros_like(nx)
    for c in range(n):
        cx=(c+r.uniform(.1,.9))*ww/n;w=r.uniform(.35,.85)*ww/n*1.1;top=r.uniform(.45,.95)*by*SS
        for k in range(85):
            t=r.uniform(-1,1);env=(1-abs(t)**1.7)
            x=cx+t*w;rad=(.10+.26*env*r.uniform(.4,1))*top+8*SS;y=by*SS-r.uniform(0,1)**.8*env*(top-rad)
            for o in(-ww,0,ww):
                X=x+o
                if X+rad<0 or X-rad>ww: continue
                a,b=max(0,int(X-rad)),min(ww,int(X+rad)+1);p,q=max(0,int(y-rad)),min(hh,int(y+rad)+1)
                if p>=q or a>=b: continue
                dx=(xx[p:q,a:b]-X)/rad;dy=(yy[p:q,a:b]-y)/rad;d=dx*dx+dy*dy;z=np.sqrt(np.maximum(1-d,0))*rad*.8+k*1.5*SS
                m=(d<1)&(z>Zt[p:q,a:b])
                Zt[p:q,a:b][m]=z[m];nx[p:q,a:b][m]=dx[m];ny[p:q,a:b][m]=dy[m]
    mask=(Zt>-1e8)
    # flat bottoms
    base=np.clip((by*SS+14*SS-yy)/(2.*SS),0,1)
    nz=np.sqrt(np.maximum(1-nx*nx-ny*ny,0));s=(nx*.62-ny*.62+nz*.45);s=np.clip(s*.62+.36-(yy/(by*SS))**3*.38,0,1)
    a=math.radians(38);cell=5.2*SS
    u=(xx*math.cos(a)+yy*math.sin(a))*2*math.pi/cell;v=(-xx*math.sin(a)+yy*math.cos(a))*2*math.pi/cell
    dots=(np.sin(u)*np.sin(v)+1)/2;e=.1
    lo=np.clip((s*2-dots)/e*.5+.5,0,1)[...,None];hi=np.clip((s*2-1-dots)/e*.5+.5,0,1)[...,None]
    P=[np.array([int(h[i:i+2],16) for i in(1,3,5)],float) for h in pal]
    t=P[0]*(1-lo)+P[1]*lo;t=t*(1-hi)+P[2]*hi
    im=np.dstack([t,mask*base*255]).clip(0,255).astype(np.uint8)
    Image.fromarray(im,"RGBA").resize((W,H),Image.LANCZOS).save(out)
bake(4,"cloud-a.png",5,["#f0688c","#ffb3ad","#fff4e2"],330)
bake(9,"cloud-b.png",7,["#e2567f","#ff9ea4","#ffe3cf"],240)
import os
R="../"
for n in["relief-0","relief-1","relief-2","relief-3","cloud-a","cloud-b"]:
    im=Image.open(n+".png")
    box=im.getbbox();print(n,box)
    if n.startswith("relief"): im=im.crop((0,240,2400,900))
    im.save(R+n+".webp",quality=58,method=6,alpha_quality=100);print(n,os.path.getsize(R+n+".webp")//1024,"KB")
