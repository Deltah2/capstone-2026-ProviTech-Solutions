import Foundation
import AVFoundation
import UIKit
import Combine

/// Orquestador nativo de cámara (AVFoundation 720p @ 30fps) + Apple Vision (Neural Engine) + Streaming Binario HD.
final class CameraEngine: NSObject, ObservableObject, AVCaptureVideoDataOutputSampleBufferDelegate {
    static let defaultServerURL = "wss://capstone-2026-provitech-solutions.onrender.com/ws/camara"

    let captureSession = AVCaptureSession()

    @Published var permissionDenied: Bool = false
    @Published var isStreaming: Bool = false
    @Published var connectionState: ConnectionState = .disconnected
    @Published var snapshot: VisionSnapshot = .empty
    @Published var isFrontCamera: Bool = true
    @Published var espacio: EspacioHub = .cowork {
        didSet {
            if oldValue != espacio && isStreaming {
                streamClient.sendStop(espacioId: oldValue.rawValue)
            }
            visionQueue.async { [weak self] in self?.analyzer.reset() }
        }
    }
    @Published var modoPrivacidad: ModoPrivacidad = .videoRecuadros
    @Published var calidad: CalidadStream = .hd720
    @Published var showSkeleton: Bool = true
    @Published var showIgnored: Bool = true
    @Published var streamFps: Int = 0
    @Published var resolutionLabel: String = "1280×720"
    @Published var videoDimensions: CGSize = CGSize(width: 720, height: 1280)
    @Published var serverURL: String {
        didSet {
            UserDefaults.standard.set(serverURL, forKey: "provitech_cam_ws_url")
        }
    }

    private let sessionQueue = DispatchQueue(label: "cl.provitech.camera.session", qos: .userInitiated)
    private let visionQueue = DispatchQueue(label: "cl.provitech.camera.vision", qos: .userInitiated)
    private let streamQueue = DispatchQueue(label: "cl.provitech.camera.stream", qos: .userInitiated)

    private let videoOutput = AVCaptureVideoDataOutput()
    private let analyzer = VisionAnalyzer()
    private let renderer = FrameRenderer()
    private let streamClient = StreamClient()

    private var currentDevice: AVCaptureDevice?
    private var isProcessingVision = false
    private var isEncodingStream = false
    private var lastStreamSentTime: TimeInterval = 0
    private var sentFramesInWindow: Int = 0
    private var lastFpsWindowTime: TimeInterval = CACurrentMediaTime()

    // Copia segura de configuración para lectura desde colas de video sin race conditions
    private var activeEspacio: EspacioHub = .cowork
    private var activeModo: ModoPrivacidad = .videoRecuadros
    private var activeCalidad: CalidadStream = .hd720
    private var activeShowSkeleton: Bool = true
    private var activeShowIgnored: Bool = true
    private var activeStreaming: Bool = false
    private var cancellables = Set<AnyCancellable>()

    override init() {
        let saved = UserDefaults.standard.string(forKey: "provitech_cam_ws_url") ?? Self.defaultServerURL
        self.serverURL = saved
        super.init()

        streamClient.onStateChange = { [weak self] state in
            self?.connectionState = state
        }

        // Sincronizar banderas de estado hacia colas de background
        $espacio.sink { [weak self] v in self?.activeEspacio = v }.store(in: &cancellables)
        $modoPrivacidad.sink { [weak self] v in self?.activeModo = v }.store(in: &cancellables)
        $calidad.sink { [weak self] v in self?.activeCalidad = v }.store(in: &cancellables)
        $showSkeleton.sink { [weak self] v in self?.activeShowSkeleton = v }.store(in: &cancellables)
        $showIgnored.sink { [weak self] v in self?.activeShowIgnored = v }.store(in: &cancellables)
        $isStreaming.sink { [weak self] v in self?.activeStreaming = v }.store(in: &cancellables)

        NotificationCenter.default.addObserver(
            self,
            selector: #selector(handleOrientationChange),
            name: UIDevice.orientationDidChangeNotification,
            object: nil
        )
    }

    deinit {
        NotificationCenter.default.removeObserver(self)
    }

    func startCamera() {
        switch AVCaptureDevice.authorizationStatus(for: .video) {
        case .authorized:
            configureAndRunSession()
        case .notDetermined:
            AVCaptureDevice.requestAccess(for: .video) { [weak self] granted in
                DispatchQueue.main.async {
                    if granted {
                        self?.permissionDenied = false
                        self?.configureAndRunSession()
                    } else {
                        self?.permissionDenied = true
                    }
                }
            }
        default:
            DispatchQueue.main.async {
                self.permissionDenied = true
            }
        }
    }

    func stopCamera() {
        stopStreaming()
        sessionQueue.async { [weak self] in
            guard let self = self else { return }
            if self.captureSession.isRunning {
                self.captureSession.stopRunning()
            }
        }
    }

    func toggleStreaming() {
        if isStreaming {
            stopStreaming()
        } else {
            startStreaming()
        }
    }

    func startStreaming() {
        DispatchQueue.main.async {
            UIApplication.shared.isIdleTimerDisabled = true
            self.isStreaming = true
        }
        streamClient.connect(urlString: serverURL)
    }

    func stopStreaming() {
        let espId = activeEspacio.rawValue
        streamClient.disconnect(espacioId: espId)
        DispatchQueue.main.async {
            UIApplication.shared.isIdleTimerDisabled = false
            self.isStreaming = false
            self.streamFps = 0
        }
    }

    func flipCamera() {
        isFrontCamera.toggle()
        visionQueue.async { [weak self] in self?.analyzer.reset() }
        configureAndRunSession()
    }

