import Foundation
import UIKit
import CoreImage
import CoreGraphics
import CoreVideo

/// Compositor GPU/CoreImage para generar frames JPEG HD cristalinos listos para streaming binario
/// respetando los 3 modos de privacidad Ley 21.719 (Video HD + Tracking, Difuminado, Solo Mapa).
final class FrameRenderer {
    private let ciContext = CIContext(options: [.useSoftwareRenderer: false])

    func renderJpeg(
        pixelBuffer: CVPixelBuffer,
        snapshot: VisionSnapshot,
        espacio: EspacioHub,
        modo: ModoPrivacidad,
        calidad: CalidadStream,
        showSkeleton: Bool,
        showIgnored: Bool
    ) -> (data: Data, width: Int, height: Int)? {
        let srcW = CGFloat(CVPixelBufferGetWidth(pixelBuffer))
        let srcH = CGFloat(CVPixelBufferGetHeight(pixelBuffer))
        guard srcW > 0, srcH > 0 else { return nil }

        let longSide = max(srcW, srcH)
        let scale = min(1.0, calidad.maxLongSide / longSide)
        let outW = max(2, Int((srcW * scale).rounded()))
        let outH = max(2, Int((srcH * scale).rounded()))
        let targetSize = CGSize(width: outW, height: outH)

        var baseCGImage: CGImage?
        if modo != .soloSiluetas {
            var ciImage = CIImage(cvPixelBuffer: pixelBuffer)
            if scale < 0.999 {
                ciImage = ciImage.transformed(by: CGAffineTransform(scaleX: scale, y: scale))
            }
            if modo == .ley21719Blur {
                // Difuminado fuerte GPU (Ley 21.719) manteniendo anonimato total
                let extent = ciImage.extent
                ciImage = ciImage
                    .clampedToExtent()
                    .applyingFilter("CIGaussianBlur", parameters: [kCIInputRadiusKey: 22.0])
                    .cropped(to: extent)
            }
            baseCGImage = ciContext.createCGImage(ciImage, from: ciImage.extent)
        }

        let format = UIGraphicsImageRendererFormat()
        format.scale = 1.0
        format.opaque = true

        let renderer = UIGraphicsImageRenderer(size: targetSize, format: format)
        let renderedImage = renderer.image { ctx in
            let cg = ctx.cgContext
            let rect = CGRect(origin: .zero, size: targetSize)

            // 1. Fondo (Video HD, Difuminado Ley 21.719, o Mapa Oscuro)
            if let img = baseCGImage {
                UIImage(cgImage: img).draw(in: rect)
                if modo == .ley21719Blur {
                    UIColor.black.withAlphaComponent(0.18).setFill()
                    cg.fill(rect)
                }
            } else {
                UIColor(red: 0.082, green: 0.106, blue: 0.125, alpha: 1.0).setFill()
                cg.fill(rect)

                // Cuadrícula espacial minimalista para Solo Mapa
                cg.setStrokeColor(UIColor(red: 0.20, green: 0.60, blue: 0.725, alpha: 0.18).cgColor)
                cg.setLineWidth(1.0)
                let step: CGFloat = 64.0
                var x: CGFloat = 0
                while x < targetSize.width {
                    cg.move(to: CGPoint(x: x, y: 0))
                    cg.addLine(to: CGPoint(x: x, y: targetSize.height))
                    x += step
                }
                var y: CGFloat = 0
                while y < targetSize.height {
                    cg.move(to: CGPoint(x: 0, y: y))
                    cg.addLine(to: CGPoint(x: targetSize.width, y: y))
                    y += step
                }
                cg.strokePath()
            }

            let uiScale = max(1.0, targetSize.width / 720.0)

            // 2. Dibujar OBJETOS ignorados (Ámbar punteado)
            if showIgnored {
                for obj in snapshot.objects {
                    let b = denorm(obj.box, size: targetSize)
                    cg.saveGState()
                    cg.setStrokeColor(UIColor(red: 0.98, green: 0.75, blue: 0.14, alpha: 0.90).cgColor)
                    cg.setLineWidth(2.2 * uiScale)
                    cg.setLineDash(phase: 0, lengths: [7 * uiScale, 5 * uiScale])
                    cg.stroke(b)
                    cg.restoreGState()

                    drawTag(
                        text: "Objeto: \(obj.label)",
                        at: CGPoint(x: b.minX, y: max(4, b.minY - 24 * uiScale)),
                        bg: UIColor(red: 0.12, green: 0.14, blue: 0.17, alpha: 0.88),
                        fg: UIColor(red: 0.99, green: 0.83, blue: 0.30, alpha: 1.0),
                        fontSize: 12 * uiScale,
                        cg: cg
                    )
                }

                // 3. Dibujar MANOS ignoradas (Celeste punteado — prueba visual de que NO cuenta como persona)
                for hand in snapshot.hands {
                    let b = denorm(hand.box, size: targetSize)
                    cg.saveGState()
                    cg.setStrokeColor(UIColor(red: 0.22, green: 0.74, blue: 0.97, alpha: 0.95).cgColor)
                    cg.setLineWidth(2.4 * uiScale)
                    cg.setLineDash(phase: 0, lengths: [6 * uiScale, 4 * uiScale])
                    cg.stroke(b)
                    cg.restoreGState()

                    drawTag(
                        text: "Mano (ignorada)",
                        at: CGPoint(x: b.minX, y: max(4, b.minY - 24 * uiScale)),
                        bg: UIColor(red: 0.05, green: 0.29, blue: 0.43, alpha: 0.90),
                        fg: UIColor(red: 0.73, green: 0.90, blue: 0.99, alpha: 1.0),
                        fontSize: 12 * uiScale,
                        cg: cg
                    )
                }
            }

            // 4. Dibujar PERSONAS REALES confirmadas por esqueleto (Verde esmeralda + esquinas ProviTech)
            for person in snapshot.persons {
                let b = denorm(person.box, size: targetSize)

                if modo == .soloSiluetas {
                    UIColor(red: 0.06, green: 0.72, blue: 0.50, alpha: 0.22).setFill()
                    cg.fill(b)
                }

                // Caja principal
                cg.setStrokeColor(UIColor(red: 0.06, green: 0.72, blue: 0.50, alpha: 0.96).cgColor)
                cg.setLineWidth(3.0 * uiScale)
                cg.stroke(b)

                // Esquinas reforzadas turquesa Hub Providencia
                let cLen = min(22 * uiScale, b.width * 0.22, b.height * 0.22)
                cg.setStrokeColor(UIColor(red: 0.20, green: 0.60, blue: 0.725, alpha: 1.0).cgColor)
                cg.setLineWidth(4.5 * uiScale)
                cg.beginPath()
                cg.move(to: CGPoint(x: b.minX, y: b.minY + cLen))
                cg.addLine(to: CGPoint(x: b.minX, y: b.minY))
                cg.addLine(to: CGPoint(x: b.minX + cLen, y: b.minY))

                cg.move(to: CGPoint(x: b.maxX - cLen, y: b.minY))
                cg.addLine(to: CGPoint(x: b.maxX, y: b.minY))
                cg.addLine(to: CGPoint(x: b.maxX, y: b.minY + cLen))

                cg.move(to: CGPoint(x: b.minX, y: b.maxY - cLen))
                cg.addLine(to: CGPoint(x: b.minX, y: b.maxY))
                cg.addLine(to: CGPoint(x: b.minX + cLen, y: b.maxY))

                cg.move(to: CGPoint(x: b.maxX - cLen, y: b.maxY))
                cg.addLine(to: CGPoint(x: b.maxX, y: b.maxY))
                cg.addLine(to: CGPoint(x: b.maxX, y: b.maxY - cLen))
                cg.strokePath()

                // Puntos clave anatómicos opcionales (cabeza/cuello/hombros)
                if showSkeleton {
                    let ptMap = Dictionary(uniqueKeysWithValues: person.joints.map {
                        ($0.id, CGPoint(x: $0.point.x * targetSize.width, y: $0.point.y * targetSize.height))
                    })
                    let bones: [(String, String)] = [
                        ("nose", "neck"),
                        ("neck", "leftShoulder"),
                        ("neck", "rightShoulder"),
                        ("leftShoulder", "rightShoulder"),
                        ("leftShoulder", "leftHip"),
                        ("rightShoulder", "rightHip")
                    ]
                    cg.setStrokeColor(UIColor(red: 0.20, green: 0.83, blue: 0.60, alpha: 0.75).cgColor)
                    cg.setLineWidth(2.2 * uiScale)
                    for (a, bKey) in bones {
                        if let pa = ptMap[a], let pb = ptMap[bKey] {
                            cg.move(to: pa)
                            cg.addLine(to: pb)
                        }
                    }
                    cg.strokePath()

                    UIColor(red: 0.43, green: 0.95, blue: 0.75, alpha: 0.95).setFill()
                    let r = 4.2 * uiScale
                    for (_, pt) in ptMap {
                        cg.fillEllipse(in: CGRect(x: pt.x - r, y: pt.y - r, width: r * 2, height: r * 2))
                    }
                }

                let pct = Int((person.confidence * 100).rounded())
                drawTag(
                    text: "#\(person.id) Persona \(pct)%",
                    at: CGPoint(x: b.minX, y: max(4, b.minY - 28 * uiScale)),
                    bg: UIColor(red: 0.06, green: 0.72, blue: 0.50, alpha: 0.95),
                    fg: UIColor(red: 0.02, green: 0.16, blue: 0.10, alpha: 1.0),
                    fontSize: 13.5 * uiScale,
                    cg: cg
                )
            }

            // 5. Barra inferior sutil con conteo y cumplimiento Ley 21.719
            let hudText = "HUB PROVIDENCIA · \(espacio.nombre.uppercased()) · \(snapshot.persons.count) PERSONA\(snapshot.persons.count == 1 ? "" : "S") · APPLE VISION"
            drawTag(
                text: hudText,
                at: CGPoint(x: 16 * uiScale, y: targetSize.height - 38 * uiScale),
                bg: UIColor(red: 0.08, green: 0.10, blue: 0.13, alpha: 0.80),
                fg: .white,
                fontSize: 12 * uiScale,
                cg: cg
            )
        }

        guard let jpeg = renderedImage.jpegData(compressionQuality: calidad.jpegQuality) else {
            return nil
        }
        return (jpeg, outW, outH)
    }

    private func denorm(_ r: CGRect, size: CGSize) -> CGRect {
        CGRect(
            x: r.origin.x * size.width,
            y: r.origin.y * size.height,
            width: r.size.width * size.width,
            height: r.size.height * size.height
        )
    }

    private func drawTag(
        text: String,
        at origin: CGPoint,
        bg: UIColor,
        fg: UIColor,
        fontSize: CGFloat,
        cg: CGContext
    ) {
        let attrs: [NSAttributedString.Key: Any] = [
            .font: UIFont.systemFont(ofSize: fontSize, weight: .bold),
            .foregroundColor: fg
        ]
        let ns = text as NSString
        let textSize = ns.size(withAttributes: attrs)
        let padX: CGFloat = fontSize * 0.55
        let padY: CGFloat = fontSize * 0.28
        let pill = CGRect(
            x: origin.x,
            y: origin.y,
            width: textSize.width + padX * 2,
            height: textSize.height + padY * 2
        )
        let path = UIBezierPath(roundedRect: pill, cornerRadius: 6)
        bg.setFill()
        path.fill()
        ns.draw(at: CGPoint(x: pill.minX + padX, y: pill.minY + padY), withAttributes: attrs)
    }
}
