import json, os, subprocess
import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

WORK = "/Users/giga/fun/split-morph/video/work_v2"
OUT = "/Users/giga/fun/split-morph/split-morph.mp4"

ev = json.load(open(f"{WORK}/events.json"))
dpr = ev["dpr"]
frames_meta = ev["frames"]
total = ev["total"]

def make_macos_arrow(scale=2.2):
    """Crisp authentic macOS arrow cursor RGBA sprite (exact classic silhouette + subtle drop shadow)."""
    # High-res 4x supersample then Lanczos downsample for razor-sharp Retina antialiasing
    ss = 4
    s = scale * ss
    pad = int(8 * s)
    w = int(22 * s) + pad * 2
    h = int(28 * s) + pad * 2

    # Authentic macOS arrow polygon (hotspot at (0, 0))
    pts = [
        (0.0, 0.0),
        (0.0, 17.5),
        (4.1, 13.6),
        (6.8, 19.6),
        (9.3, 18.5),
        (6.6, 12.6),
        (12.2, 12.6),
    ]
    pts_px = [(pad + x * s, pad + y * s) for x, y in pts]

    # Soft drop shadow
    sh = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    sd = ImageDraw.Draw(sh)
    sh_pts = [(x + 0.8 * s, y + 1.4 * s) for x, y in pts_px]
    sd.polygon(sh_pts, fill=(0, 0, 0, 92))
    sh = sh.filter(ImageFilter.GaussianBlur(radius=1.6 * s))

    # Crisp white outline + solid black interior
    fg = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    fd = ImageDraw.Draw(fg)
    stroke_w = max(2, int(round(1.45 * s)))
    # Draw white outline via thick line + joints
    closed = pts_px + [pts_px[0]]
    fd.line(closed, fill=(255, 255, 255, 255), width=stroke_w * 2, joint="curve")
    fd.polygon(pts_px, fill=(17, 17, 17, 255))

    comp = Image.alpha_composite(sh, fg)
    out_w = max(1, w // ss)
    out_h = max(1, h // ss)
    comp = comp.resize((out_w, out_h), Image.Resampling.LANCZOS)
    return np.array(comp), pad // ss, pad // ss

def make_col_resize(scale=2.2):
    """Crisp authentic macOS horizontal col-resize cursor."""
    ss = 4
    s = scale * ss
    sz = int(34 * s)
    cx = cy = sz // 2
    sh = Image.new("RGBA", (sz, sz), (0, 0, 0, 0))
    fg = Image.new("RGBA", (sz, sz), (0, 0, 0, 0))

    def draw_shape(draw, ox, oy, fill, outline=None, ow=0):
        # Vertical center bar
        bx0, bx1 = cx - 0.9 * s + ox, cx + 0.9 * s + ox
        by0, by1 = cy - 7.0 * s + oy, cy + 7.0 * s + oy
        # Left arrow
        la = [(cx - 9.2 * s + ox, cy + oy), (cx - 4.5 * s + ox, cy - 3.6 * s + oy), (cx - 4.5 * s + ox, cy + 3.6 * s + oy)]
        # Right arrow
        ra = [(cx + 9.2 * s + ox, cy + oy), (cx + 4.5 * s + ox, cy - 3.6 * s + oy), (cx + 4.5 * s + ox, cy + 3.6 * s + oy)]
        # Connector bar
        hb = (cx - 5.2 * s + ox, cy - 1.1 * s + oy, cx + 5.2 * s + ox, cy + 1.1 * s + oy)
        if outline and ow > 0:
            for poly in [la, ra]:
                draw.line(poly + [poly[0]], fill=outline, width=ow, joint="curve")
            draw.rectangle((bx0 - ow/2, by0 - ow/2, bx1 + ow/2, by1 + ow/2), fill=outline)
            draw.rectangle((hb[0] - ow/2, hb[1] - ow/2, hb[2] + ow/2, hb[3] + ow/2), fill=outline)
        draw.rectangle((bx0, by0, bx1, by1), fill=fill)
        draw.rectangle(hb, fill=fill)
        draw.polygon(la, fill=fill)
        draw.polygon(ra, fill=fill)

    draw_shape(ImageDraw.Draw(sh), 0.7 * s, 1.3 * s, (0, 0, 0, 88))
    sh = sh.filter(ImageFilter.GaussianBlur(radius=1.4 * s))
    draw_shape(ImageDraw.Draw(fg), 0, 0, (17, 17, 17, 255), (255, 255, 255, 255), max(2, int(round(2.4 * s))))
    comp = Image.alpha_composite(sh, fg).resize((sz // ss, sz // ss), Image.Resampling.LANCZOS)
    return np.array(comp), (sz // ss) // 2, (sz // ss) // 2

def overlay_rgba(bgr, sprite_rgba, x, y, hx, hy):
    H, W = bgr.shape[:2]
    sh, sw = sprite_rgba.shape[:2]
    x0 = int(round(x)) - hx
    y0 = int(round(y)) - hy
    x1, y1 = x0 + sw, y0 + sh
    sx0 = max(0, -x0); sy0 = max(0, -y0)
    dx0 = max(0, x0);  dy0 = max(0, y0)
    dx1 = min(W, x1);  dy1 = min(H, y1)
    if dx0 >= dx1 or dy0 >= dy1:
        return
    sx1 = sx0 + (dx1 - dx0)
    sy1 = sy0 + (dy1 - dy0)
    patch = sprite_rgba[sy0:sy1, sx0:sx1]
    alpha = (patch[:, :, 3:4].astype(np.float32)) / 255.0
    rgb = patch[:, :, :3][:, :, ::-1].astype(np.float32)
    dst = bgr[dy0:dy1, dx0:dx1].astype(np.float32)
    bgr[dy0:dy1, dx0:dx1] = np.clip(rgb * alpha + dst * (1.0 - alpha), 0, 255).astype(np.uint8)

first = cv2.imread(f"{WORK}/frames/f-0000.png")
H, W = first.shape[:2]
scale_x = W / float(ev["w"])
scale_y = H / float(ev["h"])
cursor_scale = 2.4 * (W / 1920.0)
arrow_rgba, arrow_hx, arrow_hy = make_macos_arrow(scale=cursor_scale)
resize_rgba, res_hx, res_hy = make_col_resize(scale=cursor_scale)

print(f"Encoding {total} frames ({W}x{H} @ 60fps, scale={scale_x:.2f}x, silent, 100% rock-steady) -> {OUT}")

proc = subprocess.Popen([
    "ffmpeg", "-y", "-v", "error",
    "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{W}x{H}", "-r", "60", "-i", "pipe:0",
    "-an",
    "-c:v", "libx264", "-preset", "slow", "-crf", "16", "-pix_fmt", "yuv420p",
    "-profile:v", "high", "-level:v", "5.1",
    "-color_primaries", "bt709", "-color_trc", "bt709", "-colorspace", "bt709", "-color_range", "tv",
    "-movflags", "+faststart", OUT
], stdin=subprocess.PIPE)

for i in range(total):
    img = cv2.imread(f"{WORK}/frames/f-{i:04d}.png")
    cx, cy, is_down, style = frames_meta[i]
    px, py = cx * scale_x, cy * scale_y
    if style == 2:
        overlay_rgba(img, resize_rgba, px, py, res_hx, res_hy)
    else:
        overlay_rgba(img, arrow_rgba, px, py, arrow_hx, arrow_hy)
    proc.stdin.write(img.tobytes())

proc.stdin.close()
assert proc.wait() == 0, "ffmpeg failed"
sz = os.path.getsize(OUT) / (1024 * 1024)
print(f"Wrote {OUT} ({total/60:.2f}s, {W}x{H} @ 60fps, {sz:.2f} MB)")
