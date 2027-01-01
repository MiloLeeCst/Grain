import AppKit
let url = URL(fileURLWithPath:"Resources/Grain.png")
guard let art=NSImage(contentsOf:url) else { fatalError("图标源文件不存在") }
for scale in [1,2] {
    for base in [16,32,128,256,512] {
        let side=base*scale
        let bitmap=NSBitmapImageRep(bitmapDataPlanes:nil,pixelsWide:side,pixelsHigh:side,bitsPerSample:8,
                                    samplesPerPixel:4,hasAlpha:true,isPlanar:false,colorSpaceName:.deviceRGB,bytesPerRow:0,bitsPerPixel:0)!
        let context=NSGraphicsContext(bitmapImageRep:bitmap)!
        NSGraphicsContext.saveGraphicsState()
        NSGraphicsContext.current=context
        context.imageInterpolation = .high
        let rect=NSRect(x:0,y:0,width:side,height:side)
        let inset=CGFloat(side)*0.085
        let tile = rect.insetBy(dx:inset,dy:inset)
        let r = tile.width * 0.223
        let path = NSBezierPath(roundedRect:tile,xRadius:r,yRadius:r)
        path.addClip()
        art.draw(in:tile)
        NSGraphicsContext.restoreGraphicsState()
        let file=".build/Xiaoman.iconset/icon_\(base)x\(base)\(scale==1 ? "" : "@2x").png"
        try bitmap.representation(using:.png,properties:[:])!.write(to:URL(fileURLWithPath:file))
    }
}
