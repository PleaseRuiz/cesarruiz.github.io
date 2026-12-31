import pyarrow.fs as fs, pyarrow.dataset as ds, pyarrow.compute as pc, pickle, sys, os
s3=fs.S3FileSystem(anonymous=True,region='us-west-2',proxy_options=os.environ.get('HTTPS_PROXY'),tls_ca_file_path='/root/.ccr/ca-bundle.crt') if 'tls_ca_file_path' in (fs.S3FileSystem.__init__.__doc__ or '') else fs.S3FileSystem(anonymous=True,region='us-west-2',proxy_options=os.environ.get('HTTPS_PROXY'))
rel=sorted(f.path for f in s3.get_file_info(fs.FileSelector('overturemaps-us-west-2/release')))[-1]; print(rel)
d=ds.dataset(rel+'/theme=base/type=water',filesystem=s3)
b=(-123.1,36.88,-121.3,38.7); f=ds.field
flt=(f('bbox','xmin')<b[2])&(f('bbox','xmax')>b[0])&(f('bbox','ymin')<b[3])&(f('bbox','ymax')>b[1])
t=d.to_table(columns=['geometry','subtype','class'],filter=flt); print(t.num_rows)
pickle.dump([(r['geometry'],r['subtype'],r['class']) for r in t.to_pylist()],open(sys.argv[1],'wb'))
