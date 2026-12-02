import SwiftUI
import AVFoundation

struct ContentView: View {
    @StateObject private var engine = CameraEngine()
    @State private var showSettings = false

    private let proviCyan = Color(red: 0.20, green: 0.604, blue: 0.725)
    private let proviDark = Color(red: 0.082, green: 0.106, blue: 0.125)

    var body: some View {
        ZStack {
            Color.black.ignoresSafeArea()

            if engine.permissionDenied {
                permissionBlockedView
            } else {
                // 1. Visor de cámara nativa 30 FPS a pantalla completa
                CameraPreviewView(session: engine.captureSession)
                    .ignoresSafeArea()

                // 2. Superposición vectorial de recuadros (Personas / Manos / Objetos / Esqueleto)
                DetectionOverlayView(
                    snapshot: engine.snapshot,
                    videoSize: engine.videoDimensions,
                    showSkeleton: engine.showSkeleton,
                    showIgnored: engine.showIgnored,
                    modo: engine.modoPrivacidad
                )
                .ignoresSafeArea()
                .allowsHitTesting(false)

                // 3. Controles HUD Pro estilo Hub Providencia (compactos para iPhone SE 2)
                VStack(spacing: 0) {
                    topBar
                    Spacer()
                    bottomPanel
                }
            }
        }
        .preferredColorScheme(.dark)
        .onAppear {
            engine.startCamera()
        }
        .onDisappear {
            engine.stopCamera()
        }
        .sheet(isPresented: $showSettings) {
            SettingsSheetView(engine: engine)
        }
    }

    // MARK: - Cabecera Superior

    private var topBar: some View {
        VStack(spacing: 8) {
            HStack(spacing: 8) {
                // Estado Live + FPS + Calidad
                HStack(spacing: 6) {
                    Circle()
                        .fill(engine.connectionState.isLive ? Color.red : (engine.isStreaming ? Color.orange : Color.gray))
                        .frame(width: 8, height: 8)
                    Text(engine.connectionState.isLive ? "EN VIVO" : (engine.isStreaming ? "CONECTANDO" : "LISTO"))
                        .font(.system(size: 11, weight: .black))
                    if engine.isStreaming && engine.streamFps > 0 {
                        Text("· \(engine.streamFps) fps · \(engine.calidad.rawValue)")
                            .font(.system(size: 10, weight: .bold, design: .monospaced))
                            .foregroundColor(.white.opacity(0.85))
                    }
                }
                .padding(.horizontal, 10)
                .padding(.vertical, 6)
                .background(Color.black.opacity(0.68))
                .overlay(
                    Capsule().stroke(engine.connectionState.isLive ? Color.red.opacity(0.6) : Color.white.opacity(0.18), lineWidth: 1)
                )
                .clipShape(Capsule())

                Spacer()

                // Cambiar lente Frontal / Trasera
                Button(action: { engine.flipCamera() }) {
                    Image(systemName: "arrow.triangle.2.circlepath.camera.fill")
                        .font(.system(size: 14, weight: .bold))
                        .foregroundColor(.white)
                        .frame(width: 36, height: 36)
                        .background(Color.black.opacity(0.65))
                        .clipShape(Circle())
                }

                // Ajustes de servidor WebSocket
                Button(action: { showSettings = true }) {
                    Image(systemName: "gearshape.fill")
                        .font(.system(size: 14, weight: .bold))
                        .foregroundColor(.white)
                        .frame(width: 36, height: 36)
                        .background(Color.black.opacity(0.65))
                        .clipShape(Circle())
                }
            }

            // Selectores rápidos de Espacio + Modo Ley 21.719 + Resolución
            HStack(spacing: 6) {
                Menu {
                    ForEach(EspacioHub.allCases) { esp in
                        Button(action: { engine.espacio = esp }) {
                            Label(esp.nombre, systemImage: engine.espacio == esp ? "checkmark" : "building.2")
                        }
                    }
                } label: {
                    HStack(spacing: 4) {
                        Image(systemName: "mappin.and.ellipse")
                            .font(.system(size: 10, weight: .bold))
                            .foregroundColor(proviCyan)
                        Text(engine.espacio.nombre)
                            .font(.system(size: 11, weight: .heavy))
                            .lineLimit(1)
                        Image(systemName: "chevron.down")
                            .font(.system(size: 9, weight: .bold))
                    }
                    .foregroundColor(.white)
                    .padding(.horizontal, 10)
                    .padding(.vertical, 6)
                    .background(Color.black.opacity(0.68))
                    .clipShape(RoundedRectangle(cornerRadius: 10))
                }

                Menu {
                    ForEach(ModoPrivacidad.allCases) { modo in
                        Button(action: { engine.modoPrivacidad = modo }) {
                            Label(modo.descripcion, systemImage: engine.modoPrivacidad == modo ? "checkmark" : "shield")
                        }
                    }
                } label: {
                    HStack(spacing: 4) {
                        Image(systemName: "shield.lefthalf.filled")
                            .font(.system(size: 10, weight: .bold))
                            .foregroundColor(.green)
                        Text(engine.modoPrivacidad.tituloCorto)
                            .font(.system(size: 11, weight: .heavy))
                            .lineLimit(1)
                    }
                    .foregroundColor(.white)
                    .padding(.horizontal, 10)
                    .padding(.vertical, 6)
                    .background(Color.black.opacity(0.68))
                    .clipShape(RoundedRectangle(cornerRadius: 10))
                }

                Spacer()

                Button(action: {
                    engine.calidad = (engine.calidad == .hd720) ? .fluido540 : .hd720
                }) {
                    Text(engine.calidad.rawValue)
                        .font(.system(size: 11, weight: .black, design: .monospaced))
                        .foregroundColor(proviCyan)
                        .padding(.horizontal, 9)
                        .padding(.vertical, 6)
                        .background(Color.black.opacity(0.68))
                        .overlay(
                            RoundedRectangle(cornerRadius: 10).stroke(proviCyan.opacity(0.55), lineWidth: 1)
                        )
                        .clipShape(RoundedRectangle(cornerRadius: 10))
                }
            }
        }
        .padding(.horizontal, 12)
        .padding(.top, 8)
    }

