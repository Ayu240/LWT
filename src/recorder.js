const MIME_CANDIDATES = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/ogg;codecs=opus',
  'audio/mp4',
];

export function isRecordingSupported() {
  return Boolean(
    typeof window !== 'undefined' &&
      typeof window.MediaRecorder !== 'undefined' &&
      (window.AudioContext || window.webkitAudioContext)
  );
}

function pickMimeType() {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return '';
  }
  return MIME_CANDIDATES.find((type) => MediaRecorder.isTypeSupported(type)) || '';
}

function extensionFromMime(mimeType) {
  if (!mimeType) return 'webm';
  if (mimeType.includes('ogg')) return 'ogg';
  if (mimeType.includes('mp4')) return 'm4a';
  return 'webm';
}

export class ConversationRecorder {
  constructor() {
    this.mixContext = null;
    this.mixDestination = null;
    this.sources = [];
    this.mediaRecorder = null;
    this.chunks = [];
    this.state = 'idle'; // 'idle' | 'recording' | 'paused'
    this.startedAt = 0;
    this.pausedAt = 0;
    this.accumulatedPauseMs = 0;
    this.mimeType = '';
    this.segments = [];
    this.activeSegment = null;
  }

  getState() {
    return this.state;
  }

  getElapsedMs() {
    if (this.state === 'idle' || !this.startedAt) return 0;
    const now = this.state === 'paused' ? this.pausedAt : performance.now();
    return Math.max(0, Math.round(now - this.startedAt - this.accumulatedPauseMs));
  }

  async start({ stream1to2, stream2to1 }) {
    if (!isRecordingSupported()) {
      throw new Error('MediaRecorder is not supported in this browser.');
    }
    if (!stream1to2 || !stream2to1) {
      throw new Error('Start audio routing before starting a recording.');
    }

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    this.mixContext = new AudioCtx({ latencyHint: 'interactive' });
    if (this.mixContext.state === 'suspended') {
      await this.mixContext.resume();
    }

    this.mixDestination = this.mixContext.createMediaStreamDestination();
    const src1 = this.mixContext.createMediaStreamSource(stream1to2);
    const src2 = this.mixContext.createMediaStreamSource(stream2to1);
    src1.connect(this.mixDestination);
    src2.connect(this.mixDestination);
    this.sources = [src1, src2];

    this.mimeType = pickMimeType();
    const options = this.mimeType ? { mimeType: this.mimeType } : undefined;
    this.mediaRecorder = new MediaRecorder(this.mixDestination.stream, options);
    this.chunks = [];
    this.segments = [];
    this.activeSegment = null;

    this.mediaRecorder.ondataavailable = (event) => {
      if (event.data && event.data.size > 0) {
        this.chunks.push(event.data);
      }
    };

    this.startedAt = performance.now();
    this.pausedAt = 0;
    this.accumulatedPauseMs = 0;
    this.state = 'recording';
    this.mediaRecorder.start(250);
  }

  pause() {
    if (this.state !== 'recording' || !this.mediaRecorder) return;
    if (this.mediaRecorder.state === 'recording' && typeof this.mediaRecorder.pause === 'function') {
      this.mediaRecorder.pause();
    }
    this.pausedAt = performance.now();
    this.state = 'paused';
  }

  resume() {
    if (this.state !== 'paused' || !this.mediaRecorder) return;
    if (this.pausedAt) {
      this.accumulatedPauseMs += performance.now() - this.pausedAt;
      this.pausedAt = 0;
    }
    if (this.mediaRecorder.state === 'paused' && typeof this.mediaRecorder.resume === 'function') {
      this.mediaRecorder.resume();
    }
    this.state = 'recording';
  }
}
