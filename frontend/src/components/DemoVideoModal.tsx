import {
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  DEMO_CHAPTERS,
  DEMO_VIDEO_POSTER,
  DEMO_VIDEO_SRC,
} from "./demoConfig";

interface DemoVideoModalProps {
  open: boolean;
  onClose: () => void;
  onOpenSignIn: () => void;
  onOpenRegister: () => void;
  onQuickJump?: (tab: "dashboard" | "prediction" | "conversations") => void;
}

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const rounded = Math.floor(seconds);
  const mins = Math.floor(rounded / 60);
  const secs = rounded % 60;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

function DemoVideoDialogContent({
  onClose,
  onOpenSignIn,
  onOpenRegister,
  onQuickJump,
}: Omit<DemoVideoModalProps, "open">) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(42.43);
  const [videoError, setVideoError] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
        return;
      }
      if (event.key === " " || event.key.toLowerCase() === "k") {
        const target = event.target as HTMLElement | null;
        if (target?.tagName === "INPUT" || target?.tagName === "BUTTON") return;
        event.preventDefault();
        const vid = videoRef.current;
        if (!vid || videoError) return;
        if (vid.paused) {
          void vid.play().catch(() => setIsPlaying(false));
        } else {
          vid.pause();
        }
      } else if (event.key.toLowerCase() === "m") {
        const vid = videoRef.current;
        if (!vid) return;
        vid.muted = !vid.muted;
        setIsMuted(vid.muted);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [onClose, videoError]);

  // Start playback right when the user explicitly opens the modal via Play / Watch Demo
  useEffect(() => {
    if (videoError) return;
    const vid = videoRef.current;
    if (!vid) return;
    const playPromise = vid.play();
    if (playPromise && typeof playPromise.then === "function") {
      playPromise
        .then(() => {
          setIsPlaying(true);
        })
        .catch(() => {
          setIsPlaying(false);
        });
    }
  }, [videoError]);

  const togglePlayPause = () => {
    const vid = videoRef.current;
    if (!vid || videoError) return;
    if (vid.paused || vid.ended) {
      if (vid.ended) {
        vid.currentTime = 0;
      }
      void vid
        .play()
        .then(() => setIsPlaying(true))
        .catch(() => setIsPlaying(false));
    } else {
      vid.pause();
      setIsPlaying(false);
    }
  };

  const toggleMute = () => {
    const vid = videoRef.current;
    if (!vid) return;
    const nextMuted = !vid.muted;
    vid.muted = nextMuted;
    setIsMuted(nextMuted);
  };

  const handleSeek = (nextTime: number) => {
    const vid = videoRef.current;
    if (!vid || videoError) return;
    const clamped = Math.max(0, Math.min(nextTime, duration || 42.43));
    vid.currentTime = clamped;
    setCurrentTime(clamped);
  };

  const handleJumpChapter = (startSec: number) => {
    handleSeek(startSec);
    const vid = videoRef.current;
    if (vid && vid.paused && !videoError) {
      void vid
        .play()
        .then(() => setIsPlaying(true))
        .catch(() => {});
    }
  };

  const handleRetryVideo = () => {
    setVideoError(false);
    setIsBuffering(true);
    const vid = videoRef.current;
    if (vid) {
      vid.load();
      void vid
        .play()
        .then(() => {
          setIsPlaying(true);
          setIsBuffering(false);
        })
        .catch(() => {
          setIsBuffering(false);
        });
    }
  };

  const activeChapter =
    [...DEMO_CHAPTERS].reverse().find((c) => currentTime >= c.startSec - 0.15) ??
    DEMO_CHAPTERS[0];

  const progressPercent = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#2B1D2B]/70 p-3 backdrop-blur-sm sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="demo-modal-title"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[94vh] w-full max-w-5xl flex-col overflow-hidden rounded-3xl border border-[#E9DCD5] bg-[#FFFCF7] shadow-[0_32px_90px_rgba(43,29,43,0.42)]">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[#E9DCD5] bg-[#F8F4E9] px-4 py-3.5 sm:items-center sm:px-6">
          <div className="flex min-w-0 flex-wrap items-center gap-2 sm:gap-2.5">
            <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-[#502D55] px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#F6DBC0]">
              <Sparkles size={12} />
              Product Demo
            </span>
            <div className="min-w-0">
              <h2
                id="demo-modal-title"
                className="text-sm font-bold text-[#2B1D2B] sm:text-lg"
              >
                SalesGenie Platform Walkthrough
              </h2>
              <p className="text-xs text-[#765F76]">
                {activeChapter.label} — {activeChapter.summary}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close product demo video"
            className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-[#E9DCD5] bg-[#FFFCF7] text-[#502D55] transition hover:bg-[#EADBE7] focus:outline-none focus:ring-2 focus:ring-[#935073]"
          >
            <X size={18} />
          </button>
        </div>

        {/* Video Stage + Controls */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6">
          <div className="overflow-hidden rounded-2xl border border-[#E9DCD5] bg-[#2B1D2B] shadow-inner">
            {!videoError ? (
              <div className="relative aspect-video w-full bg-[#241328]">
                <video
                  ref={videoRef}
                  src={DEMO_VIDEO_SRC}
                  poster={DEMO_VIDEO_POSTER}
                  preload="metadata"
                  playsInline
                  onClick={togglePlayPause}
                  onLoadedMetadata={(e) => {
                    const dur = e.currentTarget.duration;
                    if (Number.isFinite(dur) && dur > 0) {
                      setDuration(dur);
                    }
                    setIsBuffering(false);
                  }}
                  onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
                  onPlay={() => {
                    setIsPlaying(true);
                    setIsBuffering(false);
                  }}
                  onPause={() => setIsPlaying(false)}
                  onEnded={() => setIsPlaying(false)}
                  onWaiting={() => setIsBuffering(true)}
                  onCanPlay={() => setIsBuffering(false)}
                  onError={() => {
                    setVideoError(true);
                    setIsPlaying(false);
                    setIsBuffering(false);
                  }}
                  className="h-full w-full cursor-pointer object-contain"
                />

                {!isPlaying && (
                  <button
                    type="button"
                    onClick={togglePlayPause}
                    aria-label={currentTime > 0 ? "Resume demo video" : "Play demo video"}
                    className="group absolute inset-0 flex items-center justify-center bg-[#2B1D2B]/30 transition hover:bg-[#2B1D2B]/20"
                  >
                    <span className="flex h-16 w-16 items-center justify-center rounded-full border-2 border-[#F6DBC0]/70 bg-[#502D55]/95 text-[#FFFCF7] shadow-[0_14px_34px_rgba(43,29,43,0.45)] transition group-hover:scale-105 group-hover:bg-[#935073] sm:h-20 sm:w-20">
                      <Play size={28} className="ml-1 fill-current" />
                    </span>
                  </button>
                )}

                {isBuffering && isPlaying && (
                  <div className="pointer-events-none absolute right-3 top-3 rounded-full bg-[#2B1D2B]/75 px-3 py-1 text-xs font-medium text-[#F6DBC0]">
                    Loading video...
                  </div>
                )}
              </div>
            ) : (
              <div className="flex aspect-video w-full flex-col items-center justify-center gap-3 bg-gradient-to-br from-[#502D55] via-[#673664] to-[#935073] px-6 py-10 text-center text-[#FFFCF7]">
                <p className="text-base font-bold sm:text-lg">
                  Unable to load the demo video right now
                </p>
                <p className="max-w-md text-xs text-[#F6DBC0] sm:text-sm">
                  Your network or browser blocked playback of {DEMO_VIDEO_SRC}. You can retry playback or jump directly into a live SalesGenie workspace.
                </p>
                <div className="mt-2 flex flex-wrap justify-center gap-2.5">
                  <button
                    type="button"
                    onClick={handleRetryVideo}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[#FFFCF7] px-4 py-2 text-xs font-semibold text-[#502D55] transition hover:bg-[#F6DBC0]"
                  >
                    <RotateCcw size={14} />
                    Retry Video
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenRegister();
                    }}
                    className="inline-flex items-center gap-1.5 rounded-full border border-white/40 bg-white/10 px-4 py-2 text-xs font-semibold text-white transition hover:bg-white/20"
                  >
                    Launch SalesGenie Free
                  </button>
                </div>
              </div>
            )}

            {/* Custom Responsive Player Controls Bar */}
            <div className="border-t border-white/10 bg-[#321B36] px-4 py-3 text-[#FFFCF7]">
              {/* Seek Slider */}
              <div className="mb-2.5 flex items-center gap-3">
                <span className="w-10 text-right font-mono text-xs text-[#F6DBC0]">
                  {formatTime(currentTime)}
                </span>
                <div className="relative flex flex-1 items-center">
                  <input
                    type="range"
                    min={0}
                    max={duration || 42.43}
                    step={0.1}
                    value={Math.min(currentTime, duration || 42.43)}
                    onChange={(e) => handleSeek(Number(e.target.value))}
                    disabled={videoError}
                    aria-label="Seek demo video timeline"
                    className="h-2 w-full cursor-pointer appearance-none rounded-full bg-[#5B3560] accent-[#F6DBC0] disabled:cursor-not-allowed disabled:opacity-50"
                    style={{
                      background: `linear-gradient(to right, #F6DBC0 0%, #F6DBC0 ${progressPercent}%, #5B3560 ${progressPercent}%, #5B3560 100%)`,
                    }}
                  />
                </div>
                <span className="w-10 font-mono text-xs text-[#EADBE7]">
                  {formatTime(duration)}
                </span>
              </div>

              {/* Control Buttons */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={togglePlayPause}
                    disabled={videoError}
                    aria-label={isPlaying ? "Pause demo video" : "Play or resume demo video"}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-[#F6DBC0] px-4 py-1.5 text-xs font-bold text-[#2B1D2B] transition hover:bg-[#FFFCF7] disabled:opacity-50"
                  >
                    {isPlaying ? (
                      <>
                        <Pause size={14} className="fill-current" />
                        <span>Pause</span>
                      </>
                    ) : (
                      <>
                        <Play size={14} className="fill-current" />
                        <span>{currentTime > 0 ? "Resume" : "Play"}</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={toggleMute}
                    aria-label={isMuted ? "Unmute demo audio" : "Mute demo audio"}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full border border-white/25 bg-white/10 px-3.5 py-1.5 text-xs font-semibold text-[#FFFCF7] transition hover:bg-white/20"
                  >
                    {isMuted ? <VolumeX size={15} /> : <Volume2 size={15} />}
                    <span>{isMuted ? "Muted" : "Sound On"}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleJumpChapter(0)}
                    disabled={videoError}
                    aria-label="Restart demo video"
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full border border-white/20 px-3 py-1.5 text-xs font-medium text-[#EADBE7] transition hover:bg-white/10 disabled:opacity-50"
                  >
                    <RotateCcw size={13} />
                    <span className="hidden sm:inline">Restart</span>
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  {onQuickJump ? (
                    <button
                      type="button"
                      onClick={() => onQuickJump("dashboard")}
                      className="rounded-full bg-[#935073] px-4 py-1.5 text-xs font-semibold text-white transition hover:bg-[#a65c82]"
                    >
                      Open Workspace
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenSignIn();
                        }}
                        className="rounded-full border border-white/25 px-3.5 py-1.5 text-xs font-semibold text-[#F6DBC0] transition hover:bg-white/10"
                      >
                        Sign In
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenRegister();
                        }}
                        className="rounded-full bg-[#935073] px-4 py-1.5 text-xs font-semibold text-white transition hover:bg-[#a65c82]"
                      >
                        Get Started Free
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Interactive Chapter Selector */}
          <div className="mt-4">
            <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#765F76]">
              Walkthrough Chapters ({DEMO_CHAPTERS.length})
            </p>
            <div className="flex flex-wrap gap-1.5">
              {DEMO_CHAPTERS.map((chapter) => {
                const isActive = activeChapter.id === chapter.id;
                return (
                  <button
                    key={chapter.id}
                    type="button"
                    onClick={() => handleJumpChapter(chapter.startSec)}
                    disabled={videoError}
                    className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                      isActive
                        ? "border-[#502D55] bg-[#502D55] text-[#FFFCF7] shadow-sm"
                        : "border-[#E9DCD5] bg-[#F8F4E9] text-[#502D55] hover:border-[#935073] hover:bg-[#F0E5ED]"
                    } disabled:opacity-50`}
                  >
                    {chapter.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function DemoVideoModal(props: DemoVideoModalProps) {
  if (!props.open) return null;
  return (
    <DemoVideoDialogContent
      onClose={props.onClose}
      onOpenSignIn={props.onOpenSignIn}
      onOpenRegister={props.onOpenRegister}
      onQuickJump={props.onQuickJump}
    />
  );
}