    // MARK: - Panel Inferior (Contadores + Toggles + Botón Transmitir)

    private var bottomPanel: some View {
        VStack(spacing: 10) {
            // 3 Contadores claros: Personas vs Manos ignoradas vs Objetos ignorados
            HStack(spacing: 8) {
                metricPill(
                    title: "PERSONAS",
                    value: engine.snapshot.persons.count,
                    accent: Color(red: 0.06, green: 0.72, blue: 0.50)
                )
                metricPill(
                    title: "MANOS IGN.",
                    value: engine.snapshot.hands.count,
                    accent: Color(red: 0.22, green: 0.74, blue: 0.97)
                )
                metricPill(
                    title: "OBJ. IGN.",
                    value: engine.snapshot.objects.count,
                    accent: Color(red: 0.98, green: 0.75, blue: 0.14)
                )
            }

            // Toggles de visualización + Botón principal de streaming
            HStack(spacing: 8) {
                Button(action: { engine.showSkeleton.toggle() }) {
                    HStack(spacing: 4) {
                        Image(systemName: "figure.stand")
                            .font(.system(size: 12, weight: .bold))
                        Text("Esqueleto")
                            .font(.system(size: 11, weight: .bold))
                    }
                    .foregroundColor(engine.showSkeleton ? .black : .white)
                    .padding(.horizontal, 10)
                    .padding(.vertical, 12)
                    .background(engine.showSkeleton ? Color.green : Color.white.opacity(0.14))
                    .clipShape(RoundedRectangle(cornerRadius: 14))
                }

                Button(action: { engine.showIgnored.toggle() }) {
                    HStack(spacing: 4) {
                        Image(systemName: "hand.raised.slash.fill")
                            .font(.system(size: 12, weight: .bold))
                        Text("Ignorados")
                            .font(.system(size: 11, weight: .bold))
                    }
                    .foregroundColor(engine.showIgnored ? .black : .white)
                    .padding(.horizontal, 10)
                    .padding(.vertical, 12)
                    .background(engine.showIgnored ? Color.cyan : Color.white.opacity(0.14))
                    .clipShape(RoundedRectangle(cornerRadius: 14))
                }

                Button(action: { engine.toggleStreaming() }) {
                    HStack(spacing: 6) {
                        Image(systemName: engine.isStreaming ? "stop.circle.fill" : "dot.radiowaves.left.and.right")
                            .font(.system(size: 15, weight: .black))
                        Text(engine.isStreaming ? "Detener" : "Transmitir HD")
                            .font(.system(size: 13, weight: .black))
                            .lineLimit(1)
                    }
                    .foregroundColor(.white)
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 12)
                    .background(engine.isStreaming ? Color.red : proviCyan)
                    .clipShape(RoundedRectangle(cornerRadius: 14))
                    .shadow(color: (engine.isStreaming ? Color.red : proviCyan).opacity(0.45), radius: 8, y: 3)
                }
            }

            Text("Apple Vision · 0% grabación en BD (Ley 21.719)")
                .font(.system(size: 10, weight: .semibold))
                .foregroundColor(.white.opacity(0.65))
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 12)
        .background(
            LinearGradient(
                colors: [Color.clear, proviDark.opacity(0.88), proviDark.opacity(0.96)],
                startPoint: .top,
                endPoint: .bottom
            )
            .ignoresSafeArea(edges: .bottom)
        )
    }

    private func metricPill(title: String, value: Int, accent: Color) -> some View {
        VStack(spacing: 2) {
            Text(title)
                .font(.system(size: 9, weight: .black))
                .foregroundColor(accent)
            Text("\(value)")
                .font(.system(size: 24, weight: .black, design: .rounded))
                .foregroundColor(.white)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 7)
        .background(Color.black.opacity(0.65))
        .overlay(
            RoundedRectangle(cornerRadius: 14).stroke(accent.opacity(0.45), lineWidth: 1)
        )
        .clipShape(RoundedRectangle(cornerRadius: 14))
    }

    private var permissionBlockedView: some View {
        VStack(spacing: 16) {
            Image(systemName: "camera.fill")
                .font(.system(size: 44))
                .foregroundColor(proviCyan)
            Text("Permiso de Cámara Requerido")
                .font(.title3.bold())
            Text("Habilita el acceso a la cámara en Configuración → ProviTech Cam para activar la detección Apple Vision.")
                .font(.footnote)
                .foregroundColor(.white.opacity(0.75))
                .multilineTextAlignment(.center)
                .padding(.horizontal, 28)
            Button("Abrir Configuración") {
                if let url = URL(string: UIApplication.openSettingsURLString) {
                    UIApplication.shared.open(url)
                }
            }
            .buttonStyle(.borderedProminent)
            .tint(proviCyan)
        }
        .padding()
    }
}

