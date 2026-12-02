import Foundation
import Vision
import CoreGraphics
import CoreVideo

/// Motor de Visión Artificial en Apple Neural Engine (iOS Nativo):
/// 1) VNDetectHumanBodyPoseRequest -> Confirma PERSONAS REALES solo mediante anatomía cabeza/cuello/hombros/torso.
///    (Una mano levantada jamás tiene cabeza ni hombros, eliminando el falso positivo de mano=persona).
/// 2) VNDetectHumanHandPoseRequest -> Detecta MANOS explícitamente para marcarlas como "Mano (ignorada)".
/// 3) VNGenerateObjectnessBasedSaliencyImageRequest + VNClassifyImageRequest -> Detecta y nombra OBJETOS
///    fuera de personas/manos para demostrar que son filtrados y no se suman al aforo.
final class VisionAnalyzer {
    private var tracks: [TrackedPerson] = []
    private var nextTrackId: Int = 1
    private var frameIndex: Int = 0
    private var cachedObjects: [DetectedObject] = []
    private var cachedObjectLabels: [String] = []

    // Traducciones al español para etiquetas comunes de VNClassifyImageRequest
    private static let objectTranslations: [String: String] = [
        "cellular_telephone": "celular",
        "telephone": "teléfono",
        "smartphone": "celular",
        "mobile_phone": "celular",
        "laptop": "notebook",
        "computer": "computador",
        "desktop_computer": "computador",
        "monitor": "pantalla",
        "television": "pantalla",
        "screen": "pantalla",
        "keyboard": "teclado",
        "computer_keyboard": "teclado",
        "mouse": "mouse",
        "bottle": "botella",
        "water_bottle": "botella",
        "plastic_bottle": "botella",
        "cup": "taza",
        "coffee_cup": "taza",
        "mug": "taza",
        "glass": "vaso",
        "chair": "silla",
        "office_chair": "silla",
        "desk": "escritorio",
        "table": "mesa",
        "backpack": "mochila",
        "bag": "bolso",
        "handbag": "bolso",
        "book": "libro",
        "notebook": "cuaderno",
        "pen": "lápiz",
        "headphones": "audífonos",
        "glasses": "lentes",
        "sunglasses": "lentes",
        "watch": "reloj",
        "lamp": "lámpara",
        "plant": "planta",
        "box": "caja",
        "printer": "impresora",
        "camera": "cámara",
        "keys": "llaves",
        "wallet": "billetera",
        "umbrella": "paraguas",
        "hat": "gorro",
        "shoe": "calzado"
    ]

    // Etiquetas genéricas/humanas que NO deben mostrarse como "objeto ignorado"
    private static let ignoredSceneTokens: Set<String> = [
        "person", "people", "human", "man", "woman", "boy", "girl", "child", "adult", "portrait",
        "face", "skin", "hand", "finger", "arm", "body", "hair", "beard", "smile", "clothing",
        "shirt", "t_shirt", "jacket", "sweater", "dress", "pants", "indoor", "room", "wall",
        "ceiling", "floor", "interior", "background", "structure", "architecture", "furniture",
        "dark", "light", "shadow", "blur", "text", "document", "selfie", "crowd"
    ]

    func reset() {
        tracks.removeAll()
        nextTrackId = 1
        cachedObjects.removeAll()
        cachedObjectLabels.removeAll()
    }

