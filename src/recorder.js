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
}
