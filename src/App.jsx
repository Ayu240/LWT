import { useEffect, useRef, useState } from 'react';
import { AudioEngine, isSinkIdSupported, isWebAudioSupported } from './audioEngine.js';
import { createPushToTalkController } from './pushToTalk.js';
import { ConversationRecorder, isRecordingSupported } from './recorder.js';

const emptySelection = { mic1Id: '', out1Id: '', mic2Id: '', out2Id: '' };

function formatDuration(ms) {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function formatBytes(bytes) {
  if (!bytes) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatTimeOfDay(date) {
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function UserPanel({
  user,
  selection,
  setSelection,
  inputs,
  outputs,
  connected,
  status,
  talking,
  receiving,
  meter,
  pttRef,
}) {
  const isOne = user === 1;
  const keyLabel = isOne ? 'A' : 'L';
  const meterPct = Math.round(meter * 100);

  return (
    <section
      className={`transceiver-card transceiver-u${user}`}
      data-talking={talking}
      data-receiving={receiving}
    >
      <div className="transceiver-glow" aria-hidden="true" />

      <header className="transceiver-head">
        <div className="user-identity">
          <div className={`user-avatar user-avatar-${user}`}>
            <span>U{user}</span>
          </div>
          <div>
            <h2>User {user}</h2>
            <p className="user-route-hint">
              TX → User {isOne ? 2 : 1} · Key <kbd>{keyLabel}</kbd>
            </p>
          </div>
        </div>

        <div className="state-chip" data-state={talking ? 'talking' : receiving ? 'receiving' : status.state}>
          <span className="pulse-dot" aria-hidden="true" />
          <span>{talking ? 'Transmitting' : receiving ? 'Receiving' : status.text}</span>
        </div>
      </header>

      <div className="device-stack">
        <div className="select-field">
          <label htmlFor={`mic-${user}`}>
            <span className="field-tag">IN</span> Microphone
          </label>
          <select
            id={`mic-${user}`}
            disabled={connected}
            value={isOne ? selection.mic1Id : selection.mic2Id}
            onChange={(event) =>
              setSelection((old) =>
                isOne ? { ...old, mic1Id: event.target.value } : { ...old, mic2Id: event.target.value }
              )
            }
          >
            {inputs.length === 0 ? (
              <option value="">Scan devices first…</option>
            ) : (
              inputs.map((device) => (
                <option key={device.deviceId} value={device.deviceId}>
                  {device.label || `Microphone ${isOne ? 1 : 2}`}
                </option>
              ))
            )}
          </select>
        </div>

        <div className="select-field">
          <label htmlFor={`out-${user}`}>
            <span className="field-tag">OUT</span> Earbuds Output
          </label>
          <select
            id={`out-${user}`}
            disabled={connected}
            value={isOne ? selection.out1Id : selection.out2Id}
            onChange={(event) =>
              setSelection((old) =>
                isOne ? { ...old, out1Id: event.target.value } : { ...old, out2Id: event.target.value }
              )
            }
          >
            {outputs.length === 0 ? (
              <option value="">Scan devices first…</option>
            ) : (
              outputs.map((device) => (
                <option key={device.deviceId} value={device.deviceId}>
                  {device.label || `Output ${isOne ? 1 : 2}`}
                </option>
              ))
            )}
          </select>
        </div>
      </div>

      <div className="vu-section">
        <div className="vu-meta">
          <span className="vu-label">MIC GAIN</span>
          <span className="vu-db">{meterPct}%</span>
        </div>
        <div className="vu-track" aria-hidden="true">
          <div className="vu-fill" style={{ width: `${meterPct}%` }} />
          <div className="vu-ticks">
            <span />
            <span />
            <span />
            <span />
          </div>
        </div>
      </div>

      <button
        type="button"
        ref={pttRef}
        className="ptt-pad"
        disabled={!connected}
        aria-pressed={talking}
      >
        <span className="ptt-rings" aria-hidden="true">
          <span className="ptt-core" />
        </span>
        <span className="ptt-copy">
          <span className="ptt-main">{talking ? 'LIVE ON AIR' : 'HOLD TO TALK'}</span>
          <span className="ptt-sub">
            Press &amp; hold or use <kbd>{keyLabel}</kbd>
          </span>
        </span>
      </button>
    </section>
  );
}

function ClipPlayer({ clip, index, onDelete, onRename }) {
  const audioRef = useRef(null);
  const [playing, setPlaying] = useState(false);
  const [currentSec, setCurrentSec] = useState(0);
  const [durationSec, setDurationSec] = useState(Math.max(0.1, clip.durationMs / 1000));
  const [editing, setEditing] = useState(false);
  const [draftTitle, setDraftTitle] = useState(
    clip.title || `Comms Session · ${formatTimeOfDay(clip.createdAt)}`
  );

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return undefined;

    const onTimeUpdate = () => setCurrentSec(audio.currentTime || 0);
    const onLoadedMeta = () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        setDurationSec(audio.duration);
      }
    };
    const onEnded = () => {
      setPlaying(false);
      setCurrentSec(0);
    };

    audio.addEventListener('timeupdate', onTimeUpdate);
    audio.addEventListener('loadedmetadata', onLoadedMeta);
    audio.addEventListener('ended', onEnded);

    return () => {
      audio.removeEventListener('timeupdate', onTimeUpdate);
      audio.removeEventListener('loadedmetadata', onLoadedMeta);
      audio.removeEventListener('ended', onEnded);
      audio.pause();
    };
  }, []);

  const togglePlay = async () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (playing) {
      audio.pause();
      setPlaying(false);
    } else {
      try {
        await audio.play();
        setPlaying(true);
      } catch {
        setPlaying(false);
      }
    }
  };

  const handleSeek = (event) => {
    const audio = audioRef.current;
    if (!audio || !durationSec) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
    audio.currentTime = ratio * durationSec;
    setCurrentSec(audio.currentTime);
  };

  const progressPct = durationSec > 0 ? Math.min(100, (currentSec / durationSec) * 100) : 0;
  const u1Count = clip.segments.filter((s) => s.user === 1).length;
  const u2Count = clip.segments.filter((s) => s.user === 2).length;

  const displayTitle = clip.title || `Comms Session · ${formatTimeOfDay(clip.createdAt)}`;

  const commitRename = () => {
    const trimmed = draftTitle.trim();
    if (trimmed) {
      onRename(clip.id, trimmed);
    } else {
      setDraftTitle(displayTitle);
    }
    setEditing(false);
  };

  return (
    <article className="clip-card">
      <audio ref={audioRef} src={clip.url} preload="metadata" />

      <div className="clip-top">
        <div className="clip-title-group">
          <span className="clip-index">#{String(index).padStart(2, '0')}</span>
          <div>
            {editing ? (
              <input
                type="text"
                className="clip-title-input"
                value={draftTitle}
                autoFocus
                maxLength={64}
                onChange={(e) => setDraftTitle(e.target.value)}
                onBlur={commitRename}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') commitRename();
                  if (e.key === 'Escape') {
                    setDraftTitle(displayTitle);
                    setEditing(false);
                  }
                }}
              />
            ) : (
              <button
                type="button"
                className="clip-title-btn"
                title="Click to rename clip"
                onClick={() => {
                  setDraftTitle(displayTitle);
                  setEditing(true);
                }}
              >
                {displayTitle}
              </button>
            )}
            <div className="clip-meta">
              <span>{formatDuration(clip.durationMs)}</span>
              <span>·</span>
              <span>{formatBytes(clip.sizeBytes)}</span>
              <span>·</span>
              <span className="clip-ext">{clip.extension.toUpperCase()}</span>
              {u1Count > 0 && <span className="seg-pill seg-u1">U1 ×{u1Count}</span>}
              {u2Count > 0 && <span className="seg-pill seg-u2">U2 ×{u2Count}</span>}
            </div>
          </div>
        </div>

        <div className="clip-actions">
          <a
            href={clip.url}
            download={`walkie-talkie-${clip.createdAt.toISOString().replace(/[:.]/g, '-')}.${clip.extension}`}
            className="icon-btn"
            title="Download recording"
          >
            Download
          </a>
          <button
            type="button"
            className="icon-btn icon-btn-danger"
            onClick={() => onDelete(clip.id)}
            title="Delete recording"
          >
            Delete
          </button>
        </div>
      </div>

      <div className="clip-player-row">
        <button
          type="button"
          className="play-btn"
          onClick={togglePlay}
          aria-label={playing ? 'Pause recording' : 'Play recording'}
        >
          {playing ? '❚❚' : '▶'}
        </button>

        <div
          className="scrub-bar"
          onClick={handleSeek}
          onKeyDown={(e) => {
            const audio = audioRef.current;
            if (!audio || !durationSec) return;
            if (e.key === 'ArrowRight') {
              e.preventDefault();
              audio.currentTime = Math.min(durationSec, audio.currentTime + 5);
              setCurrentSec(audio.currentTime);
            } else if (e.key === 'ArrowLeft') {
              e.preventDefault();
              audio.currentTime = Math.max(0, audio.currentTime - 5);
              setCurrentSec(audio.currentTime);
            }
          }}
          role="slider"
          aria-label="Playback progress"
          aria-valuemin={0}
          aria-valuemax={Math.round(durationSec)}
          aria-valuenow={Math.round(currentSec)}
          tabIndex={0}
        >
          <div className="scrub-fill" style={{ width: `${progressPct}%` }} />
          {clip.segments.map((seg, idx) => {
            const totalMs = Math.max(clip.durationMs, 1);
            const left = Math.min(100, (seg.startMs / totalMs) * 100);
            const width = Math.max(1.5, ((seg.endMs - seg.startMs) / totalMs) * 100);
            return (
              <span
                key={`${seg.user}-${idx}`}
                className={`scrub-seg scrub-seg-u${seg.user}`}
                style={{ left: `${left}%`, width: `${Math.min(100 - left, width)}%` }}
              />
            );
          })}
        </div>

        <span className="clip-clock">
          {formatDuration(currentSec * 1000)} / {formatDuration(durationSec * 1000)}
        </span>
      </div>
    </article>
  );
}

