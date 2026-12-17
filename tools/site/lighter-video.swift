// Re-encodes a short site video with a lower picture bitrate: same size, same length, same frames per
// second, and the sound copied as it is (the videos have a sound button). Uses only macOS's own video
// framework, so nothing needs installing.
//   swift tools/site/lighter-video.swift info <in.mp4>
//   swift tools/site/lighter-video.swift encode <in.mp4> <out.mp4> <kbps>
import AVFoundation
import Foundation

let args = CommandLine.arguments
func fail(_ s: String) -> Never { FileHandle.standardError.write((s + "\n").data(using: .utf8)!); exit(1) }
guard args.count >= 3 else { fail("usage: info <in> | encode <in> <out> <kbps>") }
let asset = AVURLAsset(url: URL(fileURLWithPath: args[2]))
let sem = DispatchSemaphore(value: 0)

func run() async throws {
  let vts = try await asset.loadTracks(withMediaType: .video)
  let ats = try await asset.loadTracks(withMediaType: .audio)
  guard let vt = vts.first else { fail("no video track") }
  let size = try await vt.load(.naturalSize)
  let fps = try await vt.load(.nominalFrameRate)
  let rate = try await vt.load(.estimatedDataRate)
  let transform = try await vt.load(.preferredTransform)
  let dur = try await asset.load(.duration).seconds
  var arate: Float = 0
  if let at = ats.first { arate = try await at.load(.estimatedDataRate) }
  if args[1] == "info" {
    print(String(format: "%.0fx%.0f %.1ffps %.1fs video %.0fkbps audio %.0fkbps", size.width, size.height, fps, dur, rate/1000, arate/1000))
    return
  }
  guard args.count == 5, let kbps = Double(args[4]) else { fail("encode needs <out> <kbps>") }
  let out = URL(fileURLWithPath: args[3]); try? FileManager.default.removeItem(at: out)
  let reader = try AVAssetReader(asset: asset)
  let vOut = AVAssetReaderTrackOutput(track: vt, outputSettings: [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange])
  vOut.alwaysCopiesSampleData = false; reader.add(vOut)
  var aOut: AVAssetReaderTrackOutput? = nil
  if let at = ats.first { let o = AVAssetReaderTrackOutput(track: at, outputSettings: nil); reader.add(o); aOut = o }   // sound: copied untouched
  let writer = try AVAssetWriter(outputURL: out, fileType: .mp4)
  writer.shouldOptimizeForNetworkUse = true                                    // can start playing before it has all arrived
  let vIn = AVAssetWriterInput(mediaType: .video, outputSettings: [
    AVVideoCodecKey: AVVideoCodecType.h264, AVVideoWidthKey: size.width, AVVideoHeightKey: size.height,
    AVVideoCompressionPropertiesKey: [AVVideoAverageBitRateKey: kbps * 1000, AVVideoProfileLevelKey: AVVideoProfileLevelH264HighAutoLevel,
      AVVideoMaxKeyFrameIntervalKey: Int(max(fps, 1) * 2), AVVideoExpectedSourceFrameRateKey: fps, AVVideoAllowFrameReorderingKey: true]])
  vIn.transform = transform; vIn.expectsMediaDataInRealTime = false; writer.add(vIn)
  var aIn: AVAssetWriterInput? = nil
  if let at = ats.first {
    let fmt = try await at.load(.formatDescriptions).first
    let i = AVAssetWriterInput(mediaType: .audio, outputSettings: nil, sourceFormatHint: fmt); i.expectsMediaDataInRealTime = false; writer.add(i); aIn = i
  }
  reader.startReading(); writer.startWriting(); writer.startSession(atSourceTime: .zero)
  let group = DispatchGroup()
  func pump(_ input: AVAssetWriterInput, _ output: AVAssetReaderTrackOutput, _ q: String) {
    group.enter()
    input.requestMediaDataWhenReady(on: DispatchQueue(label: q)) {
      while input.isReadyForMoreMediaData {
        if let s = output.copyNextSampleBuffer() { input.append(s) } else { input.markAsFinished(); group.leave(); return }
      }
    }
  }
  pump(vIn, vOut, "v"); if let a = aIn, let o = aOut { pump(a, o, "a") }
  group.wait()
  if reader.status == .failed { fail("read failed: \(String(describing: reader.error))") }
  await writer.finishWriting()
  if writer.status != .completed { fail("write failed: \(String(describing: writer.error))") }
}
Task { do { try await run() } catch { fail("\(error)") }; sem.signal() }
sem.wait()