    func analyze(pixelBuffer: CVPixelBuffer) -> VisionSnapshot {
        frameIndex += 1
        let now = Date().timeIntervalSince1970

        let bodyRequest = VNDetectHumanBodyPoseRequest()
        let handRequest = VNDetectHumanHandPoseRequest()
        handRequest.maximumHandCount = 6

        // Saliencia y clasificación de objetos cada 4 frames para mantener 30 FPS sin carga extra
        let runObjects = (frameIndex % 4 == 1)
        var requests: [VNRequest] = [bodyRequest, handRequest]
        let saliencyRequest = VNGenerateObjectnessBasedSaliencyImageRequest()
        let classifyRequest = VNClassifyImageRequest()
        if runObjects {
            requests.append(saliencyRequest)
            requests.append(classifyRequest)
        }

        let handler = VNImageRequestHandler(cvPixelBuffer: pixelBuffer, orientation: .up, options: [:])
        do {
            try handler.perform(requests)
        } catch {
            return VisionSnapshot(
                persons: tracks,
                hands: [],
                objects: cachedObjects,
                ignoredClasses: cachedObjectLabels,
                timestamp: now
            )
        }

        // 1. Extraer MANOS explícitas (VNDetectHumanHandPoseRequest)
        let detectedHands = extractHands(from: handRequest.results ?? [])

        // 2. Extraer PERSONAS REALES confirmadas por anatomía cabeza/cuello/hombros
        let rawPersons = extractAnatomicalPersons(from: bodyRequest.results ?? [])
        let confirmedTracks = updateTracks(rawPersons: rawPersons, now: now)

        // 3. Extraer OBJETOS ignorados fuera de personas y manos
        if runObjects {
            let (objs, labels) = extractIgnoredObjects(
                saliency: saliencyRequest.results?.first,
                classifications: classifyRequest.results ?? [],
                persons: confirmedTracks,
                hands: detectedHands
            )
            cachedObjects = objs
            cachedObjectLabels = labels
        }

        return VisionSnapshot(
            persons: confirmedTracks,
            hands: detectedHands,
            objects: cachedObjects,
            ignoredClasses: cachedObjectLabels,
            timestamp: now
        )
    }

    // MARK: - 1. Anatomía Humana Real (Cero falsos positivos por manos)

    private struct RawPersonDetection {
        let box: CGRect
        let confidence: Float
        let joints: [SkeletonJoint]
    }

    private func extractAnatomicalPersons(from observations: [VNHumanBodyPoseObservation]) -> [RawPersonDetection] {
        var result: [RawPersonDetection] = []

        let headKeys: [VNHumanBodyPoseObservation.JointName] = [
            .nose, .leftEye, .rightEye, .leftEar, .rightEar
        ]
        let upperCoreKeys: [VNHumanBodyPoseObservation.JointName] = [
            .neck, .leftShoulder, .rightShoulder
        ]
        let torsoKeys: [VNHumanBodyPoseObservation.JointName] = [
            .root, .leftHip, .rightHip
        ]
        let allSkeletonDisplayKeys: [(String, VNHumanBodyPoseObservation.JointName)] = [
            ("nose", .nose),
            ("neck", .neck),
            ("leftShoulder", .leftShoulder),
            ("rightShoulder", .rightShoulder),
            ("leftElbow", .leftElbow),
            ("rightElbow", .rightElbow),
            ("leftHip", .leftHip),
            ("rightHip", .rightHip)
        ]

        for obs in observations {
            guard let recognized = try? obs.recognizedPoints(.all) else { continue }

            var headPts: [CGPoint] = []
            var upperPts: [CGPoint] = []
            var torsoPts: [CGPoint] = []
            var confSum: Float = 0
            var confCount: Float = 0

            for k in headKeys {
                if let p = recognized[k], p.confidence >= 0.30 {
                    headPts.append(CGPoint(x: p.location.x, y: 1.0 - p.location.y))
                    confSum += p.confidence
                    confCount += 1
                }
            }

            var hasLeftShoulder = false
            var hasRightShoulder = false
            for k in upperCoreKeys {
                if let p = recognized[k], p.confidence >= 0.28 {
                    upperPts.append(CGPoint(x: p.location.x, y: 1.0 - p.location.y))
                    confSum += p.confidence
                    confCount += 1
                    if k == .leftShoulder { hasLeftShoulder = true }
                    if k == .rightShoulder { hasRightShoulder = true }
                }
            }

            for k in torsoKeys {
                if let p = recognized[k], p.confidence >= 0.25 {
                    torsoPts.append(CGPoint(x: p.location.x, y: 1.0 - p.location.y))
                    confSum += p.confidence
                    confCount += 1
                }
            }

            // REGLA ANATÓMICA ESTRICTA:
            // Una persona real DEBE tener:
            // - Cabeza + cuello/hombro, O
            // - Ambos hombros + (cabeza o torso), O
            // - Al menos 3 rasgos faciales claros (primer plano de rostro)
            // Una mano sola nunca cumple ninguna de estas condiciones.
            let validAnatomy =
                (headPts.count >= 1 && upperPts.count >= 1) ||
                (hasLeftShoulder && hasRightShoulder && (headPts.count >= 1 || torsoPts.count >= 1)) ||
                (headPts.count >= 3)

            guard validAnatomy else { continue }

            let corePts = headPts + upperPts + torsoPts
            guard !corePts.isEmpty else { continue }

            var minX: CGFloat = 1.0
            var minY: CGFloat = 1.0
            var maxX: CGFloat = 0.0
            var maxY: CGFloat = 0.0
            for pt in corePts {
                minX = min(minX, pt.x)
                minY = min(minY, pt.y)
                maxX = max(maxX, pt.x)
                maxY = max(maxY, pt.y)
            }

            let coreW = max(0.10, maxX - minX)
            let coreH = max(0.12, maxY - minY)

            // Expandir proporcionalmente para encuadrar cabeza completa + hombros + pecho
            let padX = coreW * 0.38
            let padTop = headPts.isEmpty ? coreH * 0.45 : coreH * 0.36
            let padBottom = torsoPts.isEmpty ? coreH * 0.72 : coreH * 0.24

            let x = max(0.01, minX - padX)
            let y = max(0.01, minY - padTop)
            let w = min(0.98 - x, coreW + padX * 2.0)
            let h = min(0.98 - y, coreH + padTop + padBottom)

            guard w >= 0.08 && h >= 0.10 else { continue }

            var joints: [SkeletonJoint] = []
            for (name, jKey) in allSkeletonDisplayKeys {
                if let p = recognized[jKey], p.confidence >= 0.30 {
                    joints.append(
                        SkeletonJoint(
                            id: name,
                            point: CGPoint(x: p.location.x, y: 1.0 - p.location.y),
                            confidence: p.confidence
                        )
                    )
                }
            }

            let avgConf = confCount > 0 ? min(0.99, max(0.60, confSum / confCount)) : 0.80
            result.append(
                RawPersonDetection(
                    box: CGRect(x: x, y: y, width: w, height: h),
                    confidence: avgConf,
                    joints: joints
                )
            )
        }

        // Non-Maximum Suppression simple para evitar dos cajas sobre la misma persona
        let sorted = result.sorted { $0.confidence > $1.confidence }
        var kept: [RawPersonDetection] = []
        for cand in sorted {
            let duplicate = kept.contains { iou($0.box, cand.box) > 0.40 }
            if !duplicate {
                kept.append(cand)
            }
        }
        return kept
    }

