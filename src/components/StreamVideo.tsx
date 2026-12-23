import { useEffect, type CSSProperties, type RefObject } from 'react';

interface StreamVideoProps {
  videoRef: RefObject<HTMLVideoElement | null>;
  stream: MediaStream | null;
  className?: string;
  style?: CSSProperties;
}

export function StreamVideo({ videoRef, stream, className, style }: StreamVideoProps) {
  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    el.srcObject = stream;
    if (stream) {
      void el.play().catch(() => {});
    }
  }, [videoRef, stream]);

  return <video ref={videoRef} autoPlay playsInline muted className={className} style={style} />;
}
