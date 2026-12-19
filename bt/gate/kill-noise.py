import json,gzip,collections,sys
d=json.load(gzip.open(sys.argv[1]))
by=collections.defaultdict(list)
for r in sorted(d,key=lambda r:r[3]): by[r[0]].append(r[4])
def pf(xs):
  g=sum(x for x in xs if x>0);l=-sum(x for x in xs if x<0);return g/l if l else 9
for k in ['L-sweeptr','L-st']:
  xs=by[k];los=0
  for i,x in enumerate(xs):
    los+= x<=0
    if los>=7 and pf(xs[:i+1])<1: print(k,'housekeeping kills at',i+1,'rest PF',round(pf(xs[i+1:]),2),len(xs)-i-1);break
  else: print(k,'survives')
# random-start: for L-sweeptr, fraction of start points where rule fires within 30 trades
import random
for k in ['L-sweeptr','L-st']:
  xs=by[k];fires=0;S=0
  for s0 in range(0,len(xs)-30):
    S+=1;los=0
    for i in range(s0,min(len(xs),s0+60)):
      los+=xs[i]<=0
      if los>=7 and pf(xs[s0:i+1])<1: fires+=1;break
  print(k,'P(retired within 60 trades from random start)',round(fires/S,2))
print('--- early kill (10-29 PF<0.6, 30+ PF<1.1) from random start, within 60')
for k in ['L-sweeptr','L-st']:
  xs=by[k];fires=0;S=0
  for s0 in range(0,len(xs)-30):
    S+=1
    for i in range(s0,min(len(xs),s0+60)):
      n=i-s0+1;p=pf(xs[s0:i+1])
      if (10<=n<30 and p<0.6) or (n>=30 and p<1.1): fires+=1;break
  print(k,round(fires/S,2))
# all losers (PF<1 total): how often housekeeping vs early kill fires within 60
bad=[k for k in by if pf(by[k])<1]
for name,rule in [('hk',lambda seg,n,los:los>=7 and pf(seg)<1),('early',lambda seg,n,los:(10<=n<30 and pf(seg)<0.6) or (n>=30 and pf(seg)<1.1))]:
  f=S=0
  for k in bad:
    xs=by[k]
    for s0 in range(0,len(xs)-60,10):
      S+=1;los=0
      for i in range(s0,s0+60):
        los+=xs[i]<=0
        if rule(xs[s0:i+1],i-s0+1,los): f+=1;break
  print(name,'catches losers within 60:',round(f/S,2))
print('--- decomposed, good strategies, from random start within 60')
for name,rule in [('only30',lambda p,n:n>=30 and p<1.1),('only early',lambda p,n:10<=n<30 and p<0.6),('early 10 PF<0.4',lambda p,n:10<=n<30 and p<0.4)]:
  for k in ['L-sweeptr','L-st']:
    xs=by[k];f=S=0
    for s0 in range(0,len(xs)-30):
      S+=1
      for i in range(s0,min(len(xs),s0+60)):
        if rule(pf(xs[s0:i+1]),i-s0+1): f+=1;break
    print(name,k,round(f/S,2))
print('--- protected kill grid: good-kill prob within 120 from random start; bad catch within 120')
for N,X in [(30,1.1),(50,1.0),(50,0.9),(60,1.0)]:
  r=[]
  for k in ['L-sweeptr','L-st']:
    xs=by[k];f=S=0
    for s0 in range(0,len(xs)-60):
      S+=1
      for i in range(s0+N-1,min(len(xs),s0+120)):
        if pf(xs[s0:i+1])<X: f+=1;break
    r.append(round(f/S,2))
  f=S=0
  for k in bad:
    xs=by[k]
    for s0 in range(0,len(xs)-120,10):
      S+=1
      for i in range(s0+N-1,s0+120):
        if pf(xs[s0:i+1])<X: f+=1;break
  print(N,X,'good killed',r,'bad caught',round(f/S,2))
