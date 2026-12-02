import Foundation
import CoreGraphics

enum EspacioHub: String, CaseIterable, Identifiable {
    case cowork = "cowork"
    case sala1 = "sala1"
    case sala4 = "sala4"
    case imp3d = "imp3d"
    case laser = "laser"
    case gamer = "gamer"

    var id: String { rawValue }

    var nombre: String {
        switch self {
        case .cowork: return "Cowork"
        case .sala1: return "Sala 1"
        case .sala4: return "Sala 4"
        case .imp3d: return "Impresión 3D"
        case .laser: return "Corte Láser"
        case .gamer: return "Lab Videojuegos"
        }
    }
}

enum ModoPrivacidad: String, CaseIterable, Identifiable {
    case videoRecuadros = "video_recuadros"
    case ley21719Blur = "ley_21719_blur"
    case soloSiluetas = "solo_siluetas"

    var id: String { rawValue }

    var tituloCorto: String {
        switch self {
        case .videoRecuadros: return "Video HD"
        case .ley21719Blur: return "Blur 21.719"
        case .soloSiluetas: return "Solo Mapa"
        }
    }

    var descripcion: String {
        switch self {
        case .videoRecuadros: return "Demo Video HD + Tracking"
        case .ley21719Blur: return "Ley 21.719 (Difuminado)"
        case .soloSiluetas: return "Ley 21.719 (Solo Mapa)"
        }
    }
}

enum CalidadStream: String, CaseIterable, Identifiable {
    case hd720 = "720p"
    case fluido540 = "540p"

    var id: String { rawValue }

    var maxLongSide: CGFloat {
        switch self {
        case .hd720: return 1280
        case .fluido540: return 960
        }
    }

    var jpegQuality: CGFloat {
        switch self {
        case .hd720: return 0.82
        case .fluido540: return 0.76
        }
    }

    var minFrameInterval: TimeInterval {
        switch self {
        case .hd720: return 1.0 / 12.0   // ~12 FPS en 720p HD cristalino
        case .fluido540: return 1.0 / 16.0 // ~16 FPS en 540p fluido
        }
    }
}

/// Todas las coordenadas están normalizadas en [0, 1] con origen ARRIBA-IZQUIERDA (estándar UIKit/SwiftUI).
struct SkeletonJoint: Identifiable {
    let id: String
    let point: CGPoint // [0..1] top-left
    let confidence: Float
}

struct TrackedPerson: Identifiable {
    let id: Int
    var box: CGRect // normalizado top-left [0..1]
    var confidence: Float
    var joints: [SkeletonJoint]
    var lastSeen: TimeInterval
    var hits: Int
}

struct DetectedHand: Identifiable {
    let id = UUID()
    let box: CGRect // normalizado top-left [0..1]
    let confidence: Float
}

struct DetectedObject: Identifiable {
    let id = UUID()
    let box: CGRect // normalizado top-left [0..1]
    let label: String
    let confidence: Float
}

struct VisionSnapshot {
    let persons: [TrackedPerson]
    let hands: [DetectedHand]
    let objects: [DetectedObject]
    let ignoredClasses: [String]
    let timestamp: TimeInterval

    static let empty = VisionSnapshot(
        persons: [],
        hands: [],
        objects: [],
        ignoredClasses: [],
        timestamp: 0
    )
}

struct StreamTelemetry: Encodable {
    let espacio_id: String
    let espacio_nombre: String
    let personas: Int
    let manos_ignoradas: Int
    let objetos_ignorados: Int
    let clases_ignoradas: [String]
    let modo_privacidad: String
    let fuente: String
    let resolucion: String
    let fps: Int
    let ts: Int64
}
