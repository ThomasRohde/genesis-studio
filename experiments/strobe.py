"""Does the pin pattern read as moving the right way? Compares how well a frame matches the last one shifted each way.
Usage: python experiments/strobe.py <video> <start s> <y0> <y1> (rows as fractions of the height)"""
import subprocess, sys, numpy as np
v, t, y0, y1 = sys.argv[1], sys.argv[2], float(sys.argv[3]), float(sys.argv[4])
raw = subprocess.run(['ffmpeg','-v','error','-ss',t,'-i',v,'-frames:v','24','-vf','scale=960:540,format=gray','-f','rawvideo','-'],capture_output=True).stdout
f = np.frombuffer(raw, np.uint8).reshape(-1,540,960).astype(np.float32)[:, int(y0*540):int(y1*540), 320:640]
f = f - f.mean(2, keepdims=True)
auto = [np.mean([np.corrcoef(a[:,40:-40].ravel(), a[:,40+s:280+s].ravel())[0,1] for a in f]) for s in range(0,40)]
low = next(i for i in range(1,39) if auto[i] < auto[i-1] and auto[i] <= auto[i+1]); peak = low + int(np.argmax(auto[low:]))
c = {s: np.mean([np.corrcoef(a[:,40:-40].ravel(), b[:,40+s:280+s].ravel())[0,1] for a,b in zip(f,f[1:])]) for s in range(-peak//2-3, peak//2+4)}
best = max(c, key=c.get); other = max((s for s in c if s*best < 0 and abs(s) > 1), key=c.get, default=0)
print(f'pitch {peak} px, best shift {best} px ({best/peak:+.2f} pitch, r={c[best]:.2f}), best opposite shift {other} px (r={c.get(other,0):.2f})')
