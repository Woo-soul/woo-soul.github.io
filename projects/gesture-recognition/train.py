"""Run with the Round-wise directory as the first argument, from the repo root."""
import csv
import json
import sys
from pathlib import Path

root = Path(sys.argv[1])
packages = root.parent.parent / '.analysis_packages'
if packages.is_dir():
    sys.path.insert(0, str(packages))
import numpy as np
from sklearn.preprocessing import StandardScaler
from sklearn.neural_network import MLPClassifier
from sklearn.svm import SVC
from threadpoolctl import threadpool_limits

labels = 'CL LL LR LU CR UB UC UL UR'.split()
order = 'UC UL UB UR LU LL LR CL CR'.split()

def read(path):
    with path.open(encoding='cp949', errors='replace') as f:
        rows = csv.reader(f)
        assert next(rows)[1:52] == [f'ch{i}_mag' for i in range(1,52)]
        a = np.array([r[1:52] for r in rows], float)
    assert np.isfinite(a).all()
    return a

def segment(a, i):
    k = i + np.linalg.norm(np.diff(a,axis=0),axis=1)[i-1:i+11].argmax()
    x = a[k+2:k+32] - a[k-13:k-3].mean(0)
    assert x.shape == (30,51)
    return x

train, test = [], []
for r in range(1,4):
    folder = root / f'round{r}'
    continuous = read(folder/'H_all.csv')
    for g in labels:
        train.extend(segment(read(folder/f'H_{g}.csv'),15))
        test.extend(segment(continuous,round(16+order.index(g)*50.6)))

y = np.tile(np.repeat(np.arange(9),30),3)
sc = StandardScaler()
x = sc.fit_transform(train)
z = sc.transform(test)
bundle = dict(format='tci-hold-1', labels=labels, mean=sc.mean_, scale=sc.scale_)
expected = {}
with threadpool_limits(limits=1):
    ann = MLPClassifier(hidden_layer_sizes=(100,),max_iter=1000,random_state=42).fit(x,y)
    svm = SVC().fit(x,y)
    bundle['ANN'] = dict(w=ann.coefs_, b=ann.intercepts_)
    bundle['SVM'] = dict(sv=svm.support_vectors_, dual=svm.dual_coef_,
                         bias=svm.intercept_, gamma=svm._gamma, counts=svm.n_support_)
    for name, model in [('ANN',ann),('SVM',svm)]:
        pred = model.predict(z)
        expected[name] = [labels[i] for i in pred]
        print(name, (pred==y).sum(), '/',len(y))

def encode(obj):
    return json.dumps(obj, default=lambda a:a.tolist(), allow_nan=False, separators=(',',':'))

if '--verify' in sys.argv:
    import subprocess
    subprocess.run(['node',str(Path(__file__).with_name('verify.cjs'))],
                   input=encode([bundle,test,expected]),text=True,check=True)
out = Path(__file__).resolve().parents[2]/'private-models'
out.mkdir(exist_ok=True)
(out/(root.parent.name+'.tci.json')).write_text(encode(bundle),encoding='utf8')
