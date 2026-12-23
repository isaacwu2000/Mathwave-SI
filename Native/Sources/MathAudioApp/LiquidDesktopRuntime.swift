#if os(macOS)
import Darwin
import Foundation

/// Only the signed bundle (or a debug fixture) supplies an executable and model.
struct LiquidDesktopAssets {
  static let revision = "91f34088d6946482cbcae11b85d4657093618c34"
  static let adapterSHA = "3640891b20f13c641f4b810321ef17c07b44b714323e590764b4fd772da10fbe"
  static let identitySHA = "308ea3199c46fc9ccb93274fb96839d01e714cc53ebce0f6546364ce0fbc2dad"
  static let workerSHA = "4dfdb816082ee5d9d3cff70ec9d3ae55db1bc193aa4b6fd1034271bd3d5ef419"
  static let unavailable = "The local Liquid worksheet model is unavailable."
  let directory: URL
  let executable: URL
  let worker: URL

  static func load() throws -> Self {
    #if arch(arm64)
    guard #available(macOS 27.0, *) else { throw CustomModelError(unavailable) }
    #if DEBUG
    if let path = ProcessInfo.processInfo.environment["MATHWAVE_LIQUID_DESKTOP_DIR"] {
      return try load(from: URL(fileURLWithPath: path, isDirectory: true))
    }
    #endif
    guard let resources = Bundle.main.resourceURL else { throw CustomModelError(unavailable) }
    return try load(from: resources.appendingPathComponent("LiquidDesktop", isDirectory: true))
    #else
    throw CustomModelError(unavailable)
    #endif
  }

  static func load(from directory: URL) throws -> Self {
    let root = directory.resolvingSymlinksInPath()
    let manager = FileManager.default
    func file(_ path: String) throws -> URL {
      let url = root.appendingPathComponent(path).resolvingSymlinksInPath()
      guard url.path.hasPrefix(root.path + "/"),
            let values = try? url.resourceValues(forKeys: [.isRegularFileKey, .fileSizeKey]),
            values.isRegularFile == true, (values.fileSize ?? 0) > 0 else {
        throw CustomModelError(unavailable)
      }
      return url
    }
    let executable = try file("Runtime/bin/python3.12")
    guard manager.isExecutableFile(atPath: executable.path) else { throw CustomModelError(unavailable) }
    let worker = try file("worksheet_worker.py")
    _ = try file("identity.json")
    _ = try file("Base/model.safetensors")
    _ = try file("adapter.safetensors")
    return Self(directory: root, executable: executable, worker: worker)
  }

  func verifyLauncher() throws {
    _ = try CustomModelIntegrity.verify(worker, expected: Self.workerSHA)
    _ = try CustomModelIntegrity.verify(directory.appendingPathComponent("identity.json"), expected: Self.identitySHA)
  }
}

/// Local framed pipe: no shell, inherited credentials, network service or model fallback.
/// The worksheet actor serializes calls; cancellation can concurrently retire its exact child.
final class LiquidDesktopWorker: @unchecked Sendable {
  private let mutex = NSLock()
  private var cached: Connection?

  private final class Connection: @unchecked Sendable {
    let process = Process()
    let input = Pipe()
    let output = Pipe()
    var pending = Data()

    init(assets: LiquidDesktopAssets) throws {
      let home = FileManager.default.temporaryDirectory.appendingPathComponent("mathwave-liquid-" + UUID().uuidString, isDirectory: true)
      try FileManager.default.createDirectory(at: home, withIntermediateDirectories: false,
                                              attributes: [.posixPermissions: 0o700])
      var started = false
      defer { if !started { try? FileManager.default.removeItem(at: home) } }
      process.terminationHandler = { _ in try? FileManager.default.removeItem(at: home) }
      process.executableURL = assets.executable
      process.arguments = ["-I", "-B", "-u", assets.worker.path]
      process.currentDirectoryURL = assets.directory
      process.environment = [
        "PATH": "/usr/bin:/bin",
        "HOME": home.path,
        "TMPDIR": home.path,
        "HF_HUB_OFFLINE": "1",
        "HF_HUB_DISABLE_TELEMETRY": "1",
        "TRANSFORMERS_OFFLINE": "1",
      ]
      process.standardInput = input
      process.standardOutput = output
      process.standardError = FileHandle.nullDevice
      let w = input.fileHandleForWriting.fileDescriptor
      let r = output.fileHandleForReading.fileDescriptor
      guard Darwin.fcntl(w, F_SETNOSIGPIPE, 1) != -1,
            Darwin.fcntl(w, F_SETFL, O_NONBLOCK) != -1,
            Darwin.fcntl(r, F_SETFL, O_NONBLOCK) != -1 else { throw CustomModelError(LiquidDesktopAssets.unavailable) }
      try process.run()
      started = true
      do {
        try input.fileHandleForReading.close()
        try output.fileHandleForWriting.close()
      } catch {
        stop()
        throw error
      }
    }

