import json,gzip,collections,sys,datetime as dt
d=json.load(gzip.open(sys.argv[1]))
def pf(xs):
  g=sum(x for x in xs if x>0);l=-sum(x for x in xs if x<0);return g/l if l else 9
def run(rows,N,X):
  by=collections.defaultdict(list)
  for r in sorted(rows,key=lambda r:r[3]): by[r[0]].append(r[4])
  spent=0;fk=[]
  for k,xs in by.items():
    n=None
    for i in range(len(xs)):
      m=i+1
      if (N<=m<30 and pf(xs[:m])<X) or (m>=30 and pf(xs[:m])<1.1): n=m;break
    spent+=sum(xs[:n] if n else xs)
    if n and len(xs[n:])>=30 and pf(xs[n:])>=1.2: fk.append((k,n,round(pf(xs[n:]),2)))
  return round(spent,1),fk
cut=dt.datetime(2026,10,1).timestamp()*1000
A=[r for r in d if r[2]<cut];B=[r for r in d if r[2]>=cut]
for N,X in [(30,0),(10,.5),(10,.6),(10,.7),(15,.6),(15,.7)]:
  print(N,X,'IS Aug-Sep',run(A,N,X),'| OOS Oct-Nov',run(B,N,X))
