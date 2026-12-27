import { useState } from 'react';
import { useWebRTC } from './hooks/useWebRTC';

export default function App() {
  const [roomInput, setRoomInput] = useState('4829');
  const [activeRoom, setActiveRoom] = useState(null);
  const [mode, setMode] = useState('ptt'); // 'ptt' = Walkie-Talkie, 'call' = Live Call

  const { connected, isTalking, setMic, remoteAudioRef } = useWebRTC(activeRoom);

  const handleJoin = (e) => {
    e.preventDefault();
    const cleaned = roomInput.trim();
    if (!cleaned) return;
    setActiveRoom(cleaned);
  };

  const handleLeave = () => {
    setMic(false);
    setActiveRoom(null);
  };

  const toggleMode = () => {
    const nextMode = mode === 'ptt' ? 'call' : 'ptt';
    setMode(nextMode);
    // Live Call mode mein mic continuous ON, PTT mein default OFF
    setMic(nextMode === 'call');
  };

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 flex flex-col items-center justify-center p-6 select-none">
      {/* Hidden audio element for remote earbuds output */}
      <audio ref={remoteAudioRef} autoPlay playsInline />

      <div className="w-full max-w-sm bg-zinc-900 border border-zinc-800 rounded-3xl p-6 shadow-2xl flex flex-col gap-6">
        {/* Header */}
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-xl font-bold tracking-tight">Local Walkie-Talkie</h1>
            <p className="text-xs text-zinc-400">Same Wi-Fi • WebRTC Audio</p>
          </div>
          <span
            className={`px-3 py-1 rounded-full text-xs font-medium ${
              connected
                ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                : 'bg-zinc-800 text-zinc-400 border border-zinc-700'
            }`}
          >
            {connected ? 'Connected' : activeRoom ? 'Waiting...' : 'Offline'}
          </span>
        </div>

        {!activeRoom ? (
          /* Join Room Screen */
          <form onSubmit={handleJoin} className="flex flex-col gap-4">
            <label className="flex flex-col gap-2">
              <span className="text-sm text-zinc-400">Room Code (dono devices same dalein)</span>
              <input
                type="text"
                value={roomInput}
                onChange={(e) => setRoomInput(e.target.value)}
                placeholder="e.g. 4829"
                className="w-full rounded-xl bg-zinc-950 border border-zinc-700 px-4 py-3 text-lg font-mono tracking-widest text-center focus:outline-none focus:border-emerald-500"
              />
            </label>
            <button
              type="submit"
              className="w-full py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-semibold transition active:scale-95"
            >
              Join Room
            </button>
          </form>
        ) : (
          /* Active Walkie-Talkie / Call Screen */
          <div className="flex flex-col items-center gap-6">
            <div className="w-full flex items-center justify-between text-xs text-zinc-400 bg-zinc-950/60 px-4 py-2 rounded-xl border border-zinc-800">
              <span>
                Room: <strong className="text-zinc-200 font-mono">{activeRoom}</strong>
              </span>
              <button
                onClick={handleLeave}
                className="text-rose-400 hover:text-rose-300 font-medium"
              >
                Leave
              </button>
            </div>

            {/* Mode Switch */}
            <button
              onClick={toggleMode}
              className="w-full py-2.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-sm font-medium border border-zinc-700 transition"
            >
              Mode: {mode === 'ptt' ? 'Push-to-Talk (Walkie)' : 'Live Call (Full-Duplex)'}
            </button>

            {/* Big Talk Button */}
            {mode === 'ptt' ? (
              <button
                onMouseDown={() => setMic(true)}
                onMouseUp={() => setMic(false)}
                onMouseLeave={() => setMic(false)}
                onTouchStart={(e) => {
                  e.preventDefault();
                  setMic(true);
                }}
                onTouchEnd={(e) => {
                  e.preventDefault();
                  setMic(false);
                }}
                onTouchCancel={() => setMic(false)}
                className={`w-48 h-48 rounded-full font-bold text-lg tracking-wide transition-all duration-150 flex flex-col items-center justify-center gap-1 border-4 shadow-lg ${
                  isTalking
                    ? 'bg-emerald-500 text-zinc-950 border-emerald-300 scale-95 shadow-emerald-500/30'
                    : 'bg-zinc-800 text-zinc-100 border-zinc-700 hover:bg-zinc-700'
                }`}
              >
                <span>{isTalking ? 'TALKING...' : 'HOLD TO TALK'}</span>
                <span className="text-xs font-normal opacity-80">
                  {isTalking ? 'Mic ON' : 'Mic Muted'}
                </span>
              </button>
            ) : (
              <button
                onClick={() => setMic(!isTalking)}
                className={`w-48 h-48 rounded-full font-bold text-lg tracking-wide transition-all duration-150 flex flex-col items-center justify-center gap-1 border-4 shadow-lg ${
                  isTalking
                    ? 'bg-emerald-500 text-zinc-950 border-emerald-300 shadow-emerald-500/30'
                    : 'bg-rose-600 text-white border-rose-400 shadow-rose-500/20'
                }`}
              >
                <span>{isTalking ? 'MIC LIVE' : 'MIC MUTED'}</span>
                <span className="text-xs font-normal opacity-90">Tap to toggle</span>
              </button>
            )}

            <p className="text-xs text-zinc-500 text-center">
              Earbuds connect karke rakhein taaki echo na ho.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}