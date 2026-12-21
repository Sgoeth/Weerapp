import numpy as np, wave
sr=48000
T=[0,1.2,5,5.8,9.8,15];C=[6000,6000,170,170,7000,7000]
def save(fn,x):
    with wave.open(fn,'wb') as w:
        w.setnchannels(2);w.setsampwidth(2);w.setframerate(sr);w.writeframes(np.repeat((np.clip(x,-1,1)*32767).astype('<i2'),2).tobytes())
pre=4;n=sr*(15+pre);t=np.arange(n)/sr-pre
cut=np.exp(np.interp(t,[-4,-2.5,-1]+T,np.log([2500,900,6000]+C)))
f0=110.;x=np.zeros(n)
for k in range(1,120):
    r=k*f0/cut;x+=np.sin(2*np.pi*k*f0*t)/k/np.sqrt((1-r*r)**2+(r/2.2)**2)
x=np.tanh(x/np.abs(x).max()*1.6)*.6
save('in.wav',np.concatenate([np.zeros(2*sr),x*np.interp(t,[-4,-3.98,14.9,15],[0,1,1,0]),np.zeros(3*sr)]))
s=x[pre*sr:]*np.interp(t[pre*sr:],[0,.02,11.8,14.6,15],[0,1,1,0,0])*.7
# zachte kick in de soundtrack vanaf het moment dat het filter opent
for b in np.arange(5.8,12.3,.5):
    m=int(.3*sr);u=np.arange(m)/sr;k=np.sin(2*np.pi*(46*u+110*.03*(1-np.exp(-u/.03))))*np.exp(-u/.09)*.55
    i=int(b*sr);s[i:i+m]+=k
save('track.wav',np.tanh(s*1.1))