// MARK: - Preview Layer Nativo AVFoundation

struct CameraPreviewView: UIViewRepresentable {
    let session: AVCaptureSession

    func makeUIView(context: Context) -> PreviewContainerView {
        let view = PreviewContainerView()
        view.previewLayer.session = session
        view.previewLayer.videoGravity = .resizeAspectFill
        return view
    }

    func updateUIView(_ uiView: PreviewContainerView, context: Context) {
        uiView.updateOrientation()
    }

    final class PreviewContainerView: UIView {
        override class var layerClass: AnyClass { AVCaptureVideoPreviewLayer.self }
        var previewLayer: AVCaptureVideoPreviewLayer { layer as! AVCaptureVideoPreviewLayer }

        override func layoutSubviews() {
            super.layoutSubviews()
            updateOrientation()
        }

        func updateOrientation() {
            guard let conn = previewLayer.connection else { return }
            let orient = UIDevice.current.orientation
            if #available(iOS 17.0, *) {
                let angle: CGFloat
                switch orient {
                case .landscapeLeft: angle = 0
                case .landscapeRight: angle = 180
                default: angle = 90
                }
                if conn.isVideoRotationAngleSupported(angle) {
                    conn.videoRotationAngle = angle
                }
            } else {
                let vo: AVCaptureVideoOrientation
                switch orient {
                case .landscapeLeft: vo = .landscapeRight
                case .landscapeRight: vo = .landscapeLeft
                default: vo = .portrait
                }
                if conn.isVideoOrientationSupported {
                    conn.videoOrientation = vo
                }
            }
        }
    }
}

// MARK: - Overlay Vectorial Local (Cajas exactas sobre resizeAspectFill)

struct DetectionOverlayView: View {
    let snapshot: VisionSnapshot
    let videoSize: CGSize
    let showSkeleton: Bool
    let showIgnored: Bool
    let modo: ModoPrivacidad

