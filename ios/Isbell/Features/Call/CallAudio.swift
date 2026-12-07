// The microphone of a call, on from when it is picked up until it is put down: kept on, it keeps the
// app running behind the lock screen (the audio background mode needs audio going), and what it hears
// is only used while the call listens. Voice processing cancels what the phone itself plays.

import AVFoundation
import os

/// 100 ms of 16 kHz 16-bit mono PCM, as the speech service takes it, and how loud it is, 0…1.
nonisolated struct CallChunk: Sendable {
    let pcm: Data
    let level: Double
}

enum CallAudioError: Error {
    case format
}

final class CallAudio {
    private let engine = AVAudioEngine()
    private var chunks: AsyncStream<CallChunk>.Continuation?

    /// Starts the microphone; its audio comes in chunks until `stop`.
    func start() throws -> AsyncStream<CallChunk> {
        let session = AVAudioSession.sharedInstance()
        try session.setCategory(.playAndRecord, mode: .voiceChat, options: [.defaultToSpeaker, .allowBluetoothHFP])
        try session.setActive(true)
        let input = engine.inputNode
        try input.setVoiceProcessingEnabled(true)
        let from = input.outputFormat(forBus: 0)
        guard let to = AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: 16000, channels: 1, interleaved: true),
              let converter = AVAudioConverter(from: from, to: to)
        else { throw CallAudioError.format }
        let (stream, continuation) = AsyncStream.makeStream(of: CallChunk.self, bufferingPolicy: .bufferingNewest(50))
        chunks = continuation
        input.installTap(onBus: 0, bufferSize: 4800, format: from, block: tap(converter, to, continuation))
        engine.prepare()
        do {
            try engine.start()
        } catch {
            stop()
            throw error
        }
        return stream
    }

    func stop() {
        engine.inputNode.removeTap(onBus: 0)
        engine.stop()
        chunks?.finish()
        chunks = nil
        do {
            try AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
        } catch {
            logger.warning("could not let the microphone go: \(error.localizedDescription)")
        }
    }
}

/// 100 ms at 16 kHz, 16-bit.
private nonisolated let chunkBytes = 3200

/// The tap, called on the audio thread: built away from the main actor, so that calling it there does
/// not trap.
private nonisolated func tap(
    _ converter: AVAudioConverter, _ to: AVAudioFormat, _ chunks: AsyncStream<CallChunk>.Continuation
) -> AVAudioNodeTapBlock {
    let pending = Pending()
    return { buffer, _ in
        let capacity = AVAudioFrameCount(Double(buffer.frameLength) * to.sampleRate / buffer.format.sampleRate) + 1
        guard let out = AVAudioPCMBuffer(pcmFormat: to, frameCapacity: capacity) else { return }
        var given = false
        var error: NSError?
        converter.convert(to: out, error: &error) { _, status in
            if given {
                status.pointee = .noDataNow
                return nil
            }
            given = true
            status.pointee = .haveData
            return buffer
        }
        if let error {
            logger.error("could not convert the microphone's audio: \(error.localizedDescription)")
            return
        }
        guard let samples = out.int16ChannelData?[0] else { return }
        pending.data.append(Data(bytes: samples, count: Int(out.frameLength) * 2))
        while pending.data.count >= chunkBytes {
            let pcm = pending.data.prefix(chunkBytes)
            pending.data.removeFirst(chunkBytes)
            chunks.yield(CallChunk(pcm: Data(pcm), level: levelOf(pcm)))
        }
    }
}

/// Audio converted but not yet a whole chunk; only the audio thread touches it.
private nonisolated final class Pending: @unchecked Sendable {
    var data = Data()
}

/// How loud 16-bit samples are, scaled as voice input's meter is.
private nonisolated func levelOf(_ pcm: Data) -> Double {
    let squares = pcm.withUnsafeBytes { raw in
        raw.bindMemory(to: Int16.self).reduce(0.0) { $0 + Double($1) * Double($1) }
    }
    let rms = (squares / Double(max(1, pcm.count / 2))).squareRoot() / Double(Int16.max)
    return min(1, rms * 5)
}

private nonisolated let logger = Logger(subsystem: "dev.fmap.isbell", category: "call")
