import sys, json
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
payload = json.loads(sys.argv[1])
out = sys.argv[2]
labels = payload.get('labels') or []
values = payload.get('values') or []
series = payload.get('series')
ctype = (payload.get('type') or 'bar').lower()
title = payload.get('title') or 'Chart'
plt.figure(figsize=(10,5.8))
if ctype == 'pie':
    if series and isinstance(series, list) and len(series)>0 and isinstance(series[0], dict): vals = series[0].get('values') or values
    else: vals = values
    plt.pie(vals, labels=labels[:len(vals)], autopct='%1.1f%%')
elif ctype == 'line':
    if series and isinstance(series, list):
        for s in series: plt.plot(labels[:len(s.get('values') or [])], s.get('values') or [], marker='o', label=s.get('name') or '')
        if len(series)>1: plt.legend()
    else: plt.plot(labels[:len(values)], values, marker='o')
    plt.xlabel(payload.get('xlabel') or ''); plt.ylabel(payload.get('ylabel') or ''); plt.grid(True, alpha=0.3)
else:
    if series and isinstance(series, list) and len(series)>1:
        import numpy as np
        x = np.arange(len(labels)); width = 0.8/max(1,len(series))
        for i,s in enumerate(series): vals = s.get('values') or []; plt.bar(x + i*width, vals[:len(labels)], width=width, label=s.get('name') or f'Series {i+1}')
        plt.xticks(x + width*(len(series)-1)/2, labels, rotation=20, ha='right'); plt.legend()
    else:
        vals = (series[0].get('values') if series and isinstance(series,list) and series else values) or []
        plt.bar(labels[:len(vals)], vals); plt.xticks(rotation=20, ha='right')
    plt.xlabel(payload.get('xlabel') or ''); plt.ylabel(payload.get('ylabel') or '')
plt.title(title); plt.tight_layout(); plt.savefig(out, dpi=170)
print(out)

