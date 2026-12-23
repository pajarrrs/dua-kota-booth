import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  captureGradedDataUrl,
  loadImageElement,
  renderPrintedPhotostrip,
  sampleSourceLighting,
} from './canvas/renderPhotostrip';
import { ControlRail } from './components/ControlRail';
import { PrintedStripPanel } from './components/PrintedStripPanel';
import { TopBar } from './components/TopBar';
import { ViewfinderStage } from './components/ViewfinderStage';
import {
  clamp,
  computeHarmonyAdjustment,
  DEFAULT_ADJUSTMENTS,
  type FrameLightingStats,
} from './domain/colorPipeline';
import { computeStripGeometry, STRIP_LAYOUTS } from './domain/stripLayout';
import { CITY_PRESETS, detectLocalCityProfile } from './domain/timezone';
import type {
  BoothMode,
  CapturedPair,
  CityProfile,
  GuideModeId,
  NaturalFilterId,
  PaperToneId,
  StripLayoutId,
  ToneAdjustments,
  TurnSessionPayload,
} from './domain/types';
import { useMediaStreamSource } from './hooks/useCamera';
import { LiveRoomClient, type LiveConnectionState } from './services/roomClient';

function createEmptyFrames(count: number): CapturedPair[] {
  return Array.from({ length: count }, (_, index) => ({
    index,
    leftDataUrl: null,
    rightDataUrl: null,
  }));
}

function generateInitialRoomCode(): string {
  const words = ['TEMU', 'KOTA', 'SENJA', 'PAGI', 'MALAM', 'DUA'];
  const word = words[Math.floor(Math.random() * words.length)];
  const digits = String(1000 + Math.floor(Math.random() * 8999));
  return `${word}-${digits}`;
}

