
const SAMPLE_BUF_SIZE = 256;

export function isWebAudioSupported() {
  return Boolean(
    typeof window !== "undefined" &&
      (window.AudioContext || window.webkitAudioContext) &&
      navigator.mediaDevices &&
      typeof navigator.mediaDevices.getUserMedia === "function" &&
      typeof navigator.mediaDevices.enumerateDevices === "function"
  );
}

function getAudioContextClass() {
  return window.AudioContext || window.webkitAudioContext;
}

export function isSinkIdSupported() {
  const AudioCtx = getAudioContextClass();

  return Boolean(
    AudioCtx &&
      typeof AudioCtx.prototype.setSinkId === "function"
  );
}

function formatLaneError(label, err, kind) {
  const name = err?.name || "Error";

  if (name === "NotAllowedError" || name === "PermissionDeniedError") {
    return `${label}: Permission denied. Allow microphone access and try again.`;
  }

  if (name === "NotFoundError" || name === "OverconstrainedError") {
    return `${label}: Selected ${kind} could not be found. Check device selection.`;
  }

  if (name === "NotReadableError" || name === "AbortError") {
    return `${label}: ${kind} is busy or blocked. Reconnect your earbuds.`;
  }

  if (name === "InvalidAccessError" || name === "SecurityError") {
    return `${label}: Browser blocked this ${kind}: ${err?.message || name}`;
  }

  return `${label}: ${err?.message || name}`;
}

export class AudioEngine {
  constructor({ onTrackEnded, onContextStateChange } = {}) {
    this.onTrackEnded = onTrackEnded || (() => {});
    this.onContextStateChange = onContextStateChange || (() => {});
    this.lanes = new Map();
    this._running = false;
  }

  isRunning() {
    return this._running;
  }

  getLane(direction) {
    return this.lanes.get(direction) || null;
  }

  getGainNode(direction) {
    return this.lanes.get(direction)?.gainNode || null;
  }

  getContext(direction) {
    return this.lanes.get(direction)?.context || null;
  }

  async start({ mic1Id, out1Id, mic2Id, out2Id }) {
    await this.stop();

    if (!isWebAudioSupported()) {
      throw new Error("Your browser does not support Web Audio.");
    }

    if (!isSinkIdSupported()) {
      throw new Error(
        "AudioContext.setSinkId() is unsupported. Use the latest Chrome or Edge."
      );
    }

    if (!mic1Id || !out1Id || !mic2Id || !out2Id) {
      throw new Error("Please select both microphones and both output devices.");
    }

    console.log("AUDIO ROUTING SELECTION:", {
      user1Microphone: mic1Id,
      user1Earbuds: out1Id,
      user2Microphone: mic2Id,
      user2Earbuds: out2Id,
    });

    try {
      // USER 1 MIC -> USER 2 EARBUDS
      const lane1to2 = await this._createLane({
        direction: "1to2",
        micLabel: "User 1 Mic",
        outLabel: "User 2 Earbuds",
        micDeviceId: mic1Id,
        outputDeviceId: out2Id,
      });

      this.lanes.set("1to2", lane1to2);

      // USER 2 MIC -> USER 1 EARBUDS
      const lane2to1 = await this._createLane({
        direction: "2to1",
        micLabel: "User 2 Mic",
        outLabel: "User 1 Earbuds",
        micDeviceId: mic2Id,
        outputDeviceId: out1Id,
      });

      this.lanes.set("2to1", lane2to1);

      this._running = true;

      console.table([
        {
          direction: "1to2",
          microphone: lane1to2.micLabel,
          outputDevice: lane1to2.outputLabel,
          sinkId: lane1to2.context.sinkId,
          state: lane1to2.context.state,
        },
        {
          direction: "2to1",
          microphone: lane2to1.micLabel,
          outputDevice: lane2to1.outputLabel,
          sinkId: lane2to1.context.sinkId,
          state: lane2to1.context.state,
        },
      ]);

      return { lane1to2, lane2to1 };
    } catch (err) {
      await this.stop();
      throw err;
    }
  }