    var body: some View {
        GeometryReader { geo in
            let frameRect = aspectFillRect(videoSize: videoSize, in: geo.size)

            ZStack(alignment: .topLeading) {
                if modo == .soloSiluetas {
                    Color(red: 0.082, green: 0.106, blue: 0.125)
                }

                // Objetos ignorados (Ámbar)
                if showIgnored {
                    ForEach(snapshot.objects) { obj in
                        let r = mapped(obj.box, in: frameRect)
                        ZStack(alignment: .topLeading) {
                            Rectangle()
                                .stroke(Color.yellow, style: StrokeStyle(lineWidth: 2, dash: [6, 4]))
                            Text("Objeto: \(obj.label)")
                                .font(.system(size: 10, weight: .bold))
                                .foregroundColor(.yellow)
                                .padding(.horizontal, 5)
                                .padding(.vertical, 2)
                                .background(Color.black.opacity(0.75))
                                .offset(y: -18)
                        }
                        .frame(width: r.width, height: r.height)
                        .position(x: r.midX, y: r.midY)
                    }

                    // Manos ignoradas (Celeste)
                    ForEach(snapshot.hands) { hand in
                        let r = mapped(hand.box, in: frameRect)
                        ZStack(alignment: .topLeading) {
                            Rectangle()
                                .stroke(Color.cyan, style: StrokeStyle(lineWidth: 2, dash: [5, 4]))
                            Text("Mano (ignorada)")
                                .font(.system(size: 10, weight: .bold))
                                .foregroundColor(.cyan)
                                .padding(.horizontal, 5)
                                .padding(.vertical, 2)
                                .background(Color(red: 0.05, green: 0.25, blue: 0.38).opacity(0.88))
                                .offset(y: -18)
                        }
                        .frame(width: r.width, height: r.height)
                        .position(x: r.midX, y: r.midY)
                    }
                }

                // Personas REALES confirmadas (Verde)
                ForEach(snapshot.persons) { person in
                    let r = mapped(person.box, in: frameRect)
                    ZStack(alignment: .topLeading) {
                        Rectangle()
                            .fill(modo == .soloSiluetas ? Color.green.opacity(0.22) : Color.clear)
                            .overlay(Rectangle().stroke(Color(red: 0.06, green: 0.72, blue: 0.50), lineWidth: 2.5))
                        Text("#\(person.id) Persona \(Int(person.confidence * 100))%")
                            .font(.system(size: 11, weight: .black))
                            .foregroundColor(Color(red: 0.02, green: 0.16, blue: 0.10))
                            .padding(.horizontal, 6)
                            .padding(.vertical, 2)
                            .background(Color(red: 0.06, green: 0.72, blue: 0.50))
                            .offset(y: -20)
                    }
                    .frame(width: r.width, height: r.height)
                    .position(x: r.midX, y: r.midY)

                    if showSkeleton {
                        ForEach(person.joints) { joint in
                            let px = frameRect.minX + joint.point.x * frameRect.width
                            let py = frameRect.minY + joint.point.y * frameRect.height
                            Circle()
                                .fill(Color(red: 0.40, green: 0.95, blue: 0.72))
                                .frame(width: 7, height: 7)
                                .position(x: px, y: py)
                        }
                    }
                }
            }
        }
    }

    private func aspectFillRect(videoSize: CGSize, in container: CGSize) -> CGRect {
        guard videoSize.width > 0, videoSize.height > 0, container.width > 0, container.height > 0 else {
            return CGRect(origin: .zero, size: container)
        }
        let scale = max(container.width / videoSize.width, container.height / videoSize.height)
        let w = videoSize.width * scale
        let h = videoSize.height * scale
        return CGRect(
            x: (container.width - w) / 2.0,
            y: (container.height - h) / 2.0,
            width: w,
            height: h
        )
    }

    private func mapped(_ norm: CGRect, in frame: CGRect) -> CGRect {
        CGRect(
            x: frame.minX + norm.origin.x * frame.width,
            y: frame.minY + norm.origin.y * frame.height,
            width: max(8, norm.size.width * frame.width),
            height: max(8, norm.size.height * frame.height)
        )
    }
}

// MARK: - Ajustes de Servidor WebSocket

struct SettingsSheetView: View {
    @ObservedObject var engine: CameraEngine
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationView {
            Form {
                Section(header: Text("Servidor de Streaming (Render o Red Local)")) {
                    TextField("wss://.../ws/camara", text: $engine.serverURL)
                        .keyboardType(.URL)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled(true)
                        .font(.system(size: 13, design: .monospaced))

                    Button("Usar Servidor Render Oficial (HTTPS/WSS)") {
                        engine.serverURL = CameraEngine.defaultServerURL
                    }
                }

                Section(header: Text("Precisión y Privacidad Ley 21.719")) {
                    LabeledContent("Motor IA", value: "Apple Vision (Neural Engine)")
                    LabeledContent("Validación Persona", value: "Esqueleto Cabeza + Hombros")
                    LabeledContent("Manos y Objetos", value: "Separados e Ignorados")
                    LabeledContent("Grabación en BD", value: "0% (Solo RAM efímera)")
                }
            }
            .navigationTitle("Configuración Sensor")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Listo") {
                        if engine.isStreaming {
                            engine.stopStreaming()
                            engine.startStreaming()
                        }
                        dismiss()
                    }
                }
            }
        }
    }
}