    private func configureAndRunSession() {
        let useFront = isFrontCamera
        sessionQueue.async { [weak self] in
            guard let self = self else { return }
            self.captureSession.beginConfiguration()
            self.captureSession.sessionPreset = .hd1280x720

            // Limpiar entradas previas
            for input in self.captureSession.inputs {
                self.captureSession.removeInput(input)
            }

            let position: AVCaptureDevice.Position = useFront ? .front : .back
            guard let device = AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: position)
                    ?? AVCaptureDevice.default(for: .video) else {
                self.captureSession.commitConfiguration()
                return
            }

            self.currentDevice = device

            do {
                let input = try AVCaptureDeviceInput(device: device)
                if self.captureSession.canAddInput(input) {
                    self.captureSession.addInput(input)
                }
            } catch {
                self.captureSession.commitConfiguration()
                return
            }

            if self.captureSession.outputs.isEmpty {
                self.videoOutput.alwaysDiscardsLateVideoFrames = true
                self.videoOutput.videoSettings = [
                    kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA
                ]
                self.videoOutput.setSampleBufferDelegate(self, queue: self.visionQueue)
                if self.captureSession.canAddOutput(self.videoOutput) {
                    self.captureSession.addOutput(self.videoOutput)
                }
            }

            self.applyConnectionOrientationLocked(isFront: useFront)
            self.captureSession.commitConfiguration()

            if !self.captureSession.isRunning {
                self.captureSession.startRunning()
            }
        }
    }

    @objc private func handleOrientationChange() {
        let front = isFrontCamera
        sessionQueue.async { [weak self] in
            self?.applyConnectionOrientationLocked(isFront: front)
        }
    }

    private func applyConnectionOrientationLocked(isFront: Bool) {
        guard let conn = videoOutput.connection(with: .video) else { return }

        let devOrient = UIDevice.current.orientation
        if #available(iOS 17.0, *) {
            let angle: CGFloat
            switch devOrient {
            case .landscapeLeft:
                angle = isFront ? 180 : 0
            case .landscapeRight:
                angle = isFront ? 0 : 180
            default:
                angle = 90
            }
            if conn.isVideoRotationAngleSupported(angle) {
                conn.videoRotationAngle = angle
            }
        } else {
            let orient: AVCaptureVideoOrientation
            switch devOrient {
            case .landscapeLeft:
                orient = .landscapeRight
            case .landscapeRight:
                orient = .landscapeLeft
            default:
                orient = .portrait
            }
            if conn.isVideoOrientationSupported {
                conn.videoOrientation = orient
            }
        }

        if conn.isVideoMirroringSupported {
            conn.automaticallyAdjustsVideoMirroring = false
            conn.isVideoMirrored = isFront
        }
    }

    // MARK: - AVCaptureVideoDataOutputSampleBufferDelegate (30 FPS)

    func captureOutput(
        _ output: AVCaptureOutput,
        didOutput sampleBuffer: CMSampleBuffer,
        from connection: AVCaptureConnection
    ) {
        guard !isProcessingVision else { return }
        guard let pixelBuffer = CMSampleBufferGetImageBuffer(sampleBuffer) else { return }

        isProcessingVision = true
        defer { isProcessingVision = false }

        let w = CGFloat(CVPixelBufferGetWidth(pixelBuffer))
        let h = CGFloat(CVPixelBufferGetHeight(pixelBuffer))

        // 1. Ejecutar Apple Vision Neural Engine (Personas anatómicas vs Manos vs Objetos)
        let snap = analyzer.analyze(pixelBuffer: pixelBuffer)

        DispatchQueue.main.async { [weak self] in
            guard let self = self else { return }
            self.snapshot = snap
            if self.videoDimensions.width != w || self.videoDimensions.height != h {
                self.videoDimensions = CGSize(width: w, height: h)
            }
        }

        // 2. Si el streaming está activo, renderizar JPEG HD y enviar por WebSocket binario
        guard activeStreaming else { return }
        let now = CACurrentMediaTime()
        let cal = activeCalidad
        if isEncodingStream || (now - lastStreamSentTime) < cal.minFrameInterval {
            return
        }

        isEncodingStream = true
        lastStreamSentTime = now

        let esp = activeEspacio
        let modo = activeModo
        let skel = activeShowSkeleton
        let ign = activeShowIgnored

        streamQueue.async { [weak self] in
            guard let self = self else { return }
            defer { self.isEncodingStream = false }

            guard let rendered = self.renderer.renderJpeg(
                pixelBuffer: pixelBuffer,
                snapshot: snap,
                espacio: esp,
                modo: modo,
                calidad: cal,
                showSkeleton: skel,
                showIgnored: ign
            ) else { return }

            let resStr = "\(rendered.width)×\(rendered.height)"
            let telemetry = StreamTelemetry(
                espacio_id: esp.rawValue,
                espacio_nombre: esp.nombre,
                personas: snap.persons.count,
                manos_ignoradas: snap.hands.count,
                objetos_ignorados: snap.objects.count,
                clases_ignoradas: snap.ignoredClasses,
                modo_privacidad: modo.rawValue,
                fuente: "ios_nativa",
                resolucion: resStr,
                fps: self.streamFps,
                ts: Int64(Date().timeIntervalSince1970 * 1000)
            )

            if self.streamClient.sendFrame(telemetry: telemetry, jpegData: rendered.data) {
                self.sentFramesInWindow += 1
                let t = CACurrentMediaTime()
                if t - self.lastFpsWindowTime >= 1.0 {
                    let fps = Int((Double(self.sentFramesInWindow) / (t - self.lastFpsWindowTime)).rounded())
                    self.sentFramesInWindow = 0
                    self.lastFpsWindowTime = t
                    DispatchQueue.main.async {
                        self.streamFps = fps
                        self.resolutionLabel = resStr
                    }
                }
            }
        }
    }
}
