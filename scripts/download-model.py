import json,os,sys,hashlib,subprocess,urllib.request
from concurrent.futures import ThreadPoolExecutor
R="Runpod/FLUX.2-klein-4B-mflux-4bit"; SHA="7ee1b3aa8178a1240050490072196a57da2bf2a9"; D=sys.argv[1]
fs=json.load(urllib.request.urlopen(f"https://huggingface.co/api/models/{R}/revision/{SHA}?blobs=true"))["siblings"]
def get(f):
    n=f["rfilename"]; p=os.path.join(D,n); os.makedirs(os.path.dirname(p),exist_ok=True)
    c=subprocess.run(["curl","-fsSL","--retry","5","-C","-","-o",p,f"https://huggingface.co/{R}/resolve/{SHA}/{n}"])
    ok=c.returncode==0 and os.path.getsize(p)==f["size"]
    if ok and f.get("lfs"):
        h=hashlib.sha256()
        with open(p,"rb") as x:
            while b:=x.read(1<<22): h.update(b)
        ok=h.hexdigest()==f["lfs"]["sha256"]
    return n,ok
with ThreadPoolExecutor(4) as e: r=list(e.map(get,[f for f in fs if f["rfilename"]!=".gitattributes"]))
print(*r,sep="\n"); print("ALL OK" if all(o for _,o in r) else "FAILED")