  async _createLane({
    direction,
    micLabel,
    outLabel,
    micDeviceId,
    outputDeviceId,
  }) {
    let stream;
    let context;

    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          deviceId: { exact: micDeviceId },
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });
    } catch (err) {
      throw new Error(formatLaneError(micLabel, err, "microphone"));
    }

    try {
      const AudioCtx = getAudioContextClass();

      context = new AudioCtx({
        latencyHint: "interactive",
      });

      // Set the actual output device for this direction.
      await context.setSinkId(outputDeviceId);

      if (context.state === "suspended") {
        await context.resume();
      }

      if (context.state !== "running") {
        throw new Error(`AudioContext is ${context.state}`);
      }

      const source = context.createMediaStreamSource(stream);

      const analyser = context.createAnalyser();
      analyser.fftSize = SAMPLE_BUF_SIZE;
      analyser.smoothingTimeConstant = 0.25;

      const gainNode = context.createGain();
      gainNode.gain.value = 0;

      const recDest = context.createMediaStreamDestination();

      source.connect(analyser);
      analyser.connect(gainNode);
      gainNode.connect(context.destination);
      gainNode.connect(recDest);

      const audioTrack = stream.getAudioTracks()[0] || null;

      const lane = {
        direction,
        micDeviceId,
        outputDeviceId,
        micLabel: audioTrack?.label || micLabel,
        outputLabel: outLabel,
        stream,
        context,
        source,
        analyser,
        gainNode,
        recDest,
        timeData: new Uint8Array(analyser.fftSize),
      };

      if (audioTrack) {
        audioTrack.onended = () => {
          this.onTrackEnded(direction, lane.micLabel);
        };
      }

      context.onstatechange = () => {
        console.log(`${direction} context state:`, context.state);
        this.onContextStateChange(direction, context.state);
      };

      return lane;
    } catch (err) {
      stream.getTracks().forEach((track) => track.stop());

      if (context && context.state !== "closed") {
        await context.close().catch(() => {});
      }

      if (err?.message?.startsWith(micLabel)) {
        throw err;
      }

      throw new Error(
        formatLaneError(outLabel, err, "output earbuds")
      );
    }
  }

  getInputLevel(direction) {
    const lane = this.lanes.get(direction);

    if (!lane || lane.context.state !== "running") {
      return 0;
    }

    lane.analyser.getByteTimeDomainData(lane.timeData);

    let sumSquares = 0;

    for (let i = 0; i < lane.timeData.length; i += 1) {
      const normalized = (lane.timeData[i] - 128) / 128;
      sumSquares += normalized * normalized;
    }

    const rms = Math.sqrt(sumSquares / lane.timeData.length);

    return Math.min(1, rms * 3.5);
  }

  getRecordingStreams() {
    if (!this._running) return null;
    const lane1 = this.lanes.get("1to2");
    const lane2 = this.lanes.get("2to1");
    if (!lane1?.recDest?.stream || !lane2?.recDest?.stream) return null;
    return {
      stream1to2: lane1.recDest.stream,
      stream2to1: lane2.recDest.stream,
    };
  }

  getDiagnostics() {
    const readLane = (direction) => {
      const lane = this.lanes.get(direction);

      if (!lane) return null;

      const context = lane.context;

      return {
        direction,
        microphone: lane.micLabel,
        microphoneId: lane.micDeviceId,
        outputLabel: lane.outputLabel,
        outputDeviceId: lane.outputDeviceId,
        state: context.state,
        sampleRate: context.sampleRate,
        baseLatencyMs: typeof context.baseLatency === "number" ? Math.round(context.baseLatency * 1000) : null,
        outputLatencyMs: typeof context.outputLatency === "number" ? Math.round(context.outputLatency * 1000) : null,
        sinkId: context.sinkId || lane.outputDeviceId,
        gain: lane.gainNode.gain.value,
        inputLevel: this.getInputLevel(direction),
        muted: lane.gainNode.gain.value < 0.01,
      };
    };

    return {
      lane1to2: readLane("1to2"),
      lane2to1: readLane("2to1"),
    };
  }

  async stop() {
    this._running = false;

    const activeLanes = Array.from(this.lanes.values());
    this.lanes.clear();

    await Promise.all(
      activeLanes.map(async (lane) => {
        try {
          lane.gainNode.gain.cancelScheduledValues(
            lane.context.currentTime
          );
          lane.gainNode.gain.value = 0;
        } catch {}

        lane.stream.getTracks().forEach((track) => {
          track.onended = null;
          track.stop();
        });

        try {
          lane.source.disconnect();
          lane.analyser.disconnect();
          lane.gainNode.disconnect();
          lane.recDest?.disconnect();
        } catch {}

        lane.context.onstatechange = null;

        if (lane.context.state !== "closed") {
          await lane.context.close().catch(() => {});
        }
      })
    );
  }
}