    // MARK: - 2. Detección Explícita de Manos (Nunca cuentan como Persona)

    private func extractHands(from observations: [VNHumanHandPoseObservation]) -> [DetectedHand] {
        var hands: [DetectedHand] = []
        for obs in observations {
            guard let pts = try? obs.recognizedPoints(.all) else { continue }
            var validPts: [CGPoint] = []
            var confSum: Float = 0

            for (_, p) in pts where p.confidence >= 0.32 {
                validPts.append(CGPoint(x: p.location.x, y: 1.0 - p.location.y))
                confSum += p.confidence
            }

            // Requiere al menos 6 articulaciones de dedos/muñeca para confirmar una mano real
            guard validPts.count >= 6 else { continue }

            var minX: CGFloat = 1.0
            var minY: CGFloat = 1.0
            var maxX: CGFloat = 0.0
            var maxY: CGFloat = 0.0
            for pt in validPts {
                minX = min(minX, pt.x)
                minY = min(minY, pt.y)
                maxX = max(maxX, pt.x)
                maxY = max(maxY, pt.y)
            }

            let w = max(0.05, maxX - minX)
            let h = max(0.05, maxY - minY)
            let padX = w * 0.22
            let padY = h * 0.22
            let rx = max(0.01, minX - padX)
            let ry = max(0.01, minY - padY)
            let rw = min(0.98 - rx, w + padX * 2)
            let rh = min(0.98 - ry, h + padY * 2)

            let avgConf = confSum / Float(validPts.count)
            hands.append(DetectedHand(box: CGRect(x: rx, y: ry, width: rw, height: rh), confidence: avgConf))
        }
        return hands
    }

    // MARK: - 3. Objetos Ignorados (Saliencia + Clasificador Apple Vision)

