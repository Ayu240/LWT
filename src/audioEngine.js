const SAMPLE_BUF_SIZE = 256;

export function isWebAudioSupported() {
  return Boolean(
    typeof window !== 'undefined' &&
      (window.AudioContext || window.webkitAudioContext) &&
      navigator.mediaDevices &&
      typeof navigator.mediaDevices.getUserMedia === 'function' &&
      typeof navigator.mediaDevices.enumerateDevices === 'function',
  );
}

export function isSinkIdSupported() {
  const AudioCtx = typeof window !== 'undefined' ? window.AudioContext : null;
  return Boolean(AudioCtx && typeof AudioCtx.prototype.setSinkId === 'function');
}

function formatLaneError(label, err, kind) {
  const name = err?.name || 'Error';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return `${label}: Microphone permission was denied. Allow mic access in your browser address bar and try again.`;
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') {
    return `${label}: The selected ${kind} could not be opened. It may be disconnected or in use by another app.`;
  }
  if (name === 'NotReadableError' || name === 'AbortError') {
    return `${label}: The ${kind} is busy or blocked by the OS/Bluetooth stack. Try reconnecting the earbuds.`;
  }
  if (name === 'InvalidAccessError' || name === 'SecurityError') {
    return `${label}: Browser blocked routing to this ${kind} (${err?.message || name}).`;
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
      throw new Error('This browser does not support the required Web Audio / MediaDevices APIs.');
    }
    if (!isSinkIdSupported()) {
      throw new Error('AudioContext.setSinkId() is not supported in this browser. Use Google Chrome or Microsoft Edge.');
    }
    if (!mic1Id || !out1Id || !mic2Id || !out2Id) {
      throw new Error('Select Mic 1, Output 1, Mic 2, and Output 2 before starting audio routing.');
    }

    try {
      const lane1to2 = await this._createLane({
        direction: '1to2',
        micLabel: 'User 1 Mic',
        outLabel: 'User 2 Earbuds',
        micDeviceId: mic1Id,
        outputDeviceId: out2Id,
      });
      this.lanes.set('1to2', lane1to2);

      const lane2to1 = await this._createLane({
        direction: '2to1',
        micLabel: 'User 2 Mic',
        outLabel: 'User 1 Earbuds',
        micDeviceId: mic2Id,
        outputDeviceId: out1Id,
      });
      this.lanes.set('2to1', lane2to1);

      this._running = true;
      return { lane1to2, lane2to1 };
    } catch (err) {
      await this.stop();
      throw err;
    }
  }

  async _createLane({ direction, micLabel, outLabel, micDeviceId, outputDeviceId }) {
    let stream;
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
      throw new Error(formatLaneError(micLabel, err, 'microphone'));
    }

    const context = new AudioContext({ latencyHint: 'interactive' });

    try {
      await context.setSinkId(outputDeviceId);
    } catch (err) {
      stream.getTracks().forEach((track) => track.stop());
      await context.close().catch(() => {});
      throw new Error(formatLaneError(outLabel, err, 'output earbuds'));
    }

    if (context.state === 'suspended') {
      try {
        await context.resume();
      } catch (err) {
        stream.getTracks().forEach((track) => track.stop());
        await context.close().catch(() => {});
        throw new Error(`${micLabel} -> ${outLabel}: Could not start audio context (${err?.message || err}).`);
      }
    }

    const source = context.createMediaStreamSource(stream);
    const analyser = context.createAnalyser();
    analyser.fftSize = SAMPLE_BUF_SIZE;
    analyser.smoothingTimeConstant = 0.25;

    const gainNode = context.createGain();
    gainNode.gain.value = 0;
    source.connect(analyser);
    analyser.connect(gainNode);
    gainNode.connect(context.destination);

    const timeData = new Uint8Array(analyser.fftSize);
    const audioTrack = stream.getAudioTracks()[0] || null;
    const trackLabel = audioTrack?.label || micLabel;

    if (audioTrack) {
      audioTrack.onended = () => this.onTrackEnded(direction, trackLabel);
    }
    context.onstatechange = () => this.onContextStateChange(direction, context.state);

    return {
      direction,
      micDeviceId,
      outputDeviceId,
      micLabel: trackLabel,
      stream,
      context,
      source,
      analyser,
      gainNode,
      timeData,
    };
  }

  getInputLevel(direction) {
    const lane = this.lanes.get(direction);
    if (!lane || lane.context.state !== 'running') return 0;
    lane.analyser.getByteTimeDomainData(lane.timeData);
    let sumSquares = 0;
    for (let i = 0; i < lane.timeData.length; i += 1) {
      const normalized = (lane.timeData[i] - 128) / 128;
      sumSquares += normalized * normalized;
    }
    const rms = Math.sqrt(sumSquares / lane.timeData.length);
    return Math.min(1, rms * 3.5);
  }

  getDiagnostics() {
    const readLane = (direction) => {
      const lane = this.lanes.get(direction);
      if (!lane) return null;
      const baseMs = typeof lane.context.baseLatency === 'number'
        ? Math.round(lane.context.baseLatency * 1000)
        : null;
      const outMs = typeof lane.context.outputLatency === 'number' && lane.context.outputLatency > 0
        ? Math.round(lane.context.outputLatency * 1000)
        : null;
      return {
        state: lane.context.state,
        sampleRate: lane.context.sampleRate,
        baseLatencyMs: baseMs,
        outputLatencyMs: outMs,
        sinkId: lane.context.sinkId || lane.outputDeviceId,
        muted: lane.gainNode.gain.value < 0.01,
      };
    };
    return { lane1to2: readLane('1to2'), lane2to1: readLane('2to1') };
  }

  async stop() {
    this._running = false;
    const activeLanes = Array.from(this.lanes.values());
    this.lanes.clear();
    await Promise.all(activeLanes.map(async (lane) => {
      try {
        lane.gainNode.gain.cancelScheduledValues(lane.context.currentTime);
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
      } catch {}
      lane.context.onstatechange = null;
      if (lane.context.state !== 'closed') await lane.context.close().catch(() => {});
    }));
  }
}
