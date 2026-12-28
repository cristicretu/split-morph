import Cocoa
import CoreGraphics
import Foundation

// Native Swift CoreGraphics 1440x1440 @ 60fps Square Showcase Compositor
// Adapted from design-eng-video/templates/zoom/composite_zoom.swift

let OUT_W = 1440
let OUT_H = 1440
let STRIDE = OUT_W * 4

struct ZoomKeyframe: Decodable {
    let frame: Int
    let scale: Double
    let fx: Double
    let fy: Double
    let omega: Double?
}

struct EventsFile: Decodable {
    let w: Double
    let h: Double
    let total: Int
    let backdrop: String?
    let motion_blur: Bool?
    let zoom_keyframes: [ZoomKeyframe]?
    let frames: [[Double]] // [x, y, down, cursorStyle(0=arrow,1=hand,2=col-resize)]
}

guard CommandLine.arguments.count >= 3 else {
    fputs("Usage: composite_square <frames_dir> <events.json>\n", stderr)
    exit(2)
}

var framesDir = CommandLine.arguments[1]
while framesDir.count > 1 && framesDir.hasSuffix("/") { framesDir.removeLast() }
let eventsPath = CommandLine.arguments[2]

func loadCGImage(_ path: String) -> CGImage? {
    let url = URL(fileURLWithPath: path)
    guard let src = CGImageSourceCreateWithURL(url as CFURL, nil) else { return nil }
    return CGImageSourceCreateImageAtIndex(src, 0, nil)
}

struct Spring1D {
    var x: Double
    var v: Double = 0
    mutating func step(target: Double, omega: Double, dt: Double) {
        let sub = 4
        let h = dt / Double(sub)
        for _ in 0..<sub {
            let f = -omega * omega * (x - target) - 2.0 * omega * v
            v += f * h
            x += v * h
        }
    }
}

func renderBackdrop() -> CGImage {
    let cs = CGColorSpace(name: CGColorSpace.sRGB)!
    let ctx = CGContext(
        data: nil, width: OUT_W, height: OUT_H, bitsPerComponent: 8,
        bytesPerRow: STRIDE, space: cs,
        bitmapInfo: CGBitmapInfo.byteOrder32Little.rawValue | CGImageAlphaInfo.premultipliedFirst.rawValue
    )!

    // Bright studio #f5f5f3 ground with whisper-subtle vertical tone
    let grad = CGGradient(colorsSpace: cs, colors: [
        CGColor(colorSpace: cs, components: [0.961, 0.961, 0.953, 1.0])!,
        CGColor(colorSpace: cs, components: [0.945, 0.944, 0.934, 1.0])!,
    ] as CFArray, locations: [0.0, 1.0])!
    ctx.drawLinearGradient(grad, start: CGPoint(x: 0, y: CGFloat(OUT_H)), end: CGPoint(x: 0, y: 0), options: [])

    // 1-LSB LCG dither to eliminate 8-bit H.264 banding
    if let ptr = ctx.data?.assumingMemoryBound(to: UInt8.self) {
        var state: UInt32 = 0x5EED1440
        for i in 0..<(OUT_W * OUT_H) {
            state = state &* 1664525 &+ 1013904223
            let d = Int((state >> 24) & 3) - 1
            let off = i * 4
            for c in 0..<3 {
                let v = Int(ptr[off + c]) + (d > 1 ? 0 : d)
                ptr[off + c] = UInt8(max(0, min(255, v)))
            }
        }
    }
    return ctx.makeImage()!
}