    func stop() {
      if process.isRunning { process.terminate() }
    }

    private func wait(_ fd: Int32, _ events: Int16, end: UInt64) throws {
      while true {
        try Task.checkCancellation()
        guard DispatchTime.now().uptimeNanoseconds < end else {
          throw CustomModelError("The local Liquid worksheet model timed out.")
        }
        var descriptor = pollfd(fd: fd, events: events, revents: 0)
        let n = Darwin.poll(&descriptor, 1, 100)
        if n == 0 || (n < 0 && errno == EINTR) { continue }
        if n > 0 && (descriptor.revents & events) != 0 { return }
        throw CustomModelError(LiquidDesktopAssets.unavailable)
      }
    }

    func send(_ data: Data, end: UInt64) throws {
      guard !data.isEmpty, data.count < 1_048_576 else { throw CustomModelError("The worksheet request is too large.") }
      let fd = input.fileHandleForWriting.fileDescriptor
      try data.withUnsafeBytes { buffer in
        guard let start = buffer.baseAddress else { throw CustomModelError(LiquidDesktopAssets.unavailable) }
        var offset = 0
        while offset < data.count {
          try wait(fd, Int16(POLLOUT), end: end)
          let n = Darwin.write(fd, start.advanced(by: offset), data.count - offset)
          if n > 0 { offset += n }
          else if !(n < 0 && (errno == EAGAIN || errno == EINTR)) {
            throw CustomModelError(LiquidDesktopAssets.unavailable)
          }
        }
      }
    }

    func receive(end: UInt64) throws -> [String: Any] {
      let fd = output.fileHandleForReading.fileDescriptor
      var bytes = [UInt8](repeating: 0, count: 8_192)
      while !pending.contains(10) {
        try wait(fd, Int16(POLLIN), end: end)
        let count = bytes.withUnsafeMutableBytes { buffer in
          Darwin.read(fd, buffer.baseAddress, buffer.count)
        }
        if count < 0 && (errno == EAGAIN || errno == EINTR) { continue }
        guard count > 0 else { throw CustomModelError(LiquidDesktopAssets.unavailable) }
        pending.append(contentsOf: bytes.prefix(count))
        guard pending.count <= 1_048_576 else { throw CustomModelError("The local Liquid model response is too large.") }
      }
      let newline = pending.firstIndex(of: 10)!
      let data = Data(pending.prefix(upTo: newline))
      pending.removeSubrange(...newline)
      guard let response = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
        throw CustomModelError("The local Liquid worksheet model returned an invalid response.")
      }
      return response
    }
  }

  func cancel() {
    mutex.lock()
    let old = cached
    cached = nil
    mutex.unlock()
    old?.stop()
  }

  private func connection(_ assets: LiquidDesktopAssets) throws -> (Connection, Bool) {
    mutex.lock()
    defer { mutex.unlock() }
    try Task.checkCancellation()
    if let cached, cached.process.isRunning { return (cached, false) }
    let loaded = try Connection(assets: assets)
    cached = loaded
    return (loaded, true)
  }

  func interpret(_ request: String) throws -> String {
    try Task.checkCancellation()
    let messages = try CustomModelPrompt.roleMessages(request)
    let assets = try LiquidDesktopAssets.load()
    try assets.verifyLauncher()
    let end = DispatchTime.now().uptimeNanoseconds + 38_000_000_000
    do {
      let (child, fresh) = try connection(assets)
      if fresh {
        let identity = try child.receive(end: end)
        guard identity["event"] as? String == "candidate_loaded",
              identity["selected_step"] as? Int == 256,
              identity["base_revision"] as? String == LiquidDesktopAssets.revision,
              identity["adapter_sha256"] as? String == LiquidDesktopAssets.adapterSHA,
              identity["resident_tensor_count"] as? Int == 16 else {
          throw CustomModelError("The local Liquid worksheet model failed verification.")
        }
        CustomModelEvidence.record("liquid_worksheet_model_loaded", details: identity)
      }
      let id = UUID().uuidString
      let frame = try CustomModelPrompt.json(["id": id, "messages": messages])
      try child.send(Data((frame + "\n").utf8), end: end)
      let result = try child.receive(end: end)
      try Task.checkCancellation()
      guard result["id"] as? String == id, let response = result["response"] as? [String: Any],
            response["answer"] != nil || response["calls"] != nil else {
        throw CustomModelError("The local Liquid worksheet model returned no usable response.")
      }
      return try CustomModelPrompt.json(response)
    } catch {
      cancel()
      throw error
    }
  }

  deinit { cancel() }
}
#endif
