// Re-encodes a short site video: smaller picture, lower bitrate, same length and frames per second, and NO sound
// (17 Dec 2026, Ivana: the site has no sound any more, and the videos "don't need a good resolution").
// Uses only macOS's own video framework, so nothing needs installing.
//   swift tools/site/lighter-video.swift info <in.mp4>
//   swift tools/site/lighter-video.swift encode <in.mp4> <out.mp4> <kbps> <width> <height>
// The wall videos: 270x480 at 200 kbps (were 360x640 at ~500 kbps plus a sound track).
import AVFoundation
import Foundation

let args = CommandLine.arguments
func fail(_ s: String) -> Never { FileHandle.standardError.write((s + "\n").data(using: .utf8)!); exit(1) }
guard args.count >= 3 else { fail("usage: info <in> | encode <in> <out> <kbps> <width> <height>") }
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
    print(String(format: "%.0fx%.0f %.1ffps %.1fs video %.0fkbps %@", size.width, size.height, fps, dur, rate/1000,
                 ats.isEmpty ? "no sound" : String(format: "sound %.0fkbps", arate/1000)))
    return
  }
  guard args.count == 7, let kbps = Double(args[4]), let w = Int(args[5]), let h = Int(args[6]), w % 2 == 0, h % 2 == 0
  else { fail("encode needs <out> <kbps> <width> <height> (even numbers)") }
  let out = URL(fileURLWithPath: args[3]); try? FileManager.default.removeItem(at: out)
  let reader = try AVAssetReader(asset: asset)
  let vOut = AVAssetReaderTrackOutput(track: vt, outputSettings: [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange])
  vOut.alwaysCopiesSampleData = false; reader.add(vOut)                         // the sound track is simply not read
  let writer = try AVAssetWriter(outputURL: out, fileType: .mp4)
  writer.shouldOptimizeForNetworkUse = true                                    // can start playing before it has all arrived
  let vIn = AVAssetWriterInput(mediaType: .video, outputSettings: [
    AVVideoCodecKey: AVVideoCodecType.h264, AVVideoWidthKey: w, AVVideoHeightKey: h,
    AVVideoScalingModeKey: AVVideoScalingModeResizeAspectFill,
    AVVideoCompressionPropertiesKey: [AVVideoAverageBitRateKey: kbps * 1000, AVVideoProfileLevelKey: AVVideoProfileLevelH264HighAutoLevel,
      AVVideoMaxKeyFrameIntervalKey: Int(max(fps, 1) * 2), AVVideoExpectedSourceFrameRateKey: fps, AVVideoAllowFrameReorderingKey: true]])
  vIn.transform = transform; vIn.expectsMediaDataInRealTime = false; writer.add(vIn)
  reader.startReading(); writer.startWriting(); writer.startSession(atSourceTime: .zero)
  let done = DispatchSemaphore(value: 0)
  vIn.requestMediaDataWhenReady(on: DispatchQueue(label: "v")) {
    while vIn.isReadyForMoreMediaData {
      if let s = vOut.copyNextSampleBuffer() { vIn.append(s) } else { vIn.markAsFinished(); done.signal(); return }
    }
  }
  done.wait()
  if reader.status == .failed { fail("read failed: \(String(describing: reader.error))") }
  await writer.finishWriting()
  if writer.status != .completed { fail("write failed: \(String(describing: writer.error))") }
}
Task { do { try await run() } catch { fail("\(error)") }; sem.signal() }
sem.wait()