func drawCursorGlyph(_ ctx: CGContext, style: Int, atTopLeft pt: CGPoint, scale s: CGFloat, alpha: CGFloat, withShadow: Bool) {
    let cx = pt.x
    let cy = CGFloat(OUT_H) - pt.y
    ctx.saveGState()
    ctx.setAlpha(alpha)
    ctx.translateBy(x: cx, y: cy)
    ctx.scaleBy(x: s, y: s)

    if style == 2 {
        // Crisp macOS col-resize cursor (double horizontal arrow + vertical bar)
        let p = CGMutablePath()
        p.move(to: CGPoint(x: 0, y: 8.5)); p.addLine(to: CGPoint(x: 0, y: -8.5))
        p.move(to: CGPoint(x: -10.5, y: 0)); p.addLine(to: CGPoint(x: 10.5, y: 0))
        p.move(to: CGPoint(x: -6.5, y: 4.0)); p.addLine(to: CGPoint(x: -10.5, y: 0)); p.addLine(to: CGPoint(x: -6.5, y: -4.0))
        p.move(to: CGPoint(x: 6.5, y: 4.0)); p.addLine(to: CGPoint(x: 10.5, y: 0)); p.addLine(to: CGPoint(x: 6.5, y: -4.0))
        if withShadow {
            ctx.setShadow(offset: CGSize(width: 0, height: -1.6), blur: 4.0, color: CGColor(gray: 0, alpha: 0.34))
        }
        ctx.addPath(p)
        ctx.setStrokeColor(red: 1, green: 1, blue: 1, alpha: 0.96)
        ctx.setLineWidth(3.4); ctx.setLineCap(.round); ctx.setLineJoin(.round); ctx.strokePath()
        ctx.setShadow(offset: .zero, blur: 0, color: nil)
        ctx.addPath(p)
        ctx.setStrokeColor(red: 0.08, green: 0.08, blue: 0.10, alpha: 1.0)
        ctx.setLineWidth(1.5); ctx.strokePath()
    } else if style == 1 {
        // Crisp macOS closed-grab hand cursor
        let p = CGMutablePath()
        p.move(to: CGPoint(x: -6.0, y: -1.0))
        p.addCurve(to: CGPoint(x: -6.0, y: -9.5), control1: CGPoint(x: -7.6, y: -3.5), control2: CGPoint(x: -7.5, y: -7.5))
        p.addCurve(to: CGPoint(x: 4.5, y: -11.5), control1: CGPoint(x: -3.5, y: -12.0), control2: CGPoint(x: 1.5, y: -12.0))
        p.addCurve(to: CGPoint(x: 6.8, y: -2.0), control1: CGPoint(x: 7.2, y: -10.2), control2: CGPoint(x: 7.6, y: -5.5))
        p.addCurve(to: CGPoint(x: 3.8, y: 4.5), control1: CGPoint(x: 6.5, y: 1.5), control2: CGPoint(x: 5.5, y: 4.5))
        p.addLine(to: CGPoint(x: -3.2, y: 4.5))
        p.addCurve(to: CGPoint(x: -6.0, y: -1.0), control1: CGPoint(x: -5.2, y: 4.2), control2: CGPoint(x: -5.6, y: 1.5))
        p.closeSubpath()
        if withShadow {
            ctx.setShadow(offset: CGSize(width: 0, height: -2.2), blur: 5.0, color: CGColor(gray: 0, alpha: 0.36))
        }
        ctx.addPath(p)
        ctx.setFillColor(red: 1.0, green: 1.0, blue: 1.0, alpha: 1.0)
        ctx.fillPath()
        ctx.setShadow(offset: .zero, blur: 0, color: nil)
        ctx.addPath(p)
        ctx.setStrokeColor(red: 0.08, green: 0.08, blue: 0.10, alpha: 0.96)
        ctx.setLineWidth(1.35); ctx.setLineJoin(.round); ctx.strokePath()
        // Subtle knuckle notches
        let k = CGMutablePath()
        k.move(to: CGPoint(x: -2.0, y: 1.0)); k.addLine(to: CGPoint(x: -2.0, y: 4.3))
        k.move(to: CGPoint(x: 1.0, y: 1.0));  k.addLine(to: CGPoint(x: 1.0, y: 4.3))
        k.move(to: CGPoint(x: 3.6, y: 0.8));  k.addLine(to: CGPoint(x: 3.6, y: 3.8))
        ctx.addPath(k)
        ctx.setLineWidth(1.1); ctx.setLineCap(.round); ctx.strokePath()
    } else {
        // Crisp macOS vector arrow
        let p = CGMutablePath()
        p.move(to: CGPoint(x: 0.0, y: 0.0))
        p.addLine(to: CGPoint(x: 0.0, y: -17.2))
        p.addLine(to: CGPoint(x: 4.3, y: -13.1))
        p.addLine(to: CGPoint(x: 7.4, y: -20.2))
        p.addLine(to: CGPoint(x: 10.1, y: -19.0))
        p.addLine(to: CGPoint(x: 7.1, y: -12.0))
        p.addLine(to: CGPoint(x: 12.6, y: -12.0))
        p.closeSubpath()
        if withShadow {
            ctx.setShadow(offset: CGSize(width: 0, height: -2.2), blur: 5.5, color: CGColor(gray: 0, alpha: 0.42))
        }
        ctx.addPath(p)
        ctx.setFillColor(red: 0.06, green: 0.06, blue: 0.07, alpha: 1.0)
        ctx.fillPath()
        ctx.setShadow(offset: .zero, blur: 0, color: nil)
        ctx.addPath(p)
        ctx.setStrokeColor(red: 1.0, green: 1.0, blue: 1.0, alpha: 0.96)
        ctx.setLineWidth(1.35); ctx.setLineJoin(.round); ctx.strokePath()
    }
    ctx.restoreGState()
}