export default function App() {
  const engineRef = useRef(null);
  const pttRef = useRef(null);
  const recorderRef = useRef(null);
  const ptt1Ref = useRef(null);
  const ptt2Ref = useRef(null);
  const meterFrameRef = useRef(null);
  const diagTimerRef = useRef(null);
  const recTimerRef = useRef(null);
  const hasScannedRef = useRef(false);

  const [inputs, setInputs] = useState([]);
  const [outputs, setOutputs] = useState([]);
  const [selection, setSelection] = useState(emptySelection);
  const [connected, setConnected] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [globalStatus, setGlobalStatus] = useState({ state: 'idle', text: 'Standby' });
  const [status1, setStatus1] = useState({ state: 'idle', text: 'Idle' });
  const [status2, setStatus2] = useState({ state: 'idle', text: 'Idle' });
  const [talking1, setTalking1] = useState(false);
  const [talking2, setTalking2] = useState(false);
  const [meter1, setMeter1] = useState(0);
  const [meter2, setMeter2] = useState(0);
  const [banner, setBanner] = useState(null);
  const [compatVisible, setCompatVisible] = useState(false);
  const [toolbarHint, setToolbarHint] = useState(
    'Pair both Bluetooth earbuds in OS settings, then scan devices to begin.'
  );
  const [diag, setDiag] = useState({ lane1to2: null, lane2to1: null });

  // Recording system state
  const [recState, setRecState] = useState('idle'); // 'idle' | 'recording' | 'paused'
  const [recElapsedMs, setRecElapsedMs] = useState(0);
  const [autoRecord, setAutoRecord] = useState(false);
  const [recordings, setRecordings] = useState([]);
  const recordingsRef = useRef([]);

  useEffect(() => {
    recordingsRef.current = recordings;
  }, [recordings]);

  const showMessage = (text, tone = 'info', kind = '') => setBanner({ text, tone, kind });

  const hideMessage = (kind) => {
    setBanner((old) => (kind && old?.kind !== kind ? old : null));
  };

  const validateDuplicates = (value = selection) => {
    if (engineRef.current?.isRunning()) return;
    const warnings = [];
    if (value.mic1Id && value.mic2Id && value.mic1Id === value.mic2Id) {
      warnings.push('both users share the same microphone');
    }
    if (value.out1Id && value.out2Id && value.out1Id === value.out2Id) {
      warnings.push('both users share the same output earbuds');
    }
    if (warnings.length) {
      showMessage(
        `Heads up: ${warnings.join(' and ')}. Pick separate earbuds for User 1 and User 2.`,
        'warn',
        'duplicate'
      );
    } else {
      hideMessage('duplicate');
    }
  };

  useEffect(() => {
    const recorder = new ConversationRecorder();
    recorderRef.current = recorder;

    const engine = new AudioEngine({
      onTrackEnded: (direction, label) => {
        pttRef.current?.releaseAll();
        if (direction === '1to2') setStatus1({ state: 'error', text: 'Disconnected' });
        else setStatus2({ state: 'error', text: 'Disconnected' });
        setGlobalStatus({ state: 'warn', text: 'Device lost' });
        showMessage(
          `User ${direction === '1to2' ? 1 : 2}'s microphone (${label}) disconnected. Reconnect earbuds and re-scan.`,
          'warn',
          'disconnect'
        );
      },
      onContextStateChange: () => refreshDiagnostics(),
    });
    engineRef.current = engine;

    pttRef.current = createPushToTalkController({
      audioEngine: engine,
      onStateChange: (direction, isTalking) => {
        const userNum = direction === '1to2' ? 1 : 2;
        if (direction === '1to2') setTalking1(isTalking);
        else setTalking2(isTalking);
        recorderRef.current?.markSpeaker(userNum, isTalking);
      },
    });

    const sinkSupported = isSinkIdSupported();
    const audioSupported = isWebAudioSupported();
    setCompatVisible(!audioSupported || !sinkSupported);
    if (!audioSupported) setGlobalStatus({ state: 'error', text: 'Unsupported' });

    return () => {
      recorder.dispose();
      engine.stop();
      stopLoops();
      stopRecTimer();
      recordingsRef.current.forEach((clip) => URL.revokeObjectURL(clip.url));
    };
  }, []);

  useEffect(() => {
    if (!pttRef.current || !ptt1Ref.current || !ptt2Ref.current) return undefined;
    const clean1 = pttRef.current.bindButton(ptt1Ref.current, '1to2');
    const clean2 = pttRef.current.bindButton(ptt2Ref.current, '2to1');
    const cleanKeyboard = pttRef.current.bindKeyboard({ '1to2': 'KeyA', '2to1': 'KeyL' });
    const onBlur = () => pttRef.current.releaseAll();
    const onVisibility = () => {
      if (document.hidden) pttRef.current.releaseAll();
    };
    window.addEventListener('blur', onBlur);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      clean1();
      clean2();
      cleanKeyboard();
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  useEffect(() => {
    validateDuplicates(selection);
  }, [selection]);

  function refreshDiagnostics() {
    setDiag(engineRef.current?.getDiagnostics() || { lane1to2: null, lane2to1: null });
  }

  function stopLoops() {
    if (meterFrameRef.current !== null) cancelAnimationFrame(meterFrameRef.current);
    if (diagTimerRef.current !== null) clearInterval(diagTimerRef.current);
  }

  function startLoops() {
    stopLoops();
    const tick = () => {
      if (!engineRef.current?.isRunning()) return;
      setMeter1(engineRef.current.getInputLevel('1to2'));
      setMeter2(engineRef.current.getInputLevel('2to1'));
      meterFrameRef.current = requestAnimationFrame(tick);
    };
    meterFrameRef.current = requestAnimationFrame(tick);
    refreshDiagnostics();
    diagTimerRef.current = window.setInterval(refreshDiagnostics, 1000);
  }

  function startRecTimer() {
    stopRecTimer();
    recTimerRef.current = window.setInterval(() => {
      if (recorderRef.current) {
        setRecElapsedMs(recorderRef.current.getElapsedMs());
      }
    }, 200);
  }

  function stopRecTimer() {
    if (recTimerRef.current !== null) {
      clearInterval(recTimerRef.current);
      recTimerRef.current = null;
    }
  }

  async function startRecording() {
    if (!isRecordingSupported()) {
      showMessage('Recording is not supported in this browser (MediaRecorder unavailable).', 'error');
      return;
    }
    const streams = engineRef.current?.getRecordingStreams();
    if (!streams) {
      showMessage('Start Audio Routing before starting a recording.', 'warn');
      return;
    }
    try {
      await recorderRef.current.start(streams);
      setRecState('recording');
      setRecElapsedMs(0);
      startRecTimer();
    } catch (err) {
      showMessage(`Could not start recording: ${err?.message || err}`, 'error');
    }
  }

  function togglePauseRecording() {
    if (!recorderRef.current) return;
    if (recState === 'recording') {
      recorderRef.current.pause();
      setRecState('paused');
      setRecElapsedMs(recorderRef.current.getElapsedMs());
    } else if (recState === 'paused') {
      recorderRef.current.resume();
      setRecState('recording');
    }
  }

  async function stopRecording() {
    if (!recorderRef.current || recState === 'idle') return;
    stopRecTimer();
    const clip = await recorderRef.current.stop();
    setRecState('idle');
    setRecElapsedMs(0);
    if (clip) {
      setRecordings((prev) => [clip, ...prev]);
    }
  }

  function renameRecording(id, title) {
    setRecordings((prev) =>
      prev.map((item) => (item.id === id ? { ...item, title } : item))
    );
  }

  function deleteRecording(id) {
    setRecordings((prev) => {
      const target = prev.find((item) => item.id === id);
      if (target) URL.revokeObjectURL(target.url);
      return prev.filter((item) => item.id !== id);
    });
  }

  function clearAllRecordings() {
    recordings.forEach((item) => URL.revokeObjectURL(item.url));
    setRecordings([]);
  }

  async function enumerateDevices({ silent = false } = {}) {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const inputDevices = devices.filter((device) => device.kind === 'audioinput');
    const outputDevices = devices.filter((device) => device.kind === 'audiooutput');
    const hasLabels = inputDevices.some((d) => d.label) || outputDevices.some((d) => d.label);
    if (!hasLabels && silent) return;

    hasScannedRef.current = hasLabels;
    setInputs(inputDevices);
    setOutputs(outputDevices);
    setSelection((old) => {
      const next = { ...old };
      const realInputs = inputDevices.filter((d) => d.deviceId !== 'default' && d.deviceId !== 'communications');
      const realOutputs = outputDevices.filter((d) => d.deviceId !== 'default' && d.deviceId !== 'communications');
      const inputPool = realInputs.length >= 2 ? realInputs : inputDevices;
      const outputPool = realOutputs.length >= 2 ? realOutputs : outputDevices;
      const choose = (oldId, pool, index) =>
        inputDevices.some((d) => d.deviceId === oldId) || outputDevices.some((d) => d.deviceId === oldId)
          ? oldId
          : pool[index]?.deviceId || pool[0]?.deviceId || '';
      next.mic1Id = choose(old.mic1Id, inputPool, 0);
      next.mic2Id = choose(old.mic2Id, inputPool, 1);
      next.out1Id = choose(old.out1Id, outputPool, 0);
      next.out2Id = choose(old.out2Id, outputPool, 1);
      return next;
    });

    if (!silent) {
      if (inputDevices.length === 0 || outputDevices.length === 0) {
        showMessage('No microphones or outputs found. Pair Bluetooth earbuds in OS settings and scan again.', 'warn');
      } else {
        setToolbarHint('Assign Mic & Output for both users, then click Start Routing.');
        if (inputDevices.length < 2 || outputDevices.length < 2) {
          showMessage(
            `Detected ${inputDevices.length} mic(s) and ${outputDevices.length} output(s). Pair a second headset for dual-user mode.`,
            'info'
          );
        } else {
          hideMessage();
        }
      }
    }
  }

  async function handleScan() {
    if (!isWebAudioSupported()) {
      showMessage('Your browser does not support Web Audio / MediaDevices. Use Chrome or Edge.', 'error');
      return;
    }
    setScanning(true);
    let dummyStream = null;
    try {
      dummyStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    } catch (err) {
      const name = err?.name || '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        showMessage('Microphone permission denied. Allow mic access in browser settings and retry.', 'error');
      } else if (name === 'NotFoundError') {
        showMessage('No microphone found. Pair your earbuds or plug in a mic, then try again.', 'error');
      } else {
        showMessage(`Could not access microphone: ${err?.message || name}`, 'error');
      }
      setScanning(false);
      return;
    } finally {
      dummyStream?.getTracks().forEach((track) => track.stop());
    }

    try {
      await enumerateDevices();
    } catch (err) {
      showMessage(`Could not list audio devices: ${err?.message || err}`, 'error');
    } finally {
      setScanning(false);
    }
  }

  async function handleToggle() {
    if (connected) {
      if (recState !== 'idle') {
        await stopRecording();
      }
      pttRef.current?.releaseAll();
      stopLoops();
      await engineRef.current.stop();
      setConnected(false);
      setTalking1(false);
      setTalking2(false);
      setMeter1(0);
      setMeter2(0);
      setStatus1({ state: 'idle', text: 'Idle' });
      setStatus2({ state: 'idle', text: 'Idle' });
      setGlobalStatus({ state: 'idle', text: 'Standby' });
      setToolbarHint('Routing stopped. Adjust devices or click Start Routing to reconnect.');
      setDiag({ lane1to2: null, lane2to1: null });
      return;
    }

    hideMessage();
    setConnecting(true);
    try {
      await engineRef.current.start(selection);
      setConnected(true);
      setStatus1({ state: 'ready', text: 'Muted' });
      setStatus2({ state: 'ready', text: 'Muted' });
      setGlobalStatus({ state: 'live', text: 'Link Active' });
      setToolbarHint('Hold A (User 1) or L (User 2) to transmit. Both mics start muted.');
      startLoops();
      if (autoRecord) {
        await startRecording();
      }
    } catch (err) {
      setConnected(false);
      setStatus1({ state: 'error', text: 'Error' });
      setStatus2({ state: 'error', text: 'Error' });
      setGlobalStatus({ state: 'error', text: 'Link Error' });
      showMessage(err?.message || 'Failed to start audio routing.', 'error');
    } finally {
      setConnecting(false);
    }
  }

  useEffect(() => {
    if (navigator.mediaDevices && typeof navigator.mediaDevices.addEventListener === 'function') {
      const handler = () => {
        if (hasScannedRef.current) enumerateDevices({ silent: true }).catch(() => {});
      };
      navigator.mediaDevices.addEventListener('devicechange', handler);
      enumerateDevices({ silent: true }).catch(() => {});
      return () => navigator.mediaDevices.removeEventListener('devicechange', handler);
    }
    return undefined;
  }, []);

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.repeat || event.ctrlKey || event.altKey || event.metaKey) return;
      if (event.code !== 'KeyR') return;
      const target = event.target;
      if (
        target instanceof Element &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.hasAttribute('contenteditable'))
      ) {
        return;
      }
      if (!connected) return;
      event.preventDefault();
      if (recState === 'idle') {
        startRecording();
      } else {
        stopRecording();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [connected, recState]);

  const formatLane = (info) => {
    if (!info) return 'Not started';
    const rate = (info.sampleRate / 1000).toFixed(1).replace(/\.0$/, '');
    const parts = [];
    if (info.baseLatencyMs != null) parts.push(`${info.baseLatencyMs}ms base`);
    if (info.outputLatencyMs != null) parts.push(`${info.outputLatencyMs}ms out`);
    return `${info.state} · ${rate} kHz${parts.length ? ` · ${parts.join(' / ')}` : ''}`;
  };

  const ready = inputs.length > 0 && outputs.length > 0;
  const sinkSupported = isSinkIdSupported();
  const recSupported = isRecordingSupported();

  return (
    <div className="console-shell">
      <header className="command-bar">
        <div className="brand-lockup">
          <div className="brand-emblem" aria-hidden="true">
            <span />
            <span />
            <span />
            <span />
          </div>
          <div>
            <h1>DUAL-LINK COMMS</h1>
            <p className="brand-sub">Two-Way Bluetooth Walkie-Talkie &amp; Session Recorder</p>
          </div>
        </div>

        <div className="command-badges">
          {recState !== 'idle' && (
            <div className="rec-pill" data-state={recState}>
              <span className="rec-dot" aria-hidden="true" />
              <span>{recState === 'paused' ? 'PAUSED' : 'REC'}</span>
              <span className="rec-time">{formatDuration(recElapsedMs)}</span>
            </div>
          )}
          <div className="link-pill" data-state={globalStatus.state}>
            <span className="pulse-dot" aria-hidden="true" />
            <span>{globalStatus.text}</span>
          </div>
        </div>
      </header>

      {compatVisible && (
        <div className="alert-strip alert-error" role="alert">
          <strong>Unsupported browser:</strong>
          <span>
            Requires <code>AudioContext.setSinkId()</code>. Open in <strong>Google Chrome</strong> or{' '}
            <strong>Microsoft Edge</strong>.
          </span>
        </div>
      )}

      {banner && (
        <div className={`alert-strip alert-${banner.tone}`} role="status" aria-live="polite">
          <span>{banner.text}</span>
          <button type="button" className="alert-close" aria-label="Dismiss message" onClick={() => setBanner(null)}>
            ×
          </button>
        </div>
      )}

      <section className="setup-dock" aria-label="Audio setup controls">
        <div className="dock-left">
          <button
            type="button"
            className="btn btn-ghost"
            disabled={scanning || !isWebAudioSupported()}
            onClick={handleScan}
          >
            <span className="step-num">01</span>
            <span>{scanning ? 'Scanning…' : 'Scan Devices'}</span>
          </button>

          <button
            type="button"
            className={`btn ${connected ? 'btn-stop' : 'btn-launch'}`}
            disabled={connecting || (!connected && !ready)}
            onClick={handleToggle}
          >
            <span className="step-num">02</span>
            <span>{connecting ? 'Connecting…' : connected ? 'Stop Routing' : 'Start Routing'}</span>
          </button>

          <label className="auto-rec-toggle" title="Automatically start recording when audio routing connects">
            <input
              type="checkbox"
              checked={autoRecord}
              onChange={(e) => setAutoRecord(e.target.checked)}
              disabled={!recSupported}
            />
            <span className="toggle-track" aria-hidden="true" />
            <span>Auto-record</span>
          </label>
        </div>

        <p className="dock-hint">{toolbarHint}</p>
      </section>

      <section className="signal-bridge" aria-label="Live cross-routing status">
        <div className="bridge-lane bridge-u1" data-active={talking1}>
          <span className="bridge-node">U1 MIC</span>
          <span className="bridge-wire" />
          <span className="bridge-badge">{talking1 ? 'TX LIVE' : 'MUTED'}</span>
          <span className="bridge-wire" />
          <span className="bridge-node">U2 BUDS</span>
        </div>

        <div className="bridge-lane bridge-u2" data-active={talking2}>
          <span className="bridge-node">U2 MIC</span>
          <span className="bridge-wire" />
          <span className="bridge-badge">{talking2 ? 'TX LIVE' : 'MUTED'}</span>
          <span className="bridge-wire" />
          <span className="bridge-node">U1 BUDS</span>
        </div>
      </section>

      <main className="transceiver-grid">
        <UserPanel
          user={1}
          selection={selection}
          setSelection={setSelection}
          inputs={inputs}
          outputs={outputs}
          connected={connected}
          status={status1}
          talking={talking1}
          receiving={talking2}
          meter={meter1}
          pttRef={ptt1Ref}
        />
        <UserPanel
          user={2}
          selection={selection}
          setSelection={setSelection}
          inputs={inputs}
          outputs={outputs}
          connected={connected}
          status={status2}
          talking={talking2}
          receiving={talking1}
          meter={meter2}
          pttRef={ptt2Ref}
        />
      </main>

      <section className="recorder-studio" aria-label="Conversation Recording System">
        <div className="studio-header">
          <div className="studio-title-wrap">
            <div className="studio-icon" data-recording={recState === 'recording'} aria-hidden="true">
              <span />
            </div>
            <div>
              <h3>Recording Studio</h3>
              <p className="studio-sub">
                Captures both User 1 &amp; User 2 PTT transmissions into a single downloadable audio log.
              </p>
            </div>
          </div>

          <div className="studio-readout">
            <div className="speaker-monitor" data-speaker={talking1 ? '1' : talking2 ? '2' : 'none'}>
              {talking1 ? 'Recording User 1' : talking2 ? 'Recording User 2' : recState === 'recording' ? 'Listening (Standby)' : recState === 'paused' ? 'Paused' : 'Ready'}
            </div>
            <div className="studio-timer">{formatDuration(recElapsedMs)}</div>
          </div>
        </div>

        <div className="studio-controls">
          {recState === 'idle' ? (
            <button
              type="button"
              className="btn btn-rec"
              disabled={!connected || !recSupported}
              onClick={startRecording}
            >
              <span className="rec-circle" aria-hidden="true" />
              <span>Start Recording</span>
              <kbd>R</kbd>
            </button>
          ) : (
            <>
              <button type="button" className="btn btn-ghost" onClick={togglePauseRecording}>
                {recState === 'paused' ? 'Resume' : 'Pause'}
              </button>
              <button type="button" className="btn btn-stop" onClick={stopRecording}>
                Stop &amp; Save Clip
              </button>
            </>
          )}

          {recordings.length > 0 && (
            <button type="button" className="btn btn-text-danger" onClick={clearAllRecordings}>
              Clear Vault ({recordings.length})
            </button>
          )}
        </div>

        <div className="vault-list">
          {recordings.length === 0 ? (
            <div className="vault-empty">
              <span>No recordings yet.</span>
              <span className="vault-empty-sub">
                {connected
                  ? 'Click "Start Recording" above to capture your walkie-talkie conversation.'
                  : 'Connect your earbuds and click Start Routing to enable recording.'}
              </span>
            </div>
          ) : (
            recordings.map((clip, idx) => (
              <ClipPlayer
                key={clip.id}
                clip={clip}
                index={recordings.length - idx}
                onDelete={deleteRecording}
                onRename={renameRecording}
              />
            ))
          )}
        </div>
      </section>

      <details className="diag-drawer">
        <summary>
          <span>Hardware &amp; Bluetooth Diagnostics</span>
          <span className="diag-chip">
            {inputs.length} mic{inputs.length === 1 ? '' : 's'} · {outputs.length} out{outputs.length === 1 ? '' : 's'}
          </span>
        </summary>
        <div className="diag-content">
          <div className="diag-grid">
            <div className="diag-cell">
              <span className="diag-label">Lane 1 → 2</span>
              <span className="diag-value" data-ok={diag.lane1to2?.state === 'running'}>
                {formatLane(diag.lane1to2)}
              </span>
            </div>
            <div className="diag-cell">
              <span className="diag-label">Lane 2 → 1</span>
              <span className="diag-value" data-ok={diag.lane2to1?.state === 'running'}>
                {formatLane(diag.lane2to1)}
              </span>
            </div>
            <div className="diag-cell">
              <span className="diag-label">setSinkId()</span>
              <span className="diag-value" data-ok={sinkSupported}>
                {sinkSupported ? 'Supported' : 'Unsupported'}
              </span>
            </div>
            <div className="diag-cell">
              <span className="diag-label">MediaRecorder</span>
              <span className="diag-value" data-ok={recSupported}>
                {recSupported ? 'Supported' : 'Unsupported'}
              </span>
            </div>
          </div>
          <ul className="diag-tips">
            <li>Verify both earbuds stay connected while both mic meters respond in real time.</li>
            <li>If Windows/macOS splits an earbud into Stereo and Hands-Free, choose <strong>Hands-Free</strong> if audio drops during mic capture.</li>
            <li>If lag spikes occur on one built-in Bluetooth radio, add a second USB Bluetooth dongle.</li>
          </ul>
        </div>
      </details>

      <footer className="console-footer">
        100% local in-browser Web Audio · Zero backend · Recordings stay on your device
      </footer>
    </div>
  );
}
