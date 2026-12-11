# Blind audit batch: py tools/audit/batch.py <out_dir> <key.json> <img>...
# Resizes to 1200 px, JPEG q88, shuffles, random img_<hex>.jpg names. Keep key.json OUTSIDE out_dir so auditors cannot see it.
import sys, os, json, random, secrets
from PIL import Image
out, key, imgs = sys.argv[1], sys.argv[2], sys.argv[3:]
os.makedirs(out, exist_ok=True)
random.shuffle(imgs)
k = {}
for p in imgs:
    n = 'img_' + secrets.token_hex(3) + '.jpg'
    im = Image.open(p).convert('RGB')
    im.thumbnail((1200, 1200))
    im.save(os.path.join(out, n), quality=88)
    k[n] = p
json.dump(k, open(key, 'w'), indent=1)
print(len(k))
