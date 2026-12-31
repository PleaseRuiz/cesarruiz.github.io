import pyarrow.fs as fs, pyarrow.dataset as ds, pickle, sys, os
s3=fs.S3FileSystem(anonymous=True,region='us-west-2',proxy_options=os.environ.get('HTTPS_PROXY'))
rel='overturemaps-us-west-2/release/2026-12-16.0'; f=ds.field
def get(th,b,cols,extra=None):
    d=ds.dataset(f'{rel}/theme={th}',filesystem=s3)
    q=(f('bbox','xmin')<b[2])&(f('bbox','xmax')>b[0])&(f('bbox','ymin')<b[3])&(f('bbox','ymax')>b[1])
    return d.to_table(columns=cols,filter=q&extra if extra is not None else q).to_pylist()
B=(-123.1,36.9,-121.4,38.65); k=sys.argv[1]
if k=='b': r=get('buildings/type=building',(-122.55,37.2,-121.75,38.02),['geometry','height'],f('height')>28)
if k=='r': r=get('transportation/type=segment',B,['geometry','class','names'],(f('subtype')=='road')&f('class').isin(['motorway','trunk']))
if k=='p': r=get('divisions/type=division',B,['geometry','names','subtype','population'],f('subtype').isin(['locality','macrohood','neighborhood']))
pickle.dump(r,open(sys.argv[2],'wb')); print(k,len(r),r[0].get('names') if r else '')