func drawPointer(_ ctx: CGContext, style: Int, atTopLeft pt: CGPoint, vel: CGPoint, pressAmount: Double, motionBlur: Bool) {
    let s = CGFloat(1.56 - 0.14 * pressAmount)
    let speed = hypot(vel.x, vel.y)
    if motionBlur && speed > 9.0 {
        let blurFrac: CGFloat = min(0.55, speed / 48.0) * 0.45
        for k in 1...3 {
            let frac = CGFloat(k) / 3.0 * blurFrac
            let trailPt = CGPoint(x: pt.x - vel.x * frac, y: pt.y - vel.y * frac)
            drawCursorGlyph(ctx, style: style, atTopLeft: trailPt, scale: s, alpha: 0.14 * (1.0 - CGFloat(k - 1) * 0.28), withShadow: false)
        }
    }
    drawCursorGlyph(ctx, style: style, atTopLeft: pt, scale: s, alpha: 1.0, withShadow: true)
}

let eventsData = try Data(contentsOf: URL(fileURLWithPath: eventsPath))
let ev = try JSONDecoder().decode(EventsFile.self, from: eventsData)
let total = ev.total
let useMotionBlur = ev.motion_blur ?? true

let maxWinW: CGFloat = 1316
let maxWinH: CGFloat = 1140
let aspect = CGFloat(ev.w / ev.h)
let winW: CGFloat = (maxWinW / maxWinH > aspect) ? (maxWinH * aspect) : maxWinW
let winH: CGFloat = winW / aspect
let winX: CGFloat = (CGFloat(OUT_W) - winW) * 0.5
let winY: CGFloat = (CGFloat(OUT_H) - winH) * 0.5
let winR: CGFloat = 18
let winScaleX = Double(winW) / ev.w
let winScaleY = Double(winH) / ev.h

let keyframes = (ev.zoom_keyframes ?? [ZoomKeyframe(frame: 0, scale: 1.0, fx: 720, fy: 720, omega: 5.5)])
    .sorted { $0.frame < $1.frame }

struct CamState {
    let scale: Double
    let fx: Double
    let fy: Double
    let press: Double
}

var camFrames: [CamState] = []
camFrames.reserveCapacity(total)
var spScale = Spring1D(x: keyframes.first?.scale ?? 1.0)
var spFx = Spring1D(x: keyframes.first?.fx ?? 720.0)
var spFy = Spring1D(x: keyframes.first?.fy ?? 720.0)
var spPress = Spring1D(x: 0.0)

var kfIdx = 0
for i in 0..<total {
    while kfIdx + 1 < keyframes.count && keyframes[kfIdx + 1].frame <= i { kfIdx += 1 }
    let kf = keyframes[kfIdx]
    let omega = kf.omega ?? 5.5
    let down = (i < ev.frames.count && ev.frames[i].count >= 3 && ev.frames[i][2] > 0.5) ? 1.0 : 0.0

    spScale.step(target: kf.scale, omega: omega, dt: 1.0 / 60.0)
    spFx.step(target: kf.fx, omega: omega * 0.92, dt: 1.0 / 60.0)
    spFy.step(target: kf.fy, omega: omega * 0.92, dt: 1.0 / 60.0)
    spPress.step(target: down, omega: 28.0, dt: 1.0 / 60.0)

    let sc = max(1.0, spScale.x)
    let halfW = Double(OUT_W) / (2.0 * sc)
    let halfH = Double(OUT_H) / (2.0 * sc)
    let cFx = max(halfW, min(Double(OUT_W) - halfW, spFx.x))
    let cFy = max(halfH, min(Double(OUT_H) - halfH, spFy.x))
    camFrames.append(CamState(scale: sc, fx: cFx, fy: cFy, press: max(0.0, min(1.0, spPress.x))))
}