async function readAndResizeImageFile(file: File, maxEdge = 1280): Promise<string> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadImageElement(objectUrl);
    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;
    const scale = Math.min(1, maxEdge / Math.max(width, height));
    const targetW = Math.max(1, Math.round(width * scale));
    const targetH = Math.max(1, Math.round(height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return '';
    ctx.drawImage(img, 0, 0, targetW, targetH);
    return canvas.toDataURL('image/jpeg', 0.92);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function App() {
  const [mode, setMode] = useState<BoothMode>('solo');
  const [turnRole, setTurnRole] = useState<'sender' | 'recipient'>('sender');
  const [layoutId, setLayoutId] = useState<StripLayoutId>('strip-4');
  const [paperToneId, setPaperToneId] = useState<PaperToneId>('kertas-hangat');
  const [seamlessCenter, setSeamlessCenter] = useState(false);
  const [guideMode, setGuideMode] = useState<GuideModeId>('eye-level');
  const [timerSeconds, setTimerSeconds] = useState<0 | 3 | 5>(3);

  const [filterId, setFilterId] = useState<NaturalFilterId>('cahaya-pagi');
  const [adjustments, setAdjustments] = useState<ToneAdjustments>(DEFAULT_ADJUSTMENTS);
  const [selfToneOffset, setSelfToneOffset] = useState<{ exposure: number; warmth: number }>({
    exposure: 0,
    warmth: 0,
  });
  const [matchStatusText, setMatchStatusText] = useState<string | null>(null);

  const effectiveSelfAdjustments = useMemo<ToneAdjustments>(
    () => ({
      ...adjustments,
      exposure: clamp(adjustments.exposure + selfToneOffset.exposure, -25, 25),
      warmth: clamp(adjustments.warmth + selfToneOffset.warmth, -25, 25),
    }),
    [adjustments, selfToneOffset]
  );

  const [leftCity, setLeftCity] = useState<CityProfile>(() => detectLocalCityProfile());
  const [rightCity, setRightCity] = useState<CityProfile>(() => {
    const local = detectLocalCityProfile();
    return local.label === 'Tokyo' ? CITY_PRESETS[0] : CITY_PRESETS[8]; // Tokyo default partner
  });
  const [note, setNote] = useState('');
  const [now, setNow] = useState(() => new Date());

  const [mirrorSelf, setMirrorSelf] = useState(true);
  const [frames, setFrames] = useState<CapturedPair[]>(() =>
    createEmptyFrames(STRIP_LAYOUTS['strip-4'].frameCount)
  );
  const [rawFrames, setRawFrames] = useState<CapturedPair[]>(() =>
    createEmptyFrames(STRIP_LAYOUTS['strip-4'].frameCount)
  );
  const [activeFrameIndex, setActiveFrameIndex] = useState(0);

  const [selfUploadedPhotos, setSelfUploadedPhotos] = useState<string[]>([]);
  const [partnerUploadedPhotos, setPartnerUploadedPhotos] = useState<string[]>([]);

  const [countdownValue, setCountdownValue] = useState<number | null>(null);
  const [isCapturingSequence, setIsCapturingSequence] = useState(false);
  const [flashActive, setFlashActive] = useState(false);

  const [roomCode, setRoomCode] = useState(() => generateInitialRoomCode());
  const [liveState, setLiveState] = useState<LiveConnectionState>('disconnected');
  const [liveMessage, setLiveMessage] = useState<string | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [partnerPreviewUrl, setPartnerPreviewUrl] = useState<string | null>(null);
  const [mobileTab, setMobileTab] = useState<'camera' | 'controls' | 'strip'>('camera');

  const selfCamera = useMediaStreamSource();
  const partnerScreen = useMediaStreamSource();

  const selfVideoRef = useRef<HTMLVideoElement | null>(null);
  const partnerVideoRef = useRef<HTMLVideoElement | null>(null);
  const roomClientRef = useRef<LiveRoomClient | null>(null);
  const captureSequenceCancelRef = useRef(false);
  const captureFrameRef = useRef<(slotIndex: number, fromRemoteTrigger?: boolean) => Promise<void>>(
    async () => {}
  );
  const totalFramesRef = useRef(STRIP_LAYOUTS['strip-4'].frameCount);
  const remoteWatchdogRef = useRef<number | null>(null);
  const autoJoinRoomRef = useRef<string | null>(null);

  const totalFrames = STRIP_LAYOUTS[layoutId].frameCount;
  totalFramesRef.current = totalFrames;

  // Update city clocks every 15 seconds
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 15000);
    return () => window.clearInterval(id);
  }, []);

  // Keep frame slots aligned when layout changes
  const handleLayoutChange = useCallback((nextLayout: StripLayoutId) => {
    const count = STRIP_LAYOUTS[nextLayout].frameCount;
    setLayoutId(nextLayout);
    setFrames((prev) =>
      Array.from({ length: count }, (_, idx) => ({
        index: idx,
        leftDataUrl: prev[idx]?.leftDataUrl ?? null,
        rightDataUrl: prev[idx]?.rightDataUrl ?? null,
      }))
    );
    setRawFrames((prev) =>
      Array.from({ length: count }, (_, idx) => ({
        index: idx,
        leftDataUrl: prev[idx]?.leftDataUrl ?? null,
        rightDataUrl: prev[idx]?.rightDataUrl ?? null,
      }))
    );
    setActiveFrameIndex((prevIdx) => Math.min(prevIdx, count - 1));
  }, []);

  const applyTurnPayload = useCallback(
    (payload: TurnSessionPayload, notice?: string) => {
      const count = STRIP_LAYOUTS[payload.layoutId]?.frameCount ?? 4;
      setMode('turn');
      setTurnRole('recipient');
      setLayoutId(payload.layoutId);
      setPaperToneId(payload.paperToneId);
      setFilterId(payload.filterId);
      setSeamlessCenter(Boolean(payload.seamlessCenter));
      setNote(payload.note || '');
      if (payload.senderCity) {
        setLeftCity(payload.senderCity);
      }
      const nextFrames = Array.from({ length: count }, (_, idx) => ({
        index: idx,
        leftDataUrl: payload.frames[idx] ?? null,
        rightDataUrl: null,
      }));
      setFrames(nextFrames);
      setRawFrames(createEmptyFrames(count));
      setActiveFrameIndex(0);
      if (notice) {
        setMatchStatusText(notice);
      }
    },
    []
  );

  // Check URL params (?giliran= or ?ruang=) on initial load
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const turnId = params.get('giliran');
    const roomParam = params.get('ruang');

    if (turnId) {
      fetch(`/api/sessions/${encodeURIComponent(turnId)}`)
        .then(async (res) => {
          if (!res.ok) throw new Error('Sesi giliran tidak ditemukan.');
          return (await res.json()) as TurnSessionPayload;
        })
        .then((payload) => {
          applyTurnPayload(
            payload,
            `Sesi giliran dari ${payload.senderCity?.label || 'pasangan'} dimuat`
          );
        })
        .catch(() => {
          setMode('turn');
          setTurnRole('recipient');
          setMatchStatusText('Tautan giliran tidak ditemukan atau sudah kedaluwarsa.');
        });
    } else if (roomParam) {
      const normalized = roomParam.trim().toUpperCase();
      setMode('live');
      setRoomCode(normalized);
      autoJoinRoomRef.current = normalized;
    }
  }, [applyTurnPayload]);

  const getSlotDimensions = useCallback(
    (index: number) => {
      const geometry = computeStripGeometry(layoutId, seamlessCenter);
      const target = geometry[index] ?? geometry[0];
      const baseHeight = Math.max(720, Math.round(target.leftRect.height * 1.35));
      const ratio = target.leftRect.width / Math.max(1, target.leftRect.height);
      return {
        width: Math.max(480, Math.round(baseHeight * ratio)),
        height: baseHeight,
      };
    },
    [layoutId, seamlessCenter]
  );

  // Capture a single frame slot from live sources or uploaded photos
  const captureFrameAt = useCallback(
    async (slotIndex: number, fromRemoteTrigger = false) => {
      const { width, height } = getSlotDimensions(slotIndex);

      const triggerFlash = () => {
        setFlashActive(true);
        window.setTimeout(() => setFlashActive(false), 160);
      };

      const resolveSelfSource = async (): Promise<HTMLVideoElement | HTMLImageElement | null> => {
        if (selfCamera.stream && selfVideoRef.current && selfVideoRef.current.readyState >= 2) {
          return selfVideoRef.current;
        }
        const uploadedUrl = selfUploadedPhotos[slotIndex] ?? selfUploadedPhotos[0];
        if (uploadedUrl) {
          return loadImageElement(uploadedUrl).catch(() => null);
        }
        return null;
      };

      const resolvePartnerSource = async (): Promise<HTMLVideoElement | HTMLImageElement | null> => {
        const activeStream = mode === 'live' ? remoteStream : partnerScreen.stream;
        if (activeStream && partnerVideoRef.current && partnerVideoRef.current.readyState >= 2) {
          return partnerVideoRef.current;
        }
        if (mode === 'live' && partnerPreviewUrl) {
          return loadImageElement(partnerPreviewUrl).catch(() => null);
        }
        if (mode === 'solo') {
          const uploadedUrl = partnerUploadedPhotos[slotIndex] ?? partnerUploadedPhotos[0];
          if (uploadedUrl) {
            return loadImageElement(uploadedUrl).catch(() => null);
          }
        }
        return null;
      };

      const selfSrc = await resolveSelfSource();
      const shouldMirror = Boolean(selfCamera.stream && mirrorSelf);

      let rawSelfUrl: string | null = null;
      let gradedSelfUrl: string | null = null;
      if (selfSrc) {
        rawSelfUrl = captureGradedDataUrl(selfSrc, width, height, {
          filterId: 'asli',
          adjustments: { exposure: 0, warmth: 0, softness: 0, grain: 0 },
          mirror: shouldMirror,
          seed: slotIndex + 10,
        });
        gradedSelfUrl = captureGradedDataUrl(selfSrc, width, height, {
          filterId,
          adjustments: effectiveSelfAdjustments,
          mirror: shouldMirror,
          seed: slotIndex + 10,
        });
      }

      if (mode === 'turn' && turnRole === 'sender') {
        if (!gradedSelfUrl) return;
        triggerFlash();
        setRawFrames((prev) =>
          prev.map((item, idx) => (idx === slotIndex ? { ...item, leftDataUrl: rawSelfUrl } : item))
        );
        setFrames((prev) =>
          prev.map((item, idx) =>
            idx === slotIndex ? { ...item, leftDataUrl: gradedSelfUrl } : item
          )
        );
        return;
      }

      if (mode === 'turn' && turnRole === 'recipient') {
        if (!gradedSelfUrl) return;
        triggerFlash();
        setRawFrames((prev) =>
          prev.map((item, idx) =>
            idx === slotIndex ? { ...item, rightDataUrl: rawSelfUrl } : item
          )
        );
        setFrames((prev) =>
          prev.map((item, idx) =>
            idx === slotIndex ? { ...item, rightDataUrl: gradedSelfUrl } : item
          )
        );
        return;
      }

      if (mode === 'live') {
        triggerFlash();
        if (gradedSelfUrl) {
          setRawFrames((prev) =>
            prev.map((item, idx) =>
              idx === slotIndex ? { ...item, leftDataUrl: rawSelfUrl } : item
            )
          );
          setFrames((prev) =>
            prev.map((item, idx) =>
              idx === slotIndex ? { ...item, leftDataUrl: gradedSelfUrl } : item
            )
          );
          roomClientRef.current?.sendCapturedFrame(slotIndex, gradedSelfUrl);
        }

        // Fallback backup capture from remote WebRTC video element if partner has not sent sync-frame yet
        if (!fromRemoteTrigger || remoteStream) {
          const partnerSrc = await resolvePartnerSource();
          if (partnerSrc) {
            const gradedPartnerBackup = captureGradedDataUrl(partnerSrc, width, height, {
              filterId,
              adjustments,
              mirror: false,
              seed: slotIndex + 50,
            });
            setFrames((prev) =>
              prev.map((item, idx) =>
                idx === slotIndex && !item.rightDataUrl
                  ? { ...item, rightDataUrl: gradedPartnerBackup }
                  : item
              )
            );
          }
        }
        return;
      }

      // Solo mode: capture both left and right if available
      const partnerSrc = await resolvePartnerSource();
      let rawPartnerUrl: string | null = null;
      let gradedPartnerUrl: string | null = null;
      if (partnerSrc) {
        rawPartnerUrl = captureGradedDataUrl(partnerSrc, width, height, {
          filterId: 'asli',
          adjustments: { exposure: 0, warmth: 0, softness: 0, grain: 0 },
          mirror: false,
          seed: slotIndex + 50,
        });
        gradedPartnerUrl = captureGradedDataUrl(partnerSrc, width, height, {
          filterId,
          adjustments,
          mirror: false,
          seed: slotIndex + 50,
        });
      }

      if (!gradedSelfUrl && !gradedPartnerUrl) return;
      triggerFlash();

      setRawFrames((prev) =>
        prev.map((item, idx) =>
          idx === slotIndex
            ? {
                ...item,
                leftDataUrl: rawSelfUrl ?? item.leftDataUrl,
                rightDataUrl: rawPartnerUrl ?? item.rightDataUrl,
              }
            : item
        )
      );
      setFrames((prev) =>
        prev.map((item, idx) =>
          idx === slotIndex
            ? {
                ...item,
                leftDataUrl: gradedSelfUrl ?? item.leftDataUrl,
                rightDataUrl: gradedPartnerUrl ?? item.rightDataUrl,
              }
            : item
        )
      );
    },
    [
      adjustments,
      effectiveSelfAdjustments,
      filterId,
      getSlotDimensions,
      mirrorSelf,
      mode,
      partnerPreviewUrl,
      partnerScreen.stream,
      partnerUploadedPhotos,
      remoteStream,
      selfCamera.stream,
      selfUploadedPhotos,
      turnRole,
    ]
  );

  // Re-grade locally captured raw frames smoothly when filter or adjustments change
  useEffect(() => {
    const hasAnyRaw = rawFrames.some((f) => Boolean(f.leftDataUrl) || Boolean(f.rightDataUrl));
    if (!hasAnyRaw) return;

    const timer = window.setTimeout(async () => {
      const updated = await Promise.all(
        rawFrames.map(async (rawPair, idx) => {
          const current = frames[idx];
          if (!rawPair.leftDataUrl && !rawPair.rightDataUrl) {
            return current;
          }
          const { width, height } = getSlotDimensions(idx);
          const leftAdjustments =
            mode === 'turn' && turnRole === 'recipient' ? adjustments : effectiveSelfAdjustments;
          const rightAdjustments =
            mode === 'turn' && turnRole === 'recipient' ? effectiveSelfAdjustments : adjustments;

          const nextLeft = rawPair.leftDataUrl
            ? await loadImageElement(rawPair.leftDataUrl)
                .then((img) =>
                  captureGradedDataUrl(img, width, height, {
                    filterId,
                    adjustments: leftAdjustments,
                    mirror: false,
                    seed: idx + 10,
                  })
                )
                .catch(() => current?.leftDataUrl ?? null)
            : (current?.leftDataUrl ?? null);

          const nextRight = rawPair.rightDataUrl
            ? await loadImageElement(rawPair.rightDataUrl)
                .then((img) =>
                  captureGradedDataUrl(img, width, height, {
                    filterId,
                    adjustments: rightAdjustments,
                    mirror: false,
                    seed: idx + 50,
                  })
                )
                .catch(() => current?.rightDataUrl ?? null)
            : (current?.rightDataUrl ?? null);

          return { index: idx, leftDataUrl: nextLeft, rightDataUrl: nextRight };
        })
      );
      setFrames(updated);
    }, 180);

    return () => window.clearTimeout(timer);
    // Intentionally depend on rawFrames, filterId, and adjustments only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rawFrames, filterId, adjustments, effectiveSelfAdjustments]);

  const runCountdown = useCallback(
    (seconds: number, slotIndex: number, shouldSync: boolean): Promise<boolean> => {
      const emitSnapAndLeadIn = (resolve: (ok: boolean) => void) => {
        if (shouldSync) {
          roomClientRef.current?.sendCountdownEvent({ phase: 'snap', frameIndex: slotIndex });
          // Small lead-in equal to typical WSS one-way transit so both devices snap together
          window.setTimeout(() => resolve(true), 70);
        } else {
          resolve(true);
        }
      };

      if (seconds <= 0) {
        return new Promise((resolve) => emitSnapAndLeadIn(resolve));
      }

      return new Promise((resolve) => {
        let remaining = seconds;
        setCountdownValue(remaining);
        if (shouldSync) {
          roomClientRef.current?.sendCountdownEvent({
            phase: 'tick',
            frameIndex: slotIndex,
            value: remaining,
          });
        }

        const tick = window.setInterval(() => {
          if (captureSequenceCancelRef.current) {
            window.clearInterval(tick);
            setCountdownValue(null);
            resolve(false);
            return;
          }
          remaining -= 1;
          if (remaining <= 0) {
            window.clearInterval(tick);
            setCountdownValue(null);
            emitSnapAndLeadIn(resolve);
          } else {
            setCountdownValue(remaining);
            if (shouldSync) {
              roomClientRef.current?.sendCountdownEvent({
                phase: 'tick',
                frameIndex: slotIndex,
                value: remaining,
              });
            }
          }
        }, 1000);
      });
    },
    []
  );

  const handleCaptureSingleFrame = useCallback(
    async (targetIndex = activeFrameIndex) => {
      if (isCapturingSequence) return;
      captureSequenceCancelRef.current = false;
      setIsCapturingSequence(true);

      const shouldSync = mode === 'live' && liveState === 'connected';
      const completed = await runCountdown(timerSeconds, targetIndex, shouldSync);

      if (completed) {
        await captureFrameAt(targetIndex, false);
        setActiveFrameIndex((prev) => (prev + 1 < totalFrames ? prev + 1 : prev));
        if (shouldSync) {
          roomClientRef.current?.sendCountdownEvent({ phase: 'done', frameIndex: targetIndex });
        }
      } else if (shouldSync) {
        roomClientRef.current?.sendCountdownEvent({ phase: 'cancel', frameIndex: targetIndex });
      }
      setIsCapturingSequence(false);
    },
    [
      activeFrameIndex,
      captureFrameAt,
      isCapturingSequence,
      liveState,
      mode,
      runCountdown,
      timerSeconds,
      totalFrames,
    ]
  );

  const handleCaptureAllFrames = useCallback(async () => {
    if (isCapturingSequence) return;
    captureSequenceCancelRef.current = false;
    setIsCapturingSequence(true);

    const shouldSync = mode === 'live' && liveState === 'connected';

    for (let i = 0; i < totalFrames; i += 1) {
      if (captureSequenceCancelRef.current) break;
      setActiveFrameIndex(i);
      const waitSec = i === 0 ? timerSeconds : Math.max(2, timerSeconds);
      const completed = await runCountdown(waitSec, i, shouldSync);
      if (!completed) break;
      await captureFrameAt(i, false);
      if (i < totalFrames - 1 && !captureSequenceCancelRef.current) {
        await new Promise((r) => window.setTimeout(r, 350));
      }
    }

    if (shouldSync) {
      roomClientRef.current?.sendCountdownEvent({
        phase: captureSequenceCancelRef.current ? 'cancel' : 'done',
        frameIndex: totalFrames - 1,
      });
    }
    setIsCapturingSequence(false);
  }, [captureFrameAt, isCapturingSequence, liveState, mode, runCountdown, timerSeconds, totalFrames]);

  captureFrameRef.current = captureFrameAt;

  // Live WebSocket / WSS + WebRTC Room initialization
  useEffect(() => {
    const resetRemoteWatchdog = (active: boolean) => {
      if (remoteWatchdogRef.current !== null) {
        window.clearTimeout(remoteWatchdogRef.current);
        remoteWatchdogRef.current = null;
      }
      if (active) {
        remoteWatchdogRef.current = window.setTimeout(() => {
          setCountdownValue(null);
          setIsCapturingSequence(false);
        }, 12000);
      }
    };

    const client = new LiveRoomClient({
      getLocalVideoElement: () => selfVideoRef.current,
      onConnectionChange: (state, info) => {
        setLiveState(state);
        setLiveMessage(info ?? null);
        if (state !== 'connected') {
          resetRemoteWatchdog(false);
          setCountdownValue(null);
          setIsCapturingSequence(false);
        }
      },
      onRemoteStream: (stream) => {
        setRemoteStream(stream);
      },
      onPartnerPreview: (dataUrl) => {
        setPartnerPreviewUrl(dataUrl);
      },
      onPartnerProfile: (city) => {
        setRightCity(city);
      },
      onConfigSync: (config) => {
        handleLayoutChange(config.layoutId);
        setPaperToneId(config.paperToneId);
        setFilterId(config.filterId);
        setSeamlessCenter(config.seamlessCenter);
        if (
          config.timerSeconds === 0 ||
          config.timerSeconds === 3 ||
          config.timerSeconds === 5
        ) {
          setTimerSeconds(config.timerSeconds);
        }
      },
      onSyncedCountdown: (event) => {
        if (event.phase === 'tick') {
          resetRemoteWatchdog(true);
          setIsCapturingSequence(true);
          setActiveFrameIndex(event.frameIndex);
          setCountdownValue(event.value ?? null);
        } else if (event.phase === 'snap') {
          resetRemoteWatchdog(true);
          setIsCapturingSequence(true);
          setActiveFrameIndex(event.frameIndex);
          setCountdownValue(null);
          void captureFrameRef.current(event.frameIndex, true);
        } else if (event.phase === 'done' || event.phase === 'cancel') {
          resetRemoteWatchdog(false);
          setCountdownValue(null);
          setIsCapturingSequence(false);
          if (event.phase === 'done') {
            setActiveFrameIndex((prev) =>
              event.frameIndex + 1 < totalFramesRef.current ? event.frameIndex + 1 : prev
            );
          }
        }
      },
      onPartnerCapturedFrame: (frameIndex, dataUrl) => {
        setFrames((prev) =>
          prev.map((item, idx) => (idx === frameIndex ? { ...item, rightDataUrl: dataUrl } : item))
        );
      },
      onPartnerRetake: (frameIndex) => {
        setFrames((prev) =>
          prev.map((item, idx) => (idx === frameIndex ? { ...item, rightDataUrl: null } : item))
        );
      },
    });
    roomClientRef.current = client;

    if (autoJoinRoomRef.current) {
      const code = autoJoinRoomRef.current;
      autoJoinRoomRef.current = null;
      if (selfCamera.status === 'idle' && selfUploadedPhotos.length === 0) {
        void selfCamera.startCamera();
      }
      client.connect(code, leftCity, selfCamera.stream);
    }

    return () => {
      client.disconnect();
    };
    // Register client callbacks once; dynamic capture handlers use latest refs
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Forward local camera stream updates into active LiveRoomClient
  useEffect(() => {
    if (mode === 'live') {
      void roomClientRef.current?.attachLocalStream(selfCamera.stream);
    }
  }, [mode, selfCamera.stream]);

  // Lighting harmony analysis
  const canMatchLighting = useMemo(() => {
    if (mode === 'turn' && turnRole === 'recipient') {
      return Boolean(frames[activeFrameIndex]?.leftDataUrl) &&
        (Boolean(selfCamera.stream) || selfUploadedPhotos.length > 0);
    }
    const hasPartnerVisual =
      Boolean(remoteStream) ||
      Boolean(partnerScreen.stream) ||
      partnerUploadedPhotos.length > 0;
    const hasSelfVisual = Boolean(selfCamera.stream) || selfUploadedPhotos.length > 0;
    return hasPartnerVisual && hasSelfVisual;
  }, [
    activeFrameIndex,
    frames,
    mode,
    partnerScreen.stream,
    partnerUploadedPhotos.length,
    remoteStream,
    selfCamera.stream,
    selfUploadedPhotos.length,
    turnRole,
  ]);

  const handleMatchPartnerLighting = useCallback(async () => {
    const sampleSelf = async (): Promise<FrameLightingStats | null> => {
      if (selfCamera.stream && selfVideoRef.current && selfVideoRef.current.readyState >= 2) {
        return sampleSourceLighting(selfVideoRef.current);
      }
      const url = selfUploadedPhotos[activeFrameIndex] ?? selfUploadedPhotos[0];
      if (url) {
        const img = await loadImageElement(url).catch(() => null);
        return img ? sampleSourceLighting(img) : null;
      }
      return null;
    };

    const samplePartner = async (): Promise<FrameLightingStats | null> => {
      if (mode === 'turn' && turnRole === 'recipient') {
        const lockedLeft = frames[activeFrameIndex]?.leftDataUrl;
        if (lockedLeft) {
          const img = await loadImageElement(lockedLeft).catch(() => null);
          return img ? sampleSourceLighting(img) : null;
        }
      }
      const stream = mode === 'live' ? remoteStream : partnerScreen.stream;
      if (stream && partnerVideoRef.current && partnerVideoRef.current.readyState >= 2) {
        return sampleSourceLighting(partnerVideoRef.current);
      }
      const url = partnerUploadedPhotos[activeFrameIndex] ?? partnerUploadedPhotos[0];
      if (url) {
        const img = await loadImageElement(url).catch(() => null);
        return img ? sampleSourceLighting(img) : null;
      }
      return null;
    };

    const [selfStats, partnerStats] = await Promise.all([sampleSelf(), samplePartner()]);
    if (!selfStats || !partnerStats) {
      setMatchStatusText('Nyalakan kamera atau unggah kedua foto untuk menyamakan cahaya.');
      return;
    }

    const delta = computeHarmonyAdjustment(partnerStats, selfStats);
    setSelfToneOffset({
      exposure: delta.exposure,
      warmth: delta.warmth,
    });
    const expLabel = delta.exposure >= 0 ? `+${delta.exposure}` : String(delta.exposure);
    const warmLabel = delta.warmth >= 0 ? `+${delta.warmth}` : String(delta.warmth);
    setMatchStatusText(`Sisi kamu diselaraskan: Paparan ${expLabel}, Kehangatan ${warmLabel}.`);
  }, [
    activeFrameIndex,
    frames,
    mode,
    partnerScreen.stream,
    partnerUploadedPhotos,
    remoteStream,
    selfCamera.stream,
    selfUploadedPhotos,
    turnRole,
  ]);

  const handleUploadSelfPhotos = async (fileList: FileList) => {
    const files = Array.from(fileList).slice(0, 4);
    const urls = await Promise.all(files.map((f) => readAndResizeImageFile(f)));
    const valid = urls.filter(Boolean);
    if (valid.length > 0) {
      selfCamera.stopStream();
      setSelfUploadedPhotos(valid);
    }
  };

  const handleUploadPartnerPhotos = async (fileList: FileList) => {
    const files = Array.from(fileList).slice(0, 4);
    const urls = await Promise.all(files.map((f) => readAndResizeImageFile(f)));
    const valid = urls.filter(Boolean);
    if (valid.length > 0) {
      partnerScreen.stopStream();
      setPartnerUploadedPhotos(valid);
    }
  };

  const handleDownloadPng = async () => {
    const canvas = await renderPrintedPhotostrip({
      layoutId,
      paperToneId,
      seamlessCenter,
      frames,
      leftCity,
      rightCity,
      note,
      captureDate: now,
    });
    const link = document.createElement('a');
    link.download = `dua-kota-${layoutId}.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
  };

  const handleCopyImage = async () => {
    if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') {
      return false;
    }
    const canvas = await renderPrintedPhotostrip({
      layoutId,
      paperToneId,
      seamlessCenter,
      frames,
      leftCity,
      rightCity,
      note,
      captureDate: now,
    });
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/png')
    );
    if (!blob) return false;
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      return true;
    } catch {
      return false;
    }
  };

  const buildTurnPayload = (): TurnSessionPayload => ({
    version: 1,
    layoutId,
    paperToneId,
    filterId,
    seamlessCenter,
    note,
    senderCity: leftCity,
    senderAdjustments: adjustments,
    frames: frames.map((f) => f.leftDataUrl),
  });

  const handleShareTurnLink = async () => {
    try {
      const res = await fetch('/api/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildTurnPayload()),
      });
      if (!res.ok) {
        return { url: null, error: 'Gagal menyimpan sesi ke server lokal.' };
      }
      const data = (await res.json()) as { id: string };
      const url = `${window.location.origin}/?giliran=${data.id}`;
      return { url };
    } catch {
      return {
        url: null,
        error: 'Server tidak terjangkau. Gunakan Unduh berkas .ldrbooth sebagai gantinya.',
      };
    }
  };

  const handleDownloadTurnFile = () => {
    const payload = buildTurnPayload();
    const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `giliran-${leftCity.label.toLowerCase().replace(/\s+/g, '-')}.ldrbooth`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleImportTurnFile = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as TurnSessionPayload;
      if (!parsed || !Array.isArray(parsed.frames)) {
        setMatchStatusText('Format berkas .ldrbooth tidak dikenali.');
        return;
      }
      applyTurnPayload(
        parsed,
        `Berkas giliran dari ${parsed.senderCity?.label || 'pasangan'} dimuat`
      );
    } catch {
      setMatchStatusText('Gagal membaca berkas .ldrbooth.');
    }
  };

  const handleSwapSides = () => {
    const prevLeft = leftCity;
    setLeftCity(rightCity);
    setRightCity(prevLeft);
    setFrames((prev) =>
      prev.map((item) => ({
        ...item,
        leftDataUrl: item.rightDataUrl,
        rightDataUrl: item.leftDataUrl,
      }))
    );
    setRawFrames((prev) =>
      prev.map((item) => ({
        ...item,
        leftDataUrl: item.rightDataUrl,
        rightDataUrl: item.leftDataUrl,
      }))
    );
  };

  const handleModeChange = (nextMode: BoothMode) => {
    if (nextMode !== 'live' && liveState !== 'disconnected') {
      roomClientRef.current?.disconnect();
    }
    if (
      nextMode === 'live' &&
      selfCamera.status === 'idle' &&
      selfUploadedPhotos.length === 0
    ) {
      void selfCamera.startCamera();
    }
    setMode(nextMode);
  };

  const handleResetFrames = () => {
    captureSequenceCancelRef.current = true;
    setIsCapturingSequence(false);
    setCountdownValue(null);
    if (mode === 'live' && liveState === 'connected') {
      roomClientRef.current?.sendCountdownEvent({ phase: 'cancel', frameIndex: activeFrameIndex });
    }
    setFrames(createEmptyFrames(totalFrames));
    setRawFrames(createEmptyFrames(totalFrames));
    setActiveFrameIndex(0);
  };

  const capturedFrameCount = frames.filter(
    (f) => Boolean(f.leftDataUrl) || Boolean(f.rightDataUrl)
  ).length;

  return (
    <div className="flex min-h-screen flex-col bg-[var(--bg-page)] text-[var(--text-primary)] lg:h-screen lg:overflow-hidden">
      <TopBar
        mode={mode}
        onModeChange={handleModeChange}
        leftCity={leftCity}
        rightCity={rightCity}
        now={now}
        capturedCount={capturedFrameCount}
        totalCount={totalFrames}
        onDownloadPng={handleDownloadPng}
      />

      {/* Mobile Studio Section Tabs (< lg) */}
      <div className="grid grid-cols-3 gap-1 border-b border-[var(--hairline)] bg-[var(--bg-card)] px-3 py-2 lg:hidden">
        <button
          type="button"
          onClick={() => setMobileTab('camera')}
          className={`h-8 rounded-[6px] text-[12px] font-medium transition-colors ${
            mobileTab === 'camera'
              ? 'bg-[var(--bg-raised)] text-[var(--text-primary)]'
              : 'text-[var(--text-muted)]'
          }`}
        >
          Kamera
        </button>
        <button
          type="button"
          onClick={() => setMobileTab('controls')}
          className={`h-8 rounded-[6px] text-[12px] font-medium transition-colors ${
            mobileTab === 'controls'
              ? 'bg-[var(--bg-raised)] text-[var(--text-primary)]'
              : 'text-[var(--text-muted)]'
          }`}
        >
          Filter & Ruang
        </button>
        <button
          type="button"
          onClick={() => setMobileTab('strip')}
          className={`h-8 rounded-[6px] text-[12px] font-medium transition-colors ${
            mobileTab === 'strip'
              ? 'bg-[var(--bg-raised)] text-[var(--text-primary)]'
              : 'text-[var(--text-muted)]'
          }`}
        >
          Hasil ({capturedFrameCount}/{totalFrames})
        </button>
      </div>

      <div className="flex flex-1 flex-col lg:min-h-0 lg:flex-row">
        <div className={`${mobileTab === 'controls' ? 'flex' : 'hidden'} lg:flex lg:min-h-0`}>
          <ControlRail
          mode={mode}
          turnRole={turnRole}
          onTurnRoleChange={setTurnRole}
          cameraStatus={selfCamera.status}
          cameraError={selfCamera.errorMessage}
          devices={selfCamera.devices}
          selectedDeviceId={selfCamera.selectedDeviceId}
          onStartCamera={(id) => {
            void selfCamera.startCamera(id);
          }}
          onStopCamera={selfCamera.stopStream}
          mirrorSelf={mirrorSelf}
          onToggleMirror={() => setMirrorSelf((m) => !m)}
          onUploadSelfPhotos={handleUploadSelfPhotos}
          onUploadPartnerPhotos={handleUploadPartnerPhotos}
          partnerStreamStatus={partnerScreen.status}
          onStartPartnerScreenCapture={() => {
            void partnerScreen.startScreenCapture();
          }}
          onStopPartnerScreenCapture={partnerScreen.stopStream}
          onImportTurnFile={handleImportTurnFile}
          roomCode={roomCode}
          onRoomCodeChange={setRoomCode}
          liveState={liveState}
          liveMessage={liveMessage}
          onJoinRoom={() => {
            if (selfCamera.status === 'idle' && selfUploadedPhotos.length === 0) {
              void selfCamera.startCamera();
            }
            roomClientRef.current?.connect(roomCode, leftCity, selfCamera.stream);
          }}
          onLeaveRoom={() => {
            roomClientRef.current?.disconnect();
          }}
          onCopyRoomLink={() => {
            const url = `${window.location.origin}/?ruang=${encodeURIComponent(roomCode)}`;
            navigator.clipboard?.writeText(url).catch(() => {});
            setLiveMessage('Tautan ruang disalin ke papan klip.');
          }}
          filterId={filterId}
          onFilterChange={(nextFilter) => {
            setFilterId(nextFilter);
            if (mode === 'live' && liveState === 'connected') {
              roomClientRef.current?.sendConfig({
                layoutId,
                paperToneId,
                filterId: nextFilter,
                seamlessCenter,
                timerSeconds,
              });
            }
          }}
          adjustments={adjustments}
          onAdjustmentsChange={setAdjustments}
          onResetAdjustments={() => {
            setAdjustments(DEFAULT_ADJUSTMENTS);
            setSelfToneOffset({ exposure: 0, warmth: 0 });
            setMatchStatusText(null);
          }}
          onMatchPartnerLighting={handleMatchPartnerLighting}
          canMatchLighting={canMatchLighting}
          matchStatusText={matchStatusText}
          layoutId={layoutId}
          onLayoutChange={(nextLayout) => {
            handleLayoutChange(nextLayout);
            if (mode === 'live' && liveState === 'connected') {
              roomClientRef.current?.sendConfig({
                layoutId: nextLayout,
                paperToneId,
                filterId,
                seamlessCenter,
                timerSeconds,
              });
            }
          }}
          paperToneId={paperToneId}
          onPaperToneChange={(nextTone) => {
            setPaperToneId(nextTone);
            if (mode === 'live' && liveState === 'connected') {
              roomClientRef.current?.sendConfig({
                layoutId,
                paperToneId: nextTone,
                filterId,
                seamlessCenter,
                timerSeconds,
              });
            }
          }}
          seamlessCenter={seamlessCenter}
          onToggleSeamlessCenter={() => {
            setSeamlessCenter((prev) => {
              const next = !prev;
              if (mode === 'live' && liveState === 'connected') {
                roomClientRef.current?.sendConfig({
                  layoutId,
                  paperToneId,
                  filterId,
                  seamlessCenter: next,
                  timerSeconds,
                });
              }
              return next;
            });
          }}
          leftCity={leftCity}
          rightCity={rightCity}
          onLeftCityChange={(city) => {
            setLeftCity(city);
            if (mode === 'live' && liveState === 'connected') {
              roomClientRef.current?.sendProfile(city);
            }
          }}
          onRightCityChange={setRightCity}
          note={note}
          onNoteChange={setNote}
          />
        </div>

        <div
          className={`${mobileTab === 'camera' ? 'flex' : 'hidden'} flex-1 flex-col lg:flex lg:min-h-0`}
        >
          {mode === 'live' && (
            <div className="flex flex-wrap items-center gap-2 border-b border-[var(--hairline)] bg-[var(--bg-card)] px-3 py-2.5 lg:hidden">
              <input
                type="text"
                value={roomCode}
                onChange={(e) => setRoomCode(e.target.value.toUpperCase())}
                placeholder="Kode ruang"
                aria-label="Kode ruang live"
                className="h-8 min-w-0 flex-1 rounded-[6px] border border-[var(--hairline)] bg-[var(--bg-deep)] px-2.5 font-mono-tabular text-[12px] text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
              />
              {liveState === 'waiting' || liveState === 'connected' || liveState === 'connecting' ? (
                <>
                  <button
                    type="button"
                    onClick={() => roomClientRef.current?.disconnect()}
                    className="h-8 rounded-[6px] border border-[var(--hairline)] bg-[var(--bg-raised)] px-3 text-[12px] font-medium text-[var(--text-primary)]"
                  >
                    Keluar
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const url = `${window.location.origin}/?ruang=${encodeURIComponent(roomCode)}`;
                      navigator.clipboard?.writeText(url).catch(() => {});
                      setLiveMessage('Tautan ruang disalin ke papan klip.');
                    }}
                    className="h-8 rounded-[6px] border border-[var(--hairline)] bg-[var(--bg-deep)] px-2.5 text-[12px] text-[var(--text-secondary)]"
                  >
                    Salin
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    if (selfCamera.status === 'idle' && selfUploadedPhotos.length === 0) {
                      void selfCamera.startCamera();
                    }
                    roomClientRef.current?.connect(roomCode, leftCity, selfCamera.stream);
                  }}
                  className="h-8 rounded-[6px] bg-[var(--accent)] px-3 text-[12px] font-medium text-[#161513]"
                >
                  Masuk ruang
                </button>
              )}
              <div className="flex w-full items-center gap-2 text-[11px] text-[var(--text-muted)]">
                <span
                  className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                    liveState === 'connected'
                      ? 'bg-[var(--positive)]'
                      : liveState === 'waiting'
                        ? 'bg-[var(--accent)]'
                        : liveState === 'error'
                          ? 'bg-[var(--negative)]'
                          : 'bg-[var(--text-muted)]/40'
                  }`}
                />
                <span>
                  {liveState === 'connected'
                    ? 'Pasangan terhubung'
                    : liveState === 'waiting'
                      ? `Menunggu pasangan masuk kode ${roomCode}`
                      : liveState === 'connecting'
                        ? 'Menghubungkan ruang...'
                        : liveMessage || 'Masukkan kode yang sama dengan pasangan'}
                </span>
              </div>
            </div>
          )}

          <ViewfinderStage
            mode={mode}
            turnRole={turnRole}
            selfStream={selfCamera.stream}
            partnerStream={mode === 'live' ? remoteStream : partnerScreen.stream}
            partnerPreviewUrl={mode === 'live' ? partnerPreviewUrl : null}
            selfVideoRef={selfVideoRef}
          partnerVideoRef={partnerVideoRef}
          selfUploadedPhotos={selfUploadedPhotos}
          partnerUploadedPhotos={partnerUploadedPhotos}
          frames={frames}
          activeFrameIndex={activeFrameIndex}
          totalFrames={totalFrames}
          mirrorSelf={mirrorSelf}
          seamlessCenter={seamlessCenter}
          filterId={filterId}
          selfAdjustments={effectiveSelfAdjustments}
          partnerAdjustments={adjustments}
          guideMode={guideMode}
          onGuideModeChange={setGuideMode}
          timerSeconds={timerSeconds}
          onTimerSecondsChange={(nextSec) => {
            setTimerSeconds(nextSec);
            if (mode === 'live' && liveState === 'connected') {
              roomClientRef.current?.sendConfig({
                layoutId,
                paperToneId,
                filterId,
                seamlessCenter,
                timerSeconds: nextSec,
              });
            }
          }}
          countdownValue={countdownValue}
          isCapturingSequence={isCapturingSequence}
          flashActive={flashActive}
          leftCity={leftCity}
          rightCity={rightCity}
          now={now}
          liveState={liveState}
          roomCode={roomCode}
          onStartCamera={() => {
            void selfCamera.startCamera();
          }}
          onUploadSelfPhotos={handleUploadSelfPhotos}
          onUploadPartnerPhotos={handleUploadPartnerPhotos}
          onStartPartnerScreenCapture={() => {
            void partnerScreen.startScreenCapture();
          }}
          onSwapSides={handleSwapSides}
          onCaptureSingleFrame={() => {
            void handleCaptureSingleFrame();
          }}
          onCaptureAllFrames={() => {
            void handleCaptureAllFrames();
          }}
          />
        </div>

        <div className={`${mobileTab === 'strip' ? 'flex' : 'hidden'} lg:flex lg:min-h-0`}>
          <PrintedStripPanel
          mode={mode}
          turnRole={turnRole}
          layoutId={layoutId}
          paperToneId={paperToneId}
          seamlessCenter={seamlessCenter}
          frames={frames}
          leftCity={leftCity}
          rightCity={rightCity}
          note={note}
          captureDate={now}
          activeFrameIndex={activeFrameIndex}
          onSelectFrameToRetake={(idx) => setActiveFrameIndex(idx)}
          onDownloadPng={handleDownloadPng}
          onCopyImage={handleCopyImage}
          onShareTurnLink={handleShareTurnLink}
          onDownloadTurnFile={handleDownloadTurnFile}
          onResetFrames={handleResetFrames}
          />
        </div>
      </div>
    </div>
  );
}