    private func extractIgnoredObjects(
        saliency: VNSaliencyImageObservation?,
        classifications: [VNClassificationObservation],
        persons: [TrackedPerson],
        hands: [DetectedHand]
    ) -> ([DetectedObject], [String]) {
        // Filtrar etiquetas de objetos reales del clasificador Neural Engine
        var matchedLabels: [String] = []
        for c in classifications where c.confidence >= 0.20 {
            let rawId = c.identifier.lowercased()
            if Self.ignoredSceneTokens.contains(rawId) { continue }
            if let es = Self.objectTranslations[rawId] {
                if !matchedLabels.contains(es) {
                    matchedLabels.append(es)
                }
            }
            if matchedLabels.count >= 4 { break }
        }

        var objects: [DetectedObject] = []
        if let salientBoxes = saliency?.salientObjects {
            for (idx, rectObs) in salientBoxes.prefix(5).enumerated() {
                let bb = rectObs.boundingBox
                let topLeftBox = CGRect(
                    x: bb.origin.x,
                    y: 1.0 - bb.origin.y - bb.size.height,
                    width: bb.size.width,
                    height: bb.size.height
                )

                let area = topLeftBox.width * topLeftBox.height
                if area < 0.012 || area > 0.68 { continue }

                // Descartar si se superpone significativamente a una Persona o a una Mano
                let overlapsPerson = persons.contains {
                    iou($0.box, topLeftBox) > 0.22 || $0.box.contains(CGPoint(x: topLeftBox.midX, y: topLeftBox.midY))
                }
                let overlapsHand = hands.contains {
                    iou($0.box, topLeftBox) > 0.25
                }
                if overlapsPerson || overlapsHand { continue }

                let label = idx < matchedLabels.count ? matchedLabels[idx] : "objeto"
                objects.append(
                    DetectedObject(
                        box: topLeftBox,
                        label: label,
                        confidence: rectObs.confidence
                    )
                )
            }
        }

        let finalLabels = Array(Set(objects.map(\.label) + matchedLabels)).prefix(4).map { $0 }
        return (objects, finalLabels)
    }

    // MARK: - 4. Multi-Person Tracker Suavizado con Histéresis

    private func updateTracks(rawPersons: [RawPersonDetection], now: TimeInterval) -> [TrackedPerson] {
        var matchedIds = Set<Int>()
        var updated: [TrackedPerson] = []

        for det in rawPersons {
            var bestIdx: Int?
            var bestScore: CGFloat = -10.0

            for (i, tr) in tracks.enumerated() {
                if matchedIds.contains(tr.id) { continue }
                let overlap = iou(tr.box, det.box)
                let dist = hypot(tr.box.midX - det.box.midX, tr.box.midY - det.box.midY)
                let score = overlap * 2.2 - dist
                if (overlap > 0.12 || dist < 0.24) && score > bestScore {
                    bestScore = score
                    bestIdx = i
                }
            }

            if let idx = bestIdx {
                var tr = tracks[idx]
                matchedIds.insert(tr.id)
                let alpha: CGFloat = 0.45
                tr.box = CGRect(
                    x: tr.box.origin.x * (1 - alpha) + det.box.origin.x * alpha,
                    y: tr.box.origin.y * (1 - alpha) + det.box.origin.y * alpha,
                    width: tr.box.size.width * (1 - alpha) + det.box.size.width * alpha,
                    height: tr.box.size.height * (1 - alpha) + det.box.size.height * alpha
                )
                tr.confidence = det.confidence
                tr.joints = det.joints
                tr.lastSeen = now
                tr.hits = min(30, tr.hits + 1)
                updated.append(tr)
            } else {
                updated.append(
                    TrackedPerson(
                        id: nextTrackId,
                        box: det.box,
                        confidence: det.confidence,
                        joints: det.joints,
                        lastSeen: now,
                        hits: 1
                    )
                )
                nextTrackId += 1
            }
        }

        // Retener brevemente (0.55s) si la persona gira la cabeza un instante
        for tr in tracks where !matchedIds.contains(tr.id) {
            if now - tr.lastSeen < 0.55 && tr.hits >= 2 {
                updated.append(tr)
            }
        }

        tracks = updated
        // Confirmación tras 2 frames consecutivos para estabilidad absoluta
        return updated.filter { $0.hits >= 2 }
    }

    private func iou(_ a: CGRect, _ b: CGRect) -> CGFloat {
        let inter = a.intersection(b)
        if inter.isNull || inter.isEmpty { return 0 }
        let interArea = inter.width * inter.height
        let unionArea = (a.width * a.height) + (b.width * b.height) - interArea
        return unionArea > 0 ? interArea / unionArea : 0
    }
}
