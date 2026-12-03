"""Junta imagens lado a lado para conferência. Uso: strip.py saida.png a.png b.png ..."""
import sys
from PIL import Image
ims = [Image.open(p).convert('RGB') for p in sys.argv[2:]]
out = Image.new('RGB', (sum(i.width for i in ims), max(i.height for i in ims)))
x = 0
for i in ims:
    out.paste(i, (x, 0)); x += i.width
out.save(sys.argv[1])
