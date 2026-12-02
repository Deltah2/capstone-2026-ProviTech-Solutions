import Foundation

enum ConnectionState: Equatable {
    case disconnected
    case connecting
    case connected
    case error(String)

    var label: String {
        switch self {
        case .disconnected: return "Desconectado"
        case .connecting: return "Conectando…"
        case .connected: return "EN VIVO"
        case .error(let msg): return "Error: \(msg)"
        }
    }

    var isLive: Bool {
        if case .connected = self { return true }
        return false
    }
}

/// Cliente WebSocket binario nativo (URLSessionWebSocketTask) hacia /ws/camara.
/// Protocolo binario: [4 bytes UInt32BE longitud JSON][UTF-8 JSON telemetría][JPEG HD puro]
/// - Sin dependencias externas (100% Foundation)
/// - Contrapresión automática: descarta frames si aún está enviando el anterior (latencia cero)
/// - Reconexión automática en caso de corte de red Wi-Fi / 4G
final class StreamClient: NSObject, URLSessionWebSocketDelegate {
    private var session: URLSession!
    private var task: URLSessionWebSocketTask?
    private let queue = DispatchQueue(label: "cl.provitech.streamclient", qos: .userInitiated)

    private var targetUrlString: String = ""
    private var shouldStayConnected: Bool = false
    private var isSendingFrame: Bool = false
    private var reconnectWorkItem: DispatchWorkItem?
    private var pingTimer: DispatchSourceTimer?

    var onStateChange: ((ConnectionState) -> Void)?

    override init() {
        super.init()
        let config = URLSessionConfiguration.default
        config.waitsForConnectivity = true
        config.timeoutIntervalForRequest = 15
        self.session = URLSession(configuration: config, delegate: self, delegateQueue: nil)
    }

    func connect(urlString: String) {
        queue.async { [weak self] in
            guard let self = self else { return }
            self.targetUrlString = Self.normalizeWebSocketURL(urlString)
            self.shouldStayConnected = true
            self.openSocket()
        }
    }

    func disconnect(espacioId: String? = nil) {
        queue.async { [weak self] in
            guard let self = self else { return }
            self.shouldStayConnected = false
            self.reconnectWorkItem?.cancel()
            self.reconnectWorkItem = nil
            self.stopPing()

            if let esp = espacioId, let ws = self.task, ws.state == .running {
                let stopJson = "{\"type\":\"stop\",\"espacio_id\":\"\(esp)\"}"
                ws.send(.string(stopJson)) { _ in
                    ws.cancel(with: .normalClosure, reason: nil)
                }
            } else {
                self.task?.cancel(with: .normalClosure, reason: nil)
            }
            self.task = nil
            self.isSendingFrame = false
            self.emitState(.disconnected)
        }
    }

    func sendStop(espacioId: String) {
        queue.async { [weak self] in
            guard let ws = self?.task, ws.state == .running else { return }
            let stopJson = "{\"type\":\"stop\",\"espacio_id\":\"\(espacioId)\"}"
            ws.send(.string(stopJson)) { _ in }
        }
    }

    /// Empaqueta y envía un frame binario HD. Devuelve false si el canal está ocupado (contrapresión).
    @discardableResult
    func sendFrame(telemetry: StreamTelemetry, jpegData: Data) -> Bool {
        var accepted = false
        queue.sync {
            guard let ws = self.task, ws.state == .running, !self.isSendingFrame else {
                accepted = false
                return
            }
            guard let metaData = try? JSONEncoder().encode(telemetry) else {
                accepted = false
                return
            }

            var headerLen = UInt32(metaData.count).bigEndian
            var packet = Data(capacity: 4 + metaData.count + jpegData.count)
            withUnsafeBytes(of: &headerLen) { packet.append(contentsOf: $0) }
            packet.append(metaData)
            packet.append(jpegData)

            self.isSendingFrame = true
            accepted = true

            ws.send(.data(packet)) { [weak self] error in
                self?.queue.async {
                    self?.isSendingFrame = false
                    if let err = error, self?.shouldStayConnected == true {
                        self?.handleDisconnect(reason: err.localizedDescription)
                    }
                }
            }
        }
        return accepted
    }

