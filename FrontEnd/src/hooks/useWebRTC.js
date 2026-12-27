import { useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';

// Apne laptop ka local IP yahan dalein (ipconfig se milega)
const SERVER_URL = 'https://192.168.1.5:5000';

export function useWebRTC(roomId) {
  const [connected, setConnected] = useState(false);
  const [isTalking, setIsTalking] = useState(false);

  const socketRef = useRef(null);
  const peerRef = useRef(null);
  const localStreamRef = useRef(null);
  const remoteAudioRef = useRef(null);

  useEffect(() => {
    if (!roomId) return;

    let cancelled = false;

    const init = async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        localStreamRef.current = stream;
        stream.getAudioTracks().forEach((track) => {
          track.enabled = false;
        });

        const socket = io(SERVER_URL, {
          transports: ['websocket', 'polling'],
        });
        socketRef.current = socket;

        const peer = new RTCPeerConnection({ iceServers: [] });
        peerRef.current = peer;

        stream.getTracks().forEach((track) => peer.addTrack(track, stream));

        peer.ontrack = (event) => {
          if (remoteAudioRef.current) {
            remoteAudioRef.current.srcObject = event.streams[0];
          }
          setConnected(true);
        };

        peer.onicecandidate = (event) => {
          if (event.candidate) {
            socket.emit('ice-candidate', {
              roomId,
              candidate: event.candidate,
            });
          }
        };

        socket.emit('join-room', roomId);

        socket.on('ready', async () => {
          const offer = await peer.createOffer();
          await peer.setLocalDescription(offer);
          socket.emit('offer', { roomId, offer });
        });

        socket.on('offer', async (offer) => {
          await peer.setRemoteDescription(offer);
          const answer = await peer.createAnswer();
          await peer.setLocalDescription(answer);
          socket.emit('answer', { roomId, answer });
        });

        socket.on('answer', async (answer) => {
          await peer.setRemoteDescription(answer);
        });

        socket.on('ice-candidate', async (candidate) => {
          try {
            await peer.addIceCandidate(candidate);
          } catch (err) {
            console.error('ICE error:', err);
          }
        });
      } catch (err) {
        console.error('Mic/WebRTC init error:', err);
      }
    };

    init();

    return () => {
      cancelled = true;
      localStreamRef.current?.getTracks().forEach((t) => t.stop());
      peerRef.current?.close();
      socketRef.current?.disconnect();
      setConnected(false);
      setIsTalking(false);
    };
  }, [roomId]);

  const setMic = (enabled) => {
    localStreamRef.current?.getAudioTracks().forEach((track) => {
      track.enabled = enabled;
    });
    setIsTalking(enabled);
  };

  return { connected, isTalking, setMic, remoteAudioRef };
}