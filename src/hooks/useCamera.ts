import { useCallback, useEffect, useRef, useState } from 'react';

export type CameraStatus = 'idle' | 'starting' | 'active' | 'error';

export interface VideoDeviceOption {
  deviceId: string;
  label: string;
}

export function useMediaStreamSource() {
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [status, setStatus] = useState<CameraStatus>('idle');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [devices, setDevices] = useState<VideoDeviceOption[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const streamRef = useRef<MediaStream | null>(null);

  const refreshDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const list = await navigator.mediaDevices.enumerateDevices();
      const videoInputs = list
        .filter((d) => d.kind === 'videoinput')
        .map((d, idx) => ({
          deviceId: d.deviceId,
          label: d.label || `Kamera ${idx + 1}`,
        }));
      setDevices(videoInputs);
    } catch {
      // Ignore permission-restricted device list errors
    }
  }, []);

  const stopStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    setStream(null);
    setStatus('idle');
    setErrorMessage(null);
  }, []);

  const startCamera = useCallback(
    async (deviceId?: string) => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setStatus('error');
        setErrorMessage('Browser tidak mendukung akses kamera. Kamu tetap bisa unggah foto.');
        return null;
      }

      setStatus('starting');
      setErrorMessage(null);

      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
      }

      try {
        const videoConstraint: MediaTrackConstraints = deviceId
          ? { deviceId: { exact: deviceId }, width: { ideal: 1280 }, height: { ideal: 960 } }
          : { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 960 } };

        const media = await navigator.mediaDevices.getUserMedia({
          video: videoConstraint,
          audio: false,
        });

        streamRef.current = media;
        setStream(media);
        setStatus('active');

        const activeTrack = media.getVideoTracks()[0];
        const trackDeviceId = activeTrack?.getSettings()?.deviceId;
        if (trackDeviceId) setSelectedDeviceId(trackDeviceId);

        await refreshDevices();
        return media;
      } catch (err) {
        setStatus('error');
        const name = err instanceof Error ? err.name : '';
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          setErrorMessage('Izin kamera ditolak. Izinkan akses kamera atau unggah foto.');
        } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
          setErrorMessage('Kamera tidak ditemukan. Kamu tetap bisa unggah foto.');
        } else {
          setErrorMessage('Kamera sedang dipakai aplikasi lain atau tidak tersedia.');
        }
        return null;
      }
    },
    [refreshDevices]
  );

  const startScreenCapture = useCallback(async () => {
    if (!navigator.mediaDevices?.getDisplayMedia) {
      setStatus('error');
      setErrorMessage('Browser ini tidak mendukung tangkap layar jendela panggilan.');
      return null;
    }

    setStatus('starting');
    setErrorMessage(null);

    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }

    try {
      const media = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: 24 } },
        audio: false,
      });

      const track = media.getVideoTracks()[0];
      if (track) {
        track.onended = () => {
          streamRef.current = null;
          setStream(null);
          setStatus('idle');
        };
      }

      streamRef.current = media;
      setStream(media);
      setStatus('active');
      return media;
    } catch {
      setStatus('idle');
      setErrorMessage('Tangkap layar dibatalkan.');
      return null;
    }
  }, []);

  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
      }
    };
  }, []);

  return {
    stream,
    status,
    errorMessage,
    devices,
    selectedDeviceId,
    startCamera,
    startScreenCapture,
    stopStream,
  };
}
