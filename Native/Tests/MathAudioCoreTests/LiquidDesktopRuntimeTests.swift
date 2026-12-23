#if os(macOS)
import Foundation
import Testing
import MathAudioCore
@testable import MathAudioApp

@MainActor struct LiquidDesktopRuntimeTests {
  private func scratch() throws -> (URL, UserDefaults) {
    let root = FileManager.default.temporaryDirectory.appendingPathComponent("liquid-worksheet-unit-" + UUID().uuidString)
    try FileManager.default.createDirectory(at: root, withIntermediateDirectories: false)
    let prefs = try #require(UserDefaults(suiteName: "LiquidDesktopQA." + root.lastPathComponent))
    prefs.set("custom", forKey: "native.localModelMode")
    return (root, prefs)
  }

  @Test func missingAssetsAreNotAWorksheetModel() throws {
    let (root, _) = try scratch()
    defer { try? FileManager.default.removeItem(at:root) }
    #expect(throws: CustomModelError.self) { try LiquidDesktopAssets.load(from:root) }
  }

  @Test(.enabled(if: ProcessInfo.processInfo.environment["MATHWAVE_LIQUID_DESKTOP_DIR"] == nil))
  func missingLiquidRetainsExactSavedWork() async throws {
    let (root,prefs) = try scratch()
    defer { try? FileManager.default.removeItem(at:root) }
    let db=root.appendingPathComponent("worksheet.sqlite")
    func reopen() -> WorkbenchModel { WorkbenchModel(storageURL:db,preferences:prefs) }
    let m=reopen()
    try #require(m.localModelMode == .custom)
    try #require(m.perform("command",text:"write w=7*x+3"))
    let before=try #require(reopen().document?.library)
    m.acceptVoiceCommand("Replace 7 with 10.")
    #expect(!m.isRunningCustom)
    #expect(m.message.contains("Liquid"))
    #expect(m.document?.library == before)
    #expect(reopen().document?.library == before)
    await #expect(throws: CustomModelError.self) {
      try await CustomModelRuntime.shared.interpret("{\"instructions\":\"x\",\"input\":[{\"role\":\"user\",\"content\":\"x\"}]}")
    }
  }

  @Test(.enabled(if: ProcessInfo.processInfo.environment["MATHWAVE_LIQUID_DESKTOP_DIR"] != nil
                         && ProcessInfo.processInfo.environment["MATHWAVE_VERIFICATION_EVENTS_PATH"] != nil))
  func realLiquidUsesNativeWorksheetValidationAndSQLite() async throws {
    let (root,prefs) = try scratch()
    defer { try? FileManager.default.removeItem(at:root) }
    let events=URL(fileURLWithPath:try #require(ProcessInfo.processInfo.environment["MATHWAVE_VERIFICATION_EVENTS_PATH"]))
    let db=root.appendingPathComponent("worksheet.sqlite")
    func reopen() -> WorkbenchModel { WorkbenchModel(storageURL:db,preferences:prefs) }
    let m=reopen()
    try #require(m.localModelMode == .custom && CustomModelRuntime.worksheetAvailable)
    try #require(m.perform("command",text:"write w=7*x+3"))
    let before=try #require(reopen().document)
    // Historical non-held development request, not a new accuracy benchmark.
    m.acceptVoiceCommand("Replace 7 with 10.")
    let deadline=DispatchTime.now().uptimeNanoseconds + 45_000_000_000
    while m.isRunningCustom && DispatchTime.now().uptimeNanoseconds < deadline {
      try await Task.sleep(for:.milliseconds(20))
    }
    try #require(!m.isRunningCustom)
    let receipts=try String(contentsOf:events,encoding:.utf8)
    try #require(receipts.contains("liquid_worksheet_model_loaded"))
    try #require(receipts.contains(LiquidDesktopAssets.adapterSHA))
    try #require(receipts.contains("customLLMcompleted"))
    let after=try #require(reopen().document)
    try #require(after.problemId == before.problemId)
    if after.expression == before.expression {
      // The pilot's adapter can choose a clarification instead of editing.
      #expect(m.message.localizedCaseInsensitiveContains("replace"))
      #expect(after.steps.count == before.steps.count)
    } else {
      #expect(MathEngine.normalize(after.expression).filter { !$0.isWhitespace } == "w=10*x+3")
      #expect(after.steps.count == before.steps.count+1)
    }
    // Another ordinary native submit must preserve the already-loaded child;
    // stopping the microphone or an idle model is not a worksheet cancellation.
    try #require(m.perform("new"))
    try #require(m.perform("command",text:"write w=7*x+3"))
    m.acceptVoiceCommand("Replace 7 with 10.")
    let secondDeadline=DispatchTime.now().uptimeNanoseconds + 45_000_000_000
    while m.isRunningCustom && DispatchTime.now().uptimeNanoseconds < secondDeadline {
      try await Task.sleep(for:.milliseconds(20))
    }
    try #require(!m.isRunningCustom)
    let final=try String(contentsOf:events,encoding:.utf8)
    #expect(final.components(separatedBy:"liquid_worksheet_model_loaded").count == 2)
    try #require(final.components(separatedBy:"customLLMcompleted").count == 3)
    print("NATIVE_LIQUID_ROUTE reopened steps=\(after.steps.count) expression=\(after.expression) reply=\(m.message)")
  }
}
#endif