    // MARK: - Internos

    private func openSocket() {
        reconnectWorkItem?.cancel()
        reconnectWorkItem = nil
        task?.cancel(with: .goingAway, reason: nil)
        task = nil
        isSendingFrame = false

        guard let url = URL(string: targetUrlString) else {
            emitState(.error("URL inválida"))
            return
        }

        emitState(.connecting)
        let ws = session.webSocketTask(with: url)
        ws.maximumMessageSize = 4 * 1024 * 1024
        task = ws
        ws.resume()
        listenNextMessage(ws)
    }

    private func listenNextMessage(_ ws: URLSessionWebSocketTask) {
        ws.receive { [weak self] result in
            guard let self = self else { return }
            self.queue.async {
                guard self.task === ws else { return }
                switch result {
                case .success:
                    self.listenNextMessage(ws)
                case .failure(let err):
                    if self.shouldStayConnected {
                        self.handleDisconnect(reason: err.localizedDescription)
                    }
                }
            }
        }
    }

    private func handleDisconnect(reason: String) {
        stopPing()
        task?.cancel(with: .abnormalClosure, reason: nil)
        task = nil
        isSendingFrame = false

        guard shouldStayConnected else {
            emitState(.disconnected)
            return
        }

        emitState(.connecting)
        let work = DispatchWorkItem { [weak self] in
            guard let self = self, self.shouldStayConnected else { return }
            self.openSocket()
        }
        reconnectWorkItem = work
        queue.asyncAfter(deadline: .now() + 2.0, execute: work)
    }

    private func startPing() {
        stopPing()
        let timer = DispatchSource.makeTimerSource(queue: queue)
        timer.schedule(deadline: .now() + 15, repeating: 15)
        timer.setEventHandler { [weak self] in
            guard let ws = self?.task, ws.state == .running else { return }
            ws.sendPing { error in
                if let err = error {
                    self?.queue.async {
                        self?.handleDisconnect(reason: err.localizedDescription)
                    }
                }
            }
        }
        timer.resume()
        pingTimer = timer
    }

    private func stopPing() {
        pingTimer?.cancel()
        pingTimer = nil
    }

    private func emitState(_ state: ConnectionState) {
        DispatchQueue.main.async { [weak self] in
            self?.onStateChange?(state)
        }
    }

    // MARK: - URLSessionWebSocketDelegate

    func urlSession(_ session: URLSession, webSocketTask: URLSessionWebSocketTask, didOpenWithProtocol protocol: String?) {
        queue.async { [weak self] in
            guard let self = self, self.task === webSocketTask else { return }
            self.startPing()
            self.emitState(.connected)
        }
    }

    func urlSession(_ session: URLSession, webSocketTask: URLSessionWebSocketTask, didCloseWith closeCode: URLSessionWebSocketTask.CloseCode, reason: Data?) {
        queue.async { [weak self] in
            guard let self = self, self.task === webSocketTask else { return }
            self.handleDisconnect(reason: "Conexión cerrada")
        }
    }

    /// Acepta tanto https://... como wss://... y agrega /ws/camara si falta.
    static func normalizeWebSocketURL(_ input: String) -> String {
        var trimmed = input.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmed.isEmpty {
            return "wss://capstone-2026-provitech-solutions.onrender.com/ws/camara"
        }
        if trimmed.hasPrefix("https://") {
            trimmed = "wss://" + trimmed.dropFirst("https://".count)
        } else if trimmed.hasPrefix("http://") {
            trimmed = "ws://" + trimmed.dropFirst("http://".count)
        } else if !trimmed.hasPrefix("wss://") && !trimmed.hasPrefix("ws://") {
            trimmed = "wss://" + trimmed
        }
        while trimmed.hasSuffix("/") {
            trimmed.removeLast()
        }
        if !trimmed.hasSuffix("/ws/camara") {
            trimmed += "/ws/camara"
        }
        return trimmed
    }
}