let cs = CGColorSpace(name: CGColorSpace.sRGB)!
let wallImg = renderBackdrop()

let ctx = CGContext(
    data: nil, width: OUT_W, height: OUT_H, bitsPerComponent: 8,
    bytesPerRow: STRIDE, space: cs,
    bitmapInfo: CGBitmapInfo.byteOrder32Little.rawValue | CGImageAlphaInfo.premultipliedFirst.rawValue
)!
ctx.interpolationQuality = .high

let winRectCG = CGRect(x: winX, y: CGFloat(OUT_H) - winY - winH, width: winW, height: winH)
let winPath = CGPath(roundedRect: winRectCG, cornerWidth: winR, cornerHeight: winR, transform: nil)

let stdoutFH = FileHandle.standardOutput
let byteCount = OUT_W * OUT_H * 4

for i in 0..<total {
    autoreleasepool {
        let p = String(format: "%@/f-%04d.png", framesDir, i)
        guard let appImg = loadCGImage(p) else {
            fputs("Missing frame \(p)\n", stderr)
            exit(1)
        }
        let cam = camFrames[i]
        let sc = CGFloat(cam.scale)
        let fxCG = CGFloat(cam.fx)
        let fyCG = CGFloat(OUT_H) - CGFloat(cam.fy)

        ctx.saveGState()
        ctx.translateBy(x: CGFloat(OUT_W) * 0.5, y: CGFloat(OUT_H) * 0.5)
        ctx.scaleBy(x: sc, y: sc)
        ctx.translateBy(x: -fxCG, y: -fyCG)

        ctx.draw(wallImg, in: CGRect(x: 0, y: 0, width: OUT_W, height: OUT_H))

        // Crisp studio window shadow
        ctx.saveGState()
        ctx.setShadow(offset: CGSize(width: 0, height: -24), blur: 64, color: CGColor(gray: 0, alpha: 0.14))
        ctx.addPath(winPath)
        ctx.setFillColor(red: 1.0, green: 1.0, blue: 1.0, alpha: 1.0)
        ctx.fillPath()
        ctx.restoreGState()

        // Clipped real app frame
        ctx.saveGState()
        ctx.addPath(winPath)
        ctx.clip()
        ctx.draw(appImg, in: winRectCG)
        ctx.restoreGState()

        // Hairline window border
        ctx.saveGState()
        ctx.addPath(winPath)
        ctx.setStrokeColor(red: 0.0, green: 0.0, blue: 0.0, alpha: 0.085)
        ctx.setLineWidth(1.2 / sc)
        ctx.strokePath()
        ctx.restoreGState()

        // Cursor with velocity-coupled shutter motion blur
        if i < ev.frames.count && ev.frames[i].count >= 2 {
            let f = ev.frames[i]
            let px = winX + CGFloat(f[0] * winScaleX)
            let py = winY + CGFloat(f[1] * winScaleY)
            var vel = CGPoint.zero
            if i > 0 && i - 1 < ev.frames.count {
                let fp = ev.frames[i - 1]
                vel = CGPoint(x: CGFloat((f[0] - fp[0]) * winScaleX), y: CGFloat((f[1] - fp[1]) * winScaleY))
            }
            let style = f.count >= 4 ? Int(f[3]) : 0
            drawPointer(ctx, style: style, atTopLeft: CGPoint(x: px, y: py), vel: vel, pressAmount: cam.press, motionBlur: useMotionBlur)
        }

        ctx.restoreGState()

        if let ptr = ctx.data {
            stdoutFH.write(Data(bytesNoCopy: ptr, count: byteCount, deallocator: .none))
        }
    }
}
