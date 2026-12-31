# Fetch map features near the railroads from the public Overture Maps files, one theme and one box per run.
import pyarrow.fs as fs, pyarrow.dataset as ds, pickle, sys, os, time
s3=fs.S3FileSystem(anonymous=True,region='us-west-2',proxy_options=os.environ.get('HTTPS_PROXY'))
rel='overturemaps-us-west-2/release/2026-12-16.0'; f=ds.field
k,out=sys.argv[1],sys.argv[2]; b=tuple(map(float,sys.argv[3].split(',')))
th,cols,extra={
 'streets':('transportation/type=segment',['geometry','class','subtype'],(f('subtype')=='road')&f('class').isin(['motorway','trunk','primary','secondary','tertiary','residential','living_street','unclassified'])),
 'rail':('transportation/type=segment',['geometry','class','subtype'],(f('subtype')=='rail')),
 'buildings':('buildings/type=building',['geometry','height','num_floors','class'],(f('height')>9)|(f('num_floors')>=3)),
 'land':('base/type=land_use',['geometry','subtype','class'],f('subtype').isin(['park','golf','recreation','protected','cemetery','airport','military','education'])),
 'infra':('base/type=infrastructure',['geometry','subtype','class','names'],f('subtype').isin(['bridge','airport','pier'])),
}[k]
t=time.time(); d=ds.dataset(f'{rel}/theme={th}',filesystem=s3)
q=(f('bbox','xmin')<b[2])&(f('bbox','xmax')>b[0])&(f('bbox','ymin')<b[3])&(f('bbox','ymax')>b[1])&extra
n=0; rows=[]
for batch in d.scanner(columns=cols,filter=q,batch_size=50000).to_batches(): rows+=batch.to_pylist()
pickle.dump(rows,open(out,'wb'),protocol=5); print(k,sys.argv[3],len(rows),round(time.time()-t),'s',os.path.getsize(out)//1000,'KB')
