import json,gzip,collections,sys,datetime as dt
d=json.load(gzip.open(sys.argv[1]))
def pf(xs):
  g=sum(x for x in xs if x>0);l=-sum(x for x in xs if x<0);return round(g/l,2) if l else 9
mo=lambda r:dt.datetime.utcfromtimestamp(r[2]/1000).month
ids=set(r[0] for r in d)
for k in sys.argv[2:]:
  v=[r for r in d if r[0]==k]
  if not v: print(k,'not in bt');continue
  print(k,len(v),pf([r[4] for r in v]),[pf([r[4] for r in v if mo(r)==m]) for m in (8,9,10,11)],'long',pf([r[4] for r in v if r[1]==1]),'short',pf([r[4] for r in v if r[1]==-1]))
# noise: P(17-trade window PF<=0.96) for L-sweeptr
xs=[r[4] for r in sorted(d,key=lambda r:r[3]) if r[0]=='L-sweeptr']
w=[pf(xs[i:i+17]) for i in range(len(xs)-17)];print('sweeptr 17-window PF<=0.96:',round(sum(p<=0.96 for p in w)/len(w),2))
