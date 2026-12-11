import { hasPermission } from '../utils/permissions';
import { memo, useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useParams, useNavigate, useSearchParams, useLocation, Link } from 'react-router-dom';
import { io, type Socket } from 'socket.io-client';
import { createStaticRoomSocket, type RelayStatusPayload, type RoomSocketLike } from '../utils/staticSocket';
import { registerRoomFromShareCode } from '../utils/staticBackend';
import QRCode from 'qrcode';
import {
  Mic,
  MicOff,
  Video,
  VideoOff,
  SwitchCamera,
  Monitor,
  MonitorOff,
  Smartphone,
  Copy,
  X,
  Eye,
  EyeOff,
  GraduationCap,
  User as UserIcon,
  Hand,
  Disc,
  Square,
  LogOut,
  Users,
  MessageSquare,
  PenTool,
  Presentation,
  LayoutGrid,
  Columns,
  Share2,
  Smile,
  Maximize2,
  Minimize2,
  Sparkles,
  Lock,
  Radio,
  Download,
  Loader2,
  FolderOpen,
  Check,
  Volume2,
  RefreshCw,
  Play,
  Pause,
  Clock,
  ClipboardList,
  Camera,
  Upload,
  CheckCircle2,
  ShieldCheck,
  Pin,
  PinOff,
  Radio as LiveSyncIcon,
  Unlock,
  ShieldBan,
  ShieldOff,
  Tv,
  Cast,
  Bell,
  BellOff,
  Flashlight,
  FlipHorizontal2,
  ZoomIn,
  ChevronUp,
  ChevronDown,
  MoreHorizontal,
  SlidersHorizontal,
  VolumeX,
  Globe,
  Timer,
  Dices,
  FileSpreadsheet,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useBranding } from '../context/BrandingContext';
import { useToast } from '../context/ToastContext';
import {
  apiFetch,
  buildRoomShareUrl,
  getCustomServerUrl,
  IS_STATIC_MODE,
  isStaticTransportActive,
  setCustomServerUrl,
  setStoredToken,
} from '../utils/api';
import { formatDuration, roleLabel, roomTypeLabel, toFaDigits } from '../utils/format';
import {
  applyLowLatencyReceiverHints,
  applyLowLatencySenderParams,
  buildIceConfiguration,
  captureVideoElementFrame,
  DEFAULT_ICE_CONFIG,
  extractSdpSessionId,
  FallbackFrameBus,
  getForceRelayMode,
  getLongDistanceMode,
  invalidateIceCache,
  MulawAudioJitterPlayer,
  playGentleNotificationChime,
  setForceRelayMode,
  setLongDistanceMode,
  startMulawVoiceCapture,
  tuneOpusSdpForLongDistance,
} from '../utils/mediaRelay';
import { Logo } from '../components/Logo';
import { Whiteboard } from '../components/classroom/Whiteboard';
import { SlideViewer, BUILTIN_SLIDES } from '../components/classroom/SlideViewer';
import { ChatPanel } from '../components/classroom/ChatPanel';
import { ParticipantsPanel, permKindLabel } from '../components/classroom/ParticipantsPanel';
import {
  StudentActivityOverlay,
  TeacherActivityStudioModal,
} from '../components/classroom/InteractiveActivityModal';
import { ScreenAnnotationOverlay } from '../components/classroom/ScreenAnnotationOverlay';
import {
  AttendanceReportModal,
  ClassCountdownWidget,
  RandomPickerBanner,
  RandomPickerModal,
  TimerSetupModal,
} from '../components/classroom/TeacherEduTools';
import {
  buildAttendanceCsv,
  buildAttendanceRows,
  triggerBlobDownload,
  type AttendanceSessionRecord,
} from '../utils/eduExport';
import {
  LivePhoneCastPresenter,
  PhoneScreenCastModal,
  type MirrorQualityPreset,
  type PhoneCastSlide,
  type ScreenPermissionFeedback,
} from '../components/classroom/PhoneScreenCast';
import {
  ANDROID_APK_DOWNLOAD_URL,
  ANDROID_STUDENT_APK_DOWNLOAD_URL,
  hasDisplayCaptureApi,
  hasWirelessTvCastApi,
  isCreatorAndroidApp,
  isInsideNOVARAAndroidApp,
  isRoomLicenseExpired,
  isStudentOnlyAndroidApp,
  isTeacherOnlyAndroidApp,
  notifyAndroidBridgeStop,
  openCurrentRoomInAndroidApp,
  requestDisplayCaptureStream,
  triggerWirelessTvCast,
} from '../utils/screenCapture';
import type {
  ActivityField,
  ActivityType,
  ChatMessage,
  ClassTimerState,
  LiveActivity,
  LiveParticipant,
  PermissionGrantFlags,
  PermissionKind,
  PermissionRequestItem,
  PollItem,
  QAItem,
  RandomPickState,
  Room,
  RoomRole,
  SlideState,
  UploadedFile,
  WhiteboardBg,
  WhiteboardStroke,
} from '../types';

const REACTIONS = ['👍', '👏', '❤️', '🎉', '🤔', '🔥', '✅'];
// Hybrid mesh cap: up to 12 direct WebRTC peers per teacher/speaker; peer #13..#500 auto-use single-uplink multiplexed relay
// so a 40-student class (or 20×40 = 800 concurrent classes!) never chokes the teacher's uplink or CPU!
const MAX_DIRECT_WEBRTC_PEERS = 12;

// Isolated 1-second timer components so ticking clocks NEVER re-render the entire ClassroomPage tree!
const LiveElapsedClock = memo(function LiveElapsedClock({ active }: { active: boolean }) {
  const [sec, setSec] = useState(0);
  useEffect(() => {
    if (!active) {
      setSec(0);
      return;
    }
    const id = window.setInterval(() => setSec((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, [active]);
  return <>{formatDuration(sec)}</>;
});

const LiveRecClock = memo(function LiveRecClock({
  active,
  startedAtRef,
}: {
  active: boolean;
  startedAtRef: React.MutableRefObject<number>;
}) {
  const [sec, setSec] = useState(0);
  useEffect(() => {
    if (!active) {
      setSec(0);
      return;
    }
    const update = () =>
      setSec(startedAtRef.current > 0 ? Math.max(0, Math.floor((Date.now() - startedAtRef.current) / 1000)) : 0);
    update();
    const id = window.setInterval(update, 1000);
    return () => window.clearInterval(id);
  }, [active, startedAtRef]);
  return <>{formatDuration(sec)}</>;
});

// Hidden audio element for remote participants (tracks autoplay blocks + recovers cleanly on addtrack / unmute!)
const RemoteAudioPlayer = memo(function RemoteAudioPlayer({
  stream,
  unlockTick,
  onBlocked,
  onPlaying,
}: {
  stream: MediaStream;
  unlockTick: number;
  onBlocked: () => void;
  onPlaying: () => void;
}) {
  const ref = useRef<HTMLAudioElement | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (el.srcObject !== stream) el.srcObject = stream;
    el.muted = false;
    el.volume = 1;

    const tryPlay = () => {
      const hasAudio = stream.getAudioTracks().some((t) => t.readyState === 'live');
      if (!hasAudio) return;
      const p = el.play();
      if (p && typeof p.then === 'function') {
        p.then(() => onPlaying()).catch(() => onBlocked());
      }
    };

    tryPlay();

    const boundTracks = new Set<MediaStreamTrack>();
    const bindTrack = (t: MediaStreamTrack) => {
      if (t.kind !== 'audio' || boundTracks.has(t)) return;
      boundTracks.add(t);
      t.addEventListener('unmute', tryPlay);
    };
    stream.getAudioTracks().forEach(bindTrack);

    const onAddTrack = (ev: MediaStreamTrackEvent) => {
      bindTrack(ev.track);
      tryPlay();
    };
    const onRemoveTrack = () => {
      if (el.srcObject === stream && stream.getAudioTracks().some((t) => t.readyState === 'live')) {
        tryPlay();
      }
    };
    stream.addEventListener('addtrack', onAddTrack);
    stream.addEventListener('removetrack', onRemoveTrack);

    return () => {
      stream.removeEventListener('addtrack', onAddTrack);
      stream.removeEventListener('removetrack', onRemoveTrack);
      for (const t of boundTracks) {
        t.removeEventListener('unmute', tryPlay);
      }
    };
  }, [stream, unlockTick, onBlocked, onPlaying]);
  return <audio ref={ref} autoPlay playsInline data-nc-remote-audio="1" className="sr-only" />;
});

const VideoStreamTile = memo(function VideoStreamTile({
  stream,
  frameBus,
  frameKey,
  expectingVideo,
  muted,
  name,
  role,
  isLocal,
  isScreen,
  micOn,
  accentColor,
  large,
  compact,
  onReconnect,
  videoTransform,
  frozenFrameUrl,
}: {
  stream: MediaStream | null;
  frameBus?: FallbackFrameBus | null;
  frameKey?: string;
  expectingVideo?: boolean;
  muted?: boolean;
  name: string;
  role: string;
  isLocal?: boolean;
  isScreen?: boolean;
  micOn?: boolean;
  accentColor?: string;
  large?: boolean;
  compact?: boolean;
  onReconnect?: () => void;
  videoTransform?: string;
  frozenFrameUrl?: string | null;
}) {
  const tileRef = useRef<HTMLDivElement | null>(null);
  const ref = useRef<HTMLVideoElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const [trackRev, setTrackRev] = useState(0);
  const [videoDecoded, setVideoDecoded] = useState(false);
  const [hasFallback, setHasFallback] = useState<boolean>(() =>
    Boolean(frameBus && frameKey && frameBus.has(frameKey))
  );

  // Subscribe imperatively to FallbackFrameBus -> updates img.src directly with ZERO React re-renders per frame!
  useEffect(() => {
    if (!frameBus || !frameKey) {
      setHasFallback(false);
      return;
    }
    setHasFallback(frameBus.has(frameKey));
    return frameBus.subscribe(frameKey, (src) => {
      if (src) {
        if (imgRef.current) imgRef.current.src = src;
        setHasFallback((prev) => (prev ? prev : true));
      } else {
        if (imgRef.current) imgRef.current.removeAttribute('src');
        setHasFallback((prev) => (prev ? false : prev));
      }
    });
  }, [frameBus, frameKey]);

  useEffect(() => {
    if (!stream) {
      setVideoDecoded(false);
      return;
    }
    const bump = () => {
      const vt = stream.getVideoTracks();
      if (!vt.some((t) => t.readyState === 'live' && t.enabled && !t.muted)) {
        setVideoDecoded(false);
      }
      setTrackRev((n) => n + 1);
    };
    stream.addEventListener('addtrack', bump);
    stream.addEventListener('removetrack', bump);
    const tracks = stream.getVideoTracks();
    tracks.forEach((t) => {
      t.addEventListener('mute', bump);
      t.addEventListener('unmute', bump);
      t.addEventListener('ended', bump);
    });
    return () => {
      stream.removeEventListener('addtrack', bump);
      stream.removeEventListener('removetrack', bump);
      tracks.forEach((t) => {
        t.removeEventListener('mute', bump);
        t.removeEventListener('unmute', bump);
        t.removeEventListener('ended', bump);
      });
    };
  }, [stream]);

  const hasVideoTrack = Boolean(
    stream && stream.getVideoTracks().some((t) => t.readyState === 'live' && t.enabled)
  );
  const hasUnmutedVideo = Boolean(
    stream && stream.getVideoTracks().some((t) => t.readyState === 'live' && t.enabled && !t.muted)
  );
  // Pre-ICE remote WebRTC tracks fire ontrack IMMEDIATELY with readyState='live', muted=true, 0x0 black pixels!
  // Only consider remote native video active once frames ACTUALLY decode (`videoWidth > 0 && !muted`).
  const nativeVideoVisible = Boolean(
    hasVideoTrack && (isLocal || (videoDecoded && hasUnmutedVideo))
  );

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (stream && hasVideoTrack) {
      if (el.srcObject !== stream) el.srcObject = stream;
      if (el.videoWidth > 0 && el.videoHeight > 0 && hasUnmutedVideo) {
        setVideoDecoded(true);
      }
      el.play().catch(() => {
        if (!el.muted) {
          el.muted = true;
          el.play().catch(() => {});
        }
      });
    } else {
      el.srcObject = null;
      setVideoDecoded(false);
    }
  }, [stream, hasVideoTrack, hasUnmutedVideo, trackRev]);

  const showingFallback = !nativeVideoVisible && hasFallback;

  useEffect(() => {
    if (showingFallback && imgRef.current && frameBus && frameKey) {
      const latest = frameBus.get(frameKey);
      if (latest && imgRef.current.src !== latest) imgRef.current.src = latest;
    }
  }, [showingFallback, frameBus, frameKey]);

  const checkDecoded = () => {
    const el = ref.current;
    if (el && el.videoWidth > 0 && el.videoHeight > 0) {
      setVideoDecoded(true);
    }
  };

  const toggleTileFullscreen = () => {
    const el = tileRef.current;
    if (!el) return;
    if (document.fullscreenElement === el) {
      document.exitFullscreen().catch(() => {});
    } else if (el.requestFullscreen) {
      el.requestFullscreen().catch(() => {});
    }
  };

  const isAudioOnlyHost = role === 'host' && !isScreen && Boolean(micOn) && !expectingVideo && !nativeVideoVisible && !showingFallback;

  return (
    <div
      ref={tileRef}
      className={`relative rounded-xl overflow-hidden ${
        isScreen
          ? 'bg-gradient-to-b from-[#04070f] via-[#02040a] to-[#04070f] border-cyan-500/35 shadow-2xl'
          : 'bg-slate-900 border-white/15'
      } border flex items-center justify-center ${
        large ? 'h-full min-h-[140px]' : compact ? 'w-36 sm:w-44 aspect-video shrink-0' : 'aspect-video'
      }`}
    >
      {/* Keep <video> mounted whenever track exists so ICE completion decodes the first frame with zero delay! */}
      {stream && hasVideoTrack && (
        <video
          ref={ref}
          autoPlay
          playsInline
          muted={muted}
          onLoadedData={checkDecoded}
          onPlaying={checkDecoded}
          onResize={checkDecoded}
          style={videoTransform ? { transform: videoTransform } : undefined}
          className={`w-full h-full transition-transform duration-150 ${isScreen ? 'object-contain bg-black' : 'object-cover'} ${
            nativeVideoVisible && !frozenFrameUrl ? 'opacity-100' : 'opacity-0 pointer-events-none'
          }`}
        />
      )}

      {/* Frozen still frame overlay when teacher freezes overhead camera to explain clearly */}
      {frozenFrameUrl && (
        <img
          src={frozenFrameUrl}
          alt={role === 'host' ? name : 'تصویر متوقف‌شده'}
          style={videoTransform ? { transform: videoTransform } : undefined}
          className="absolute inset-0 w-full h-full object-contain bg-black"
        />
      )}

      {/* Overlay fallback <img> when WebRTC hasn't decoded real frames yet (eliminates 0x0 black box!) */}
      {showingFallback && !frozenFrameUrl && (
        <img
          ref={imgRef}
          alt={role === 'host' ? name : 'ویدیوی زنده'}
          decoding="async"
          style={videoTransform ? { transform: videoTransform } : undefined}
          className={`absolute inset-0 w-full h-full ${isScreen ? 'object-contain bg-black' : 'object-cover'}`}
        />
      )}

      {!nativeVideoVisible && !showingFallback && !frozenFrameUrl && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 px-2 text-center">
          <div className="relative flex items-center justify-center">
            {isAudioOnlyHost && (
              <span className="absolute inset-0 -m-2 rounded-full border-2 border-emerald-400/50 animate-ping" />
            )}
            <div
              className={`${compact ? 'w-8 h-8 text-sm' : 'w-12 h-12 text-lg'} rounded-full flex items-center justify-center font-black text-white relative z-10`}
              style={{ backgroundColor: role === 'host' ? accentColor || '#06b6d4' : '#334155' }}
            >
              {role === 'host' ? name.slice(0, 1) : <UserIcon className={compact ? 'w-4 h-4 text-slate-300' : 'w-5 h-5 text-slate-300'} />}
            </div>
          </div>
          {isAudioOnlyHost && !compact && (
            <div className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-[9.5px] font-bold text-emerald-200">
              <Mic className="w-2.5 h-2.5 animate-pulse" />
              <span>پخش زنده صوتی</span>
            </div>
          )}
          {!isLocal && expectingVideo && (
            <div className="flex items-center gap-1 text-[9px] text-cyan-300">
              <Loader2 className="w-2.5 h-2.5 animate-spin" />
              <span>در حال اتصال تصویر...</span>
            </div>
          )}
        </div>
      )}

      {isScreen && frozenFrameUrl && (
        <span className="absolute top-2 right-2 px-2 py-0.5 rounded-md bg-slate-950/80 border border-amber-400/45 text-amber-200 font-black text-[9.5px] pointer-events-none backdrop-blur-sm">
          تصویر ثابت
        </span>
      )}

      {!isScreen && !isLocal && nativeVideoVisible && (
        <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded bg-emerald-500/85 text-slate-950 font-black text-[9px] pointer-events-none">
          زنده
        </span>
      )}

      {!isScreen && showingFallback && (
        <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded bg-amber-500/85 text-slate-950 font-black text-[9px] pointer-events-none">
          حالت پایدار
        </span>
      )}

      <div className="absolute top-2 left-2 flex items-center gap-1 z-10">
        {isScreen && large && (nativeVideoVisible || showingFallback || frozenFrameUrl) && (
          <button
            type="button"
            onClick={toggleTileFullscreen}
            title="تمام‌صفحه کردن تصویر آینه‌شده (مثل تلویزیون)"
            className="px-2 py-1 rounded-lg bg-black/70 hover:bg-cyan-600 text-white border border-white/20 text-[10px] font-bold flex items-center gap-1 cursor-pointer backdrop-blur-sm"
          >
            <Maximize2 className="w-3 h-3" />
            <span className="hidden sm:inline">تمام‌صفحه</span>
          </button>
        )}
        {!isLocal && expectingVideo && !nativeVideoVisible && onReconnect && (
          <button
            type="button"
            onClick={onReconnect}
            title="تلاش مجدد اتصال تصویر و صدا"
            className="p-1 rounded-md bg-black/60 hover:bg-cyan-600 text-cyan-200 hover:text-white cursor-pointer"
          >
            <RefreshCw className="w-3 h-3" />
          </button>
        )}
      </div>

      {/* ONLY show the Host (برگزارکننده) name badge on video — NEVER stamp guest/participant/other names on screen! */}
      {role === 'host' ? (
        <div className="absolute bottom-1.5 right-1.5 left-1.5 flex items-center justify-between gap-1 text-[10px] pointer-events-none">
          <span className="px-2 py-0.5 rounded-md bg-black/70 backdrop-blur-sm text-white font-bold truncate flex items-center gap-1">
            {!isScreen && micOn !== undefined && (
              micOn ? <Mic className="w-2.5 h-2.5 text-emerald-400 shrink-0" /> : <MicOff className="w-2.5 h-2.5 text-rose-400 shrink-0" />
            )}
            <span className="truncate">{isScreen ? `صفحه ${name}` : name}</span>
          </span>
          {!compact && (
            <span className="px-1.5 py-0.5 rounded-md bg-cyan-500/35 text-cyan-100 font-bold backdrop-blur-sm shrink-0">
              برگزارکننده
            </span>
          )}
        </div>
      ) : !isScreen && micOn ? (
        <div className="absolute bottom-1.5 right-1.5 pointer-events-none">
          <span className="p-1 rounded-full bg-black/55 backdrop-blur-sm inline-flex items-center justify-center">
            <Mic className="w-2.5 h-2.5 text-emerald-400" />
          </span>
        </div>
      ) : null}
    </div>
  );
});

export function ClassroomPage({ embed = false }: { embed?: boolean }) {
  const { slug = 'cyber-security' } = useParams();
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const { user, token, loading: authLoading, logout, refreshUser } = useAuth();
  const { settings } = useBranding();
  const { toast } = useToast();

  // Lobby state (Unified single link with 2 entry modes: Guest vs Teacher)
  const [roomMeta, setRoomMeta] = useState<Room | null>(null);
  const [metaError, setMetaError] = useState('');
  const teacherOnlyApp = isTeacherOnlyAndroidApp();
  const studentOnlyApp = isStudentOnlyAndroidApp();
  const creatorApp = isCreatorAndroidApp();
  const lockedAppGateRoute = teacherOnlyApp ? '/teacher-gate' : studentOnlyApp ? '/student-gate' : '/';
  const [entryMode, setEntryMode] = useState<'guest' | 'teacher'>(() =>
    isTeacherOnlyAndroidApp() ? 'teacher' : 'guest'
  );
  const [joined, setJoined] = useState(false);
  const [joining, setJoining] = useState(false);
  const [guestName, setGuestName] = useState('');
  const [teacherUsername, setTeacherUsername] = useState('');
  const [teacherPassword, setTeacherPassword] = useState('');
  const [showTeacherPass, setShowTeacherPass] = useState(false);
  const [lobbyError, setLobbyError] = useState('');
  const [password, setPassword] = useState('');
  const [hideSharedScreen, setHideSharedScreen] = useState(false);
  const [unreadChat, setUnreadChat] = useState(0);
  const joinedAsGuestRef = useRef(false);
  const roomAuthTokenRef = useRef<string | undefined>(undefined);

  // Live room state
  const socketRef = useRef<Socket | RoomSocketLike | null>(null);
  const [relayStatus, setRelayStatus] = useState<'connecting' | 'connected' | 'local'>('connecting');
  const [relayInfo, setRelayInfo] = useState<RelayStatusPayload>({ state: 'connecting', count: 0, p2pPeers: 0, channels: [] });
  const [roomProvisional, setRoomProvisional] = useState(false);
  const [refreshingMeta, setRefreshingMeta] = useState(false);
  const [self, setSelf] = useState<LiveParticipant | null>(null);
  const [roomTitle, setRoomTitle] = useState('');
  const [roomId, setRoomId] = useState<number>(0);
  const [roomType, setRoomType] = useState('class');
  const [maxCameras, setMaxCameras] = useState(4);
  const [activeVideos, setActiveVideos] = useState(0);
  const [globalOnline, setGlobalOnline] = useState(0);
  const [maxConcurrentUsers, setMaxConcurrentUsers] = useState(100);
  const [recordingEnabled, setRecordingEnabled] = useState(true);
  const [chatLocked, setChatLocked] = useState(false);
  const [hostOnlyStage, setHostOnlyStage] = useState(false);
  const [remoteDrafts, setRemoteDrafts] = useState<Record<string, WhiteboardStroke>>({});
  const [boardAllowAll, setBoardAllowAll] = useState(false);
  const [participants, setParticipants] = useState<LiveParticipant[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [qa, setQa] = useState<QAItem[]>([]);
  const [polls, setPolls] = useState<PollItem[]>([]);
  const [activities, setActivities] = useState<LiveActivity[]>([]);
  const [activeStudentActivity, setActiveStudentActivity] = useState<LiveActivity | null>(null);
  const [activityStudio, setActivityStudio] = useState<{ open: boolean; tab: 'create' | 'results' }>({
    open: false,
    tab: 'create',
  });
  const [mobileShareModalOpen, setMobileShareModalOpen] = useState(false);
  const mobileShareModalOpenRef = useRef(false);
  mobileShareModalOpenRef.current = mobileShareModalOpen;
  const [castBannerDismissed, setCastBannerDismissed] = useState(false);
  const [screenPermFeedback, setScreenPermFeedback] = useState<ScreenPermissionFeedback | null>(null);
  const [phoneCastSlides, setPhoneCastSlides] = useState<PhoneCastSlide[] | null>(null);
  const [spotlightSocketId, setSpotlightSocketId] = useState<string | null>(null);
  const [followLock, setFollowLock] = useState(true);
  const [teacherStageNotice, setTeacherStageNotice] = useState<string | null>(null);
  const [files, setFiles] = useState<UploadedFile[]>([]);
  const seenActivityPushRef = useRef<Set<string>>(new Set());
  const prevSelfPermsRef = useRef<{ mic: boolean; cam: boolean; screen: boolean; board: boolean } | null>(null);
  const lastPermPopupAtRef = useRef(0);
  const prevScreenOnSidsRef = useRef<Set<string>>(new Set());
  const lastStageNoticeKeyRef = useRef('');
  const lastScreenMuteToastAtRef = useRef(0);
  const followLockRef = useRef(true);
  const noticeTimerRef = useRef<number | null>(null);
  followLockRef.current = followLock;

  // Stage state
  const [stageTab, setStageTab] = useState<'slides' | 'whiteboard'>('slides');
  const [layout, setLayout] = useState<'stage' | 'gallery'>('stage');
  const [sideTab, setSideTab] = useState<'chat' | 'users' | 'files'>('chat');
  const [sidebarOpen, setSidebarOpen] = useState(() => (typeof window !== 'undefined' ? window.innerWidth >= 768 : true));
  const [soundMuted, setSoundMuted] = useState(false);
  const soundMutedRef = useRef(false);
  soundMutedRef.current = soundMuted;
  // Direct DOM ref for real-time mic VU bar (ZERO React re-renders per second instead of 7x/sec full-page renders!)
  const micLevelBarRef = useRef<HTMLSpanElement | null>(null);
  const setMicLevelDom = useCallback((pct: number) => {
    const el = micLevelBarRef.current;
    if (el) el.style.width = `${Math.max(8, Math.min(100, Math.round(pct)))}%`;
  }, []);
  const [broadcastMenuOpen, setBroadcastMenuOpen] = useState(false);
  const [chatPreview, setChatPreview] = useState<{ label: string; text: string; isPrivate: boolean } | null>(null);
  const chatPreviewTimerRef = useRef<number | null>(null);
  const mediaBusyRef = useRef(false);
  // Overhead / document live stage camera controls (zoom, torch flashlight, flip, freeze)
  const [stageCamFacing, setStageCamFacing] = useState<'environment' | 'user' | null>(null);
  const [stageCamZoom, setStageCamZoom] = useState<1 | 1.5 | 2 | 3>(1);
  const [stageCamMirror, setStageCamMirror] = useState(false);
  const [stageCamTorch, setStageCamTorch] = useState(false);
  const [stageCamFrozenUrl, setStageCamFrozenUrl] = useState<string | null>(null);
  const [privateTarget, setPrivateTarget] = useState<{ socketId: string; name: string } | null>(null);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [inviteModalOpen, setInviteModalOpen] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState('');
  const autoJoinAttemptedRef = useRef(false);

  // Whiteboard & Slide state
  const [wbPage, setWbPage] = useState(1);
  const [wbTotalPages, setWbTotalPages] = useState(3);
  const [wbBg, setWbBg] = useState<WhiteboardBg>('white');
  const [strokes, setStrokes] = useState<WhiteboardStroke[]>([]);
  const [remoteLasers, setRemoteLasers] = useState<Record<string, { x: number; y: number; active: boolean }>>({});
  const laserTimersRef = useRef<Map<string, number>>(new Map());
  const [slide, setSlide] = useState<SlideState>({
    mode: 'builtin',
    fileUrl: '',
    fileName: 'ارائه آماده کلاس آنلاین',
    fileMime: 'builtin',
    page: 1,
    totalPages: BUILTIN_SLIDES.length,
    builtinDeckIndex: 0,
    magicBoardOverlay: false,
    mediaPlaying: false,
    mediaTime: 0,
  });

  // Educational teacher tools (Countdown timer, Privacy-safe Random Picker, Session Attendance Ledger)
  const [eduTimer, setEduTimer] = useState<ClassTimerState | null>(null);
  const [eduPick, setEduPick] = useState<RandomPickState | null>(null);
  const [eduPickModName, setEduPickModName] = useState<string | null>(null);
  const [dismissedPickId, setDismissedPickId] = useState<string | null>(null);
  const [pickedHistory, setPickedHistory] = useState<string[]>([]);
  const [timerModalOpen, setTimerModalOpen] = useState(false);
  const [pickerModalOpen, setPickerModalOpen] = useState(false);
  const [attendanceModalOpen, setAttendanceModalOpen] = useState(false);
  const attendanceLedgerRef = useRef<Map<string, AttendanceSessionRecord>>(new Map());
  const attendanceActiveSidsRef = useRef<Map<string, string>>(new Map());
  const attendancePrevHandsRef = useRef<Set<string>>(new Set());
  const attendanceCountedMsgsRef = useRef<Set<string>>(new Set());
  const attendanceCountedSubsRef = useRef<Set<string>>(new Set());

  // WebRTC & local media state
  const [localCamStream, setLocalCamStream] = useState<MediaStream | null>(null);
  const [localScreenStream, setLocalScreenStream] = useState<MediaStream | null>(null);
  const [remoteStreams, setRemoteStreams] = useState<Record<string, MediaStream>>({});
  const [remoteScreens, setRemoteScreens] = useState<Record<string, MediaStream>>({});
  // Strict-NAT / double-CGNAT port-443 fallback frames + audio unlock state
  // Strict Class-Start / Waiting-Room state (guests CANNOT enter before teacher starts class!)
  const [classStarted, setClassStarted] = useState(false);
  const [waitingCount, setWaitingCount] = useState(0);
  const [waitingNames, setWaitingNames] = useState<string[]>([]);
  const [waitingRoom, setWaitingRoom] = useState<{
    guestName: string;
    password: string;
    teacherPresent: boolean;
    teacherName: string;
    message: string;
    asGuest: boolean;
    authToken?: string;
  } | null>(null);
  const waitingRoomRef = useRef<typeof waitingRoom>(null);
  const cleanupMediaRef = useRef<() => void>(() => {});

  // Imperative fallback video frame bus (0 React re-renders per frame!) + only track active screen SIDs
  const [activeFallbackScreenSids, setActiveFallbackScreenSids] = useState<string[]>([]);
  const frameBusRef = useRef<FallbackFrameBus | null>(null);
  if (!frameBusRef.current) {
    frameBusRef.current = new FallbackFrameBus((key, active) => {
      if (!key.endsWith(':screen')) return;
      const sid = key.slice(0, -7);
      setActiveFallbackScreenSids((prev) => {
        const exists = prev.includes(sid);
        if (active && !exists) return [...prev, sid];
        if (!active && exists) return prev.filter((x) => x !== sid);
        return prev;
      });
    });
  }
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [audioUnlockTick, setAudioUnlockTick] = useState(0);
  // Student permission requests & prominent centered approval popup
  const [permRequests, setPermRequests] = useState<PermissionRequestItem[]>([]);
  const [approvedBanner, setApprovedBanner] = useState<{
    kind: PermissionKind;
    by: string;
    granted: PermissionGrantFlags;
  } | null>(null);
  const [permissionPopup, setPermissionPopup] = useState<{
    kind: PermissionKind;
    by: string;
    granted: PermissionGrantFlags;
  } | null>(null);
  const [isDemoCam, setIsDemoCam] = useState(false);
  const localCamRef = useRef<MediaStream | null>(null);
  const localScreenRef = useRef<MediaStream | null>(null);
  const participantsRef = useRef<LiveParticipant[]>([]);
  const selfRef = useRef<LiveParticipant | null>(null);
  const remoteStreamsRef = useRef<Record<string, MediaStream>>({});
  const remoteScreensRef = useRef<Record<string, MediaStream>>({});
  const iceConfigRef = useRef<RTCConfiguration>(DEFAULT_ICE_CONFIG);
  const demoAnimRef = useRef<number | null>(null);
  const demoAudioCtxRef = useRef<AudioContext | null>(null);
  const peersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const peerCreatedAtRef = useRef<Map<string, number>>(new Map());
  const remoteSdpSessRef = useRef<Map<string, string>>(new Map());
  const pendingIceRef = useRef<Map<string, RTCIceCandidateInit[]>>(new Map());
  const iceBatchQueuesRef = useRef<Map<string, RTCIceCandidateInit[]>>(new Map());
  const iceBatchTimersRef = useRef<Map<string, number>>(new Map());
  const iceRestartedRef = useRef<Set<string>>(new Set());
  // Tracks when we first expected media from a peer + who subscribed to our fallback stream
  const missingMediaSinceRef = useRef<Map<string, number>>(new Map());
  const lastMediaReqAtRef = useRef<Map<string, number>>(new Map());
  const lastFallbackSubAtRef = useRef<Map<string, number>>(new Map());
  const subscribedFallbackOutRef = useRef<Set<string>>(new Set());
  const fallbackCamSubsRef = useRef<Set<string>>(new Set());
  const fallbackScreenSubsRef = useRef<Set<string>>(new Set());
  const fallbackFrameTimerRef = useRef<number | null>(null);
  const fallbackLoopActiveRef = useRef(false);
  const camFrameSeqRef = useRef(0);
  const screenFrameSeqRef = useRef(0);
  const lastScreenSigRef = useRef('');
  const lastScreenSentAtRef = useRef(0);
  const stopVoiceCaptureRef = useRef<(() => void) | null>(null);
  const voiceCaptureTrackIdRef = useRef<string | null>(null);
  const [voiceCaptureActive, setVoiceCaptureActive] = useState(false);
  const webrtcStableSinceRef = useRef<Map<string, number>>(new Map());
  // Always-accessible floating quick-permissions drawer & compact toolbar menus (0 features removed!)
  const [permDrawerOpen, setPermDrawerOpen] = useState(false);
  // Teacher & Admin see attendee names by default (optional eye toggle to mask during screen share);
  // regular users never have access to this drawer or other attendees' names.
  const [permDrawerHideNames, setPermDrawerHideNames] = useState(false);
  const [stageToolsOpen, setStageToolsOpen] = useState(false);
  const [moreDockOpen, setMoreDockOpen] = useState(false);
  // True online participant count for mega-rooms (>250..5,000 users) + global long-distance network presets
  const [roomTotalCount, setRoomTotalCount] = useState(0);
  const [longDistanceMode, setLongDistanceState] = useState<boolean>(() => getLongDistanceMode());
  const [forceRelayMode, setForceRelayState] = useState<boolean>(() => getForceRelayMode());
  const [customIceInput, setCustomIceInput] = useState<string>(() => {
    try {
      return localStorage.getItem('nc_custom_ice') || '';
    } catch {
      return '';
    }
  });
  const mulawPlayerRef = useRef<MulawAudioJitterPlayer | null>(null);
  const longDistanceRef = useRef(longDistanceMode);
  useEffect(() => {
    longDistanceRef.current = longDistanceMode;
    mulawPlayerRef.current?.setLongDistance(longDistanceMode);
  }, [longDistanceMode]);
  const fallbackCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const localScreenCaptureVideoRef = useRef<HTMLVideoElement | null>(null);

  // Recording state (Cloud 720p + Separate Audio Track + Client Local)
  const [isRecording, setIsRecording] = useState(false);
  const [recordingBy, setRecordingBy] = useState('');
  const [recUploading, setRecUploading] = useState(false);
  const [recMenuOpen, setRecMenuOpen] = useState(false);
  const recModeRef = useRef<'cloud' | 'local'>('cloud');
  const videoRecorderRef = useRef<MediaRecorder | null>(null);
  const audioRecorderRef = useRef<MediaRecorder | null>(null);
  const videoChunksRef = useRef<Blob[]>([]);
  const audioChunksRef = useRef<Blob[]>([]);
  const recTimerRef = useRef<number | null>(null);
  const recDrawRef = useRef<number | null>(null);
  const recStartRef = useRef<number>(0);

  // Canvas refs & live state refs for 720p recording compositor (prevents stale closures!)
  const wbCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const magicCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const pdfCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const hiddenLocalVideoRef = useRef<HTMLVideoElement | null>(null);
  const hiddenScreenVideoRef = useRef<HTMLVideoElement | null>(null);
  const recSilentAudioCtxRef = useRef<AudioContext | null>(null);
  const recSlideImgRef = useRef<{ url: string; img: HTMLImageElement } | null>(null);
  const stageTabRef = useRef(stageTab);
  const slideRef = useRef(slide);
  const sidebarOpenRef = useRef(sidebarOpen);
  const sideTabRef = useRef(sideTab);
  const isModeratorRef = useRef(false);

  useEffect(() => {
    stageTabRef.current = stageTab;
  }, [stageTab]);
  useEffect(() => {
    slideRef.current = slide;
    const lower = (slide.fileName || slide.fileUrl || '').toLowerCase();
    const isImg = slide.fileMime.startsWith('image/') || /\.(png|jpe?g|gif|webp|svg|bmp)$/i.test(lower);
    if (slide.mode === 'slides' && slide.fileUrl && isImg) {
      if (recSlideImgRef.current?.url !== slide.fileUrl) {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.src = slide.fileUrl;
        recSlideImgRef.current = { url: slide.fileUrl, img };
      }
    }
  }, [slide]);
  useEffect(() => {
    sidebarOpenRef.current = sidebarOpen;
    sideTabRef.current = sideTab;
    if (sidebarOpen && sideTab === 'chat') setUnreadChat(0);
  }, [sidebarOpen, sideTab]);
  useEffect(() => {
    isModeratorRef.current = self?.role === 'host' || self?.role === 'operator';
  }, [self]);

  // Reactions & UI
  const [showEmojiMenu, setShowEmojiMenu] = useState(false);
  const [floatingReactions, setFloatingReactions] = useState<Array<{ id: string; emoji: string; left: number }>>([]);
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Fetch room metadata (supports both short `/c/k7m2p9` cloud codes and legacy `?c=` URLs)
  const shareCodeParam = searchParams.get('c');
  const fetchRoomMeta = useCallback(async () => {
    if (!slug) return;
    setRefreshingMeta(true);
    try {
      if (IS_STATIC_MODE && shareCodeParam) {
        registerRoomFromShareCode(shareCodeParam);
      }
      const d = await apiFetch<{ room: Room; provisional?: boolean }>(`/api/rooms/${encodeURIComponent(slug)}`);
      setRoomMeta(d.room);
      setRoomTitle(d.room.title);
      setRoomId(d.room.id);
      setRoomProvisional(Boolean(d.provisional));
      setMetaError('');
    } catch (e) {
      setMetaError((e as Error).message);
    } finally {
      setRefreshingMeta(false);
    }
  }, [slug, shareCodeParam]);

  useEffect(() => {
    void fetchRoomMeta();
  }, [fetchRoomMeta]);

  // Pre-warm dynamic STUN + time-limited HMAC TURN ICE servers before joining
  useEffect(() => {
    const srvBase = !isStaticTransportActive()
      ? (IS_STATIC_MODE ? getCustomServerUrl() : '') || window.location.origin
      : '';
    buildIceConfiguration({ serverBaseUrl: srvBase, forceRelay: getForceRelayMode() })
      .then((cfg) => {
        iceConfigRef.current = cfg;
      })
      .catch(() => {});
  }, []);

  // Keep live refs synced to eliminate stale React closures inside async getUserMedia/WebRTC callbacks!
  useEffect(() => {
    participantsRef.current = participants;
  }, [participants]);
  useEffect(() => {
    selfRef.current = self;
  }, [self]);
  useEffect(() => {
    remoteStreamsRef.current = remoteStreams;
  }, [remoteStreams]);
  useEffect(() => {
    remoteScreensRef.current = remoteScreens;
  }, [remoteScreens]);

  // Global mobile audio unlock (called on join click or pulsing speaker banner tap)
  const unlockRemoteAudio = useCallback(() => {
    setAudioBlocked(false);
    setAudioUnlockTick((n) => n + 1);
    mulawPlayerRef.current?.unlock();
    try {
      document.querySelectorAll<HTMLAudioElement>('audio[data-nc-remote-audio="1"]').forEach((el) => {
        el.muted = false;
        el.volume = 1;
        el.play().catch(() => {});
      });
    } catch {
      // ignore
    }
  }, []);

  const handleAudioBlocked = useCallback(() => setAudioBlocked(true), []);
  const handleAudioPlaying = useCallback(() => setAudioBlocked(false), []);

  // Returns true ONLY when native WebRTC ICE is genuinely connected AND carrying an unmuted live track!
  // (Prevents pre-ICE muted ontrack stubs from blocking fallback frames/audio!)
  const isWebRtcMediaLive = useCallback(
    (remoteSocketId: string, streamType: 'cam' | 'screen', kind: 'video' | 'audio'): boolean => {
      const pc = peersRef.current.get(`${remoteSocketId}:${streamType}`);
      if (!pc) return false;
      const st = pc.iceConnectionState;
      if (st !== 'connected' && st !== 'completed') return false;
      const stream =
        streamType === 'screen' ? remoteScreensRef.current[remoteSocketId] : remoteStreamsRef.current[remoteSocketId];
      if (!stream) return false;
      const tracks = kind === 'video' ? stream.getVideoTracks() : stream.getAudioTracks();
      return tracks.some((t) => t.readyState === 'live' && t.enabled && !t.muted);
    },
    []
  );

  // Relay-safe adaptive port-443 fallback publisher (~3.3 fps WebP/JPEG + 240ms mu-law voice + backpressure pacing!)
  // ONLY runs when >=1 remote phone genuinely hasn't connected native WebRTC!
  const syncFallbackPublisher = useCallback(() => {
    const socket = socketRef.current;
    const me = selfRef.current;
    const needCamSubs = fallbackCamSubsRef.current.size > 0;
    const needScreenSubs = fallbackScreenSubsRef.current.size > 0;
    const shouldSendCamVideo = Boolean(socket && me?.camOn && needCamSubs && localCamRef.current?.getVideoTracks().some((t) => t.readyState === 'live'));
    const shouldSendScreenVideo = Boolean(socket && me?.screenOn && needScreenSubs && localScreenRef.current?.getVideoTracks().some((t) => t.readyState === 'live'));
    const shouldSendAudio = Boolean(socket && me?.micOn && needCamSubs && localCamRef.current?.getAudioTracks().some((t) => t.readyState === 'live'));

    // Relay-safe self-paced loop (~3.3 fps cam = 300ms, never trips public Nostr/MQTT rate limits!)
    if (shouldSendCamVideo || shouldSendScreenVideo) {
      if (!fallbackLoopActiveRef.current) {
        fallbackLoopActiveRef.current = true;
        if (!fallbackCanvasRef.current) fallbackCanvasRef.current = document.createElement('canvas');
        const tick = () => {
          if (!fallbackLoopActiveRef.current) return;
          const s = socketRef.current as (RoomSocketLike | Socket | null);
          const cur = selfRef.current;
          const canvas = fallbackCanvasRef.current;
          if (!s || !cur || !canvas) {
            fallbackLoopActiveRef.current = false;
            fallbackFrameTimerRef.current = null;
            return;
          }
          const getBp = (s as RoomSocketLike).getMediaBackpressure;
          const buffered = typeof getBp === 'function' ? getBp() : 0;

          // If uplink buffer is genuinely congested (>28KB queued), skip this video frame so audio stays instant!
          if (buffered <= 28_000) {
            if (cur.camOn && fallbackCamSubsRef.current.size > 0 && hiddenLocalVideoRef.current) {
              const highLoad = buffered > 14_000 || longDistanceRef.current;
              const data = captureVideoElementFrame(
                hiddenLocalVideoRef.current,
                canvas,
                highLoad ? 192 : 256,
                highLoad ? 0.30 : 0.38,
                highLoad ? 10_500 : 18_000
              );
              if (data) {
                camFrameSeqRef.current++;
                s.emit('media:frame', { streamType: 'cam', data, seq: camFrameSeqRef.current });
              }
            }
            if (cur.screenOn && fallbackScreenSubsRef.current.size > 0 && localScreenCaptureVideoRef.current) {
              const now = Date.now();
              const screenMinGap = longDistanceRef.current ? 480 : 300;
              if (now - lastScreenSentAtRef.current >= screenMinGap) {
                const data = captureVideoElementFrame(
                  localScreenCaptureVideoRef.current,
                  canvas,
                  longDistanceRef.current ? 448 : 640,
                  longDistanceRef.current ? 0.40 : 0.48,
                  longDistanceRef.current ? 17_000 : 25_000
                );
                if (data) {
                  // Skip resending identical static slide/screen frames unless 2.5s elapsed
                  const mid = Math.floor(data.length / 2);
                  const sig = `${data.length}:${data.slice(40, 88)}:${data.slice(mid, mid + 48)}:${data.slice(-48)}`;
                  if (sig !== lastScreenSigRef.current || now - lastScreenSentAtRef.current >= 2500) {
                    lastScreenSigRef.current = sig;
                    lastScreenSentAtRef.current = now;
                    screenFrameSeqRef.current++;
                    s.emit('media:frame', { streamType: 'screen', data, seq: screenFrameSeqRef.current });
                  }
                }
              }
            }
          }

          // Smooth ~240ms (~4.1fps) when clear; smoothly back off under cellular congestion
          const onlyScreen = !cur.camOn && cur.screenOn;
          const nextDelay =
            buffered > 28_000 ? 640 : buffered > 14_000 ? 400 : onlyScreen ? 300 : 240;
          fallbackFrameTimerRef.current = window.setTimeout(tick, nextDelay);
        };
        tick();
      }
    } else {
      fallbackLoopActiveRef.current = false;
      if (fallbackFrameTimerRef.current) {
        clearTimeout(fallbackFrameTimerRef.current);
        fallbackFrameTimerRef.current = null;
      }
      lastScreenSigRef.current = '';
    }

    // Relay-safe (~200ms) VAD-gated 8 kHz G.711 mu-law voice relay (silent frames send 0 bytes!)
    // Tracks actual audio track ID so toggling camera / replacing stream ALWAYS seamlessly rebinds voice capture!
    const liveAudioTrack = localCamRef.current?.getAudioTracks().find((t) => t.readyState === 'live');
    if (shouldSendAudio && localCamRef.current && liveAudioTrack) {
      if (!stopVoiceCaptureRef.current || voiceCaptureTrackIdRef.current !== liveAudioTrack.id) {
        if (stopVoiceCaptureRef.current) {
          stopVoiceCaptureRef.current();
          stopVoiceCaptureRef.current = null;
        }
        voiceCaptureTrackIdRef.current = liveAudioTrack.id;
        setVoiceCaptureActive(true);
        stopVoiceCaptureRef.current = startMulawVoiceCapture(
          localCamRef.current,
          (chunk) => {
            const s = socketRef.current;
            const cur = selfRef.current;
            if (!s || !cur?.micOn || fallbackCamSubsRef.current.size === 0) return;
            s.emit('media:audio-chunk', chunk);
          },
          (lvl) => setMicLevelDom(lvl)
        );
      }
    } else if (stopVoiceCaptureRef.current) {
      stopVoiceCaptureRef.current();
      stopVoiceCaptureRef.current = null;
      voiceCaptureTrackIdRef.current = null;
      setVoiceCaptureActive(false);
    }
  }, [setMicLevelDom]);

  const loadFiles = useCallback(async (rid?: number) => {
    try {
      const q = rid ? `?room_id=${rid}` : '';
      const d = await apiFetch<{ files: UploadedFile[] }>(`/api/files${q}`);
      setFiles(d.files);
    } catch {
      // ignore
    }
  }, []);

  const flushPendingIce = useCallback(async (key: string, pc: RTCPeerConnection) => {
    const queued = pendingIceRef.current.get(key);
    if (!queued || !queued.length || !pc.remoteDescription) return;
    pendingIceRef.current.delete(key);
    for (const cand of queued) {
      await pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
    }
  }, []);

  // Cross-device hardened WebRTC helper (STUN+TURN, ICE queue, fresh MediaStream snapshots, unmute hook, single ICE restart, fallback handoff)
  const createPeer = useCallback((remoteSocketId: string, streamType: 'cam' | 'screen', initiator: boolean) => {
    const key = `${remoteSocketId}:${streamType}`;
    const existing = peersRef.current.get(key);
    if (existing) existing.close();
    const pendingTimer = iceBatchTimersRef.current.get(key);
    if (pendingTimer) {
      clearTimeout(pendingTimer);
      iceBatchTimersRef.current.delete(key);
    }
    iceBatchQueuesRef.current.delete(key);
    pendingIceRef.current.delete(key);
    iceRestartedRef.current.delete(key);

    const pc = new RTCPeerConnection(iceConfigRef.current);
    peersRef.current.set(key, pc);
    peerCreatedAtRef.current.set(key, Date.now());

    const localStream = streamType === 'screen' ? localScreenRef.current : localCamRef.current;
    if (localStream) {
      const liveTracks = localStream.getTracks().filter((t) => t.readyState === 'live');
      liveTracks.forEach((t) => {
        if (t.kind === 'video' && 'contentHint' in t) {
          try {
            t.contentHint = streamType === 'screen' ? 'detail' : 'motion';
          } catch {}
        }
        pc.addTrack(t, localStream);
      });
    }

    // Batch trickle ICE candidates (70ms window) -> cuts 50 relay packets down to 3-4 for instant handshake!
    const flushIceBatch = () => {
      const t = iceBatchTimersRef.current.get(key);
      if (t) {
        clearTimeout(t);
        iceBatchTimersRef.current.delete(key);
      }
      const list = iceBatchQueuesRef.current.get(key);
      if (!list || list.length === 0) return;
      iceBatchQueuesRef.current.delete(key);
      if (list.length === 1) {
        socketRef.current?.emit('webrtc:ice', { to: remoteSocketId, candidate: list[0], streamType });
      } else {
        socketRef.current?.emit('webrtc:ice', { to: remoteSocketId, candidates: list, streamType });
      }
    };

    pc.onicecandidate = (e) => {
      if (e.candidate) {
        const q = iceBatchQueuesRef.current.get(key) || [];
        q.push(typeof e.candidate.toJSON === 'function' ? e.candidate.toJSON() : e.candidate);
        iceBatchQueuesRef.current.set(key, q);
        if (q.length >= 8) {
          flushIceBatch();
        } else if (!iceBatchTimersRef.current.has(key)) {
          iceBatchTimersRef.current.set(key, window.setTimeout(flushIceBatch, 70));
        }
      } else {
        flushIceBatch();
      }
    };

    const collectedTracks = new Map<string, MediaStreamTrack>();
    const publishRemoteSnapshot = () => {
      const live = [...collectedTracks.values()].filter((t) => t.readyState === 'live');
      if (!live.length) return;
      // ALWAYS allocate a brand-new MediaStream so React detects audio->audio+video upgrades immediately!
      const fresh = new MediaStream(live);
      const iceOk = pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed';
      const hasUnmutedVid = fresh.getVideoTracks().some((t) => t.readyState === 'live' && t.enabled && !t.muted);
      if (streamType === 'screen') {
        setRemoteScreens((prev) => ({ ...prev, [remoteSocketId]: fresh }));
        setHideSharedScreen(false);
        // ONLY clear fallback frames once ICE actually connected & unmuted real video frames are flowing!
        if (iceOk && hasUnmutedVid) {
          frameBusRef.current?.clear(`${remoteSocketId}:screen`);
        }
      } else {
        setRemoteStreams((prev) => ({ ...prev, [remoteSocketId]: fresh }));
        if (iceOk && hasUnmutedVid) {
          frameBusRef.current?.clear(`${remoteSocketId}:cam`);
        }
      }
    };

    pc.ontrack = (e) => {
      applyLowLatencyReceiverHints(e.receiver, longDistanceRef.current);
      const addTrack = (tr: MediaStreamTrack) => {
        collectedTracks.set(tr.id, tr);
        tr.onunmute = () => publishRemoteSnapshot();
        tr.onended = () => {
          collectedTracks.delete(tr.id);
          publishRemoteSnapshot();
        };
      };
      if (e.streams && e.streams[0]) {
        e.streams[0].getTracks().forEach(addTrack);
      }
      addTrack(e.track);
      publishRemoteSnapshot();
    };

    pc.oniceconnectionstatechange = () => {
      const st = pc.iceConnectionState;
      if (st === 'connected' || st === 'completed') {
        iceRestartedRef.current.delete(key);
        publishRemoteSnapshot();
        // Only disable port-443 fallback immediately if this RTCPeerConnection actually carries an unmuted live track!
        // Do NOT tear down fallback audio immediately when only 1 track connects (e.g. video ready before audio)!
        // Let the 1.8s stability grace window in the watchdog confirm BOTH audio & video are smoothly flowing first.
        const hasLiveUnmuted = [...collectedTracks.values()].some(
          (t) => t.readyState === 'live' && t.enabled && !t.muted
        );
        if (hasLiveUnmuted && streamType === 'screen' && subscribedFallbackOutRef.current.has(key)) {
          missingMediaSinceRef.current.delete(key);
          lastFallbackSubAtRef.current.delete(key);
          subscribedFallbackOutRef.current.delete(key);
          socketRef.current?.emit('media:fallback-sub', { to: remoteSocketId, streamType, enabled: false });
        }
      } else if (st === 'disconnected' && peersRef.current.get(key) === pc) {
        // Mobile Wi-Fi/LTE handoff drop -> clear stability mark & engage relay backup immediately so speech never cuts!
        webrtcStableSinceRef.current.delete(key);
        publishRemoteSnapshot();
        if (!subscribedFallbackOutRef.current.has(key)) {
          subscribedFallbackOutRef.current.add(key);
          lastFallbackSubAtRef.current.set(key, Date.now());
          socketRef.current?.emit('media:fallback-sub', { to: remoteSocketId, streamType, enabled: true });
        }
      } else if (st === 'failed' && peersRef.current.get(key) === pc) {
        webrtcStableSinceRef.current.delete(key);
        // Immediately enable port-443 fallback so user sees/hears media without waiting for ICE restart timeout!
        if (!subscribedFallbackOutRef.current.has(key)) {
          subscribedFallbackOutRef.current.add(key);
          lastFallbackSubAtRef.current.set(key, Date.now());
          socketRef.current?.emit('media:fallback-sub', { to: remoteSocketId, streamType, enabled: true });
        }
        if (!iceRestartedRef.current.has(key)) {
          const myId = socketRef.current?.id || '';
          const shouldInitiateRestart = initiator || myId < remoteSocketId;
          if (shouldInitiateRestart) {
            iceRestartedRef.current.add(key);
            pc.createOffer({ iceRestart: true })
              .then((offer) =>
                pc
                  .setLocalDescription(tuneOpusSdpForLongDistance(offer, longDistanceRef.current))
                  .catch(() => pc.setLocalDescription(offer))
              )
              .then(() => {
                applyLowLatencySenderParams(pc, streamType, peersRef.current.size, longDistanceRef.current);
                socketRef.current?.emit('webrtc:offer', { to: remoteSocketId, sdp: pc.localDescription, streamType });
              })
              .catch(() => {});
          }
        }
      }
    };

    if (initiator) {
      pc.createOffer()
        .then((offer) =>
          pc
            .setLocalDescription(tuneOpusSdpForLongDistance(offer, longDistanceRef.current))
            .catch(() => pc.setLocalDescription(offer))
        )
        .then(() => {
          applyLowLatencySenderParams(pc, streamType, peersRef.current.size, longDistanceRef.current);
          socketRef.current?.emit('webrtc:offer', { to: remoteSocketId, sdp: pc.localDescription, streamType });
        })
        .catch(() => {});
    }
    return pc;
  }, []);

  const broadcastStreamToPeers = useCallback(
    (streamType: 'cam' | 'screen', list: LiveParticipant[], myId: string) => {
      // Prefer participantsRef.current to avoid stale closures after OS camera/mic permission dialog!
      const activeList = participantsRef.current.length > 0 ? participantsRef.current : list;
      const effectiveMyId = socketRef.current?.id || myId;
      // Hybrid large-class scaling: direct WebRTC for up to MAX_DIRECT_WEBRTC_PEERS (moderators/speakers first);
      // peers #13..#500 receive crystal-clear single-uplink multiplexed relay via targeted `fb:` sub-rooms!
      const targets = activeList
        .filter((p) => p.socketId !== effectiveMyId)
        .sort((a, b) => {
          const aPri = a.role === 'host' || a.role === 'operator' || a.canMic || a.canCam ? 0 : 1;
          const bPri = b.role === 'host' || b.role === 'operator' || b.canMic || b.canCam ? 0 : 1;
          return aPri - bPri;
        });
      const directTargets = targets.slice(0, MAX_DIRECT_WEBRTC_PEERS);
      directTargets.forEach((p) => {
        createPeer(p.socketId, streamType, true);
      });
      syncFallbackPublisher();
    },
    [createPeer, syncFallbackPublisher]
  );

  // Pull-request media from a single remote peer (or force all remote active cams/mics/screens)
  const requestRemotePeerMedia = useCallback((remoteSocketId: string, streamType: 'cam' | 'screen', withFallback = false) => {
    const s = socketRef.current;
    if (!s) return;
    lastMediaReqAtRef.current.set(`${remoteSocketId}:${streamType}`, Date.now());
    s.emit('webrtc:request-media', { to: remoteSocketId, streamType, force: true });
    if (withFallback) {
      subscribedFallbackOutRef.current.add(`${remoteSocketId}:${streamType}`);
      s.emit('media:fallback-sub', { to: remoteSocketId, streamType, enabled: true });
    }
  }, []);

  const reconnectAllRemoteMedia = useCallback(() => {
    unlockRemoteAudio();
    const myId = socketRef.current?.id || selfRef.current?.socketId;
    let nudged = 0;
    for (const p of participantsRef.current) {
      if (p.socketId === myId) continue;
      if (p.camOn || p.micOn) {
        requestRemotePeerMedia(p.socketId, 'cam', true);
        nudged++;
      }
      if (p.screenOn) {
        requestRemotePeerMedia(p.socketId, 'screen', true);
        nudged++;
      }
    }
    // Also re-offer our own active streams if we have any
    if (localCamRef.current && myId) broadcastStreamToPeers('cam', participantsRef.current, myId);
    if (localScreenRef.current && myId) broadcastStreamToPeers('screen', participantsRef.current, myId);
    toast(nudged > 0 ? 'درخواست اتصال مجدد صدا و تصویر ارسال شد.' : 'اتصال رسانه بروزرسانی شد.', 'info');
  }, [broadcastStreamToPeers, requestRemotePeerMedia, toast, unlockRemoteAudio]);

  // Join room handler — supports explicit guest mode (no token) or teacher/auth token override
  const joinRoom = useCallback(
    async (opts?: { asGuest?: boolean; authToken?: string; displayGuestName?: string; roomPassword?: string }) => {
      if (joining || joined) return;
      setLobbyError('');
      const asGuest = opts?.asGuest ?? entryMode === 'guest';
      const activeToken = asGuest ? undefined : (opts?.authToken ?? token ?? undefined);
      const cleanGuestName = (opts?.displayGuestName ?? guestName).trim();
      const activePassword = opts?.roomPassword ?? password;

      if (asGuest && !cleanGuestName) {
        const msg = 'لطفاً نام خود را برای ورود به‌عنوان مهمان وارد کنید.';
        setLobbyError(msg);
        toast(msg, 'error');
        return;
      }
      if (!asGuest && !activeToken) {
        const msg = 'لطفاً نام کاربری و رمز عبور مدرس را وارد کنید.';
        setLobbyError(msg);
        toast(msg, 'error');
        return;
      }

      joinedAsGuestRef.current = asGuest;
      roomAuthTokenRef.current = activeToken;
      setJoining(true);

      // Unlock mobile audio inside the user's join tap gesture & prepare fallback jitter player
      if (!mulawPlayerRef.current) {
        mulawPlayerRef.current = new MulawAudioJitterPlayer(() => setAudioBlocked(true));
      }
      mulawPlayerRef.current.setLongDistance(longDistanceRef.current);
      mulawPlayerRef.current.unlock();
      const customSrv = IS_STATIC_MODE ? getCustomServerUrl() : '';
      const useStaticSock = isStaticTransportActive();
      const iceServerBase = !useStaticSock ? customSrv || window.location.origin : '';
      // Ensure global multi-continent STUN + HMAC-SHA1 port-443 TURN (+ optional /api/ice geo-TURN) are ready
      await buildIceConfiguration({ serverBaseUrl: iceServerBase, forceRelay: getForceRelayMode() })
        .then((cfg) => {
          iceConfigRef.current = cfg;
        })
        .catch(() => {});

      if (socketRef.current) {
        socketRef.current.emit('room:unwatch-status');
        socketRef.current.disconnect();
        socketRef.current = null;
      }
      const socket: Socket | RoomSocketLike = useStaticSock
        ? createStaticRoomSocket()
        : io(customSrv || undefined, {
            path: '/socket.io',
            transports: ['websocket', 'polling'],
            timeout: 25_000,
            reconnectionDelay: 1000,
            reconnectionDelayMax: 12_000,
            randomizationFactor: 0.5,
          });
      socketRef.current = socket;

      if (useStaticSock) {
        socket.on('relay:status', (d: RelayStatusPayload) => {
          setRelayStatus(d.state);
          setRelayInfo(d);
        });
        socket.on('room:meta-updated', (d: { title: string; maxCameras: number; roomType: string }) => {
          if (d.title) setRoomTitle(d.title);
          if (d.maxCameras) setMaxCameras(d.maxCameras);
          if (d.roomType) setRoomType(d.roomType);
          setRoomProvisional(false);
        });
      }

      socket.on('connect_error', () => {
        setJoining(false);
        const msg = 'اتصال به سرور کلاس برقرار نشد. لطفاً اینترنت خود را بررسی کرده و دوباره تلاش کنید.';
        setLobbyError(msg);
        toast(msg, 'error');
        socket.disconnect();
      });

      const attemptRoomJoin = (activeSock: RoomSocketLike | Socket) => {
        activeSock.emit(
          'room:join',
          {
            slug,
            token: activeToken,
            guestName: asGuest ? cleanGuestName : undefined,
            password: activePassword,
          },
          (res: {
            ok: boolean;
            code?: string;
            waiting?: boolean;
            teacherPresent?: boolean;
            teacherName?: string;
            error?: string;
            self?: LiveParticipant;
            room?: Record<string, unknown>;
          }) => {
            setJoining(false);
            if (!res.ok || !res.room || !res.self) {
              // Strict Waiting-Room Gate: keep socket open in read-only waiting status and auto-join once teacher starts!
              if (res.code === 'CLASS_NOT_STARTED') {
                const wState = {
                  guestName: cleanGuestName || user?.name || 'مهمان',
                  password: activePassword,
                  teacherPresent: Boolean(res.teacherPresent),
                  teacherName: String(res.teacherName || ''),
                  message: res.error || 'کلاس هنوز توسط مدرس شروع نشده است.',
                  asGuest,
                  authToken: activeToken,
                };
                waitingRoomRef.current = wState;
                setWaitingRoom(wState);
                setLobbyError('');
                activeSock.emit('room:watch-status', {
                  slug,
                  guestName: wState.guestName,
                });
                return;
              }
              activeSock.disconnect();
              if (socketRef.current === activeSock) socketRef.current = null;
              const msg = res.error || 'ورود به اتاق ناموفق بود.';
              setLobbyError(msg);
              toast(msg, 'error');
              return;
            }
            waitingRoomRef.current = null;
            setWaitingRoom(null);
            setLobbyError('');
            const r = res.room;
            setSelf(res.self);
            setRoomId(Number(r.id));
            setRoomTitle(String(r.title));
            setRoomType(String(r.roomType));
            setMaxCameras(Number(r.maxCameras));
            setActiveVideos(Number(r.activeVideos || 0));
            setGlobalOnline(Number(r.globalOnline || 1));
            setMaxConcurrentUsers(Number(r.maxConcurrentUsers || 100));
            setRecordingEnabled(Boolean(r.recordingEnabled));
            setChatLocked(Boolean(r.chatLocked));
            setHostOnlyStage(Boolean(r.hostOnlyStage));
            setBoardAllowAll(Boolean(r.boardAllowAll));
            setClassStarted(Boolean(r.classStarted));
            setWaitingCount(Number(r.waitingCount || 0));
            setWaitingNames(Array.isArray(r.waitingNames) ? (r.waitingNames as string[]) : []);
            setWbPage(Number(r.wbPage || 1));
            setWbTotalPages(Number(r.wbTotalPages || 3));
            setWbBg((r.wbBg as typeof wbBg) || 'white');
            setStrokes((r.strokes as WhiteboardStroke[]) || []);
            const sl = r.slide as SlideState;
            setSlide(sl);
            setFollowLock(sl.followLock !== false);
            setSpotlightSocketId(sl.spotlightSocketId || null);
            const initParts = (r.participants as LiveParticipant[]) || [];
            prevScreenOnSidsRef.current = new Set(initParts.filter((u) => u.screenOn).map((u) => u.socketId));
            const anyScreenActive = initParts.some((u) => u.screenOn);
            if (sl.mode === 'gallery' || sl.layout === 'gallery') {
              setLayout('gallery');
            } else if (sl.mode === 'screen' || anyScreenActive) {
              setLayout('stage');
              setHideSharedScreen(false);
            } else if (sl.mode === 'whiteboard') {
              setLayout('stage');
              setStageTab('whiteboard');
              setHideSharedScreen(true);
            } else if (sl.syncSeq && sl.syncSeq > 0) {
              setLayout('stage');
              setStageTab('slides');
              setHideSharedScreen(true);
            } else if (r.roomType === 'video_conference') {
              setLayout('gallery');
            }
            setParticipants(initParts);
            setRoomTotalCount(Math.max(initParts.length, Number(r.totalParticipants) || 0));
            setPermRequests((r.permRequests as PermissionRequestItem[]) || []);
            setApprovedBanner(null);
            setPermissionPopup(null);
            prevSelfPermsRef.current = {
              mic: Boolean(res.self.canMic),
              cam: Boolean(res.self.canCam),
              screen: Boolean(res.self.canScreen),
              board: Boolean(res.self.canBoard),
            };
            setMessages((r.messages as ChatMessage[]) || []);
            setQa((r.qa as QAItem[]) || []);
            setPolls((r.polls as PollItem[]) || []);
            const initActs = Array.isArray(r.activities) ? (r.activities as LiveActivity[]) : [];
            setActivities(initActs);
            const amMod = res.self.role === 'host' || res.self.role === 'operator';
            const selfSid = res.self.socketId;
            if (!amMod) {
              const firstPending = initActs.find((a) => a.active && !a.submissions?.[selfSid]);
              if (firstPending) {
                seenActivityPushRef.current.add(`${firstPending.id}:${firstPending.pushNonce || 1}`);
                setActiveStudentActivity(firstPending);
              }
            }
            setIsRecording(Boolean(r.isRecording));
            setRecordingBy(String(r.recordingBy || ''));
            setEduTimer((r.eduTimer as ClassTimerState | null) || null);
            setEduPick((r.eduPick as RandomPickState | null) || null);
            setEduPickModName(typeof r.eduPickName === 'string' ? r.eduPickName : null);
            setJoined(true);
            loadFiles(Number(r.id));
            // Immediately request live media from any user already streaming when we enter (e.g. after waiting room!)
            const initialList = (r.participants as LiveParticipant[]) || [];
            const mySid = res.self.socketId;
            window.setTimeout(() => {
              const sNow = socketRef.current;
              if (!sNow) return;
              for (const p of initialList) {
                if (p.socketId === mySid) continue;
                if (p.camOn || p.micOn) sNow.emit('webrtc:request-media', { to: p.socketId, streamType: 'cam' });
                if (p.screenOn) sNow.emit('webrtc:request-media', { to: p.socketId, streamType: 'screen' });
              }
            }, 450);
          }
        );
      };

      socket.on('connect', () => {
        attemptRoomJoin(socket);
      });

      // Live waiting-room updates -> automatically enter the millisecond teacher starts the class!
      let autoJoiningFromWait = false;
      socket.on(
        'room:status',
        (st: { classStarted: boolean; teacherPresent?: boolean; teacherName?: string }) => {
          if (!waitingRoomRef.current) return;
          const nextW = {
            ...waitingRoomRef.current,
            teacherPresent: Boolean(st.teacherPresent),
            teacherName: String(st.teacherName || waitingRoomRef.current.teacherName || ''),
          };
          waitingRoomRef.current = nextW;
          setWaitingRoom(nextW);
          if (st.classStarted && !autoJoiningFromWait) {
            autoJoiningFromWait = true;
            setJoining(true);
            toast('کلاس شروع شد! در حال ورود خودکار...', 'success');
            attemptRoomJoin(socket);
            window.setTimeout(() => {
              autoJoiningFromWait = false;
            }, 3000);
          }
        }
      );

      socket.on('room:waiting-updated', (d: { waitingCount: number; waitingNames?: string[] }) => {
        const nextCount = Number(d?.waitingCount || 0);
        setWaitingCount((prev) => {
          if (nextCount > prev && isModeratorRef.current) {
            playGentleNotificationChime();
          }
          return nextCount;
        });
        setWaitingNames(Array.isArray(d?.waitingNames) ? d.waitingNames : []);
      });

      socket.on('room:class-state', (d: { started: boolean; by?: string }) => {
        setClassStarted(Boolean(d.started));
        if (d.started) {
          toast(`✅ کلاس توسط ${d.by || 'مدرس'} شروع شد — ورود مهمان‌ها باز است.`, 'success');
        } else {
          toast(`⏸ ورود مهمان‌ها توسط ${d.by || 'مدرس'} بسته شد.`, 'info');
        }
      });

      socket.on('room:class-ended', (d: { by?: string; reason?: string }) => {
        const gName = selfRef.current?.name || cleanGuestName || 'مهمان';
        cleanupMediaRef.current();
        setJoined(false);
        setJoining(false);
        setSelf(null);
        setClassStarted(false);
        setUnreadChat(0);
        const wState = {
          guestName: gName,
          password: activePassword,
          teacherPresent: true,
          teacherName: String(d?.by || ''),
          message: d?.reason || 'کلاس توسط مدرس متوقف شد. تا شروع مجدد در اتاق انتظار بمانید.',
          asGuest,
          authToken: activeToken,
        };
        waitingRoomRef.current = wState;
        setWaitingRoom(wState);
        autoJoiningFromWait = false;
        socket.emit('room:watch-status', { slug, guestName: gName });
        toast(wState.message, 'info');
      });

      socket.on('room:user-joined', (data: { participant: LiveParticipant; participants: LiveParticipant[]; totalParticipants?: number; activeVideos: number; globalOnline: number }) => {
        setParticipants(data.participants);
        setRoomTotalCount(Math.max(data.participants.length, Number(data.totalParticipants) || 0));
        setActiveVideos(data.activeVideos);
        setGlobalOnline(data.globalOnline);
        // Never stamp guest/student names over the teacher's or classroom's screen!
        if (data.participant.role === 'host') {
          toast(`برگزارکننده (${data.participant.name}) وارد کلاس شد.`, 'info');
        }
        // Respect MAX_DIRECT_WEBRTC_PEERS cap so large classes NEVER spawn 50+ simultaneous WebRTC peers & melt CPU/uplink!
        const isPriorityJoiner =
          data.participant.role === 'host' ||
          data.participant.role === 'operator' ||
          data.participant.canMic ||
          data.participant.canCam;
        const countActiveTypePeers = (st: 'cam' | 'screen') => {
          let c = 0;
          for (const [k, pc] of peersRef.current.entries()) {
            if (k.endsWith(`:${st}`) && pc.connectionState !== 'closed' && pc.connectionState !== 'failed') c++;
          }
          return c;
        };
        if (localCamRef.current && (isPriorityJoiner || countActiveTypePeers('cam') < MAX_DIRECT_WEBRTC_PEERS)) {
          createPeer(data.participant.socketId, 'cam', true);
        }
        if (localScreenRef.current && (isPriorityJoiner || countActiveTypePeers('screen') < MAX_DIRECT_WEBRTC_PEERS)) {
          createPeer(data.participant.socketId, 'screen', true);
        }
      });

      socket.on('room:user-left', (data: { socketId: string; participants: LiveParticipant[]; totalParticipants?: number; activeVideos: number; globalOnline: number }) => {
        setParticipants(data.participants);
        setRoomTotalCount(Math.max(data.participants.length, Number(data.totalParticipants) || 0));
        setActiveVideos(data.activeVideos);
        setGlobalOnline(data.globalOnline);
        for (const t of ['cam', 'screen']) {
          const k = `${data.socketId}:${t}`;
          const pc = peersRef.current.get(k);
          if (pc) {
            pc.close();
            peersRef.current.delete(k);
          }
          const bt = iceBatchTimersRef.current.get(k);
          if (bt) {
            clearTimeout(bt);
            iceBatchTimersRef.current.delete(k);
          }
          iceBatchQueuesRef.current.delete(k);
          webrtcStableSinceRef.current.delete(k);
          peerCreatedAtRef.current.delete(k);
          pendingIceRef.current.delete(k);
          iceRestartedRef.current.delete(k);
          remoteSdpSessRef.current.delete(k);
          missingMediaSinceRef.current.delete(k);
          lastMediaReqAtRef.current.delete(k);
          lastFallbackSubAtRef.current.delete(k);
          subscribedFallbackOutRef.current.delete(k);
        }
        fallbackCamSubsRef.current.delete(data.socketId);
        fallbackScreenSubsRef.current.delete(data.socketId);
        mulawPlayerRef.current?.clearPeer(data.socketId);
        frameBusRef.current?.clearPeer(data.socketId);
        syncFallbackPublisher();
        setRemoteStreams((prev) => {
          const next = { ...prev };
          delete next[data.socketId];
          return next;
        });
        setRemoteScreens((prev) => {
          const next = { ...prev };
          delete next[data.socketId];
          return next;
        });
      });

      socket.on('room:participants-updated', (data: { participants: LiveParticipant[]; totalParticipants?: number; activeVideos: number; globalOnline?: number }) => {
        setParticipants(data.participants);
        setRoomTotalCount(Math.max(data.participants.length, Number(data.totalParticipants) || 0));
        setActiveVideos(data.activeVideos);
        if (typeof data.globalOnline === 'number') setGlobalOnline(data.globalOnline);
        const me = data.participants.find((p) => p.socketId === socket.id);
        if (me) {
          const prev = prevSelfPermsRef.current;
          const modRole = me.role === 'host' || me.role === 'operator';
          if (prev && !modRole) {
            const gained: PermissionGrantFlags = {
              mic: !prev.mic && Boolean(me.canMic),
              cam: !prev.cam && Boolean(me.canCam),
              screen: !prev.screen && Boolean(me.canScreen),
              board: !prev.board && Boolean(me.canBoard),
            };
            if (
              (gained.mic || gained.cam || gained.screen || gained.board) &&
              Date.now() - lastPermPopupAtRef.current > 450
            ) {
              const allFour = gained.mic && gained.cam && gained.screen && gained.board;
              const derivedKind: PermissionKind = allFour
                ? 'all'
                : gained.mic && gained.cam
                  ? 'both'
                  : gained.mic
                    ? 'mic'
                    : gained.cam
                      ? 'cam'
                      : gained.screen
                        ? 'screen'
                        : 'board';
              const info = { kind: derivedKind, by: 'مدرس', granted: gained };
              setApprovedBanner(info);
              setPermissionPopup(info);
              playGentleNotificationChime();
            }
          }
          // Instant kill-switch: if host revokes canScreen or blocks stage for any student (or operator),
          // immediately stop local display capture AND Android MediaProjection foreground service!
          if (prev && me.role !== 'host' && (!me.canScreen || me.stageBlocked)) {
            const hadLocalScreen = Boolean(localScreenRef.current);
            if (hadLocalScreen) {
              localScreenRef.current?.getTracks().forEach((t) => {
                t.onended = null;
                t.onmute = null;
                t.stop();
              });
              localScreenRef.current = null;
              setLocalScreenStream(null);
              setPhoneCastSlides(null);
              setMobileShareModalOpen(false);
              notifyAndroidBridgeStop();
              peersRef.current.forEach((pc, key) => {
                if (key.endsWith(':screen')) {
                  pc.close();
                  peersRef.current.delete(key);
                }
              });
              socketRef.current?.emit('media:toggle', { kind: 'screen', enabled: false });
              syncFallbackPublisher();
              toast('⛔ دسترسی اشتراک صفحه شما توسط مدرس لغو و پخش متوقف شد.', 'info');
            } else if (prev.screen) {
              setPhoneCastSlides(null);
              setMobileShareModalOpen(false);
              notifyAndroidBridgeStop();
              socketRef.current?.emit('media:toggle', { kind: 'screen', enabled: false });
              syncFallbackPublisher();
            }
          }
          prevSelfPermsRef.current = {
            mic: Boolean(me.canMic),
            cam: Boolean(me.canCam),
            screen: Boolean(me.canScreen),
            board: Boolean(me.canBoard),
          };
          setSelf(me);
        }

        // Clean up frozen remote screen shares & dead remote camera/mic peers immediately when presenter turns them off
        const byId = new Map(data.participants.map((p) => [p.socketId, p]));
        setRemoteScreens((prev) => {
          let changed = false;
          const next = { ...prev };
          for (const sid of Object.keys(next)) {
            const p = byId.get(sid);
            if (!p || !p.screenOn) {
              delete next[sid];
              const pc = peersRef.current.get(`${sid}:screen`);
              if (pc) {
                pc.close();
                peersRef.current.delete(`${sid}:screen`);
              }
              missingMediaSinceRef.current.delete(`${sid}:screen`);
              subscribedFallbackOutRef.current.delete(`${sid}:screen`);
              changed = true;
            }
          }
          return changed ? next : prev;
        });

        for (const p of data.participants) {
          if (!p.screenOn) frameBusRef.current?.clear(`${p.socketId}:screen`);
          if (!p.camOn) frameBusRef.current?.clear(`${p.socketId}:cam`);
        }

        // Auto-snap students quietly onto any NEWLY started remote screen share (no repetitive top banner!)
        const nextScreenSids = new Set(data.participants.filter((u) => u.screenOn).map((u) => u.socketId));
        for (const u of data.participants) {
          if (u.screenOn && u.socketId !== socket.id && !prevScreenOnSidsRef.current.has(u.socketId)) {
            setLayout('stage');
            setHideSharedScreen(false);
            setSpotlightSocketId(null);
            // Never interrupt a user actively reading/typing in Chat!
            if (typeof window !== 'undefined' && window.innerWidth < 768 && sideTabRef.current !== 'chat') {
              setSidebarOpen(false);
            }
          }
        }
        prevScreenOnSidsRef.current = nextScreenSids;

        setRemoteStreams((prev) => {
          let changed = false;
          const next = { ...prev };
          for (const sid of Object.keys(next)) {
            const p = byId.get(sid);
            if (!p || (!p.camOn && !p.micOn)) {
              delete next[sid];
              const pc = peersRef.current.get(`${sid}:cam`);
              if (pc) {
                pc.close();
                peersRef.current.delete(`${sid}:cam`);
              }
              changed = true;
            }
          }
          return changed ? next : prev;
        });
      });

      socket.on('user:hand-raised', (_d: { socketId: string; name: string }) => {
        if (isModeratorRef.current) {
          if (!soundMutedRef.current) playGentleNotificationChime();
          toast('✋ یک شرکت‌کننده دست خود را بالا برد (پنل کاربران).', 'info');
        }
      });

      // Student Permission Request & Teacher Approval listeners
      socket.on('perm:requests-updated', (d: { requests: PermissionRequestItem[] }) => {
        setPermRequests(Array.isArray(d?.requests) ? d.requests : []);
      });

      socket.on('perm:requested', (item: PermissionRequestItem) => {
        if (isModeratorRef.current && item?.kind) {
          if (!soundMutedRef.current) playGentleNotificationChime();
          toast(`✋ درخواست جدید اجازه ${permKindLabel(item.kind)} (پنل کاربران)`, 'info');
        }
      });

      socket.on(
        'perm:result',
        (d: { approve: boolean; kind: PermissionKind; by?: string; granted?: PermissionGrantFlags }) => {
          const label = permKindLabel(d.kind);
          if (d.approve) {
            const granted: PermissionGrantFlags = d.granted || {
              mic: d.kind === 'mic' || d.kind === 'both' || d.kind === 'all',
              cam: d.kind === 'cam' || d.kind === 'both' || d.kind === 'all',
              screen: d.kind === 'screen' || d.kind === 'all',
              board: d.kind === 'board' || d.kind === 'all',
            };
            lastPermPopupAtRef.current = Date.now();
            const info = { kind: d.kind, by: d.by || 'مدرس', granted };
            setApprovedBanner(info);
            setPermissionPopup((prev) =>
              prev
                ? {
                    kind:
                      (prev.granted.mic || granted.mic) &&
                      (prev.granted.cam || granted.cam) &&
                      (prev.granted.screen || granted.screen) &&
                      (prev.granted.board || granted.board)
                        ? 'all'
                        : (prev.granted.mic || granted.mic) && (prev.granted.cam || granted.cam)
                          ? 'both'
                          : d.kind,
                    by: d.by || prev.by,
                    granted: {
                      mic: prev.granted.mic || granted.mic,
                      cam: prev.granted.cam || granted.cam,
                      screen: prev.granted.screen || granted.screen,
                      board: prev.granted.board || granted.board,
                    },
                  }
                : info
            );
            playGentleNotificationChime();
            toast(`✅ ${d.by || 'مدرس'} اجازه ${label} شما را فعال کرد!`, 'success');
          } else {
            setApprovedBanner((prev) => (prev && prev.kind === d.kind ? null : prev));
            toast(`درخواست اجازه ${label} شما توسط ${d.by || 'مدرس'} رد شد.`, 'error');
          }
        }
      );

      socket.on('chat:message', (msg: ChatMessage) => {
        setMessages((prev) => (prev.some((x) => x.id === msg.id) ? prev : [...prev, msg]));
        if (msg.senderSocketId !== socket.id && (!sidebarOpenRef.current || sideTabRef.current !== 'chat')) {
          setUnreadChat((c) => c + 1);
          const isPriv = Boolean(msg.channel === 'teacher' || msg.privateToSocketId);
          if (isPriv && !soundMutedRef.current) {
            playGentleNotificationChime();
          }
          const previewLabel =
            isModeratorRef.current || msg.senderRole === 'host'
              ? msg.senderName
              : msg.senderRole === 'operator'
                ? 'ادمین'
                : isPriv
                  ? 'پیام خصوصی جدید'
                  : 'پیام جدید در چت';
          const previewText = msg.text || (msg.fileName ? `📎 ${msg.fileName}` : 'پیام جدید');
          setChatPreview({ label: previewLabel, text: previewText.slice(0, 80), isPrivate: isPriv });
          if (chatPreviewTimerRef.current) window.clearTimeout(chatPreviewTimerRef.current);
          chatPreviewTimerRef.current = window.setTimeout(() => setChatPreview(null), 4800);
        }
      });

      socket.on('qa:updated', (list: QAItem[]) => setQa(list));
      socket.on('poll:updated', (list: PollItem[]) => setPolls(list));

      socket.on('activity:updated', (list: LiveActivity[]) => {
        const clean = Array.isArray(list) ? list : [];
        setActivities(clean);
        // Keep open overlay refreshed with live results
        setActiveStudentActivity((cur) => {
          if (!cur) return cur;
          const updated = clean.find((a) => a.id === cur.id);
          return updated || null;
        });
        // Auto-open active unanswered activity for late-joining students (including static mode state-sync!)
        if (!isModeratorRef.current) {
          const mySid = selfRef.current?.socketId || socket.id || '';
          const pending = clean.find(
            (a) =>
              a.active &&
              (!mySid || !a.submissions?.[mySid]) &&
              !seenActivityPushRef.current.has(`${a.id}:${a.pushNonce || 1}`)
          );
          if (pending) {
            seenActivityPushRef.current.add(`${pending.id}:${pending.pushNonce || 1}`);
            playGentleNotificationChime();
            setActiveStudentActivity(pending);
          }
        }
      });

      socket.on('activity:push', (act: LiveActivity) => {
        if (!act?.id) return;
        setActivities((prev) => [act, ...prev.filter((x) => x.id !== act.id)]);
        if (!isModeratorRef.current) {
          const key = `${act.id}:${act.pushNonce || 1}`;
          seenActivityPushRef.current.add(key);
          playGentleNotificationChime();
          setActiveStudentActivity(act);
        }
      });

      const flashStageNotice = (msg: string, key?: string) => {
        const dedupeKey = key || msg;
        if (lastStageNoticeKeyRef.current === dedupeKey) return;
        lastStageNoticeKeyRef.current = dedupeKey;
        if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
        setTeacherStageNotice(msg);
        noticeTimerRef.current = window.setTimeout(() => setTeacherStageNotice(null), 2200);
      };

      const applySyncedStage = (sl: SlideState, force = false) => {
        const locked = sl.followLock !== false;
        setFollowLock(locked);
        setSpotlightSocketId(sl.spotlightSocketId || null);
        const me = selfRef.current;
        const amPresenter = me ? ['host', 'operator', 'presenter'].includes(me.role) : false;
        if (amPresenter && !force) return;
        if (!locked && !force) {
          return;
        }
        const byName = sl.updatedBy || 'برگزارکننده';
        const keepChatOpen = sideTabRef.current === 'chat';
        const stageSig = `${sl.mode}|${sl.layout || 'stage'}|${sl.spotlightSocketId || ''}|${sl.fileUrl || ''}|${sl.page || 1}|${sl.magicBoardOverlay ? 1 : 0}`;
        if (sl.mode === 'gallery' || sl.layout === 'gallery') {
          setLayout('gallery');
          setSpotlightSocketId(null);
          flashStageNotice(`👥 ${byName} نمای دوربین‌ها را فعال کرد`, stageSig);
        } else if (sl.mode === 'screen') {
          // Only snap silently to screen when someone is ACTUALLY sharing (never show repeated top sharing banner!)
          const anyActiveScreen = participantsRef.current.some((u) => u.screenOn);
          if (anyActiveScreen) {
            setLayout('stage');
            setHideSharedScreen(false);
            setSpotlightSocketId(null);
            if (typeof window !== 'undefined' && window.innerWidth < 768 && !keepChatOpen) setSidebarOpen(false);
          }
          lastStageNoticeKeyRef.current = stageSig;
          setTeacherStageNotice(null);
        } else if (sl.spotlightSocketId) {
          setLayout('stage');
          setHideSharedScreen(true);
          setSpotlightSocketId(sl.spotlightSocketId);
          if (typeof window !== 'undefined' && window.innerWidth < 768 && !keepChatOpen) setSidebarOpen(false);
          const spObj = participantsRef.current.find((u) => u.socketId === sl.spotlightSocketId);
          flashStageNotice(
            spObj?.role === 'host'
              ? `⭐ دوربین برگزارکننده (${spObj.name}) تمام‌صفحه شد`
              : '⭐ نمای دوربین تمام‌صفحه شد',
            stageSig
          );
        } else if (sl.mode === 'whiteboard') {
          setLayout('stage');
          setStageTab('whiteboard');
          setHideSharedScreen(true);
          setSpotlightSocketId(null);
          if (typeof window !== 'undefined' && window.innerWidth < 768 && !keepChatOpen) setSidebarOpen(false);
          flashStageNotice(`✏️ ${byName} تخته سفید را باز کرد`, stageSig);
        } else {
          setLayout('stage');
          setStageTab('slides');
          setHideSharedScreen(true);
          setSpotlightSocketId(null);
          if (typeof window !== 'undefined' && window.innerWidth < 768 && !keepChatOpen) setSidebarOpen(false);
          if (sl.mode === 'web') {
            flashStageNotice(`🌐 ${byName} صفحه وب «${sl.fileName || ''}» را باز کرد`, stageSig);
          } else if (sl.magicBoardOverlay) {
            flashStageNotice(`✨ ${byName} تخته جادویی روی اسلاید را فعال کرد`, stageSig);
          } else if (sl.mode === 'media') {
            flashStageNotice(`🎬 ${byName} فایل رسانه‌ای «${sl.fileName}» را پخش کرد`, stageSig);
          } else if (sl.fileName) {
            flashStageNotice(`📄 ${byName} اسلاید «${sl.fileName}» (ص ${toFaDigits(sl.page || 1)}) را باز کرد`, stageSig);
          }
        }
      };

      socket.on('wb:stroke', (stroke: WhiteboardStroke) => {
        if (!stroke?.id) return;
        setStrokes((prev) => (prev.some((x) => x.id === stroke.id) ? prev : [...prev, stroke]));
        if (stroke.authorSocketId) {
          setRemoteDrafts((prev) => {
            if (!prev[stroke.authorSocketId!]) return prev;
            const copy = { ...prev };
            delete copy[stroke.authorSocketId!];
            return copy;
          });
        }
        // Even if a student missed slide:update, writing on whiteboard auto-brings them right here!
        const me = selfRef.current;
        const isStudent = me && !['host', 'operator', 'presenter'].includes(me.role);
        if (isStudent && followLockRef.current && stroke.layer === 'simple') {
          if (stageTabRef.current !== 'whiteboard') {
            setLayout('stage');
            setStageTab('whiteboard');
            setHideSharedScreen(true);
            setSpotlightSocketId(null);
            if (typeof window !== 'undefined' && window.innerWidth < 768 && sideTabRef.current !== 'chat') {
              setSidebarOpen(false);
            }
            flashStageNotice('✏️ برگزارکننده روی تخته سفید می‌نویسد');
          }
        } else if (isStudent && followLockRef.current && stroke.layer === 'magic') {
          setLayout('stage');
          setStageTab('slides');
          setHideSharedScreen(true);
          setSpotlightSocketId(null);
        }
      });
      socket.on('wb:draft', (data: { socketId: string; stroke: WhiteboardStroke | null }) => {
        if (!data?.socketId) return;
        setRemoteDrafts((prev) => {
          if (!data.stroke) {
            if (!prev[data.socketId]) return prev;
            const copy = { ...prev };
            delete copy[data.socketId];
            return copy;
          }
          return { ...prev, [data.socketId]: data.stroke };
        });
      });
      socket.on('wb:sync', (data: { strokes: WhiteboardStroke[] }) => {
        setStrokes(data.strokes);
        setRemoteDrafts({});
      });
      socket.on('wb:config', (cfg: { wbPage: number; wbTotalPages: number; wbBg: WhiteboardBg; boardAllowAll: boolean }) => {
        setWbPage(cfg.wbPage);
        setWbTotalPages(cfg.wbTotalPages);
        setWbBg(cfg.wbBg);
        setBoardAllowAll(cfg.boardAllowAll);
        const me = selfRef.current;
        const isStudent = me && !['host', 'operator', 'presenter'].includes(me.role);
        if (isStudent && followLockRef.current && stageTabRef.current !== 'whiteboard' && slideRef.current.mode === 'whiteboard') {
          setLayout('stage');
          setStageTab('whiteboard');
          setHideSharedScreen(true);
          setSpotlightSocketId(null);
        }
      });
      socket.on('wb:laser', (pos: { socketId: string; x: number; y: number; active: boolean }) => {
        setRemoteLasers((prev) => ({ ...prev, [pos.socketId]: { x: pos.x, y: pos.y, active: pos.active } }));
        if (pos.active) {
          const prevT = laserTimersRef.current.get(pos.socketId);
          if (prevT) window.clearTimeout(prevT);
          const tid = window.setTimeout(() => {
            laserTimersRef.current.delete(pos.socketId);
            setRemoteLasers((prev) => {
              const cur = prev[pos.socketId];
              if (!cur || !cur.active) return prev;
              return { ...prev, [pos.socketId]: { ...cur, active: false } };
            });
          }, 2600);
          laserTimersRef.current.set(pos.socketId, tid);
        }
      });

      socket.on('tool:timer', (t: ClassTimerState | null) => {
        setEduTimer(t || null);
      });

      socket.on('tool:picker', (pk: RandomPickState | null) => {
        setEduPick(pk || null);
        if (!pk) {
          setEduPickModName(null);
          setDismissedPickId(null);
        } else {
          setDismissedPickId((cur) => (cur === pk.id ? cur : null));
        }
      });

      socket.on('tool:picker-name', (info: { id: string; pickedSocketId: string; pickedName: string }) => {
        // Server unicasts real name ONLY to room moderators; double-check client role defensively
        const curRole = selfRef.current?.role;
        if (curRole === 'host' || curRole === 'operator') {
          setEduPickModName(String(info?.pickedName || ''));
        }
      });

      socket.on('slide:update', (sl: SlideState) => {
        setSlide(sl);
        applySyncedStage(sl, false);
      });

      socket.on('room:settings-updated', (s: { chatLocked?: boolean; hostOnlyStage?: boolean }) => {
        if (s.chatLocked !== undefined) setChatLocked(s.chatLocked);
        if (s.hostOnlyStage !== undefined) setHostOnlyStage(s.hostOnlyStage);
      });

      socket.on('room:reaction', (r: { id: string; emoji: string }) => {
        const left = 15 + Math.random() * 70;
        setFloatingReactions((prev) => [...prev.slice(-12), { id: r.id, emoji: r.emoji, left }]);
        setTimeout(() => {
          setFloatingReactions((prev) => prev.filter((x) => x.id !== r.id));
        }, 2300);
      });

      socket.on('rec:status', (d: { isRecording: boolean; recordingBy: string }) => {
        if (d.isRecording && !recStartRef.current) recStartRef.current = Date.now();
        if (!d.isRecording) recStartRef.current = 0;
        setIsRecording(d.isRecording);
        setRecordingBy(d.recordingBy);
      });

      socket.on('mod:force-media', (d: { kind: 'mic' | 'cam' | 'screen' }) => {
        setApprovedBanner(null);
        if (d.kind === 'mic' && localCamRef.current) {
          localCamRef.current.getAudioTracks().forEach((t) => (t.enabled = false));
          toast('میکروفون شما توسط مدرس/اپراتور قطع شد.', 'info');
        }
        if (d.kind === 'cam') {
          stopDemoResources();
          if (localCamRef.current) {
            localCamRef.current.getVideoTracks().forEach((t) => t.stop());
            const audioTracks = localCamRef.current.getAudioTracks();
            localCamRef.current = audioTracks.length > 0 ? new MediaStream(audioTracks) : null;
          }
          setLocalCamStream(null);
          toast('دوربین شما توسط مدرس/اپراتور غیرفعال شد.', 'info');
        }
        if (d.kind === 'screen') {
          localScreenRef.current?.getTracks().forEach((t) => {
            t.onended = null;
            t.onmute = null;
            t.stop();
          });
          localScreenRef.current = null;
          setLocalScreenStream(null);
          setPhoneCastSlides(null);
          setMobileShareModalOpen(false);
          notifyAndroidBridgeStop();
          peersRef.current.forEach((pc, key) => {
            if (key.endsWith(':screen')) {
              pc.close();
              peersRef.current.delete(key);
            }
          });
          toast('اشتراک صفحه شما توسط مدرس/اپراتور متوقف شد.', 'info');
        }
        syncFallbackPublisher();
      });

      socket.on('mod:kicked', (d: { reason: string }) => {
        toast(d.reason, 'error');
        cleanupAndExit();
      });

      // WebRTC signaling listeners (fresh RTCPeerConnection on new SDP session id + glare resolution + ICE buffer)
      socket.on('webrtc:offer', async (d: { from: string; sdp: RTCSessionDescriptionInit; streamType: 'cam' | 'screen' }) => {
        const sType = d.streamType || 'cam';
        const key = `${d.from}:${sType}`;
        const incomingSess = extractSdpSessionId(d.sdp?.sdp);
        const prevSess = remoteSdpSessRef.current.get(key) || '';
        try {
          const existing = peersRef.current.get(key);
          const polite = (socket.id || '') > d.from;
          let pc = existing;

          if (existing && existing.signalingState === 'have-local-offer') {
            if (!polite) {
              // Impolite peer keeps its own outgoing offer — remote polite peer will accept it
              return;
            }
            // Polite peer recreates a clean answering peer (more reliable across mobile Chrome/Safari than rollback!)
            pc = createPeer(d.from, sType, false);
          } else if (
            !existing ||
            existing.connectionState === 'closed' ||
            existing.connectionState === 'failed' ||
            existing.iceConnectionState === 'failed' ||
            (incomingSess && prevSess && incomingSess !== prevSess)
          ) {
            // Remote created a brand-new RTCPeerConnection (e.g. toggled cam/mic or retried) -> answer on a fresh peer
            // so m-line order & our own local tracks attach cleanly without InvalidAccessError!
            pc = createPeer(d.from, sType, false);
          }

          if (!pc) pc = createPeer(d.from, sType, false);
          if (incomingSess) remoteSdpSessRef.current.set(key, incomingSess);
          await pc.setRemoteDescription(new RTCSessionDescription(d.sdp));
          await flushPendingIce(key, pc);
          const ans = await pc.createAnswer();
          await pc
            .setLocalDescription(tuneOpusSdpForLongDistance(ans, longDistanceRef.current))
            .catch(() => pc.setLocalDescription(ans));
          applyLowLatencySenderParams(pc, sType, peersRef.current.size, longDistanceRef.current);
          socket.emit('webrtc:answer', { to: d.from, sdp: pc.localDescription, streamType: sType });
        } catch {
          try {
            const fresh = createPeer(d.from, sType, false);
            if (incomingSess) remoteSdpSessRef.current.set(key, incomingSess);
            await fresh.setRemoteDescription(new RTCSessionDescription(d.sdp));
            await flushPendingIce(key, fresh);
            const ans = await fresh.createAnswer();
            await fresh
              .setLocalDescription(tuneOpusSdpForLongDistance(ans, longDistanceRef.current))
              .catch(() => fresh.setLocalDescription(ans));
            applyLowLatencySenderParams(fresh, sType, peersRef.current.size, longDistanceRef.current);
            socket.emit('webrtc:answer', { to: d.from, sdp: fresh.localDescription, streamType: sType });
          } catch {
            // ignore disconnected peer
          }
        }
      });

      socket.on('webrtc:answer', async (d: { from: string; sdp: RTCSessionDescriptionInit; streamType: 'cam' | 'screen' }) => {
        const sType = d.streamType || 'cam';
        const key = `${d.from}:${sType}`;
        const pc = peersRef.current.get(key);
        if (pc && pc.signalingState === 'have-local-offer') {
          await pc
            .setRemoteDescription(new RTCSessionDescription(d.sdp))
            .then(() => flushPendingIce(key, pc))
            .catch(() => {});
        }
      });

      socket.on(
        'webrtc:ice',
        async (d: {
          from: string;
          candidate?: RTCIceCandidateInit;
          candidates?: RTCIceCandidateInit[];
          streamType?: 'cam' | 'screen';
        }) => {
          const list: RTCIceCandidateInit[] = [];
          if (Array.isArray(d.candidates)) list.push(...d.candidates);
          else if (d.candidate) list.push(d.candidate);
          if (list.length === 0) return;
          const key = `${d.from}:${d.streamType || 'cam'}`;
          const pc = peersRef.current.get(key);
          if (pc && pc.remoteDescription && pc.remoteDescription.type) {
            for (const c of list) {
              await pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
            }
          } else {
            const q = pendingIceRef.current.get(key) || [];
            for (const c of list) {
              if (q.length < 80) q.push(c);
            }
            pendingIceRef.current.set(key, q);
          }
        }
      );

      // Pull-based media retry: never destroy a healthy or freshly-negotiating (<5s) peer!
      // Also enforces hybrid mesh cap (MAX_DIRECT_WEBRTC_PEERS) so 40-500 student rooms stay crisp!
      socket.on('webrtc:request-media', (d: { from: string; streamType?: 'cam' | 'screen'; force?: boolean }) => {
        if (!d?.from || d.from === socket.id) return;
        const st = d.streamType || 'cam';
        const key = `${d.from}:${st}`;
        const existing = peersRef.current.get(key);
        const age = Date.now() - (peerCreatedAtRef.current.get(key) || 0);
        if (!d.force && existing) {
          const iceSt = existing.iceConnectionState;
          if (iceSt === 'connected' || iceSt === 'completed') return;
          if ((iceSt === 'new' || iceSt === 'checking') && age < 5000) return;
        }
        // If we are already serving >= MAX_DIRECT_WEBRTC_PEERS on this streamType, keep new passive
        // viewers on the ultra-efficient single-uplink multiplexed relay (unless moderator/force)!
        if (!existing && !d.force) {
          let activeTypePeers = 0;
          for (const [k, pc] of peersRef.current.entries()) {
            if (k.endsWith(`:${st}`) && pc.connectionState !== 'closed' && pc.connectionState !== 'failed') {
              activeTypePeers++;
            }
          }
          const reqPeer = participantsRef.current.find((u) => u.socketId === d.from);
          const isPriority = reqPeer?.role === 'host' || reqPeer?.role === 'operator' || reqPeer?.canMic || reqPeer?.canCam;
          if (activeTypePeers >= MAX_DIRECT_WEBRTC_PEERS && !isPriority) {
            return;
          }
        }
        if (st === 'screen' && localScreenRef.current?.getTracks().some((t) => t.readyState === 'live')) {
          createPeer(d.from, 'screen', true);
        } else if (st === 'cam' && localCamRef.current?.getTracks().some((t) => t.readyState === 'live')) {
          createPeer(d.from, 'cam', true);
        }
      });

      // Strict-NAT / double-CGNAT port-443 media fallback listeners
      socket.on('media:fallback-sub', (d: { from: string; streamType?: 'cam' | 'screen'; enabled: boolean }) => {
        if (!d?.from) return;
        const set = d.streamType === 'screen' ? fallbackScreenSubsRef.current : fallbackCamSubsRef.current;
        if (d.enabled) set.add(d.from);
        else set.delete(d.from);
        syncFallbackPublisher();
      });

      // Imperative zero-React-rerender video frame delivery!
      // IMPORTANT: ONLY ignore fallback frames when native WebRTC ICE is ACTUALLY connected AND track is unmuted!
      socket.on('media:frame', (d: { from: string; streamType?: 'cam' | 'screen'; data: string; seq?: number }) => {
        if (!d?.from || typeof d.data !== 'string' || !d.data.startsWith('data:image/')) return;
        const st: 'cam' | 'screen' = d.streamType === 'screen' ? 'screen' : 'cam';
        if (isWebRtcMediaLive(d.from, st, 'video')) return;
        frameBusRef.current?.set(`${d.from}:${st}`, d.data, d.seq);
        if (st === 'screen') setHideSharedScreen(false);
      });

      socket.on('media:audio-chunk', (d: { from: string; pcm: string; sampleRate?: number; seq?: number }) => {
        if (!d?.from || typeof d.pcm !== 'string') return;
        if (isWebRtcMediaLive(d.from, 'cam', 'audio')) return;
        mulawPlayerRef.current?.play(d.from, d.pcm, d.sampleRate || 8000, d.seq);
      });
    },
    [createPeer, entryMode, flushPendingIce, guestName, isWebRtcMediaLive, joined, joining, loadFiles, password, slug, syncFallbackPublisher, toast, token, user?.name]
  );

  // Teacher inline login + instant room join on the SAME dedicated class link
  // Checks dedicated per-room teacher username/password FIRST, then global platform accounts (admin/teacher)!
  const handleTeacherLoginAndJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (joining || joined) return;
    if (!teacherUsername.trim() || !teacherPassword) {
      const msg = 'نام کاربری و رمز عبور مدرس را وارد کنید.';
      setLobbyError(msg);
      toast(msg, 'error');
      return;
    }
    setLobbyError('');
    setJoining(true);
    try {
      const res = await apiFetch<{
        mode: 'room_teacher' | 'account';
        roomToken?: string;
        token?: string;
        displayName: string;
        role: string;
      }>(`/api/rooms/${encodeURIComponent(slug)}/teacher-login`, {
        method: 'POST',
        body: JSON.stringify({ username: teacherUsername.trim(), password: teacherPassword }),
      });

      let freshToken: string | undefined;
      if (res.mode === 'room_teacher' && res.roomToken) {
        freshToken = res.roomToken;
        toast(`خوش آمدید ${res.displayName}! ورود با نقش مدرس کلاس...`, 'success');
      } else if (res.token) {
        freshToken = res.token;
        setStoredToken(res.token);
        void refreshUser();
        if (res.role === 'student') {
          toast(`ورود با حساب «${res.displayName}» (نقش: دانشجو).`, 'info');
        } else {
          toast(`خوش آمدید ${res.displayName}! در حال ورود به کلاس...`, 'success');
        }
      }

      setJoining(false);
      setTimeout(() => joinRoom({ asGuest: false, authToken: freshToken }), 0);
    } catch (err) {
      setJoining(false);
      const msg = (err as Error).message || 'نام کاربری یا رمز عبور مدرس نادرست است.';
      setLobbyError(msg);
      toast(msg, 'error');
    }
  };

  // Auto-join ONLY when launched directly from dashboard (?auto=1), so shared link ALWAYS shows 2-tab Guest / Teacher lobby!
  useEffect(() => {
    autoJoinAttemptedRef.current = false;
  }, [slug]);

  useEffect(() => {
    const wantsAuto = searchParams.get('auto') === '1';
    const navState = (location.state || null) as
      | { autoGuest?: boolean; guestName?: string; password?: string; autoTeacher?: boolean; authToken?: string }
      | null;
    if (!authLoading && roomMeta && !joined && !joining && !autoJoinAttemptedRef.current) {
      if (studentOnlyApp) {
        setEntryMode('guest');
      } else if (teacherOnlyApp || roomMeta.allow_guest === 0) {
        setEntryMode('teacher');
      }
      if (!teacherOnlyApp && navState?.autoGuest && navState.guestName?.trim()) {
        autoJoinAttemptedRef.current = true;
        setEntryMode('guest');
        setGuestName(navState.guestName.trim());
        if (navState.password) setPassword(navState.password);
        joinRoom({
          asGuest: true,
          displayGuestName: navState.guestName.trim(),
          roomPassword: navState.password || '',
        });
      } else if (!teacherOnlyApp && !studentOnlyApp && (wantsAuto || navState?.autoTeacher) && (navState?.authToken || (user && token))) {
        autoJoinAttemptedRef.current = true;
        setEntryMode('teacher');
        joinRoom({ asGuest: false, authToken: navState?.authToken || token || undefined });
      }
    }
  }, [authLoading, roomMeta, user, token, joined, joining, joinRoom, searchParams, location.state, teacherOnlyApp, studentOnlyApp]);

  // Generate local offline QR code when invite/phone modal opens
  useEffect(() => {
    if (!inviteModalOpen || !slug) return;
    const roomUrl = buildRoomShareUrl(slug, roomMeta?.share_code || shareCodeParam);
    QRCode.toDataURL(roomUrl, { width: 220, margin: 1, color: { dark: '#0f172a', light: '#ffffff' } })
      .then(setQrDataUrl)
      .catch(() => setQrDataUrl(''));
  }, [inviteModalOpen, slug, roomMeta?.share_code, shareCodeParam]);

  const stopDemoResources = () => {
    if (demoAnimRef.current) cancelAnimationFrame(demoAnimRef.current);
    demoAnimRef.current = null;
    if (demoAudioCtxRef.current) {
      demoAudioCtxRef.current.close().catch(() => {});
      demoAudioCtxRef.current = null;
    }
    setIsDemoCam(false);
  };

  const cleanupMedia = useCallback(() => {
    stopDemoResources();
    if (recTimerRef.current) {
      clearInterval(recTimerRef.current);
      recTimerRef.current = null;
    }
    if (recDrawRef.current) {
      cancelAnimationFrame(recDrawRef.current);
      recDrawRef.current = null;
    }
    if (recSilentAudioCtxRef.current) {
      recSilentAudioCtxRef.current.close().catch(() => {});
      recSilentAudioCtxRef.current = null;
    }
    localCamRef.current?.getTracks().forEach((t) => t.stop());
    localScreenRef.current?.getTracks().forEach((t) => t.stop());
    localCamRef.current = null;
    localScreenRef.current = null;
    setLocalCamStream(null);
    setLocalScreenStream(null);
    fallbackLoopActiveRef.current = false;
    if (fallbackFrameTimerRef.current) {
      clearTimeout(fallbackFrameTimerRef.current);
      fallbackFrameTimerRef.current = null;
    }
    if (stopVoiceCaptureRef.current) {
      stopVoiceCaptureRef.current();
      stopVoiceCaptureRef.current = null;
      voiceCaptureTrackIdRef.current = null;
      setVoiceCaptureActive(false);
    }
    webrtcStableSinceRef.current.clear();
    for (const t of iceBatchTimersRef.current.values()) clearTimeout(t);
    iceBatchTimersRef.current.clear();
    iceBatchQueuesRef.current.clear();
    peerCreatedAtRef.current.clear();
    remoteSdpSessRef.current.clear();
    lastScreenSigRef.current = '';
    fallbackCamSubsRef.current.clear();
    fallbackScreenSubsRef.current.clear();
    subscribedFallbackOutRef.current.clear();
    missingMediaSinceRef.current.clear();
    lastMediaReqAtRef.current.clear();
    lastFallbackSubAtRef.current.clear();
    mulawPlayerRef.current?.dispose();
    mulawPlayerRef.current = null;
    frameBusRef.current?.clearAll();
    setActiveFallbackScreenSids([]);
    setAudioBlocked(false);
    setPermRequests([]);
    setApprovedBanner(null);
    setChatPreview(null);
    setBroadcastMenuOpen(false);
    setStageCamFacing(null);
    setStageCamZoom(1);
    setRemoteLasers({});
    for (const tid of laserTimersRef.current.values()) window.clearTimeout(tid);
    laserTimersRef.current.clear();
    setEduTimer(null);
    setEduPick(null);
    setEduPickModName(null);
    setDismissedPickId(null);
    setPickedHistory([]);
    setTimerModalOpen(false);
    setPickerModalOpen(false);
    setAttendanceModalOpen(false);
    attendanceLedgerRef.current.clear();
    attendanceActiveSidsRef.current.clear();
    attendancePrevHandsRef.current.clear();
    attendanceCountedMsgsRef.current.clear();
    attendanceCountedSubsRef.current.clear();
    setStageCamMirror(false);
    setStageCamTorch(false);
    setStageCamFrozenUrl(null);
    setMicLevelDom(0);
    setTeacherStageNotice(null);
    if (noticeTimerRef.current) {
      window.clearTimeout(noticeTimerRef.current);
      noticeTimerRef.current = null;
    }
    prevScreenOnSidsRef.current.clear();
    lastStageNoticeKeyRef.current = '';
    mediaBusyRef.current = false;
    setRemoteStreams({});
    setRemoteScreens({});
    peersRef.current.forEach((pc) => pc.close());
    peersRef.current.clear();
    pendingIceRef.current.clear();
    iceRestartedRef.current.clear();
  }, []);

  useEffect(() => {
    cleanupMediaRef.current = cleanupMedia;
  }, [cleanupMedia]);

  const cancelWaitingRoom = useCallback(() => {
    waitingRoomRef.current = null;
    setWaitingRoom(null);
    setJoining(false);
    socketRef.current?.emit('room:unwatch-status');
    socketRef.current?.disconnect();
    socketRef.current = null;
  }, []);

  const toggleClassStarted = useCallback(
    (started: boolean, kickGuests = true) => {
      const s = socketRef.current;
      if (!s) return;
      s.emit('mod:class-state', { started, kickGuests }, (res?: { ok: boolean; error?: string }) => {
        if (res && !res.ok) {
          toast(res.error || 'تغییر وضعیت کلاس ناموفق بود.', 'error');
        }
      });
    },
    [toast]
  );

  const cleanupAndExit = useCallback(() => {
    cleanupMedia();
    waitingRoomRef.current = null;
    setWaitingRoom(null);
    setClassStarted(false);
    setWaitingCount(0);
    setWaitingNames([]);
    socketRef.current?.emit('room:leave');
    socketRef.current?.disconnect();
    socketRef.current = null;
    if (teacherOnlyApp) {
      navigate('/teacher-gate');
    } else if (studentOnlyApp) {
      navigate('/student-gate');
    } else if (!embed && user && !joinedAsGuestRef.current) {
      navigate('/dashboard/rooms');
    } else {
      setJoined(false);
      setJoining(false);
      setSelf(null);
      setUnreadChat(0);
    }
  }, [cleanupMedia, embed, navigate, studentOnlyApp, teacherOnlyApp, user]);

  useEffect(() => {
    return () => {
      cleanupMedia();
      socketRef.current?.disconnect();
    };
  }, [cleanupMedia]);

  // Attach local cam & screen streams to offscreen playing video elements (for 720p compositor & fallback relay)
  useEffect(() => {
    const el = hiddenLocalVideoRef.current;
    if (el) {
      el.srcObject = localCamStream;
      if (localCamStream) el.play().catch(() => {});
    }
    syncFallbackPublisher();
  }, [localCamStream, syncFallbackPublisher]);

  useEffect(() => {
    const el = localScreenCaptureVideoRef.current;
    if (el) {
      el.srcObject = localScreenStream;
      if (localScreenStream) el.play().catch(() => {});
    }
    syncFallbackPublisher();
  }, [localScreenStream, syncFallbackPublisher]);

  useEffect(() => {
    if (hiddenScreenVideoRef.current) {
      const activeScreen = localScreenStream || Object.values(remoteScreens)[0] || null;
      hiddenScreenVideoRef.current.srcObject = activeScreen;
      if (activeScreen) hiddenScreenVideoRef.current.play().catch(() => {});
    }
  }, [localScreenStream, remoteScreens]);

  // Keep fallback publisher synced whenever micOn/camOn/screenOn flags change
  useEffect(() => {
    syncFallbackPublisher();
  }, [self?.micOn, self?.camOn, self?.screenOn, syncFallbackPublisher]);

  // Real-time Microphone Audio VU Level Meter driven directly on DOM ref (ZERO ClassroomPage re-renders!)
  // NOTE: When fallback voice capture is already active, it drives `setMicLevelDom` from the SAME AudioContext
  // so mobile Chrome/Safari never opens 2 competing AudioContexts on the microphone track!
  useEffect(() => {
    if (!joined || !self?.micOn) {
      setMicLevelDom(0);
      return;
    }
    if (voiceCaptureActive) return;
    const aTrack = localCamRef.current?.getAudioTracks().find((t) => t.readyState === 'live' && t.enabled);
    if (!aTrack) {
      setMicLevelDom(0);
      return;
    }
    const AudioCtx =
      window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    let ctx: AudioContext | null = null;
    let timer = 0;
    try {
      ctx = new AudioCtx();
      const src = ctx.createMediaStreamSource(new MediaStream([aTrack]));
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      src.connect(analyser);
      const bins = new Uint8Array(analyser.frequencyBinCount);
      timer = window.setInterval(() => {
        analyser.getByteTimeDomainData(bins);
        let sum = 0;
        for (let i = 0; i < bins.length; i++) {
          const v = (bins[i] - 128) / 128;
          sum += v * v;
        }
        const rms = Math.sqrt(sum / bins.length);
        setMicLevelDom(Math.min(100, Math.round(rms * 380)));
      }, 160);
    } catch {
      setMicLevelDom(0);
    }
    return () => {
      if (timer) window.clearInterval(timer);
      if (ctx && ctx.state !== 'closed') ctx.close().catch(() => {});
      setMicLevelDom(0);
    };
  }, [joined, self?.micOn, localCamStream, voiceCaptureActive, setMicLevelDom]);

  // Handy desktop keyboard shortcuts: M = mic, V = cam, C = open/close Chat (ignored while typing!)
  const shortcutHandlersRef = useRef({ mic: () => {}, cam: () => {} });
  shortcutHandlersRef.current = {
    mic: () => void toggleMic(),
    cam: () => void toggleCam(),
  };
  useEffect(() => {
    if (!joined) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) {
        return;
      }
      const k = e.key.toLowerCase();
      if (k === 'm') {
        e.preventDefault();
        shortcutHandlersRef.current.mic();
      } else if (k === 'v') {
        e.preventDefault();
        shortcutHandlersRef.current.cam();
      } else if (k === 'c') {
        e.preventDefault();
        setSidebarOpen((open) => {
          if (open && sideTabRef.current === 'chat') return false;
          setSideTab('chat');
          setChatPreview(null);
          return true;
        });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [joined]);

  // Automatic Cross-Device Media Watchdog:
  // If a remote phone has mic/cam/screen ON but WebRTC hasn't delivered a live track yet:
  //  - After 2.5s (and every 6s): emit `webrtc:request-media` so the sender re-offers cleanly.
  //  - After 7.5s without connected WebRTC: automatically subscribe to port-443 relay fallback (`media:fallback-sub`)
  //    so two phones behind double Symmetric NAT / 4G CGNAT STILL see video/screen & hear voice!
  useEffect(() => {
    if (!joined) return;
    const timer = window.setInterval(() => {
      const s = socketRef.current;
      const myId = s?.id || selfRef.current?.socketId;
      if (!s || !myId) return;
      const now = Date.now();

      const peerCount = participantsRef.current.length;
      const largeRoom = peerCount > MAX_DIRECT_WEBRTC_PEERS + 1;
      // Back off periodic `fallback-sub` re-confirm as room scales toward 600 users so 600 viewers
      // never spam the speaker with 40 redundant packets/sec!
      const fallbackReconfirmGap = peerCount > 200 ? 60_000 : peerCount > 45 ? 40_000 : largeRoom ? 25_000 : 15_000;

      for (const p of participantsRef.current) {
        if (p.socketId === myId) continue;

        // 1. Camera / Microphone channel
        const camKey = `${p.socketId}:cam`;
        if (p.camOn || p.micOn) {
          const pc = peersRef.current.get(camKey);
          const hasLiveVid = !p.camOn || isWebRtcMediaLive(p.socketId, 'cam', 'video');
          const hasLiveAud = !p.micOn || isWebRtcMediaLive(p.socketId, 'cam', 'audio');
          const satisfied = hasLiveVid && hasLiveAud;

          if (satisfied) {
            missingMediaSinceRef.current.delete(camKey);
            lastFallbackSubAtRef.current.delete(camKey);
            // 1.8s stability grace window before unsubscribing fallback audio (prevents handoff dropout!)
            const stableSince = webrtcStableSinceRef.current.get(camKey) ?? now;
            if (!webrtcStableSinceRef.current.has(camKey)) webrtcStableSinceRef.current.set(camKey, stableSince);
            if (subscribedFallbackOutRef.current.has(camKey) && now - stableSince >= 1800) {
              subscribedFallbackOutRef.current.delete(camKey);
              s.emit('media:fallback-sub', { to: p.socketId, streamType: 'cam', enabled: false });
            }
          } else {
            webrtcStableSinceRef.current.delete(camKey);
            const since = missingMediaSinceRef.current.get(camKey) ?? now;
            if (!missingMediaSinceRef.current.has(camKey)) missingMediaSinceRef.current.set(camKey, since);
            const waitMs = now - since;
            const lastReq = lastMediaReqAtRef.current.get(camKey) ?? 0;
            const lastSub = lastFallbackSubAtRef.current.get(camKey) ?? 0;
            const inFallback = subscribedFallbackOutRef.current.has(camKey);
            // In large rooms (>13 users), immediately subscribe to single-uplink relay (400ms) instead of hammering speaker with WebRTC offers!
            const subThreshold = largeRoom ? 400 : 2200;
            const retryGap = largeRoom ? 120_000 : inFallback ? 28_000 : 7_500;
            if (waitMs >= 1600 && now - lastReq >= retryGap && (!pc || pc.iceConnectionState !== 'checking')) {
              lastMediaReqAtRef.current.set(camKey, now);
              s.emit('webrtc:request-media', { to: p.socketId, streamType: 'cam' });
            }
            if (waitMs >= subThreshold && (!inFallback || now - lastSub >= fallbackReconfirmGap)) {
              subscribedFallbackOutRef.current.add(camKey);
              lastFallbackSubAtRef.current.set(camKey, now);
              s.emit('media:fallback-sub', { to: p.socketId, streamType: 'cam', enabled: true });
            }
          }
        } else {
          missingMediaSinceRef.current.delete(camKey);
          lastFallbackSubAtRef.current.delete(camKey);
          webrtcStableSinceRef.current.delete(camKey);
          if (subscribedFallbackOutRef.current.has(camKey)) {
            subscribedFallbackOutRef.current.delete(camKey);
            s.emit('media:fallback-sub', { to: p.socketId, streamType: 'cam', enabled: false });
          }
        }

        // 2. Screen Share channel
        const scrKey = `${p.socketId}:screen`;
        if (p.screenOn) {
          const pc = peersRef.current.get(scrKey);
          const satisfied = isWebRtcMediaLive(p.socketId, 'screen', 'video');
          if (satisfied) {
            missingMediaSinceRef.current.delete(scrKey);
            lastFallbackSubAtRef.current.delete(scrKey);
            const stableSince = webrtcStableSinceRef.current.get(scrKey) ?? now;
            if (!webrtcStableSinceRef.current.has(scrKey)) webrtcStableSinceRef.current.set(scrKey, stableSince);
            if (subscribedFallbackOutRef.current.has(scrKey) && now - stableSince >= 1500) {
              subscribedFallbackOutRef.current.delete(scrKey);
              s.emit('media:fallback-sub', { to: p.socketId, streamType: 'screen', enabled: false });
            }
          } else {
            webrtcStableSinceRef.current.delete(scrKey);
            const since = missingMediaSinceRef.current.get(scrKey) ?? now;
            if (!missingMediaSinceRef.current.has(scrKey)) missingMediaSinceRef.current.set(scrKey, since);
            const waitMs = now - since;
            const lastReq = lastMediaReqAtRef.current.get(scrKey) ?? 0;
            const lastSub = lastFallbackSubAtRef.current.get(scrKey) ?? 0;
            const inFallback = subscribedFallbackOutRef.current.has(scrKey);
            const subThreshold = largeRoom ? 400 : 2200;
            const retryGap = largeRoom ? 120_000 : inFallback ? 28_000 : 7_500;
            if (waitMs >= 1600 && now - lastReq >= retryGap && (!pc || pc.iceConnectionState !== 'checking')) {
              lastMediaReqAtRef.current.set(scrKey, now);
              s.emit('webrtc:request-media', { to: p.socketId, streamType: 'screen' });
            }
            if (waitMs >= subThreshold && (!inFallback || now - lastSub >= fallbackReconfirmGap)) {
              subscribedFallbackOutRef.current.add(scrKey);
              lastFallbackSubAtRef.current.set(scrKey, now);
              s.emit('media:fallback-sub', { to: p.socketId, streamType: 'screen', enabled: true });
            }
          }
        } else {
          missingMediaSinceRef.current.delete(scrKey);
          lastFallbackSubAtRef.current.delete(scrKey);
          webrtcStableSinceRef.current.delete(scrKey);
          if (subscribedFallbackOutRef.current.has(scrKey)) {
            subscribedFallbackOutRef.current.delete(scrKey);
            s.emit('media:fallback-sub', { to: p.socketId, streamType: 'screen', enabled: false });
          }
        }
      }
    }, 1800);
    return () => clearInterval(timer);
  }, [joined, isWebRtcMediaLive]);

  // Student Permission Request helpers
  const requestPermission = useCallback(
    (kind: PermissionKind) => {
      const s = socketRef.current;
      const cur = selfRef.current;
      if (!s || !cur) return;
      const hasPending = permRequests.some(
        (r) =>
          r.socketId === cur.socketId &&
          (r.kind === kind || ((kind === 'mic' || kind === 'cam') && r.kind === 'both'))
      );
      if (hasPending) {
        s.emit('perm:cancel', { kind: kind === 'both' ? undefined : kind });
        toast(`درخواست اجازه ${permKindLabel(kind)} لغو شد.`, 'info');
        return;
      }
      s.emit('perm:request', { kind }, (res?: { ok: boolean; error?: string }) => {
        if (res && !res.ok) {
          toast(res.error || 'ارسال درخواست ناموفق بود.', 'error');
          return;
        }
        toast(`✋ درخواست اجازه ${permKindLabel(kind)} برای مدرس ارسال شد. منتظر تأیید بمانید.`, 'info');
      });
    },
    [permRequests, toast]
  );

  const respondPermission = useCallback(
    (payload: {
      targetSocketId: string;
      kind: PermissionKind;
      approve: boolean;
      grantBoth?: boolean;
      grantAll?: boolean;
    }) => {
      socketRef.current?.emit('perm:respond', payload, (res?: { ok: boolean; error?: string }) => {
        if (res && !res.ok) {
          toast(res.error || 'خطا در ثبت پاسخ.', 'error');
          return;
        }
        const effective: PermissionKind = payload.grantAll
          ? 'all'
          : payload.grantBoth
            ? 'both'
            : payload.kind;
        const label = permKindLabel(effective);
        toast(
          payload.approve
            ? `✅ اجازه ${label} تأیید شد و اعلان روی صفحه دانش‌آموز نمایش داده شد.`
            : `درخواست ${label} رد شد.`,
          payload.approve ? 'success' : 'info'
        );
      });
    },
    [toast]
  );

  // Progressive 4-step camera acquisition (solves Android Chrome / iOS Safari OverconstrainedError & stale tracks)
  const acquireCameraStream = async (
    preferredFacing: 'user' | 'environment',
    withAudio: boolean
  ): Promise<MediaStream> => {
    const audioConstraint = withAudio
      ? { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
      : false;
    const attempts: MediaStreamConstraints[] = [
      {
        video: {
          width: { ideal: 480, max: 640 },
          height: { ideal: 270, max: 360 },
          frameRate: { ideal: 20, max: 24 },
          facingMode: { ideal: preferredFacing },
        },
        audio: audioConstraint,
      },
      {
        video: { facingMode: preferredFacing },
        audio: withAudio ? true : false,
      },
      {
        video: true,
        audio: withAudio ? true : false,
      },
    ];
    let lastErr: unknown;
    for (const c of attempts) {
      try {
        return await navigator.mediaDevices.getUserMedia(c);
      } catch (e) {
        lastErr = e;
        const name = (e as DOMException)?.name;
        if (name === 'NotAllowedError' || name === 'SecurityError') throw e;
      }
    }
    // 4th step: try video-only without audio if combined stream failed on device hardware
    if (withAudio) {
      return await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
    }
    throw lastErr;
  };

  const describeMediaError = (err: unknown, label: string): string => {
    const name = (err as DOMException)?.name || '';
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
      return `مجوز ${label} در مرورگر رد شده است. روی آیکون قفل/تنظیمات کنار آدرس سایت در Chrome بزنید و اجازه Camera/Microphone را Allow کنید.`;
    }
    if (name === 'NotReadableError' || name === 'TrackStartError') {
      return `${label} توسط برنامه یا تب دیگری (مثل تلگرام/واتساپ) در حال استفاده است. آن را ببندید و دوباره تلاش کنید.`;
    }
    if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
      return `${label} روی این دستگاه شناسایی نشد؛ می‌توانید از «دوربین دمو» استفاده کنید.`;
    }
    if (name === 'SecurityError') {
      return `برای استفاده از ${label} صفحه باید با HTTPS باز شود.`;
    }
    return `خطا در باز کردن ${label}. مجوز مرورگر را بررسی کنید و دوباره بزنید.`;
  };

  // Start animated virtual demo camera + subtle audio stream (works even without hardware webcam!)
  const startVirtualDemoStream = () => {
    const socket = socketRef.current;
    if (!socket || !self) return;
    const isHostDemo = self.role === 'host';
    const demoLabel = isHostDemo ? self.name : 'تصویر زنده';
    socket.emit('media:toggle', { kind: 'cam', enabled: true }, (res: { ok: boolean; error?: string }) => {
      if (!res.ok) {
        toast(res.error || 'خطا در فعال‌سازی دوربین', 'error');
        return;
      }
      const c = document.createElement('canvas');
      c.width = 640;
      c.height = 360;
      const ctx = c.getContext('2d')!;
      let frame = 0;
      const render = () => {
        frame++;
        const g = ctx.createLinearGradient(0, 0, 640, 360);
        g.addColorStop(0, '#071b30');
        g.addColorStop(1, '#0f172a');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, 640, 360);

        // animated pulse waves
        for (let i = 0; i < 3; i++) {
          ctx.beginPath();
          const r = 55 + ((frame * 0.8 + i * 35) % 105);
          ctx.arc(320, 155, r, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(6, 182, 212, ${Math.max(0, 0.35 - r / 320)})`;
          ctx.lineWidth = 2;
          ctx.stroke();
        }
        // avatar circle
        ctx.beginPath();
        ctx.arc(320, 155, 54, 0, Math.PI * 2);
        ctx.fillStyle = isHostDemo ? self.avatarColor || '#06b6d4' : '#334155';
        ctx.fill();
        ctx.fillStyle = '#fff';
        ctx.font = 'bold 42px Vazirmatn, Tahoma, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(isHostDemo ? self.name.slice(0, 1) : '●', 320, 158);

        ctx.font = 'bold 20px Vazirmatn, Tahoma, sans-serif';
        ctx.fillText(demoLabel, 320, 248);
        ctx.fillStyle = '#38bdf8';
        ctx.font = '14px Vazirmatn, Tahoma, sans-serif';
        ctx.fillText('دوربین مجازی آزمایشی زنده • LIVE', 320, 280);

        // audio visualizer bars
        for (let b = 0; b < 14; b++) {
          const bh = 6 + Math.abs(Math.sin(frame * 0.12 + b * 0.7)) * 22;
          ctx.fillStyle = '#10b981';
          ctx.fillRect(222 + b * 14, 322 - bh, 8, bh);
        }
        demoAnimRef.current = requestAnimationFrame(render);
      };
      render();

      const stream = c.captureStream(24);
      // Preserve existing live mic audio if mic is already ON (NEVER force mic ON for video-only demo!)
      const existingAudio = localCamRef.current?.getAudioTracks().filter((t) => t.readyState === 'live') || [];
      existingAudio.forEach((t) => stream.addTrack(t));

      localCamRef.current = stream;
      setLocalCamStream(stream);
      setIsDemoCam(true);
      broadcastStreamToPeers('cam', participantsRef.current, self.socketId);
      syncFallbackPublisher();
      toast('دوربین مجازی زنده فعال شد (فقط تصویر — در صورت نیاز صدا را جداگانه روشن کنید).', 'success');
    });
  };

  const toggleCam = async () => {
    unlockRemoteAudio();
    const socket = socketRef.current;
    const cur = selfRef.current || self;
    if (!socket || !cur) return;
    const mod = cur.role === 'host' || cur.role === 'operator';
    if (cur.camOn) {
      stopDemoResources();
      localCamRef.current?.getVideoTracks().forEach((t) => t.stop());
      if (localCamRef.current && localCamRef.current.getAudioTracks().length === 0) {
        localCamRef.current = null;
        setLocalCamStream(null);
      } else if (localCamRef.current) {
        const audioOnly = new MediaStream(localCamRef.current.getAudioTracks());
        localCamRef.current = audioOnly;
        setLocalCamStream(null);
        // Re-offer audio-only stream so remote peers drop the stopped video track cleanly
        broadcastStreamToPeers('cam', participantsRef.current, cur.socketId);
      }
      socket.emit('media:toggle', { kind: 'cam', enabled: false });
      syncFallbackPublisher();
      return;
    }

    // Strict host stage lock (blocks even admins/operators!)
    if (cur.role !== 'host' && (hostOnlyStage || cur.stageBlocked)) {
      toast('⛔ برگزارکننده دسترسی آمدن روی صفحه را بسته است.', 'error');
      return;
    }

    // Strict student permission gate: clicking Camera requests teacher approval!
    if (!cur.canCam && cur.role !== 'host') {
      if (mod) {
        toast('⛔ دسترسی دوربین شما توسط برگزارکننده بسته شده است.', 'error');
      } else {
        requestPermission('cam');
      }
      return;
    }

    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
      toast('مرورگر این دستگاه دسترسی دوربین ندارد (باز کردن با HTTPS لازم است).', 'info');
      return;
    }

    // Prevent rapid double-tap race conditions locking Android camera hardware
    if (mediaBusyRef.current) return;
    mediaBusyRef.current = true;

    // Stop any stale ended/frozen video tracks before re-acquiring (prevents Android Chrome NotReadableError!)
    localCamRef.current?.getVideoTracks().forEach((t) => {
      try { t.stop(); } catch { /* ignore */ }
    });

    // Call getUserMedia DIRECTLY inside user click gesture (critical for mobile iOS Safari / Android Chrome!)
    // Strictly video-only here so enabling camera NEVER asks for mic permission!
    let stream: MediaStream;
    try {
      const existingAudio = localCamRef.current?.getAudioTracks().filter((t) => t.readyState === 'live') || [];
      stream = await acquireCameraStream(facingMode, false);
      existingAudio.forEach((t) => {
        if (!stream.getAudioTracks().some((a) => a.id === t.id)) stream.addTrack(t);
      });
    } catch (err) {
      mediaBusyRef.current = false;
      toast(describeMediaError(err, 'دوربین'), 'error');
      return;
    }

    socket.emit('media:toggle', { kind: 'cam', enabled: true }, (res: { ok: boolean; error?: string }) => {
      mediaBusyRef.current = false;
      if (!res.ok) {
        stream.getVideoTracks().forEach((t) => t.stop());
        toast(res.error || 'امکان فعال‌سازی دوربین نیست.', 'error');
        return;
      }
      setApprovedBanner((b) => (b && (b.kind === 'cam' || (b.kind === 'both' && cur.micOn)) ? null : b));
      localCamRef.current = stream;
      setLocalCamStream(stream);
      broadcastStreamToPeers('cam', participantsRef.current, cur.socketId);
      syncFallbackPublisher();
    });
  };

  // Switch between front ('user') and rear ('environment') camera on mobile phones / tablets
  const switchCameraFacing = async () => {
    if (!self?.camOn || isDemoCam) return;
    const nextMode: 'user' | 'environment' = facingMode === 'user' ? 'environment' : 'user';
    try {
      const existingAudio = localCamRef.current?.getAudioTracks().filter((t) => t.readyState === 'live') || [];
      localCamRef.current?.getVideoTracks().forEach((t) => t.stop());
      const newStream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 480, max: 640 },
          height: { ideal: 270, max: 360 },
          frameRate: { ideal: 20, max: 24 },
          facingMode: { ideal: nextMode },
        },
        audio: false,
      });
      existingAudio.forEach((t) => newStream.addTrack(t));
      localCamRef.current = newStream;
      setLocalCamStream(newStream);
      setFacingMode(nextMode);
      const newVideoTrack = newStream.getVideoTracks()[0];
      peersRef.current.forEach((pc, key) => {
        if (!key.endsWith(':cam') || !newVideoTrack) return;
        const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
        if (sender) sender.replaceTrack(newVideoTrack).catch(() => {});
      });
      toast(nextMode === 'environment' ? 'دوربین پشت گوشی فعال شد (مناسب نمایش جزوه/تخته).' : 'دوربین جلو فعال شد.', 'success');
    } catch {
      toast('دوربین دوم روی این دستگاه یافت نشد.', 'info');
    }
  };

  const toggleMic = async () => {
    unlockRemoteAudio();
    const socket = socketRef.current;
    const cur = selfRef.current || self;
    if (!socket || !cur) return;
    const mod = cur.role === 'host' || cur.role === 'operator';
    const next = !cur.micOn;

    // Strict student permission gate: clicking Mic requests teacher approval!
    if (next && !cur.canMic && !mod) {
      requestPermission('mic');
      return;
    }

    if (!next) {
      const hasLiveVid = Boolean(
        cur.camOn && localCamRef.current?.getVideoTracks().some((t) => t.readyState === 'live')
      );
      if (hasLiveVid && localCamRef.current) {
        // Keep video stream intact without freezing; stop & drop audio so hardware mic indicator turns OFF cleanly
        localCamRef.current.getAudioTracks().forEach((t) => {
          t.enabled = false;
          try { t.stop(); } catch { /* ignore */ }
        });
        const videoOnly = new MediaStream(
          localCamRef.current.getVideoTracks().filter((t) => t.readyState === 'live')
        );
        localCamRef.current = videoOnly;
        setLocalCamStream(videoOnly);
        broadcastStreamToPeers('cam', participantsRef.current, cur.socketId);
      } else {
        localCamRef.current?.getAudioTracks().forEach((t) => {
          t.enabled = false;
          try { t.stop(); } catch { /* ignore */ }
        });
        localCamRef.current = null;
        setLocalCamStream(null);
      }
      if (stopVoiceCaptureRef.current) {
        stopVoiceCaptureRef.current();
        stopVoiceCaptureRef.current = null;
        voiceCaptureTrackIdRef.current = null;
        setVoiceCaptureActive(false);
      }
      setMicLevelDom(0);
      socket.emit('media:toggle', { kind: 'mic', enabled: false });
      syncFallbackPublisher();
      return;
    }

    // Existing live audio track -> simply re-enable & ensure all current peers have a connection
    const liveAudio = localCamRef.current?.getAudioTracks().filter((t) => t.readyState === 'live') || [];
    if (liveAudio.length > 0) {
      socket.emit('media:toggle', { kind: 'mic', enabled: true }, (res: { ok: boolean; error?: string }) => {
        if (!res.ok) {
          toast(res.error || 'دسترسی میکروفون ندارید.', 'error');
          return;
        }
        liveAudio.forEach((t) => (t.enabled = true));
        setApprovedBanner((b) => (b && (b.kind === 'mic' || (b.kind === 'both' && cur.camOn)) ? null : b));
        // If any remote participant doesn't have an active peer yet, send offers now!
        const myId = socket.id || cur.socketId;
        const missingPeer = participantsRef.current.some(
          (p) => p.socketId !== myId && !peersRef.current.has(`${p.socketId}:cam`)
        );
        if (missingPeer) broadcastStreamToPeers('cam', participantsRef.current, myId);
        syncFallbackPublisher();
      });
      return;
    }

    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
      toast('مرورگر این دستگاه دسترسی میکروفون ندارد.', 'info');
      return;
    }

    if (mediaBusyRef.current) return;
    mediaBusyRef.current = true;

    // Call getUserMedia DIRECTLY inside the touch gesture for iOS Safari / Android Chrome!
    let aStream: MediaStream;
    try {
      aStream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        video: false,
      });
    } catch (err) {
      mediaBusyRef.current = false;
      toast(describeMediaError(err, 'میکروفون'), 'error');
      return;
    }

    socket.emit('media:toggle', { kind: 'mic', enabled: true }, (res: { ok: boolean; error?: string }) => {
      mediaBusyRef.current = false;
      if (!res.ok) {
        aStream.getTracks().forEach((t) => t.stop());
        toast(res.error || 'دسترسی میکروفون ندارید.', 'error');
        return;
      }
      const track = aStream.getAudioTracks()[0];
      if (localCamRef.current) {
        // Combine into a fresh MediaStream keeping existing live video tracks
        const merged = new MediaStream([
          ...localCamRef.current.getVideoTracks().filter((t) => t.readyState === 'live'),
          track,
        ]);
        localCamRef.current = merged;
        if (merged.getVideoTracks().length > 0) setLocalCamStream(merged);
      } else {
        localCamRef.current = aStream;
      }
      setApprovedBanner((b) => (b && (b.kind === 'mic' || (b.kind === 'both' && cur.camOn)) ? null : b));
      broadcastStreamToPeers('cam', participantsRef.current, cur.socketId);
      syncFallbackPublisher();
    });
  };

  // Dedicated 1-tap Broadcast Mode Switcher: Audio-Only | Video-Only | Both | Off
  // Lets the teacher (or permitted speaker) cleanly broadcast ONLY voice or ONLY video without ever triggering the other device!
  const setBroadcastMode = async (mode: 'audio-only' | 'video-only' | 'both' | 'off') => {
    setBroadcastMenuOpen(false);
    unlockRemoteAudio();
    const socket = socketRef.current;
    const cur = selfRef.current || self;
    if (!socket || !cur) return;
    if (mediaBusyRef.current) return;

    const myId = socket.id || cur.socketId;
    const isModRole = cur.role === 'host' || cur.role === 'operator';
    const allowMic = isModRole || cur.canMic;
    const allowCam = (cur.role === 'host') || (!hostOnlyStage && !cur.stageBlocked && (isModRole || cur.canCam));

    const stopVideoOnly = () => {
      stopDemoResources();
      localCamRef.current?.getVideoTracks().forEach((t) => {
        try { t.stop(); } catch { /* ignore */ }
      });
      const liveAud = localCamRef.current?.getAudioTracks().filter((t) => t.readyState === 'live') || [];
      localCamRef.current = liveAud.length > 0 ? new MediaStream(liveAud) : null;
      setLocalCamStream(null);
      if (cur.camOn) socket.emit('media:toggle', { kind: 'cam', enabled: false });
    };

    const stopAudioOnly = () => {
      localCamRef.current?.getAudioTracks().forEach((t) => {
        t.enabled = false;
        try { t.stop(); } catch { /* ignore */ }
      });
      if (stopVoiceCaptureRef.current) {
        stopVoiceCaptureRef.current();
        stopVoiceCaptureRef.current = null;
        voiceCaptureTrackIdRef.current = null;
        setVoiceCaptureActive(false);
      }
      setMicLevelDom(0);
      const liveVid = localCamRef.current?.getVideoTracks().filter((t) => t.readyState === 'live') || [];
      localCamRef.current = liveVid.length > 0 ? new MediaStream(liveVid) : null;
      if (liveVid.length > 0 && localCamRef.current) setLocalCamStream(localCamRef.current);
      if (cur.micOn) socket.emit('media:toggle', { kind: 'mic', enabled: false });
    };

    if (mode === 'off') {
      stopDemoResources();
      localCamRef.current?.getTracks().forEach((t) => {
        try { t.stop(); } catch { /* ignore */ }
      });
      localCamRef.current = null;
      setLocalCamStream(null);
      if (stopVoiceCaptureRef.current) {
        stopVoiceCaptureRef.current();
        stopVoiceCaptureRef.current = null;
        voiceCaptureTrackIdRef.current = null;
        setVoiceCaptureActive(false);
      }
      setMicLevelDom(0);
      peersRef.current.forEach((pc, key) => {
        if (key.endsWith(':cam')) {
          pc.close();
          peersRef.current.delete(key);
          const bt = iceBatchTimersRef.current.get(key);
          if (bt) {
            clearTimeout(bt);
            iceBatchTimersRef.current.delete(key);
          }
          iceBatchQueuesRef.current.delete(key);
          remoteSdpSessRef.current.delete(key);
        }
      });
      if (cur.camOn) socket.emit('media:toggle', { kind: 'cam', enabled: false });
      if (cur.micOn) socket.emit('media:toggle', { kind: 'mic', enabled: false });
      syncFallbackPublisher();
      toast('⏹️ صدا و تصویر هر دو خاموش شدند.', 'info');
      return;
    }

    if (mode === 'audio-only') {
      if (!allowMic) {
        requestPermission('mic');
        return;
      }
      if (!navigator.mediaDevices?.getUserMedia) {
        toast('مرورگر دسترسی میکروفون ندارد (HTTPS لازم است).', 'error');
        return;
      }
      const hadCam = cur.camOn;
      stopVideoOnly();
      const existingAud = localCamRef.current?.getAudioTracks().filter((t) => t.readyState === 'live') || [];
      if (existingAud.length > 0 && cur.micOn) {
        existingAud.forEach((t) => (t.enabled = true));
        if (hadCam) broadcastStreamToPeers('cam', participantsRef.current, myId);
        syncFallbackPublisher();
        toast('🎙️ حالت «فقط صدا» فعال است (دوربین خاموش شد).', 'success');
        return;
      }
      mediaBusyRef.current = true;
      let aStream: MediaStream;
      try {
        aStream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
          video: false,
        });
      } catch (err) {
        mediaBusyRef.current = false;
        toast(describeMediaError(err, 'میکروفون'), 'error');
        return;
      }
      socket.emit('media:toggle', { kind: 'mic', enabled: true }, (res: { ok: boolean; error?: string }) => {
        mediaBusyRef.current = false;
        if (!res.ok) {
          aStream.getTracks().forEach((t) => t.stop());
          toast(res.error || 'امکان فعال‌سازی صدا نیست.', 'error');
          return;
        }
        localCamRef.current = aStream;
        setLocalCamStream(null);
        broadcastStreamToPeers('cam', participantsRef.current, myId);
        syncFallbackPublisher();
        toast('🎙️ حالت «فقط صدا» فعال شد (بدون دوربین).', 'success');
      });
      return;
    }

    if (mode === 'video-only') {
      if (cur.role !== 'host' && (hostOnlyStage || cur.stageBlocked)) {
        toast('⛔ برگزارکننده دسترسی آمدن روی صفحه را بسته است.', 'error');
        return;
      }
      if (!allowCam) {
        requestPermission('cam');
        return;
      }
      if (!navigator.mediaDevices?.getUserMedia) {
        toast('مرورگر دسترسی دوربین ندارد (HTTPS لازم است).', 'error');
        return;
      }
      const hadMic = cur.micOn;
      stopAudioOnly();
      const existingVid = localCamRef.current?.getVideoTracks().filter((t) => t.readyState === 'live') || [];
      if (existingVid.length > 0 && cur.camOn) {
        if (hadMic) broadcastStreamToPeers('cam', participantsRef.current, myId);
        syncFallbackPublisher();
        toast('📹 حالت «فقط تصویر» فعال است (میکروفون خاموش شد).', 'success');
        return;
      }
      mediaBusyRef.current = true;
      let vStream: MediaStream;
      try {
        vStream = await acquireCameraStream(facingMode, false);
      } catch (err) {
        mediaBusyRef.current = false;
        toast(describeMediaError(err, 'دوربین'), 'error');
        return;
      }
      socket.emit('media:toggle', { kind: 'cam', enabled: true }, (res: { ok: boolean; error?: string }) => {
        mediaBusyRef.current = false;
        if (!res.ok) {
          vStream.getTracks().forEach((t) => t.stop());
          toast(res.error || 'امکان فعال‌سازی دوربین نیست.', 'error');
          return;
        }
        localCamRef.current = vStream;
        setLocalCamStream(vStream);
        broadcastStreamToPeers('cam', participantsRef.current, myId);
        syncFallbackPublisher();
        toast('📹 حالت «فقط تصویر» فعال شد (بی‌صدا).', 'success');
      });
      return;
    }

    // mode === 'both'
    await startVoiceCamAndBoard(false);
  };

  // Unified teacher stage broadcaster — guarantees EVERY student immediately sees what the teacher opens!
  const emitStageSync = (patch: Partial<SlideState>) => {
    const next: Partial<SlideState> = {
      followLock: patch.followLock !== undefined ? patch.followLock : followLockRef.current,
      ...patch,
    };
    setSlide((prev) => ({ ...prev, ...next }));
    if (next.spotlightSocketId !== undefined) {
      setSpotlightSocketId(next.spotlightSocketId || null);
    }
    socketRef.current?.emit('slide:update', next);
  };

  // Exclusive HOST stage lock: stops everyone else (including admins/operators!) from appearing on camera/screen/stage
  const toggleStageLock = (nextHostOnly: boolean) => {
    socketRef.current?.emit(
      'mod:stage-lock',
      nextHostOnly,
      (res?: { ok: boolean; hostOnlyStage?: boolean; error?: string }) => {
        if (res && !res.ok) {
          toast(res.error || 'فقط برگزارکننده می‌تواند این قفل را تغییر دهد.', 'error');
          return;
        }
        setHostOnlyStage(nextHostOnly);
        toast(
          nextHostOnly
            ? '🔒 قفل صفحه فعال شد — فقط برگزارکننده روی صفحه است (دسترسی ادمین و مهمان بسته شد).'
            : '🔓 قفل صفحه باز شد — کاربران مجاز می‌توانند روی صفحه بیایند.',
          'info'
        );
      }
    );
  };

  // Start native OS screen capture synchronously inside the user's click gesture so browsers ALWAYS open
  // the real screen-sharing permission prompt (Chrome, Edge, Firefox, Safari macOS, iOS 27+ Safari, tablets, etc.)!
  const startNativeDisplayCapture = async (
    quality: MirrorQualityPreset = 'balanced',
    includeAudio?: boolean
  ) => {
    const socket = socketRef.current;
    const cur = selfRef.current || self;
    if (!socket || !cur) return;

    // Enforce host stage lock even for admins/operators!
    if (cur.role !== 'host' && (hostOnlyStage || cur.stageBlocked)) {
      toast('⛔ برگزارکننده دسترسی آمدن روی صفحه را بسته است.', 'error');
      return;
    }

    // CRITICAL: Call getDisplayMedia FIRST (before awaiting or heavy state mutations) to preserve transient user activation!
    const result = await requestDisplayCaptureStream({ quality, includeAudio });

    if (!result.ok || !result.stream) {
      const fb: ScreenPermissionFeedback = {
        code: result.code || 'UNKNOWN',
        message: result.message || 'دریافت مجوز آینه‌سازی صفحه انجام نشد.',
        detail: result.detail,
      };
      // If user simply pressed Cancel on the OS picker from the 1-tap button, stay quiet & don't pop the modal over their class!
      if (result.code === 'PERMISSION_DENIED' && !mobileShareModalOpenRef.current) {
        toast(fb.message, 'info');
        return;
      }
      setScreenPermFeedback(fb);
      setMobileShareModalOpen(true);
      // Avoid duplicate stacked toast when the exact same message is already shown inline inside the open modal!
      return;
    }

    const stream = result.stream;
    setScreenPermFeedback(null);
    setMobileShareModalOpen(false);
    setCastBannerDismissed(true);
    unlockRemoteAudio();

    socket.emit('media:toggle', { kind: 'screen', enabled: true }, (res: { ok: boolean; error?: string }) => {
      if (!res.ok) {
        stream.getTracks().forEach((t) => t.stop());
        toast(res.error || 'سقف ویدیوی همزمان پر است.', 'error');
        return;
      }
      setStageCamFacing(null);
      setStageCamZoom(1);
      setStageCamMirror(false);
      setStageCamTorch(false);
      setStageCamFrozenUrl(null);
      setApprovedBanner((b) => (b && b.kind === 'screen' ? null : b));
      localScreenRef.current = stream;
      setLocalScreenStream(stream);
      setHideSharedScreen(false);
      setSpotlightSocketId(null);
      setLayout('stage');
      broadcastStreamToPeers('screen', participantsRef.current, cur.socketId);
      syncFallbackPublisher();
      if (canPresent) {
        emitStageSync({ mode: 'screen', layout: 'stage', spotlightSocketId: null });
      }
      toast(
        result.usedAudio
          ? '📺 آینه‌سازی زنده صفحه همراه با صدا شروع شد!'
          : '📺 آینه‌سازی زنده صفحه شروع شد!',
        'success'
      );
      const videoTrack = stream.getVideoTracks()[0];
      if (videoTrack) {
        videoTrack.onmute = () => {
          const now = Date.now();
          if (now - lastScreenMuteToastAtRef.current < 20_000) return;
          lastScreenMuteToastAtRef.current = now;
          toast('⏸️ تصویر صفحه موقتاً متوقف شد و پس از بازگشت ادامه می‌یابد.', 'info');
        };
        videoTrack.onended = () => {
          localScreenRef.current = null;
          setLocalScreenStream(null);
          notifyAndroidBridgeStop();
          peersRef.current.forEach((pc, key) => {
            if (key.endsWith(':screen')) {
              pc.close();
              peersRef.current.delete(key);
              const bt = iceBatchTimersRef.current.get(key);
              if (bt) {
                clearTimeout(bt);
                iceBatchTimersRef.current.delete(key);
              }
              iceBatchQueuesRef.current.delete(key);
              remoteSdpSessRef.current.delete(key);
            }
          });
          socket.emit('media:toggle', { kind: 'screen', enabled: false });
          if (canPresent && slideRef.current.mode === 'screen') {
            emitStageSync({
              mode: stageTabRef.current === 'whiteboard' ? 'whiteboard' : slideRef.current.fileUrl ? 'slides' : 'builtin',
              layout: 'stage',
              spotlightSocketId: null,
            });
          }
          syncFallbackPublisher();
        };
      }
    });
  };

  const handleWirelessTvCast = async () => {
    const roomUrl =
      typeof window !== 'undefined' ? window.location.href : '';
    const videoEl =
      hiddenScreenVideoRef.current ||
      localScreenCaptureVideoRef.current ||
      hiddenLocalVideoRef.current ||
      null;
    const res = await triggerWirelessTvCast(roomUrl, videoEl);
    toast(res.message, res.ok ? 'success' : 'info');
  };

  // Stop any active screen share (native, camera-stage, or live phone screenshot cast)
  const stopActiveScreenShare = () => {
    const socket = socketRef.current;
    setPhoneCastSlides(null);
    setStageCamFacing(null);
    setStageCamZoom(1);
    setStageCamMirror(false);
    setStageCamTorch(false);
    setStageCamFrozenUrl(null);
    localScreenRef.current?.getTracks().forEach((t) => {
      t.onended = null;
      t.onmute = null;
      t.stop();
    });
    localScreenRef.current = null;
    setLocalScreenStream(null);
    notifyAndroidBridgeStop();
    peersRef.current.forEach((pc, key) => {
      if (key.endsWith(':screen')) {
        pc.close();
        peersRef.current.delete(key);
        const bt = iceBatchTimersRef.current.get(key);
        if (bt) {
          clearTimeout(bt);
          iceBatchTimersRef.current.delete(key);
        }
        iceBatchQueuesRef.current.delete(key);
        remoteSdpSessRef.current.delete(key);
      }
    });
    socket?.emit('media:toggle', { kind: 'screen', enabled: false });
    // Reset stale `slide.mode === 'screen'` so late joiners & reconnect sync-res NEVER inherit a phantom screen-share state!
    if (canPresent && slideRef.current.mode === 'screen') {
      emitStageSync({
        mode: stageTabRef.current === 'whiteboard' ? 'whiteboard' : slideRef.current.fileUrl ? 'slides' : 'builtin',
        layout: 'stage',
        spotlightSocketId: null,
      });
    }
    syncFallbackPublisher();
  };

  // Hardware/digital overhead camera controls when teacher broadcasts phone camera on the TV stage
  const toggleStageCamTorch = async () => {
    const track = localScreenRef.current?.getVideoTracks()[0];
    if (!track) return;
    const next = !stageCamTorch;
    try {
      await track.applyConstraints({ advanced: [{ torch: next } as MediaTrackConstraintSet] });
      setStageCamTorch(next);
      toast(next ? '🔦 چراغ‌قوه دوربین روشن شد.' : 'چراغ‌قوه خاموش شد.', 'info');
    } catch {
      toast('چراغ‌قوه روی این دوربین/مرورگر پشتیبانی نمی‌شود.', 'info');
    }
  };

  const cycleStageCamZoom = async () => {
    const steps: Array<1 | 1.5 | 2 | 3> = [1, 1.5, 2, 3];
    const next = steps[(steps.indexOf(stageCamZoom) + 1) % steps.length];
    setStageCamZoom(next);
    const track = localScreenRef.current?.getVideoTracks()[0];
    if (track && typeof track.getCapabilities === 'function') {
      try {
        const caps = track.getCapabilities() as MediaTrackCapabilities & { zoom?: { min: number; max: number } };
        if (caps.zoom) {
          const hwZoom = Math.min(caps.zoom.max, Math.max(caps.zoom.min, next));
          await track.applyConstraints({ advanced: [{ zoom: hwZoom } as MediaTrackConstraintSet] });
        }
      } catch {
        /* digital CSS transform still applies cleanly */
      }
    }
  };

  const toggleStageCamFreeze = () => {
    if (stageCamFrozenUrl) {
      setStageCamFrozenUrl(null);
      return;
    }
    const vid = localScreenCaptureVideoRef.current;
    if (!vid || !vid.videoWidth || !vid.videoHeight) return;
    const c = document.createElement('canvas');
    c.width = vid.videoWidth;
    c.height = vid.videoHeight;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(vid, 0, 0, c.width, c.height);
    setStageCamFrozenUrl(c.toDataURL('image/jpeg', 0.88));
    toast('⏸️ تصویر موقتاً ثابت شد (دوباره بزنید تا زنده شود).', 'info');
  };

  // Attach LivePhoneCastPresenter's captureStream(12) directly into WebRTC + fallback frame relay!
  const attachPhoneCastStream = (stream: MediaStream) => {
    const socket = socketRef.current;
    const cur = selfRef.current || self;
    if (!socket || !cur) return;
    socket.emit('media:toggle', { kind: 'screen', enabled: true }, (res: { ok: boolean; error?: string }) => {
      if (!res.ok) {
        stream.getTracks().forEach((t) => t.stop());
        setPhoneCastSlides(null);
        toast(res.error || 'امکان شروع پخش زنده گوشی نیست.', 'error');
        return;
      }
      setApprovedBanner((b) => (b && b.kind === 'screen' ? null : b));
      localScreenRef.current = stream;
      setLocalScreenStream(stream);
      setHideSharedScreen(false);
      setSpotlightSocketId(null);
      setLayout('stage');
      broadcastStreamToPeers('screen', participantsRef.current, cur.socketId);
      syncFallbackPublisher();
      if (canPresent) {
        emitStageSync({ mode: 'screen', layout: 'stage', spotlightSocketId: null });
      }
      toast('📱 پخش زنده صفحه گوشی با نشانگر لمس شروع شد — همه دانش‌آموزان می‌بینند!', 'success');
    });
  };

  // Share a synchronized live web page iframe directly on every student's screen!
  const shareWebUrlOnStage = (rawUrl: string, label?: string) => {
    let url = rawUrl.trim();
    if (!url) return;
    if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
    setMobileShareModalOpen(false);
    setLayout('stage');
    setStageTab('slides');
    setHideSharedScreen(true);
    setSpotlightSocketId(null);
    const title = label || url.replace(/^https?:\/\//i, '').split('/')[0];
    emitStageSync({
      mode: 'web',
      layout: 'stage',
      webUrl: url,
      fileName: title,
      fileUrl: '',
      fileMime: 'text/html',
      spotlightSocketId: null,
      magicBoardOverlay: false,
    });
    toast(`🌐 صفحه «${title}» روی صفحه همه دانش‌آموزان باز شد!`, 'success');
  };

  const toggleSpotlightUser = (targetSocketId: string | null) => {
    if (!canPresent) return;
    const nextId = spotlightSocketId === targetSocketId ? null : targetSocketId;
    setSpotlightSocketId(nextId);
    if (nextId) {
      setLayout('stage');
      setHideSharedScreen(true);
      const uObj = participantsRef.current.find((u) => u.socketId === nextId);
      emitStageSync({
        layout: 'stage',
        spotlightSocketId: nextId,
      });
      toast(
        uObj?.role === 'host'
          ? `⭐ دوربین برگزارکننده (${uObj.name}) برای همه تمام‌صفحه شد!`
          : '⭐ دوربین انتخاب‌شده برای همه تمام‌صفحه شد!',
        'success'
      );
    } else {
      emitStageSync({
        layout: 'stage',
        mode: stageTab === 'whiteboard' ? 'whiteboard' : slide.fileUrl ? 'slides' : 'builtin',
        spotlightSocketId: null,
      });
      toast('نمای تمام‌صفحه دوربین برداشته شد.', 'info');
    }
  };

  const toggleScreen = async () => {
    const cur = selfRef.current || self;
    if (!socketRef.current || !cur) return;
    const mod = cur.role === 'host' || cur.role === 'operator';
    if (cur.screenOn || localScreenRef.current || phoneCastSlides) {
      unlockRemoteAudio();
      stopActiveScreenShare();
      return;
    }

    // Strict host stage lock (blocks even admins/operators!)
    if (cur.role !== 'host' && (hostOnlyStage || cur.stageBlocked)) {
      toast('⛔ برگزارکننده دسترسی آمدن روی صفحه را بسته است.', 'error');
      return;
    }

    // Strict student permission gate: clicking Screen Share requests teacher approval!
    if (!cur.canScreen && cur.role !== 'host') {
      if (mod) {
        toast('⛔ دسترسی اشتراک صفحه برای شما توسط برگزارکننده بسته شده است.', 'error');
      } else {
        requestPermission('screen');
      }
      return;
    }

    // Call capture synchronously when API is available so OS permission prompt opens on the very first click!
    if (!hasDisplayCaptureApi()) {
      setScreenPermFeedback(null);
      setMobileShareModalOpen(true);
      return;
    }

    await startNativeDisplayCapture('balanced');
  };

  // Share phone's rear or front camera directly onto the main presentation stage (for Android Chrome & iOS!)
  const shareCameraAsStage = async (mode: 'environment' | 'user') => {
    setMobileShareModalOpen(false);
    unlockRemoteAudio();
    const socket = socketRef.current;
    const cur = selfRef.current || self;
    if (!socket || !cur) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      toast('مرورگر دسترسی دوربین ندارد (باز کردن با HTTPS لازم است).', 'error');
      return;
    }
    let stream: MediaStream;
    try {
      // Stop existing webcam video track briefly if phone can't open two cameras at once
      if (cur.camOn && localCamRef.current) {
        localCamRef.current.getVideoTracks().forEach((t) => t.stop());
        const audioOnly = localCamRef.current.getAudioTracks().filter((t) => t.readyState === 'live');
        localCamRef.current = audioOnly.length ? new MediaStream(audioOnly) : null;
        setLocalCamStream(null);
        socket.emit('media:toggle', { kind: 'cam', enabled: false });
      }
      stream = await acquireCameraStream(mode, false);
    } catch (err) {
      toast(describeMediaError(err, mode === 'environment' ? 'دوربین پشت' : 'دوربین جلو'), 'error');
      return;
    }

    socket.emit('media:toggle', { kind: 'screen', enabled: true }, (res: { ok: boolean; error?: string }) => {
      if (!res.ok) {
        stream.getTracks().forEach((t) => t.stop());
        toast(res.error || 'امکان اشتراک دوربین روی صحنه نیست.', 'error');
        return;
      }
      setFacingMode(mode);
      setStageCamFacing(mode);
      setStageCamZoom(1);
      setStageCamMirror(mode === 'user');
      setStageCamTorch(false);
      setStageCamFrozenUrl(null);
      localScreenRef.current = stream;
      setLocalScreenStream(stream);
      setHideSharedScreen(false);
      setSpotlightSocketId(null);
      setLayout('stage');
      broadcastStreamToPeers('screen', participantsRef.current, cur.socketId);
      syncFallbackPublisher();
      if (canPresent) {
        emitStageSync({ mode: 'screen', layout: 'stage', spotlightSocketId: null });
      }
      toast(
        mode === 'environment'
          ? '✅ دوربین پشت گوشی زنده روی صفحه همه پخش شد (چراغ‌قوه، زوم و توقف تصویر آماده است)!'
          : '✅ دوربین جلو گوشی زنده روی صفحه همه پخش شد!',
        'success'
      );
      stream.getVideoTracks()[0].onended = () => {
        localScreenRef.current = null;
        setLocalScreenStream(null);
        setStageCamFacing(null);
        setStageCamTorch(false);
        setStageCamFrozenUrl(null);
        peersRef.current.forEach((pc, key) => {
          if (key.endsWith(':screen')) {
            pc.close();
            peersRef.current.delete(key);
          }
        });
        socket.emit('media:toggle', { kind: 'screen', enabled: false });
        syncFallbackPublisher();
      };
    });
  };

  // 1-tap simultaneous Sound + Camera + Whiteboard activation (for teacher & approved students on desktop/mobile!)
  const startVoiceCamAndBoard = async (openBoard = true) => {
    setPermissionPopup(null);
    setApprovedBanner(null);
    unlockRemoteAudio();
    const socket = socketRef.current;
    const cur = selfRef.current || self;
    if (!socket || !cur) return;

    const mod = cur.role === 'host' || cur.role === 'operator';
    const allowedMic = mod || cur.canMic;
    const allowedCam = mod || cur.canCam;
    const allowedBoard = mod || cur.role === 'presenter' || cur.canBoard || boardAllowAll;

    if (openBoard) {
      setLayout('stage');
      setStageTab('whiteboard');
      setHideSharedScreen(true);
      setSpotlightSocketId(null);
      if (mod || cur.role === 'presenter') {
        emitStageSync({ mode: 'whiteboard', layout: 'stage', spotlightSocketId: null });
      }
    }

    const needCam = allowedCam && !cur.camOn;
    const needMic = allowedMic && !cur.micOn;

    if (!needCam && !needMic) {
      if (openBoard && allowedBoard) {
        toast('🎙️📹✏️ صدا، تصویر و تخته سفید همزمان فعال هستند!', 'success');
      }
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      toast('دسترسی دوربین/میکروفون در این مرورگر فعال نیست (HTTPS لازم است).', 'error');
      return;
    }

    if (needCam && needMic) {
      const existingAudio = localCamRef.current?.getAudioTracks().filter((t) => t.readyState === 'live') || [];
      localCamRef.current?.getVideoTracks().forEach((t) => {
        try { t.stop(); } catch { /* ignore */ }
      });
      try {
        const stream = await acquireCameraStream(facingMode, existingAudio.length === 0);
        existingAudio.forEach((t) => {
          t.enabled = true;
          if (!stream.getAudioTracks().some((a) => a.id === t.id)) stream.addTrack(t);
        });
        const hasVid = stream.getVideoTracks().length > 0;
        const hasAud = stream.getAudioTracks().length > 0;
        if (hasVid) {
          socket.emit('media:toggle', { kind: 'cam', enabled: true }, (rCam: { ok: boolean; error?: string }) => {
            if (!rCam.ok) {
              stream.getVideoTracks().forEach((t) => t.stop());
              toast(rCam.error || 'سقف دوربین پر است.', 'error');
            }
            const finalize = () => {
              const live = stream.getTracks().filter((t) => t.readyState === 'live');
              if (live.length > 0) {
                const s = new MediaStream(live);
                localCamRef.current = s;
                if (s.getVideoTracks().length > 0) setLocalCamStream(s);
                broadcastStreamToPeers('cam', participantsRef.current, cur.socketId);
                syncFallbackPublisher();
              }
            };
            if (hasAud) {
              socket.emit('media:toggle', { kind: 'mic', enabled: true }, (rMic: { ok: boolean }) => {
                if (!rMic.ok) stream.getAudioTracks().forEach((t) => t.stop());
                finalize();
                if (openBoard) toast('✅ صدا، دوربین و تخته سفید همزمان فعال شدند!', 'success');
              });
            } else {
              finalize();
              void toggleMic();
            }
          });
        } else {
          await toggleMic();
        }
      } catch (err) {
        toast(describeMediaError(err, 'دوربین و میکروفون'), 'info');
        if (!cur.micOn && allowedMic) await toggleMic();
      }
      return;
    }

    if (needCam) await toggleCam();
    if (needMic) await toggleMic();
    if (openBoard) toast('✅ صدا، تصویر و تخته سفید آماده و همزمان فعال شدند!', 'success');
  };

  // One-tap activation from the student's prominent centered approval popup (preserves mobile touch gesture!)
  const activateApprovedMedia = async (kind: PermissionKind) => {
    setPermissionPopup(null);
    setApprovedBanner(null);
    if (kind === 'board') {
      setLayout('stage');
      setStageTab('whiteboard');
      setHideSharedScreen(true);
      toast('✏️ تخته سفید باز شد — اکنون می‌توانید روی آن بنویسید!', 'success');
      return;
    }
    if (kind === 'mic') {
      if (!selfRef.current?.micOn) await toggleMic();
    } else if (kind === 'cam') {
      if (!selfRef.current?.camOn) await toggleCam();
    } else if (kind === 'screen') {
      if (!selfRef.current?.screenOn) await toggleScreen();
    } else if (kind === 'both') {
      await startVoiceCamAndBoard(false);
    } else if (kind === 'all') {
      await startVoiceCamAndBoard(true);
    }
  };

  const handleCreateActivity = (payload: {
    type: ActivityType;
    title: string;
    description?: string;
    fields: ActivityField[];
    required: boolean;
    showResults: boolean;
  }) => {
    socketRef.current?.emit('activity:create', payload, (res?: { ok: boolean; error?: string }) => {
      if (res && !res.ok) {
        toast(res.error || 'خطا در ارسال فعالیت.', 'error');
        return;
      }
      toast('✅ روی صفحه همه شرکت‌کنندگان نمایش داده شد!', 'success');
    });
  };

  const handleSubmitActivity = (activityId: string, answers: Record<string, string | string[]>) => {
    socketRef.current?.emit('activity:submit', { activityId, answers }, (res?: { ok: boolean; error?: string }) => {
      if (res && !res.ok) {
        toast(res.error || 'خطا در ثبت پاسخ.', 'error');
        return;
      }
      toast('✅ پاسخ شما با موفقیت ثبت شد!', 'success');
    });
  };

  // REAL 720p COMPOSITOR CLOUD & LOCAL RECORDER (Video + Separate Audio!)
  const startRecording = (mode: 'cloud' | 'local') => {
    setRecMenuOpen(false);
    const socket = socketRef.current;
    if (!socket || !self) return;
    if (mode === 'cloud' && (joinedAsGuestRef.current || !roomAuthTokenRef.current)) {
      toast('برای ذخیره ضبط ابری در پنل، باید با تب «ورود مدرس» وارد شده باشید.', 'error');
      return;
    }

    socket.emit('rec:status', { isRecording: true }, (res: { ok: boolean; error?: string }) => {
      if (!res.ok) {
        toast(res.error || 'اجازه ضبط ندارید.', 'error');
        return;
      }
      recModeRef.current = mode;

      // Offscreen 1280x720 (exact 720p!) compositor canvas
      const comp = document.createElement('canvas');
      comp.width = 1280;
      comp.height = 720;
      const ctx = comp.getContext('2d')!;

      const drawFrame = () => {
        const curTab = stageTabRef.current;
        const curSlide = slideRef.current;
        ctx.fillStyle = '#071021';
        ctx.fillRect(0, 0, 1280, 720);

        const screenVid = hiddenScreenVideoRef.current;
        if (screenVid && screenVid.srcObject && screenVid.readyState >= 2) {
          // Record active desktop/phone screen share cleanly with aspect ratio preserved
          const vw = screenVid.videoWidth || 1280;
          const vh = screenVid.videoHeight || 720;
          const scale = Math.min(1280 / vw, 680 / vh);
          const dw = vw * scale;
          const dh = vh * scale;
          ctx.drawImage(screenVid, (1280 - dw) / 2, (680 - dh) / 2, dw, dh);
        } else if (curTab === 'whiteboard' && wbCanvasRef.current && mode === 'cloud') {
          ctx.drawImage(wbCanvasRef.current, 0, 0, 1280, 720);
        } else if (curTab === 'slides') {
          const lower = (curSlide.fileName || curSlide.fileUrl || '').toLowerCase();
          const curIsPdf = curSlide.fileMime === 'application/pdf' || lower.endsWith('.pdf');
          const curIsImg = curSlide.fileMime.startsWith('image/') || /\.(png|jpe?g|gif|webp|svg|bmp)$/i.test(lower);
          if (curSlide.mode === 'builtin') {
            const bs = BUILTIN_SLIDES[Math.max(0, Math.min(BUILTIN_SLIDES.length - 1, curSlide.page - 1))];
            ctx.fillStyle = '#0b152a';
            ctx.fillRect(0, 0, 1280, 720);
            ctx.strokeStyle = bs.accent;
            ctx.lineWidth = 4;
            ctx.strokeRect(48, 48, 1184, 624);
            ctx.fillStyle = '#f8fafc';
            ctx.font = 'bold 40px Vazirmatn, Tahoma, sans-serif';
            ctx.textAlign = 'right';
            ctx.direction = 'rtl';
            ctx.fillText(bs.title, 1180, 165);
            ctx.fillStyle = bs.accent;
            ctx.font = '22px Vazirmatn, Tahoma, sans-serif';
            ctx.fillText(bs.subtitle, 1180, 215);
            bs.points.forEach((pt, idx) => {
              ctx.fillStyle = 'rgba(255,255,255,0.06)';
              ctx.fillRect(96, 265 + idx * 115, 1084, 92);
              ctx.fillStyle = '#ffffff';
              ctx.font = 'bold 24px Vazirmatn, Tahoma, sans-serif';
              ctx.fillText(pt.h, 1155, 305 + idx * 115);
              ctx.fillStyle = '#cbd5e1';
              ctx.font = '18px Vazirmatn, Tahoma, sans-serif';
              ctx.fillText(pt.p.slice(0, 90), 1155, 340 + idx * 115);
            });
          } else if (pdfCanvasRef.current && curIsPdf) {
            const pw = pdfCanvasRef.current.width || 1280;
            const ph = pdfCanvasRef.current.height || 720;
            const sc = Math.min(1280 / pw, 680 / ph);
            ctx.drawImage(pdfCanvasRef.current, (1280 - pw * sc) / 2, (680 - ph * sc) / 2, pw * sc, ph * sc);
          } else if (curIsImg && recSlideImgRef.current?.img.complete && recSlideImgRef.current.img.naturalWidth > 0) {
            const im = recSlideImgRef.current.img;
            const sc = Math.min(1280 / im.naturalWidth, 680 / im.naturalHeight);
            ctx.drawImage(im, (1280 - im.naturalWidth * sc) / 2, (680 - im.naturalHeight * sc) / 2, im.naturalWidth * sc, im.naturalHeight * sc);
          } else {
            ctx.fillStyle = '#0f172a';
            ctx.fillRect(0, 0, 1280, 720);
            ctx.fillStyle = '#e2e8f0';
            ctx.font = 'bold 28px Vazirmatn, Tahoma, sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText(`📄 ${curSlide.fileName || 'سند در حال نمایش'} (صفحه ${curSlide.page})`, 640, 360);
          }
          if (curSlide.magicBoardOverlay && magicCanvasRef.current) {
            ctx.drawImage(magicCanvasRef.current, 0, 0, 1280, 720);
          }
        } else if (mode === 'local' && curTab === 'whiteboard') {
          ctx.fillStyle = '#0f172a';
          ctx.fillRect(0, 0, 1280, 720);
          ctx.fillStyle = '#94a3b8';
          ctx.font = '22px Vazirmatn, Tahoma, sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText('ضبط سمت کاربر: تخته ساده ضبط نمی‌شود (از تخته جادویی یا ضبط ابری استفاده کنید)', 640, 360);
        }

        // PiP instructor camera if active
        if (hiddenLocalVideoRef.current && hiddenLocalVideoRef.current.srcObject && hiddenLocalVideoRef.current.readyState >= 2) {
          ctx.save();
          ctx.fillStyle = '#000';
          ctx.fillRect(28, 28, 280, 158);
          ctx.drawImage(hiddenLocalVideoRef.current, 28, 28, 280, 158);
          ctx.strokeStyle = '#06b6d4';
          ctx.lineWidth = 3;
          ctx.strokeRect(28, 28, 280, 158);
          ctx.restore();
        }

        // Watermark bar
        ctx.fillStyle = 'rgba(0,0,0,0.55)';
        ctx.fillRect(0, 680, 1280, 40);
        ctx.fillStyle = '#e2e8f0';
        ctx.font = '15px Vazirmatn, Tahoma, sans-serif';
        ctx.textAlign = 'right';
        ctx.direction = 'rtl';
        ctx.fillText(`${settings.brand_name} • ${roomTitle} • 720p`, 1255, 706);

        recDrawRef.current = requestAnimationFrame(drawFrame);
      };
      drawFrame();

      const canvasStream = comp.captureStream(20);
      const audioTracks: MediaStreamTrack[] = [];
      if (localCamRef.current) audioTracks.push(...localCamRef.current.getAudioTracks());
      if (localScreenRef.current) audioTracks.push(...localScreenRef.current.getAudioTracks());
      audioTracks.forEach((t) => canvasStream.addTrack(t));

      videoChunksRef.current = [];
      audioChunksRef.current = [];

      const vMime = MediaRecorder.isTypeSupported('video/webm;codecs=vp8,opus')
        ? 'video/webm;codecs=vp8,opus'
        : MediaRecorder.isTypeSupported('video/webm')
        ? 'video/webm'
        : '';
      const vr = vMime ? new MediaRecorder(canvasStream, { mimeType: vMime }) : new MediaRecorder(canvasStream);
      vr.ondataavailable = (e) => {
        if (e.data.size > 0) videoChunksRef.current.push(e.data);
      };
      videoRecorderRef.current = vr;
      vr.start(500);

      // Simultaneous separate audio track!
      let separateAudioStream: MediaStream | null = null;
      if (audioTracks.length > 0) {
        separateAudioStream = new MediaStream([audioTracks[0]]);
      } else {
        try {
          const ac = new AudioContext();
          recSilentAudioCtxRef.current = ac;
          const dest = ac.createMediaStreamDestination();
          separateAudioStream = dest.stream;
        } catch {
          separateAudioStream = null;
        }
      }
      if (separateAudioStream && MediaRecorder.isTypeSupported('audio/webm')) {
        const ar = new MediaRecorder(separateAudioStream, { mimeType: 'audio/webm' });
        ar.ondataavailable = (e) => {
          if (e.data.size > 0) audioChunksRef.current.push(e.data);
        };
        audioRecorderRef.current = ar;
        ar.start(500);
      }

      recStartRef.current = Date.now();

      toast(
        mode === 'cloud'
          ? 'ضبط ابری 720p (صدا و تصویر مجزا) شروع شد.'
          : 'ضبط سمت کاربر شروع شد (تخته جادویی، صدا، تصویر و اسکرین‌شیر).',
        'success'
      );
    });
  };

  const stopRecording = async () => {
    if (recTimerRef.current) clearInterval(recTimerRef.current);
    if (recDrawRef.current) cancelAnimationFrame(recDrawRef.current);
    const dur = Math.max(1, Math.round((Date.now() - recStartRef.current) / 1000));

    const stopRec = (r: MediaRecorder | null) =>
      new Promise<void>((resolve) => {
        if (!r || r.state === 'inactive') return resolve();
        r.onstop = () => resolve();
        r.stop();
      });

    await Promise.all([stopRec(videoRecorderRef.current), stopRec(audioRecorderRef.current)]);
    if (recSilentAudioCtxRef.current) {
      recSilentAudioCtxRef.current.close().catch(() => {});
      recSilentAudioCtxRef.current = null;
    }
    socketRef.current?.emit('rec:status', { isRecording: false });

    const videoBlob = new Blob(videoChunksRef.current, { type: 'video/webm' });
    const audioBlob = audioChunksRef.current.length > 0 ? new Blob(audioChunksRef.current, { type: 'audio/webm' }) : null;

    if (recModeRef.current === 'local') {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(videoBlob);
      a.download = `${slug}-recording-720p.webm`;
      a.click();
      toast('فایل ضبط‌شده سمت کاربر روی سیستم شما دانلود شد.', 'success');
      return;
    }

    // Upload to Cloud Recordings Archive
    setRecUploading(true);
    try {
      const fd = new FormData();
      fd.append('video', videoBlob, `${slug}-720p.webm`);
      if (audioBlob && audioBlob.size > 0) {
        fd.append('audio', audioBlob, `${slug}-audio.webm`);
      }
      fd.append('room_id', String(roomId));
      fd.append('room_title', roomTitle);
      fd.append('title', `ضبط ابری ${roomTitle} (${new Date().toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' })})`);
      fd.append('duration_seconds', String(dur));
      fd.append('resolution', '720p');

      const uploadHeaders: Record<string, string> = {};
      if (roomAuthTokenRef.current) {
        uploadHeaders.Authorization = `Bearer ${roomAuthTokenRef.current}`;
      }
      await apiFetch('/api/recordings/upload', { method: 'POST', body: fd, headers: uploadHeaders });
      toast('ضبط ابری 720p + فایل صوتی جداگانه در بخش «ضبط ابری» پنل ذخیره شد!', 'success');
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setRecUploading(false);
    }
  };

  const handleUploadFile = async (file: File): Promise<UploadedFile | null> => {
    try {
      const fd = new FormData();
      fd.append('file', file);
      if (roomId) fd.append('room_id', String(roomId));
      const res = await apiFetch<{ file: UploadedFile }>('/api/files/upload', { method: 'POST', body: fd });
      setFiles((prev) => [res.file, ...prev]);
      toast(`فایل «${res.file.original_name}» آپلود شد.`, 'success');
      return res.file;
    } catch (err) {
      toast((err as Error).message, 'error');
      return null;
    }
  };

  // Live Session Attendance & Participation Ledger (MODERATOR ONLY — respects attendee-name privacy!)
  useEffect(() => {
    const mod = self?.role === 'host' || self?.role === 'operator';
    if (!joined || !mod) return;
    const now = Date.now();
    const ledger = attendanceLedgerRef.current;
    const activeSidToKey = attendanceActiveSidsRef.current;
    const prevHands = attendancePrevHandsRef.current;
    const presentKeys = new Set<string>();
    const nextHands = new Set<string>();

    for (const p of participants) {
      const key = p.userId
        ? `u:${p.userId}`
        : `g:${(p.name || p.socketId).trim().toLowerCase()}:${p.role}`;
      presentKeys.add(key);
      activeSidToKey.set(p.socketId, key);
      const joinedTs = p.joinedAt ? new Date(p.joinedAt).getTime() : now;
      const safeJoined = Number.isFinite(joinedTs) ? Math.min(joinedTs, now) : now;
      const existing = ledger.get(key);
      if (!existing) {
        ledger.set(key, {
          key,
          name: p.name,
          role: p.role,
          roleLabel: roleLabel(p.role),
          online: true,
          firstJoinedAt: safeJoined,
          lastSeenAt: now,
          lastLeftAt: null,
          accumulatedMs: 0,
          activeSince: safeJoined,
          joinCount: 1,
          chatCount: 0,
          handCount: p.handRaised ? 1 : 0,
          activityCount: 0,
          grantedMic: Boolean(p.canMic || p.micOn),
          grantedCam: Boolean(p.canCam || p.camOn),
          grantedScreen: Boolean(p.canScreen || p.screenOn),
          grantedBoard: Boolean(p.canBoard),
        });
      } else {
        existing.name = p.name;
        existing.role = p.role;
        existing.roleLabel = roleLabel(p.role);
        existing.lastSeenAt = now;
        if (!existing.online) {
          existing.online = true;
          existing.activeSince = now;
          existing.joinCount += 1;
        }
        if (p.handRaised && !prevHands.has(p.socketId)) {
          existing.handCount += 1;
        }
        if (p.canMic || p.micOn) existing.grantedMic = true;
        if (p.canCam || p.camOn) existing.grantedCam = true;
        if (p.canScreen || p.screenOn) existing.grantedScreen = true;
        if (p.canBoard) existing.grantedBoard = true;
      }
      if (p.handRaised) nextHands.add(p.socketId);
    }

    // Close active intervals for attendees who left
    for (const rec of ledger.values()) {
      if (rec.online && !presentKeys.has(rec.key)) {
        if (rec.activeSince) {
          rec.accumulatedMs += Math.max(0, now - rec.activeSince);
        }
        rec.online = false;
        rec.activeSince = null;
        rec.lastLeftAt = now;
      }
    }
    attendancePrevHandsRef.current = nextHands;
  }, [joined, self?.role, participants]);

  // Increment chat participation counters (moderator ledger only)
  useEffect(() => {
    const mod = self?.role === 'host' || self?.role === 'operator';
    if (!joined || !mod) return;
    const ledger = attendanceLedgerRef.current;
    const sidToKey = attendanceActiveSidsRef.current;
    const seen = attendanceCountedMsgsRef.current;
    for (const m of messages) {
      if (!m.id || seen.has(m.id)) continue;
      seen.add(m.id);
      const key =
        sidToKey.get(m.senderSocketId) ||
        `g:${(m.senderName || m.senderSocketId).trim().toLowerCase()}:${m.senderRole}`;
      const rec = ledger.get(key);
      if (rec) rec.chatCount += 1;
    }
  }, [joined, self?.role, messages]);

  // Increment interactive activity/quiz/checkin submission counters (moderator ledger only)
  useEffect(() => {
    const mod = self?.role === 'host' || self?.role === 'operator';
    if (!joined || !mod) return;
    const ledger = attendanceLedgerRef.current;
    const sidToKey = attendanceActiveSidsRef.current;
    const seen = attendanceCountedSubsRef.current;
    for (const act of activities) {
      const subs = act.submissions || {};
      for (const [sid, sub] of Object.entries(subs)) {
        const uniq = `${act.id}:${sid}`;
        if (seen.has(uniq)) continue;
        seen.add(uniq);
        let rec = sidToKey.get(sid) ? ledger.get(sidToKey.get(sid)!) : undefined;
        if (!rec && sub?.userName) {
          const targetName = sub.userName.trim().toLowerCase();
          for (const candidate of ledger.values()) {
            if (candidate.name.trim().toLowerCase() === targetName) {
              rec = candidate;
              break;
            }
          }
        }
        if (rec) rec.activityCount += 1;
      }
    }
  }, [joined, self?.role, activities]);

  const getAttendanceRecordsSnapshot = (): AttendanceSessionRecord[] => {
    const arr = Array.from(attendanceLedgerRef.current.values());
    if (arr.length > 0) return arr;
    const now = Date.now();
    return participants.map((p) => {
      const jt = p.joinedAt ? new Date(p.joinedAt).getTime() : now;
      return {
        key: p.socketId,
        name: p.name,
        role: p.role,
        roleLabel: roleLabel(p.role),
        online: true,
        firstJoinedAt: Number.isFinite(jt) ? jt : now,
        lastSeenAt: now,
        lastLeftAt: null,
        accumulatedMs: 0,
        activeSince: Number.isFinite(jt) ? jt : now,
        joinCount: 1,
        chatCount: 0,
        handCount: p.handRaised ? 1 : 0,
        activityCount: 0,
        grantedMic: Boolean(p.canMic || p.micOn),
        grantedCam: Boolean(p.canCam || p.camOn),
        grantedScreen: Boolean(p.canScreen || p.screenOn),
        grantedBoard: Boolean(p.canBoard),
      };
    });
  };

  const handleScreenLaserMove = useCallback((pos: { x: number; y: number; active: boolean }) => {
    socketRef.current?.emit('wb:laser', pos);
  }, []);

  const exportAttendanceCsv = () => {
    const rows = buildAttendanceRows(getAttendanceRecordsSnapshot());
    const csv = buildAttendanceCsv(rows);
    const dateTag = new Date().toISOString().slice(0, 10);
    triggerBlobDownload(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `attendance-${slug}-${dateTag}.csv`);
    toast('فایل گزارش حضور و غیاب (CSV) دانلود شد.', 'success');
  };

  const copyInvite = () => {
    const url = buildRoomShareUrl(slug, roomMeta?.share_code || shareCodeParam);
    if (navigator.clipboard?.writeText) {
      navigator.clipboard
        .writeText(url)
        .then(() => toast('لینک واحد کلاس (مهمان و مدرس) کپی شد!', 'success'))
        .catch(() => toast(`لینک کلاس: ${url}`, 'info'));
    } else {
      const inp = document.createElement('input');
      inp.value = url;
      document.body.appendChild(inp);
      inp.select();
      document.execCommand('copy');
      inp.remove();
      toast('لینک واحد کلاس (مهمان و مدرس) کپی شد!', 'success');
    }
  };

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
      setIsFullscreen(true);
    } else {
      document.exitFullscreen?.().catch(() => {});
      setIsFullscreen(false);
    }
  };

  // NOTE: Keep ALL React hooks strictly BEFORE any early `return` (`metaError` / `!joined`)
  // so transitioning from the lobby into the live classroom NEVER triggers React error #310!
  const activeGrantedParticipants = useMemo(
    () =>
      participants.filter(
        (p) =>
          p.role !== 'host' &&
          p.role !== 'operator' &&
          (p.canMic || p.canCam || p.canBoard || p.canScreen || p.micOn || p.camOn || p.screenOn)
      ),
    [participants]
  );
  const operatorParticipants = useMemo(
    () => participants.filter((p) => p.role === 'operator' && p.socketId !== self?.socketId),
    [participants, self?.socketId]
  );
  const anonIndexMap = useMemo(() => {
    const m = new Map<string, number>();
    let n = 1;
    for (const p of participants) {
      if (p.role !== 'host' && p.role !== 'operator') m.set(p.socketId, n++);
    }
    return m;
  }, [participants]);
  const getPermDrawerLabel = (p: LiveParticipant) => {
    if (p.role === 'host') return p.name;
    if (p.role === 'operator') return permDrawerHideNames ? 'ادمین / اپراتور' : p.name;
    return permDrawerHideNames ? `شرکت‌کننده ${toFaDigits(anonIndexMap.get(p.socketId) || 1)}` : p.name;
  };
  const revokeAllStudentPerms = useCallback(() => {
    socketRef.current?.emit('mod:revoke-all-perms', (res?: { ok: boolean; count?: number }) => {
      if (res?.ok) {
        toast(
          res.count && res.count > 0
            ? `⛔ همه دسترسی‌های فعال (${toFaDigits(res.count)} کاربر) و تخته همگانی بسته شد.`
            : 'هیچ دسترسی فعالی برای بستن وجود نداشت.',
          'info'
        );
      }
    });
  }, [toast]);
  const quickUpdatePerm = useCallback(
    (payload: {
      targetSocketId: string;
      canMic?: boolean;
      canCam?: boolean;
      canBoard?: boolean;
      canScreen?: boolean;
      stageBlocked?: boolean;
      forceMute?: boolean;
      forceCamOff?: boolean;
      lowerHand?: boolean;
    }) => {
      socketRef.current?.emit('mod:update-user', payload, (res?: { ok: boolean; error?: string }) => {
        if (res && !res.ok && res.error) {
          toast(res.error, 'error');
        }
      });
    },
    [toast]
  );

  // Pre-join lobby screen
  if (metaError) {
    return (
      <div className="min-h-screen bg-[#050a14] text-white flex items-center justify-center p-6">
        <div className="max-w-md w-full p-8 rounded-3xl border border-rose-500/30 bg-[#0b1222] text-center space-y-4">
          <h2 className="text-xl font-black text-rose-400">اتاق یافت نشد</h2>
          <p className="text-sm text-slate-400">{metaError}</p>
          <Link
            to={lockedAppGateRoute}
            className="inline-block px-5 py-2.5 rounded-xl bg-cyan-500 text-white text-xs font-bold"
          >
            {teacherOnlyApp || studentOnlyApp ? 'بازگشت به ورود کد کلاس' : 'بازگشت به صفحه اصلی'}
          </Link>
        </div>
      </div>
    );
  }

  if (!joined) {
    const roomBlockedOrExpired =
      roomMeta?.status === 'archived' || isRoomLicenseExpired(roomMeta?.expires_at);
    return (
      <div className="min-h-screen bg-[#050a14] text-white flex items-center justify-center p-4">
        <div className="w-full max-w-md p-7 rounded-3xl border border-white/15 bg-[#0b1222] shadow-2xl space-y-5">
          {!embed && (
            <div className="flex items-center justify-between">
              <Link to={lockedAppGateRoute}><Logo size="sm" /></Link>
              <span className="text-[11px] px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 flex items-center gap-1">
                <Radio className="w-3 h-3 animate-pulse" />
                {roomMeta ? roomTypeLabel(roomMeta.room_type) : 'اتاق آنلاین'}
              </span>
            </div>
          )}

          <div>
            {roomMeta?.school_name && (
              <div className="text-[11px] font-bold text-cyan-400 mb-1">🏫 {roomMeta.school_name}</div>
            )}
            <h1 className="text-xl font-black">
              {roomMeta?.title || (refreshingMeta ? 'در حال دریافت اطلاعات کلاس از شبکه ابری...' : 'در حال بارگذاری اتاق...')}
            </h1>
            {roomProvisional && IS_STATIC_MODE && (
              <div className="mt-2 flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-amber-500/10 border border-amber-500/25 text-[11px] text-amber-200">
                <span>اطلاعات کلاس هنوز از شبکه دریافت نشده؛ با ورود به اتاق به‌صورت خودکار همگام می‌شود.</span>
                <button
                  type="button"
                  disabled={refreshingMeta}
                  onClick={() => void fetchRoomMeta()}
                  className="px-2 py-0.5 rounded bg-amber-500/25 hover:bg-amber-500/40 font-bold shrink-0 cursor-pointer"
                >
                  {refreshingMeta ? '...' : 'بروزرسانی'}
                </button>
              </div>
            )}
            {roomMeta?.teacher_name && (
              <div className="text-xs text-violet-300 mt-1 font-semibold">👨‍🏫 مدرس: {roomMeta.teacher_name}</div>
            )}
            {roomMeta?.description && <p className="text-xs text-slate-400 mt-1 leading-6">{roomMeta.description}</p>}
            {roomMeta && (
              <div className="flex flex-wrap gap-2 mt-3 text-[11px] text-slate-300">
                <span className="px-2 py-0.5 rounded bg-cyan-500/10 border border-cyan-500/25 text-cyan-300 font-mono">
                  کد: <span dir="ltr">{roomMeta.slug}</span>
                </span>
                <span className="px-2 py-0.5 rounded bg-white/5 border border-white/10">
                  سقف دوربین: {toFaDigits(roomMeta.max_cameras)}
                </span>
                <span className="px-2 py-0.5 rounded bg-white/5 border border-white/10">
                  ضبط ابری: {roomMeta.recording_enabled ? 'فعال' : 'غیرفعال'}
                </span>
              </div>
            )}
          </div>

          {/* Locked edition headers: Teacher APK hides Guest tab; Student APK hides Teacher tab! */}
          {teacherOnlyApp ? (
            <div className="px-3.5 py-2.5 rounded-2xl bg-violet-500/15 border border-violet-400/40 text-xs font-extrabold text-violet-100 flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5">
                <GraduationCap className="w-4 h-4 text-violet-300" />
                ورود اختصاصی مدرس (دارای اشتراک)
              </span>
              <Link
                to="/teacher-gate"
                className="text-[10.5px] font-bold text-cyan-300 hover:underline shrink-0"
              >
                تغییر کد کلاس
              </Link>
            </div>
          ) : studentOnlyApp ? (
            <div className="px-3.5 py-2.5 rounded-2xl bg-emerald-500/15 border border-emerald-400/40 text-xs font-extrabold text-emerald-100 flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5">
                <UserIcon className="w-4 h-4 text-emerald-300" />
                ورود دانش‌آموز (دسترسی‌ها با اجازه معلم)
              </span>
              <Link
                to="/student-gate"
                className="text-[10.5px] font-bold text-sky-300 hover:underline shrink-0"
              >
                تغییر کد کلاس
              </Link>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-slate-900/90 border border-white/10 text-xs font-extrabold">
              <button
                type="button"
                disabled={roomMeta?.allow_guest === 0}
                onClick={() => {
                  setEntryMode('guest');
                  setLobbyError('');
                }}
                className={`py-2.5 rounded-xl flex items-center justify-center gap-1.5 transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                  entryMode === 'guest'
                    ? 'bg-cyan-500 text-white shadow-lg shadow-cyan-500/25'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <UserIcon className="w-4 h-4" />
                ورود مهمان
              </button>
              <button
                type="button"
                onClick={() => {
                  if (waitingRoom) cancelWaitingRoom();
                  setEntryMode('teacher');
                  setLobbyError('');
                }}
                className={`py-2.5 rounded-xl flex items-center justify-center gap-1.5 transition cursor-pointer ${
                  entryMode === 'teacher'
                    ? 'bg-violet-600 text-white shadow-lg shadow-violet-600/25'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <GraduationCap className="w-4 h-4" />
                ورود مدرس
              </button>
            </div>
          )}

          {roomBlockedOrExpired && (
            <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/45 text-rose-200 text-xs leading-5 font-bold">
              {roomMeta?.status === 'archived'
                ? '⛔ این کلاس توسط سازنده غیرفعال یا مسدود شده است. برای فعال‌سازی با مدیر تماس بگیرید.'
                : `⛔ مهلت اشتراک این کلاس (${roomMeta?.expires_at}) به پایان رسیده است. برای تمدید با سازنده (مدیر) تماس بگیرید.`}
            </div>
          )}

          {lobbyError && (
            <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-200 text-xs leading-5">
              {lobbyError}
            </div>
          )}

          {waitingRoom ? (
            <div className="p-5 rounded-2xl bg-amber-500/10 border border-amber-400/40 text-center space-y-4">
              <div className="w-14 h-14 mx-auto rounded-2xl bg-amber-500/20 border border-amber-400/40 flex items-center justify-center text-amber-300">
                <Clock className="w-7 h-7 animate-pulse" />
              </div>
              <div className="space-y-1.5">
                <h2 className="text-base font-black text-amber-200">
                  کلاس هنوز توسط مدرس شروع نشده است
                </h2>
                <p className="text-xs text-slate-300 leading-6">
                  <b>{waitingRoom.guestName}</b> عزیز، شما اکنون در <b>اتاق انتظار</b> هستید.
                  <br />
                  {waitingRoom.teacherPresent
                    ? `مدرس (${waitingRoom.teacherName || 'استاد'}) در حال آماده‌سازی کلاس است — به محض زدن «شروع کلاس» به‌صورت خودکار وارد می‌شوید.`
                    : 'به محض ورود مدرس و شروع کلاس، بدون نیاز به رفرش به‌صورت خودکار وارد کلاس می‌شوید.'}
                </p>
              </div>
              <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-slate-950/70 border border-amber-400/30 text-[11px] text-amber-200 font-bold">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>{waitingRoom.teacherPresent ? 'مدرس آنلاین است • منتظر شروع کلاس...' : 'منتظر شروع کلاس توسط مدرس...'}</span>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={cancelWaitingRoom}
                  className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-slate-200 text-xs font-bold cursor-pointer"
                >
                  بازگشت / تغییر نام
                </button>
                {!studentOnlyApp && (
                  <button
                    type="button"
                    onClick={() => {
                      cancelWaitingRoom();
                      setEntryMode('teacher');
                    }}
                    className="px-4 py-2 rounded-xl bg-violet-600/30 hover:bg-violet-600 text-violet-100 border border-violet-400/40 text-xs font-bold cursor-pointer"
                  >
                    مدرس هستید؟ ورود مدرس
                  </button>
                )}
              </div>
            </div>
          ) : entryMode === 'guest' || studentOnlyApp ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (studentOnlyApp && roomBlockedOrExpired) return;
                joinRoom({ asGuest: true });
              }}
              className="space-y-3 text-sm"
            >
              {studentOnlyApp && roomBlockedOrExpired && (
                <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-200 text-xs leading-5 font-semibold">
                  {roomMeta?.status === 'archived'
                    ? '⛔ این کلاس در حال حاضر توسط مدیر غیرفعال شده است.'
                    : '⛔ مهلت اشتراک این کلاس به پایان رسیده است. لطفاً با معلم خود تماس بگیرید.'}
                </div>
              )}
              <div>
                <label className="block text-xs text-slate-300 font-semibold mb-1.5">نام شما (فقط نام لازم است)</label>
                <input
                  required
                  autoFocus
                  value={guestName}
                  onChange={(e) => setGuestName(e.target.value)}
                  placeholder="مثلاً: مهدی کریمی"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white/5 border border-white/15 outline-none focus:border-cyan-500"
                />
              </div>

              {roomMeta?.has_password && (
                <div>
                  <label className="block text-xs text-slate-300 font-semibold mb-1.5 flex items-center gap-1">
                    <Lock className="w-3 h-3 text-amber-400" /> رمز ورود مهمان به اتاق
                  </label>
                  <input
                    required
                    type="password"
                    dir="ltr"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="رمز اتاق را وارد کنید..."
                    className="w-full px-3.5 py-2.5 rounded-xl bg-white/5 border border-white/15 outline-none focus:border-cyan-500"
                  />
                </div>
              )}

              <button
                type="submit"
                disabled={joining || !roomMeta || (studentOnlyApp && roomBlockedOrExpired)}
                className="w-full py-3 rounded-xl font-extrabold text-white shadow-xl cursor-pointer disabled:opacity-50"
                style={{ background: `linear-gradient(135deg, ${settings.accent_color}, ${settings.secondary_color})` }}
              >
                {joining
                  ? 'در حال اتصال به کلاس...'
                  : studentOnlyApp
                    ? 'ورود دانش‌آموز به کلاس'
                    : 'ورود به‌عنوان مهمان'}
              </button>

              {studentOnlyApp ? (
                <p className="text-[11px] text-emerald-200/90 text-center leading-5 px-2.5 py-2 rounded-xl bg-emerald-500/10 border border-emerald-400/25">
                  ✅ وارد شده از <b>برنامه اندروید دانش‌آموز</b> — میکروفون، دوربین، تخته و اشتراک زنده صفحه گوشی پس از تأیید اجازه توسط معلم فعال می‌شوند.
                </p>
              ) : (
                <>
                  <p className="text-[11px] text-slate-400 text-center leading-5">
                    بدون نیاز به ثبت‌نام یا رمز کاربری وارد کلاس می‌شوید. مدرس هستید؟ تب <button type="button" onClick={() => setEntryMode('teacher')} className="text-violet-400 font-bold hover:underline cursor-pointer">ورود مدرس</button> را بزنید.
                  </p>
                  {!isInsideNOVARAAndroidApp() && (
                    <div className="pt-1 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[10.5px] text-slate-400 border-t border-white/10">
                      <span>برنامه اختیاری دانش‌آموز (اندروید):</span>
                      <button
                        type="button"
                        onClick={() => {
                          const r = openCurrentRoomInAndroidApp(
                            typeof window !== 'undefined' ? window.location.href : undefined,
                            'student'
                          );
                          toast(r.message, r.ok ? 'success' : 'info');
                        }}
                        className="text-emerald-300 hover:underline font-bold cursor-pointer"
                      >
                        باز کردن در برنامه
                      </button>
                      <a
                        href={ANDROID_STUDENT_APK_DOWNLOAD_URL}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-sky-300 hover:underline font-bold"
                      >
                        دانلود APK دانش‌آموز
                      </a>
                    </div>
                  )}
                </>
              )}
            </form>
          ) : (
            <div className="space-y-3.5 text-sm">
              {!teacherOnlyApp && user && token && (
                <div className="p-3.5 rounded-2xl bg-violet-500/12 border border-violet-500/35 space-y-2.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div>
                      <div className="text-slate-400 text-[10px]">حساب فعال در این مرورگر:</div>
                      <div className="font-extrabold text-white mt-0.5">
                        {user.name} <span className="text-violet-300 font-normal">({roleLabel(user.role)})</span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => logout()}
                      className="text-[11px] text-rose-300 hover:underline cursor-pointer shrink-0"
                    >
                      تغییر حساب
                    </button>
                  </div>
                  <button
                    type="button"
                    disabled={joining || !roomMeta}
                    onClick={() => joinRoom({ asGuest: false, authToken: token })}
                    className="w-full py-2.5 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-xs font-extrabold cursor-pointer disabled:opacity-50"
                  >
                    {joining ? 'در حال اتصال...' : hasPermission(user, 'classroom_enter') ? 'ورود ادمین برنامه' : `ورود با حساب ${user.name}`}
                  </button>
                </div>
              )}

              <form onSubmit={handleTeacherLoginAndJoin} className="space-y-3">
                {!teacherOnlyApp && user && token && (
                  <div className="flex items-center gap-2 text-[10px] text-slate-500">
                    <span className="flex-1 h-px bg-white/10" />
                    <span>یا ورود با نام کاربری و رمز دیگر</span>
                    <span className="flex-1 h-px bg-white/10" />
                  </div>
                )}
                <div>
                  <label className="block text-xs text-slate-300 font-semibold mb-1.5">
                    {teacherOnlyApp
                      ? 'نام کاربری اختصاصی مدرس (صادرشده توسط سازنده)'
                      : roomMeta?.has_teacher_credentials
                        ? 'نام کاربری اختصاصی مدرس (یا حساب کاربری)'
                        : 'نام کاربری یا ایمیل مدرس'}
                  </label>
                  <input
                    required
                    dir="ltr"
                    autoComplete="username"
                    value={teacherUsername}
                    onChange={(e) => setTeacherUsername(e.target.value)}
                    placeholder={
                      teacherOnlyApp || roomMeta?.has_teacher_credentials
                        ? 'نام کاربری اختصاصی این کلاس'
                        : 'teacher یا admin'
                    }
                    className="w-full px-3.5 py-2.5 rounded-xl bg-white/5 border border-white/15 outline-none focus:border-violet-500"
                  />
                </div>

                <div>
                  <label className="block text-xs text-slate-300 font-semibold mb-1.5">رمز عبور</label>
                  <div className="relative">
                    <input
                      required
                      dir="ltr"
                      type={showTeacherPass ? 'text' : 'password'}
                      autoComplete="current-password"
                      value={teacherPassword}
                      onChange={(e) => setTeacherPassword(e.target.value)}
                      placeholder="••••••"
                      className="w-full px-3.5 py-2.5 pl-10 rounded-xl bg-white/5 border border-white/15 outline-none focus:border-violet-500"
                    />
                    <button
                      type="button"
                      onClick={() => setShowTeacherPass((s) => !s)}
                      title={showTeacherPass ? 'مخفی کردن رمز' : 'نمایش رمز'}
                      className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
                    >
                      {showTeacherPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={joining || !roomMeta}
                  className="w-full py-3 rounded-xl bg-gradient-to-l from-violet-600 to-indigo-600 hover:from-violet-500 hover:to-indigo-500 font-extrabold text-white shadow-xl cursor-pointer disabled:opacity-50"
                >
                  {joining ? 'در حال بررسی و اتصال...' : 'ورود به‌عنوان مدرس / اپراتور'}
                </button>
              </form>

              {/* Dual-Mode Teacher Entry Hint: Site (Laptop / Audio-Cam-Board) vs Android APK (AnyDesk-style Screen Share) */}
              {isInsideNOVARAAndroidApp() ? (
                <div className="px-3 py-2 rounded-xl bg-emerald-500/15 border border-emerald-400/40 text-[11px] text-emerald-200 font-bold flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-300" />
                  <span>
                    {creatorApp
                      ? 'وارد شده از برنامه اندروید سازنده — اشتراک زنده کل صفحه (MediaProjection) فعال است.'
                      : 'وارد شده از برنامه اندروید مدرس — اشتراک زنده کل صفحه (MediaProjection) فعال است.'}
                  </span>
                </div>
              ) : (
                <div className="p-2.5 rounded-xl bg-white/[0.03] border border-white/10 text-[10.5px] text-slate-300 space-y-2">
                  <div className="leading-5">
                    <span className="font-bold text-cyan-200">💻 با لپ‌تاپ:</span> همین سایت (اشتراک صفحه کامل).{' '}
                    <span className="font-bold text-violet-200">📱 با گوشی و نیاز به اشتراک کل صفحه:</span> با برنامه اندروید وارد شوید <span className="text-slate-400">(دانش‌آموز نیاز به نصب ندارد).</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        const r = openCurrentRoomInAndroidApp(typeof window !== 'undefined' ? window.location.href : undefined);
                        toast(r.message, r.ok ? 'success' : 'info');
                      }}
                      className="flex-1 min-w-[140px] py-1.5 px-2.5 rounded-lg bg-violet-500/20 hover:bg-violet-500/30 border border-violet-400/40 text-violet-100 font-bold text-[10.5px] inline-flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <Smartphone className="w-3.5 h-3.5" />
                      <span>باز کردن در برنامه اندروید</span>
                    </button>
                    <a
                      href={ANDROID_APK_DOWNLOAD_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="py-1.5 px-2.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/40 text-emerald-200 font-bold text-[10.5px] inline-flex items-center gap-1"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>دانلود APK</span>
                    </a>
                  </div>
                </div>
              )}
            </div>
          )}

          {roomMeta?.allow_guest === 0 && (
            <p className="text-[11px] text-amber-300 text-center">
              ورود مهمان در تنظیمات این اتاق بسته است؛ فقط با نام کاربری و رمز عبور مجاز است.
            </p>
          )}
        </div>
      </div>
    );
  }

  const isModerator = self?.role === 'host' || self?.role === 'operator';
  const canPresent = isModerator || self?.role === 'presenter';
  const canDraw = Boolean(self?.canBoard || boardAllowAll || canPresent);
  // STRICT: NEVER fall back to participants[0] (could briefly display a student tile as host during reconnect!)
  const hostUser = participants.find((p) => p.role === 'host') || null;

  const isHost = self?.role === 'host';
  const canAppearOnStage = (p: LiveParticipant) =>
    p.role === 'host' || (!hostOnlyStage && !p.stageBlocked);

  const remoteScreenSharers = participants.filter(
    (p) => p.socketId !== self?.socketId && p.screenOn && canAppearOnStage(p)
  );
  const firstRemoteScreenSid =
    remoteScreenSharers.find((p) => Boolean(remoteScreens[p.socketId]))?.socketId ||
    remoteScreenSharers.find((p) => activeFallbackScreenSids.includes(p.socketId))?.socketId ||
    remoteScreenSharers[0]?.socketId;
  const localAllowedOnScreen = self ? canAppearOnStage(self) : false;
  const remoteSharerObj = firstRemoteScreenSid
    ? participants.find((p) => p.socketId === firstRemoteScreenSid)
    : undefined;
  const activeScreenEntry =
    localScreenStream && localAllowedOnScreen
      ? {
          socketId: self?.socketId || '',
          name: self?.name || '',
          role: self?.role || 'host',
          stream: localScreenStream,
          isLocal: true,
        }
      : firstRemoteScreenSid && remoteSharerObj
        ? {
            socketId: firstRemoteScreenSid,
            name: remoteSharerObj.name,
            role: remoteSharerObj.role,
            stream: remoteScreens[firstRemoteScreenSid] || null,
            isLocal: false,
          }
        : null;

  const hasRemoteActiveMedia = participants.some(
    (p) => p.socketId !== self?.socketId && (p.camOn || p.micOn || p.screenOn)
  );
  const myPendingMic = permRequests.some(
    (r) => r.socketId === self?.socketId && (r.kind === 'mic' || r.kind === 'both')
  );
  const myPendingCam = permRequests.some(
    (r) => r.socketId === self?.socketId && (r.kind === 'cam' || r.kind === 'both')
  );
  const myPendingScreen = permRequests.some(
    (r) => r.socketId === self?.socketId && r.kind === 'screen'
  );
  const myPendingBoth = permRequests.some(
    (r) => r.socketId === self?.socketId && r.kind === 'both'
  );
  const canUseMic = Boolean(isModerator || self?.canMic);
  const canUseCam = Boolean(isModerator || self?.canCam);
  const canUseScreen = Boolean(isModerator || self?.canScreen);

  return (
    <div className="h-[100dvh] w-screen overflow-hidden bg-[#050a14] text-slate-100 flex flex-col select-none">
      {/* In-viewport ultra-low-opacity playing video refs so iOS Safari / Android Chrome NEVER suspend frame decoding */}
      <video
        ref={hiddenLocalVideoRef}
        autoPlay
        playsInline
        muted
        onLoadedData={() => syncFallbackPublisher()}
        onPlaying={() => syncFallbackPublisher()}
        className="fixed bottom-0 left-0 w-2 h-2 opacity-[0.01] pointer-events-none"
      />
      <video
        ref={hiddenScreenVideoRef}
        autoPlay
        playsInline
        muted
        className="fixed bottom-0 left-0 w-2 h-2 opacity-[0.01] pointer-events-none"
      />
      <video
        ref={localScreenCaptureVideoRef}
        autoPlay
        playsInline
        muted
        onLoadedData={() => syncFallbackPublisher()}
        onPlaying={() => syncFallbackPublisher()}
        className="fixed bottom-0 left-0 w-2 h-2 opacity-[0.01] pointer-events-none"
      />

      {/* Always-on remote audio playback so voice-only mic users & mobile/tablet listeners always hear audio */}
      {Object.entries(remoteStreams).map(([sid, stream]) => (
        <RemoteAudioPlayer
          key={`aud-${sid}`}
          stream={stream}
          unlockTick={audioUnlockTick}
          onBlocked={handleAudioBlocked}
          onPlaying={handleAudioPlaying}
        />
      ))}

      {/* Top Room Bar */}
      <header className="h-13 shrink-0 px-3 sm:px-4 border-b border-white/10 bg-[#081020] flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          {!embed && <Logo size="sm" />}
          <div className="h-5 w-px bg-white/10 hidden sm:block" />
          <div className="min-w-0">
            <div className="font-extrabold text-xs sm:text-sm truncate flex items-center gap-2">
              <span className="truncate">{roomTitle}</span>
              <span className="hidden md:inline-block text-[10px] px-2 py-0.5 rounded-full bg-cyan-500/15 text-cyan-300">
                {roomTypeLabel(roomType)}
              </span>
              {isInsideNOVARAAndroidApp() && (
                <span
                  title={
                    creatorApp
                      ? 'متصل از نسخه سازنده اندروید (ضبط نمایشگر MediaProjection فعال)'
                      : studentOnlyApp
                        ? 'متصل از نسخه دانش‌آموز اندروید (اشتراک صفحه فقط با اجازه معلم)'
                        : 'متصل از نسخه مدرس اندروید (ضبط نمایشگر MediaProjection فعال)'
                  }
                  className={`hidden sm:inline-block text-[9.5px] px-1.5 py-0.5 rounded-full font-bold border ${
                    creatorApp
                      ? 'bg-amber-500/20 border-amber-400/45 text-amber-200'
                      : studentOnlyApp
                        ? 'bg-sky-500/20 border-sky-400/45 text-sky-200'
                        : 'bg-emerald-500/20 border-emerald-400/40 text-emerald-200'
                  }`}
                >
                  {creatorApp ? 'APK سازنده' : studentOnlyApp ? 'APK دانش‌آموز' : 'APK مدرس'}
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 text-[11px] shrink-0">
          {isRecording && (
            <div
              title={recordingBy ? `در حال ضبط توسط ${recordingBy}` : 'در حال ضبط ابری'}
              className="px-2.5 py-1 rounded-full bg-rose-600/25 border border-rose-500/50 text-rose-200 font-bold flex items-center gap-1.5"
            >
              <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse" />
              <span>REC 720p</span>
              {recordingBy && <span className="hidden xl:inline text-[10px] text-rose-300/90">({recordingBy})</span>}
              <span className="font-mono" dir="ltr"><LiveRecClock active={isRecording} startedAtRef={recStartRef} /></span>
            </div>
          )}
          {recUploading && (
            <div className="px-2.5 py-1 rounded-full bg-cyan-500/20 text-cyan-200 flex items-center gap-1">
              <Loader2 className="w-3 h-3 animate-spin" /> ذخیره روی سرور...
            </div>
          )}

          <div
            title="مجموع کاربران آنلاین همزمان در کل اتاق‌ها / سقف پلن"
            className="hidden sm:flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/5 border border-white/10 text-slate-300"
          >
            <Users className="w-3.5 h-3.5 text-emerald-400" />
            <span>{toFaDigits(globalOnline)} / {toFaDigits(maxConcurrentUsers)}</span>
          </div>

          {Math.max(participants.length, roomTotalCount) >= 16 && (
            <div
              title="حالت کلاس بزرگ (Hub-and-Spoke) به‌طور خودکار فعال شده است: ترافیک اضافه حذف و پخش صدا/تصویر تا ۵٬۰۰۰ نفر بهینه شده است."
              className="hidden xl:flex items-center gap-1 px-2 py-1 rounded-lg bg-cyan-500/15 border border-cyan-400/40 text-cyan-200 text-[10px] font-extrabold"
            >
              <span>⚡ حالت کلاس بزرگ</span>
            </div>
          )}

          {isStaticTransportActive() && (
            <div
              title={
                relayStatus === 'connected'
                  ? `همگام‌سازی زنده بین دستگاه‌ها فعال (${relayInfo.channels.join(' + ')})${
                      relayInfo.p2pPeers > 0 ? ` • ${relayInfo.p2pPeers} اتصال مستقیم P2P` : ''
                    }`
                  : relayStatus === 'connecting'
                    ? 'در حال اتصال به شبکه‌های همگام‌سازی زنده (پورت ۴۴۳)...'
                    : 'حالت محلی (تلاش خودکار مجدد برای اتصال بین دستگاه‌ها...)'
              }
              className={`hidden sm:flex items-center gap-1.5 px-2 py-1 rounded-lg border text-[10px] font-bold ${
                relayStatus === 'connected'
                  ? 'bg-emerald-500/12 border-emerald-500/30 text-emerald-300'
                  : 'bg-amber-500/12 border-amber-500/30 text-amber-300'
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  relayStatus === 'connected' ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400 animate-ping'
                }`}
              />
              <span>
                {relayStatus === 'connected'
                  ? `آنلاین • ${toFaDigits(Math.max(1, relayInfo.count))} سرور${relayInfo.p2pPeers > 0 ? ' + P2P' : ''}`
                  : 'در حال اتصال...'}
              </span>
            </div>
          )}

          <div
            title="تعداد ویدیوهای همزمان فعال (وبکم + اشتراک صفحه) / سقف اتاق"
            className="hidden md:flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/5 border border-white/10 text-slate-300"
          >
            <Video className="w-3.5 h-3.5 text-cyan-400" />
            <span>{toFaDigits(activeVideos)} / {toFaDigits(maxCameras)} دوربین</span>
          </div>

          {classStarted && (
            <div
              title="مدت زمان برگزاری زنده کلاس"
              className="hidden sm:flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-500/10 border border-emerald-400/30 text-emerald-200 font-mono text-[10.5px] font-bold"
              dir="ltr"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
              <LiveElapsedClock active={joined && classStarted} />
            </div>
          )}

          {/* Always-visible 1-tap Chat trigger in top bar (never hidden on mobile!) */}
          <button
            type="button"
            onClick={() => {
              if (sidebarOpen && sideTab === 'chat') {
                setSidebarOpen(false);
              } else {
                setSideTab('chat');
                setSidebarOpen(true);
                setChatPreview(null);
              }
            }}
            title="باز / بسته کردن چت کلاس (کلید C)"
            className={`relative px-2 sm:px-2.5 py-1.5 rounded-lg border font-extrabold text-[11px] flex items-center gap-1 cursor-pointer transition ${
              sidebarOpen && sideTab === 'chat'
                ? 'bg-cyan-500 text-slate-950 border-cyan-300 shadow'
                : 'bg-cyan-500/15 hover:bg-cyan-500/25 border-cyan-400/40 text-cyan-200'
            }`}
          >
            <MessageSquare className="w-3.5 h-3.5" />
            <span>چت</span>
            {unreadChat > 0 && (!sidebarOpen || sideTab !== 'chat') && (
              <span className="min-w-[16px] h-4 px-1 rounded-full bg-rose-500 text-white text-[9px] font-black flex items-center justify-center animate-bounce">
                {toFaDigits(unreadChat)}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setSoundMuted((m) => !m)}
            title={soundMuted ? 'صدای اعلان‌ها خاموش است (برای روشن کردن بزنید)' : 'بی‌صدا کردن صدای زنگ اعلان‌ها'}
            className={`hidden sm:flex p-1.5 rounded-lg border cursor-pointer transition ${
              soundMuted
                ? 'bg-amber-500/15 border-amber-400/40 text-amber-300'
                : 'bg-white/5 hover:bg-white/10 border-white/10 text-slate-300'
            }`}
          >
            {soundMuted ? <BellOff className="w-3.5 h-3.5" /> : <Bell className="w-3.5 h-3.5" />}
          </button>

          {isModerator && (
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setPermDrawerOpen((o) => !o);
                  setStageToolsOpen(false);
                  setMoreDockOpen(false);
                }}
                title="مدیریت سریع دسترسی‌های فعال و درخواست‌های اجازه (همیشه در دسترس حتی وقتی پنل کناری بسته است)"
                className={`px-2.5 py-1.5 rounded-lg font-extrabold text-[11px] flex items-center gap-1.5 border transition cursor-pointer ${
                  permRequests.length > 0
                    ? 'bg-amber-500/25 hover:bg-amber-500/35 border-amber-400/70 text-amber-100 animate-pulse shadow'
                    : activeGrantedParticipants.length > 0 || boardAllowAll || hostOnlyStage
                      ? 'bg-emerald-500/20 hover:bg-emerald-500/30 border-emerald-400/60 text-emerald-100 shadow-sm shadow-emerald-500/20'
                      : 'bg-white/5 hover:bg-white/10 border-white/15 text-slate-200'
                }`}
              >
                <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden md:inline">
                  {permRequests.length > 0
                    ? 'درخواست اجازه'
                    : activeGrantedParticipants.length > 0
                      ? 'دسترسی‌های فعال'
                      : 'مجوزها'}
                </span>
                {(activeGrantedParticipants.length > 0 || permRequests.length > 0) && (
                  <span
                    className={`px-1.5 rounded-full text-[10px] font-black ${
                      permRequests.length > 0
                        ? 'bg-amber-400 text-slate-950'
                        : 'bg-emerald-400 text-slate-950'
                    }`}
                  >
                    {toFaDigits(activeGrantedParticipants.length + permRequests.length)}
                  </span>
                )}
                <ChevronDown className={`w-3 h-3 transition-transform ${permDrawerOpen ? 'rotate-180' : ''}`} />
              </button>

              {permDrawerOpen && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setPermDrawerOpen(false)} />
                  <div className="fixed top-14 left-3 right-3 sm:right-auto sm:left-4 sm:w-[360px] max-h-[78dvh] flex flex-col rounded-2xl bg-[#0b152a] border border-white/15 shadow-2xl z-50 text-right overflow-hidden">
                    {/* Drawer header */}
                    <div className="px-3.5 py-2.5 bg-slate-950/70 border-b border-white/10 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 font-black text-xs text-white">
                        <ShieldCheck className="w-4 h-4 text-emerald-400" />
                        <span>مدیریت سریع دسترسی‌ها</span>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setPermDrawerHideNames((v) => !v)}
                          title="مخفی یا نمایان کردن اسامی دانش‌آموزان"
                          className={`px-2 py-1 rounded-lg text-[10px] font-bold border flex items-center gap-1 cursor-pointer ${
                            permDrawerHideNames
                              ? 'bg-cyan-500/15 border-cyan-400/40 text-cyan-200'
                              : 'bg-white/5 border-white/15 text-slate-300'
                          }`}
                        >
                          {permDrawerHideNames ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                          <span>{permDrawerHideNames ? 'اسامی مخفی' : 'اسامی نمایان'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setPermDrawerOpen(false)}
                          className="p-1 rounded-lg hover:bg-white/10 text-slate-400 hover:text-white cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="flex-1 overflow-y-auto p-3 space-y-3 text-xs">
                      {/* 1. Pending requests */}
                      {permRequests.length > 0 && (
                        <div className="space-y-1.5">
                          <div className="text-[10.5px] font-black text-amber-300 flex items-center gap-1">
                            <Hand className="w-3.5 h-3.5" /> درخواست‌های منتظر تأیید ({toFaDigits(permRequests.length)})
                          </div>
                          {permRequests.map((rq) => {
                            const targetP = participants.find((u) => u.socketId === rq.socketId);
                            const label = targetP
                              ? getPermDrawerLabel(targetP)
                              : permDrawerHideNames
                                ? 'شرکت‌کننده'
                                : rq.userName;
                            return (
                              <div
                                key={`${rq.socketId}_${rq.kind}`}
                                className="p-2 rounded-xl bg-amber-500/10 border border-amber-400/35 space-y-1.5"
                              >
                                <div className="flex items-center justify-between gap-2 text-[11px]">
                                  <span className="font-bold text-white truncate">{label}</span>
                                  <span className="text-[10px] text-amber-200 shrink-0">{permKindLabel(rq.kind)}</span>
                                </div>
                                <div className="flex flex-wrap gap-1 text-[10px] font-extrabold">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      respondPermission({ targetSocketId: rq.socketId, kind: 'mic', approve: true })
                                    }
                                    className="px-2 py-1 rounded-lg bg-emerald-500/25 hover:bg-emerald-500/40 text-emerald-100 cursor-pointer"
                                  >
                                    فقط صدا
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      respondPermission({ targetSocketId: rq.socketId, kind: 'cam', approve: true })
                                    }
                                    className="px-2 py-1 rounded-lg bg-cyan-500/25 hover:bg-cyan-500/40 text-cyan-100 cursor-pointer"
                                  >
                                    فقط تصویر
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      respondPermission({
                                        targetSocketId: rq.socketId,
                                        kind: rq.kind,
                                        approve: true,
                                        grantBoth: true,
                                      })
                                    }
                                    className="px-2 py-1 rounded-lg bg-violet-500/30 hover:bg-violet-500/45 text-violet-100 cursor-pointer"
                                  >
                                    صدا+تصویر
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      respondPermission({
                                        targetSocketId: rq.socketId,
                                        kind: rq.kind,
                                        approve: false,
                                      })
                                    }
                                    className="px-2 py-1 rounded-lg bg-rose-500/25 hover:bg-rose-500/40 text-rose-100 mr-auto cursor-pointer"
                                  >
                                    رد
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {/* 2. Active granted participants */}
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-[10.5px]">
                          <span className="font-black text-emerald-300">
                            کاربران دارای دسترسی فعال ({toFaDigits(activeGrantedParticipants.length)})
                          </span>
                          {boardAllowAll && (
                            <button
                              type="button"
                              onClick={() => {
                                socketRef.current?.emit('wb:config', { allowAll: false });
                                toast('نوشتن همگانی روی تخته بسته شد.', 'info');
                              }}
                              className="px-2 py-0.5 rounded bg-violet-500/25 hover:bg-rose-500/35 text-violet-100 text-[9.5px] font-bold cursor-pointer"
                            >
                              تخته همگانی باز ×
                            </button>
                          )}
                        </div>

                        {activeGrantedParticipants.length === 0 ? (
                          <div className="py-5 px-3 text-center rounded-xl bg-white/[0.03] border border-white/10 text-[11px] text-slate-400 leading-6">
                            در حال حاضر هیچ دانش‌آموزی دسترسی باز (صدا، دوربین، تخته یا صفحه) ندارد.
                          </div>
                        ) : (
                          activeGrantedParticipants.map((u) => (
                            <div
                              key={`pd_${u.socketId}`}
                              className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-400/30 space-y-2"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-extrabold text-[11.5px] text-white truncate">
                                  {getPermDrawerLabel(u)}
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    quickUpdatePerm({
                                      targetSocketId: u.socketId,
                                      canMic: false,
                                      canCam: false,
                                      canBoard: false,
                                      canScreen: false,
                                      forceMute: true,
                                      forceCamOff: true,
                                      lowerHand: true,
                                    })
                                  }
                                  className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[10px] font-black shrink-0 cursor-pointer"
                                >
                                  قطع همه
                                </button>
                              </div>
                              <div className="grid grid-cols-4 gap-1 text-[10px] font-bold">
                                <button
                                  type="button"
                                  onClick={() =>
                                    quickUpdatePerm({
                                      targetSocketId: u.socketId,
                                      canMic: !(u.canMic || u.micOn),
                                      forceMute: Boolean(u.canMic || u.micOn),
                                    })
                                  }
                                  className={`py-1 rounded-lg border flex items-center justify-center gap-0.5 cursor-pointer transition ${
                                    u.canMic || u.micOn
                                      ? 'bg-emerald-500/30 border-emerald-400/60 text-emerald-100 hover:bg-rose-500/30'
                                      : 'bg-white/5 border-white/10 text-slate-400 hover:text-white'
                                  }`}
                                >
                                  <Mic className="w-3 h-3" /> صدا
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    quickUpdatePerm({
                                      targetSocketId: u.socketId,
                                      canCam: !(u.canCam || u.camOn),
                                      forceCamOff: Boolean(u.canCam || u.camOn),
                                    })
                                  }
                                  className={`py-1 rounded-lg border flex items-center justify-center gap-0.5 cursor-pointer transition ${
                                    u.canCam || u.camOn
                                      ? 'bg-cyan-500/30 border-cyan-400/60 text-cyan-100 hover:bg-rose-500/30'
                                      : 'bg-white/5 border-white/10 text-slate-400 hover:text-white'
                                  }`}
                                >
                                  <Video className="w-3 h-3" /> دوربین
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    quickUpdatePerm({
                                      targetSocketId: u.socketId,
                                      canBoard: !u.canBoard,
                                    })
                                  }
                                  className={`py-1 rounded-lg border flex items-center justify-center gap-0.5 cursor-pointer transition ${
                                    u.canBoard
                                      ? 'bg-violet-500/30 border-violet-400/60 text-violet-100 hover:bg-rose-500/30'
                                      : 'bg-white/5 border-white/10 text-slate-400 hover:text-white'
                                  }`}
                                >
                                  <PenTool className="w-3 h-3" /> تخته
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    quickUpdatePerm({
                                      targetSocketId: u.socketId,
                                      canScreen: !(u.canScreen || u.screenOn),
                                    })
                                  }
                                  className={`py-1 rounded-lg border flex items-center justify-center gap-0.5 cursor-pointer transition ${
                                    u.canScreen || u.screenOn
                                      ? 'bg-amber-500/30 border-amber-400/60 text-amber-100 hover:bg-rose-500/30'
                                      : 'bg-white/5 border-white/10 text-slate-400 hover:text-white'
                                  }`}
                                >
                                  <Monitor className="w-3 h-3" /> صفحه
                                </button>
                              </div>
                            </div>
                          ))
                        )}
                      </div>

                      {/* 3. Host-only quick admin/operator stage control */}
                      {isHost && operatorParticipants.length > 0 && (
                        <div className="space-y-1.5 pt-2 border-t border-white/10">
                          <div className="text-[10.5px] font-black text-slate-300">کنترل ادمین‌های حاضر در کلاس</div>
                          {operatorParticipants.map((op) => (
                            <div
                              key={`op_${op.socketId}`}
                              className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-white/[0.04] border border-white/10"
                            >
                              <span className="text-[11px] font-bold text-slate-100 truncate">
                                {getPermDrawerLabel(op)}
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  quickUpdatePerm({
                                    targetSocketId: op.socketId,
                                    stageBlocked: !op.stageBlocked,
                                  })
                                }
                                className={`px-2 py-1 rounded-lg text-[10px] font-extrabold border cursor-pointer ${
                                  op.stageBlocked
                                    ? 'bg-rose-500/25 border-rose-400/50 text-rose-100'
                                    : 'bg-white/5 hover:bg-amber-500/20 border-white/15 text-slate-200'
                                }`}
                              >
                                {op.stageBlocked ? 'صحنه بسته (باز کردن)' : 'بستن آمدن روی صفحه'}
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Global quick action footer */}
                    <div className="p-2.5 bg-slate-950/80 border-t border-white/10 space-y-1.5 text-[10.5px]">
                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            socketRef.current?.emit('mod:mute-all');
                            toast('میکروفون همه کاربران قطع شد.', 'info');
                          }}
                          className="py-1.5 px-2 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-slate-100 font-bold flex items-center justify-center gap-1 cursor-pointer"
                        >
                          <VolumeX className="w-3.5 h-3.5 text-rose-300" /> میوت همه
                        </button>
                        <button
                          type="button"
                          onClick={revokeAllStudentPerms}
                          disabled={activeGrantedParticipants.length === 0 && !boardAllowAll && permRequests.length === 0}
                          className="py-1.5 px-2 rounded-lg bg-rose-500/20 hover:bg-rose-500/35 border border-rose-400/40 text-rose-100 font-extrabold flex items-center justify-center gap-1 disabled:opacity-40 cursor-pointer"
                        >
                          <ShieldBan className="w-3.5 h-3.5" /> بستن همه مجوزها
                        </button>
                      </div>
                      {isHost && (
                        <button
                          type="button"
                          onClick={() => toggleStageLock(!hostOnlyStage)}
                          className={`w-full py-1.5 px-2 rounded-lg border font-extrabold flex items-center justify-center gap-1.5 cursor-pointer ${
                            hostOnlyStage
                              ? 'bg-rose-500/25 border-rose-400/60 text-rose-100'
                              : 'bg-white/5 hover:bg-amber-500/15 border-white/10 text-slate-200'
                          }`}
                        >
                          {hostOnlyStage ? (
                            <>
                              <ShieldBan className="w-3.5 h-3.5 text-rose-300" /> قفل صحنه فعال (فقط برگزارکننده)
                            </>
                          ) : (
                            <>
                              <ShieldOff className="w-3.5 h-3.5" /> قفل صحنه برای همه (حتی ادمین)
                            </>
                          )}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setPermDrawerOpen(false);
                          setSidebarOpen(true);
                          setSideTab('users');
                        }}
                        className="w-full py-1.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/35 text-cyan-200 font-bold cursor-pointer"
                      >
                        باز کردن پنل کامل کاربران ({toFaDigits(Math.max(participants.length, roomTotalCount))} نفر)
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
          )}

          {isModerator && (
            <button
              type="button"
              onClick={() => toggleClassStarted(!classStarted, true)}
              title={
                classStarted
                  ? 'پایان / توقف کلاس (بستن ورود مهمان‌ها و انتقال مهمان‌ها به اتاق انتظار)'
                  : 'شروع رسمی کلاس و باز کردن ورود خودکار مهمان‌ها'
              }
              className={`px-2.5 py-1.5 rounded-lg font-extrabold text-[11px] flex items-center gap-1.5 border transition cursor-pointer ${
                classStarted
                  ? 'bg-emerald-500/20 hover:bg-rose-600/25 border-emerald-400/50 hover:border-rose-400/50 text-emerald-200 hover:text-rose-200'
                  : 'bg-emerald-500 hover:bg-emerald-400 border-emerald-300 text-slate-950 shadow-lg animate-pulse'
              }`}
            >
              {classStarted ? (
                <>
                  <Pause className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">در حال برگزاری • توقف</span>
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5 fill-current" />
                  <span>شروع کلاس</span>
                  {waitingCount > 0 && (
                    <span className="px-1.5 py-0.2 rounded-full bg-slate-950 text-emerald-300 text-[10px] font-black">
                      {toFaDigits(waitingCount)}
                    </span>
                  )}
                </>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              const next = !longDistanceMode;
              setLongDistanceState(next);
              setLongDistanceMode(next);
              toast(
                next
                  ? '🌐 حالت مسیر دور (جهانی / نت ضعیف) فعال شد — بافر ضدقطعی صدا و فشرده‌سازی هوشمند ویدیو روشن شد.'
                  : '⚡ حالت عادی (تأخیر کم) فعال شد.',
                'info'
              );
            }}
            title="بهینه‌سازی ویژه اتصال از کشورهای مختلف و فواصل دور (بافر صوتی بیشتر + Opus FEC + ویدیوی کم‌حجم)"
            className={`p-1.5 rounded-lg border cursor-pointer flex items-center gap-1 text-[10px] font-bold transition ${
              longDistanceMode
                ? 'bg-sky-500/25 border-sky-400/60 text-sky-100'
                : 'bg-white/5 hover:bg-white/10 border-white/10 text-slate-300'
            }`}
          >
            <Globe className="w-3.5 h-3.5" />
            <span className="hidden 2xl:inline">{longDistanceMode ? 'مسیر دور: فعال' : 'مسیر دور'}</span>
          </button>

          {hasRemoteActiveMedia && (
            <button
              type="button"
              onClick={reconnectAllRemoteMedia}
              title="اتصال مجدد صدا، دوربین و اشتراک صفحه سایر دستگاه‌ها"
              className="p-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 cursor-pointer flex items-center gap-1"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span className="hidden xl:inline text-[10px] font-bold">بروزرسانی صدا/تصویر</span>
            </button>
          )}

          <button
            onClick={() => setLayout((l) => (l === 'stage' ? 'gallery' : 'stage'))}
            title="تغییر چیدمان (تخته / گالری ویدیو)"
            className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 cursor-pointer"
          >
            {layout === 'stage' ? <LayoutGrid className="w-4 h-4" /> : <Columns className="w-4 h-4" />}
          </button>

          <button
            onClick={() => setInviteModalOpen(true)}
            title="دعوت مهمان / اتصال گوشی با QR"
            className="px-2 py-1.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/30 text-cyan-300 font-bold flex items-center gap-1 cursor-pointer"
          >
            <Smartphone className="w-3.5 h-3.5" />
            <span className="hidden lg:inline">اتصال گوشی / دعوت</span>
          </button>

          <button onClick={copyInvite} title="کپی سریع لینک دعوت" className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 cursor-pointer">
            <Share2 className="w-4 h-4" />
          </button>

          <button onClick={toggleFullscreen} title="تمام‌صفحه" className="hidden sm:flex p-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 cursor-pointer">
            {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>

          <button
            onClick={cleanupAndExit}
            className="px-2.5 py-1.5 rounded-lg bg-rose-600/20 hover:bg-rose-600 text-rose-200 hover:text-white border border-rose-500/30 font-bold flex items-center gap-1 transition cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">خروج</span>
          </button>
        </div>
      </header>

      {/* Teacher Class-Not-Started Waiting-Room Control Banner */}
      {isModerator && !classStarted && (
        <div className="shrink-0 px-3 py-2 bg-emerald-500/15 border-b border-emerald-400/40 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-2 text-emerald-100">
            <Clock className="w-4 h-4 text-emerald-300 shrink-0" />
            <span>
              <b>کلاس هنوز شروع نشده است</b> — مهمان‌ها تا زمان زدن دکمه «شروع کلاس» در اتاق انتظار می‌مانند و نمی‌توانند وارد شوند.
            </span>
            {waitingCount > 0 && (
              <span className="px-2 py-0.5 rounded-full bg-amber-400 text-slate-950 font-black text-[10px] animate-pulse">
                {toFaDigits(waitingCount)} نفر در اتاق انتظار
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => toggleClassStarted(true)}
            className="px-3.5 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs flex items-center gap-1.5 shadow cursor-pointer shrink-0"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            <span>شروع کلاس و ورود مهمان‌ها</span>
          </button>
        </div>
      )}

      {/* Global Mobile Autoplay Audio Unlock Banner */}
      {audioBlocked && (
        <button
          type="button"
          onClick={unlockRemoteAudio}
          className="shrink-0 w-full py-2 px-3 bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-xs flex items-center justify-center gap-2 cursor-pointer animate-pulse"
        >
          <Volume2 className="w-4 h-4 shrink-0" />
          <span>صدای کلاس توسط مرورگر گوشی بی‌صدا شده — برای شنیدن اینجا لمس کنید</span>
        </button>
      )}

      {/* Teacher / Operator Slim Anonymous Permission Indicator (NO student names pasted over teacher's stage!) */}
      {isModerator && permRequests.length > 0 && (
        <div className="shrink-0 px-3 py-1.5 bg-amber-500/15 border-b border-amber-400/40 flex items-center justify-between gap-2 text-xs">
          <div className="font-extrabold text-amber-200 flex items-center gap-1.5 min-w-0">
            <Hand className="w-4 h-4 text-amber-300 animate-bounce shrink-0" />
            <span className="truncate">
              {toFaDigits(permRequests.length)} درخواست اجازه جدید ({permKindLabel(permRequests[0].kind)})
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              setSideTab('users');
              setSidebarOpen(true);
            }}
            className="px-3 py-1 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-[11px] cursor-pointer shrink-0 shadow"
          >
            بررسی در پنل کاربران
          </button>
        </div>
      )}

      {/* Student Permission Approved Slim Reminder Banner (shown after dismissing centered popup) */}
      {!isModerator && approvedBanner && !permissionPopup && (
        <div className="shrink-0 px-3 py-2 bg-emerald-500/20 border-b border-emerald-400/40 flex flex-wrap items-center justify-center gap-2 text-xs">
          <span className="font-bold text-emerald-200">
            ✅ {approvedBanner.by} اجازه <b>{permKindLabel(approvedBanner.kind)}</b> شما را فعال کرد!
          </span>
          {(approvedBanner.granted.mic || approvedBanner.granted.cam) && (
            <button
              type="button"
              onClick={() =>
                void activateApprovedMedia(
                  approvedBanner.granted.mic && approvedBanner.granted.cam
                    ? 'both'
                    : approvedBanner.granted.mic
                      ? 'mic'
                      : 'cam'
                )
              }
              className="px-3 py-1 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-[11px] cursor-pointer shadow"
            >
              {approvedBanner.granted.mic && approvedBanner.granted.cam
                ? 'روشن کردن صدا و تصویر'
                : approvedBanner.granted.mic
                  ? 'روشن کردن میکروفون'
                  : 'روشن کردن دوربین'}
            </button>
          )}
          {approvedBanner.granted.screen && (
            <button
              type="button"
              onClick={() => void activateApprovedMedia('screen')}
              className="px-2.5 py-1 rounded-lg bg-violet-500 hover:bg-violet-400 text-white font-bold text-[11px] cursor-pointer"
            >
              اشتراک صفحه
            </button>
          )}
          {approvedBanner.granted.board && (
            <button
              type="button"
              onClick={() => void activateApprovedMedia('board')}
              className="px-2.5 py-1 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-[11px] cursor-pointer"
            >
              باز کردن تخته
            </button>
          )}
          <button
            type="button"
            onClick={() => setApprovedBanner(null)}
            className="p-1 rounded hover:bg-white/10 text-emerald-200 cursor-pointer"
            title="بستن"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Main Room Body */}
      <div className="flex-1 flex min-h-0 overflow-hidden relative">
        {/* Right Column: Instructor Spotlight & Multi-Cam Strip (desktop & laptops >=1024px alongside Whiteboard!) */}
        {layout === 'stage' && (
          <aside className="hidden lg:flex w-52 xl:w-60 shrink-0 border-l border-white/10 bg-[#070e1c] p-2.5 flex-col gap-2.5 overflow-y-auto">
            <div className="text-[11px] font-bold text-cyan-400 flex items-center justify-between">
              <span>تصویر زنده مدرس</span>
              <span className="text-[10px] text-slate-400">{toFaDigits(activeVideos)}/{toFaDigits(maxCameras)}</span>
            </div>
            {hostUser && (
              <VideoStreamTile
                stream={
                  hostUser.socketId === self?.socketId
                    ? localCamStream
                    : remoteStreams[hostUser.socketId] || null
                }
                frameBus={hostUser.socketId === self?.socketId ? null : frameBusRef.current}
                frameKey={hostUser.socketId === self?.socketId ? undefined : `${hostUser.socketId}:cam`}
                expectingVideo={hostUser.camOn}
                muted
                name={hostUser.name}
                role={hostUser.role}
                micOn={hostUser.micOn}
                isLocal={hostUser.socketId === self?.socketId}
                accentColor={hostUser.avatarColor}
                onReconnect={
                  hostUser.socketId === self?.socketId
                    ? undefined
                    : () => requestRemotePeerMedia(hostUser.socketId, 'cam', true)
                }
              />
            )}

            {!hostOnlyStage &&
              participants.some((p) => p.socketId !== hostUser?.socketId && p.camOn && !p.stageBlocked) && (
                <div className="text-[11px] font-bold text-slate-400 pt-2 border-t border-white/10">
                  سایر دوربین‌های فعال
                </div>
              )}
            {!hostOnlyStage &&
              participants
                .filter((p) => p.socketId !== hostUser?.socketId && p.camOn && !p.stageBlocked)
                .slice(0, maxCameras)
                .map((p) => (
                <VideoStreamTile
                  key={p.socketId}
                  stream={p.socketId === self?.socketId ? localCamStream : remoteStreams[p.socketId] || null}
                  frameBus={p.socketId === self?.socketId ? null : frameBusRef.current}
                  frameKey={p.socketId === self?.socketId ? undefined : `${p.socketId}:cam`}
                  expectingVideo={p.camOn}
                  muted
                  name={p.name}
                  role={p.role}
                  micOn={p.micOn}
                  isLocal={p.socketId === self?.socketId}
                  accentColor={p.avatarColor}
                  onReconnect={
                    p.socketId === self?.socketId
                      ? undefined
                      : () => requestRemotePeerMedia(p.socketId, 'cam', true)
                  }
                />
              ))}

            {!self?.camOn && (self?.canCam || isModerator) && (
              <button
                onClick={startVirtualDemoStream}
                className="mt-auto p-2.5 rounded-xl border border-dashed border-cyan-500/40 bg-cyan-500/5 hover:bg-cyan-500/15 text-[11px] text-cyan-300 font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                فعال‌سازی دوربین مجازی دمو
              </button>
            )}
          </aside>
        )}

        {/* Center Stage */}
        <section className="flex-1 flex flex-col min-w-0 p-2 sm:p-3 gap-2 relative">
          {/* Always-visible Classroom Tools & Stage Switcher (visible on ALL layouts & mobile!) */}
          <div className="flex items-center justify-between gap-2 text-[11px] sm:text-xs overflow-x-auto pb-0.5 shrink-0">
            <div className="inline-flex p-0.5 rounded-xl bg-slate-900 border border-white/15 shrink-0 gap-0.5">
              {(canPresent || !followLock) && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setLayout('stage');
                      setStageTab('whiteboard');
                      setHideSharedScreen(true);
                      setSpotlightSocketId(null);
                      if (canPresent) {
                        emitStageSync({ mode: 'whiteboard', layout: 'stage', spotlightSocketId: null });
                      }
                    }}
                    className={`px-2.5 sm:px-3 py-1.5 rounded-lg font-extrabold flex items-center gap-1.5 cursor-pointer transition ${
                      layout === 'stage' && stageTab === 'whiteboard' && (!activeScreenEntry || hideSharedScreen) && !spotlightSocketId
                        ? 'bg-emerald-500 text-slate-950 shadow'
                        : 'text-slate-300 hover:text-white hover:bg-white/5'
                    }`}
                  >
                    <PenTool className="w-3.5 h-3.5" /> تخته سفید
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setLayout('stage');
                      setStageTab('slides');
                      setHideSharedScreen(true);
                      setSpotlightSocketId(null);
                      if (canPresent) {
                        const nextMode: SlideState['mode'] =
                          slide.mode === 'web'
                            ? 'web'
                            : slide.fileUrl
                              ? slide.fileMime.startsWith('video/') || slide.fileMime.startsWith('audio/')
                                ? 'media'
                                : 'slides'
                              : 'builtin';
                        emitStageSync({ mode: nextMode, layout: 'stage', spotlightSocketId: null });
                      }
                    }}
                    className={`px-2.5 sm:px-3 py-1.5 rounded-lg font-bold flex items-center gap-1.5 cursor-pointer transition ${
                      layout === 'stage' && stageTab === 'slides' && (!activeScreenEntry || hideSharedScreen) && !spotlightSocketId
                        ? 'bg-cyan-500 text-white shadow'
                        : 'text-slate-300 hover:text-white hover:bg-white/5'
                    }`}
                  >
                    <Presentation className="w-3.5 h-3.5" /> اسلاید / PDF
                  </button>
                </>
              )}
              {canPresent && (
                <button
                  type="button"
                  onClick={() => {
                    const nextOverlay = !(layout === 'stage' && stageTab === 'slides' && slide.magicBoardOverlay);
                    setLayout('stage');
                    setStageTab('slides');
                    setHideSharedScreen(true);
                    setSpotlightSocketId(null);
                    const nextMode: SlideState['mode'] = slide.fileUrl
                      ? slide.fileMime.startsWith('video/') || slide.fileMime.startsWith('audio/')
                        ? 'media'
                        : 'slides'
                      : 'builtin';
                    emitStageSync({
                      mode: nextMode,
                      layout: 'stage',
                      magicBoardOverlay: nextOverlay,
                      spotlightSocketId: null,
                    });
                  }}
                  title="نوشتن و هایلایت زنده روی اسلاید و PDF"
                  className={`px-2.5 py-1.5 rounded-lg font-bold flex items-center gap-1 cursor-pointer transition ${
                    layout === 'stage' && stageTab === 'slides' && slide.magicBoardOverlay
                      ? 'bg-amber-400 text-slate-950 shadow'
                      : 'text-amber-300 hover:bg-amber-500/15'
                  }`}
                >
                  <Sparkles className="w-3.5 h-3.5" /> تخته جادویی
                </button>
              )}
              {canPresent && (
                <div className="inline-flex items-center rounded-lg overflow-hidden">
                  <button
                    type="button"
                    onClick={() => {
                      if (self?.screenOn || localScreenStream || phoneCastSlides) {
                        stopActiveScreenShare();
                        return;
                      }
                      if (hasDisplayCaptureApi()) {
                        void startNativeDisplayCapture('balanced');
                      } else {
                        setScreenPermFeedback(null);
                        setMobileShareModalOpen(true);
                      }
                    }}
                    title="ارسال فوری پیام مجوز و آینه‌سازی زنده صفحه (کل صفحه / پنجره / تب)"
                    className={`px-2.5 py-1.5 font-bold flex items-center gap-1 cursor-pointer transition ${
                      (activeScreenEntry && !hideSharedScreen) || localScreenStream || phoneCastSlides || slide.mode === 'web'
                        ? 'bg-cyan-400 text-slate-950 shadow font-black'
                        : 'text-cyan-300 hover:bg-cyan-500/15'
                    }`}
                  >
                    <Tv className="w-3.5 h-3.5" />
                    <span>{self?.screenOn || localScreenStream || phoneCastSlides ? 'توقف آینه' : 'آینه صفحه'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setScreenPermFeedback(null);
                      setMobileShareModalOpen(true);
                    }}
                    title="تنظیمات آینه‌سازی (کیفیت، صدای سیستم، Cast تلویزیون، QR، دوربین جزوه‌خوان، عکس/وب)"
                    className="px-1.5 py-1.5 text-cyan-300 hover:bg-cyan-500/20 cursor-pointer transition text-[10px] border-r border-cyan-400/20"
                  >
                    ▾
                  </button>
                </div>
              )}
              {(canPresent || !followLock) && (
                <button
                  type="button"
                  onClick={() => {
                    setLayout('gallery');
                    setSpotlightSocketId(null);
                    if (canPresent) {
                      emitStageSync({ mode: 'gallery', layout: 'gallery', spotlightSocketId: null });
                    }
                  }}
                  className={`px-2.5 py-1.5 rounded-lg font-bold flex items-center gap-1 cursor-pointer transition ${
                    layout === 'gallery'
                      ? 'bg-violet-500 text-white shadow'
                      : 'text-slate-300 hover:text-white hover:bg-white/5'
                  }`}
                >
                  <LayoutGrid className="w-3.5 h-3.5" /> دوربین‌ها
                </button>
              )}
              {!canPresent && followLock && !(activeScreenEntry && !hideSharedScreen) && (
                <span className="px-3 py-1.5 rounded-lg bg-emerald-500/15 text-emerald-200 font-bold flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                  {spotlightSocketId
                    ? 'تصویر زنده برگزارکننده'
                    : activeScreenEntry && !hideSharedScreen
                      ? 'صفحه اشتراکی زنده'
                      : layout === 'gallery'
                        ? 'نمای دوربین‌ها'
                        : stageTab === 'whiteboard'
                          ? 'تخته سفید زنده'
                          : slide.mode === 'web'
                            ? 'صفحه وب زنده'
                            : 'اسلاید / محتوای آموزشی'}
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {/* Teacher / Permitted Speaker 1-Tap Broadcast Mode Selector: Audio-Only | Video-Only | Both | Off */}
              {(isModerator || (canUseMic && canUseCam)) && (
                <div
                  className="inline-flex items-center p-0.5 rounded-xl bg-slate-900 border border-white/15 gap-0.5 text-[10px] font-black shrink-0"
                  title="انتخاب سریع حالت پخش زنده: فقط صدا، فقط تصویر یا هر دو"
                >
                  <button
                    type="button"
                    onClick={() => void setBroadcastMode('audio-only')}
                    className={`px-2 py-1 rounded-lg flex items-center gap-1 cursor-pointer transition whitespace-nowrap ${
                      self?.micOn && !self?.camOn
                        ? 'bg-emerald-500 text-slate-950 shadow'
                        : 'text-emerald-200 hover:bg-emerald-500/15'
                    }`}
                  >
                    <Mic className="w-3 h-3" />
                    <span>فقط صدا</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void setBroadcastMode('video-only')}
                    className={`px-2 py-1 rounded-lg flex items-center gap-1 cursor-pointer transition whitespace-nowrap ${
                      self?.camOn && !self?.micOn
                        ? 'bg-cyan-500 text-slate-950 shadow'
                        : 'text-cyan-200 hover:bg-cyan-500/15'
                    }`}
                  >
                    <Video className="w-3 h-3" />
                    <span>فقط تصویر</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void setBroadcastMode('both')}
                    className={`px-2 py-1 rounded-lg flex items-center gap-1 cursor-pointer transition whitespace-nowrap ${
                      self?.micOn && self?.camOn
                        ? 'bg-violet-500 text-white shadow'
                        : 'text-slate-200 hover:bg-white/10'
                    }`}
                  >
                    <span>هردو</span>
                  </button>
                  {(self?.micOn || self?.camOn) && (
                    <button
                      type="button"
                      onClick={() => void setBroadcastMode('off')}
                      title="خاموش کردن همزمان صدا و تصویر"
                      className="px-1.5 py-1 rounded-lg text-rose-300 hover:bg-rose-500/25 cursor-pointer transition"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>
              )}

              {/* Grouped Stage Tools Dropdown (declutters top strip while keeping 100% of tools 1 click away!) */}
              {(isHost || canPresent || (canUseMic && canUseCam && canDraw)) && (
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => {
                      setStageToolsOpen((o) => !o);
                      setPermDrawerOpen(false);
                      setMoreDockOpen(false);
                    }}
                    className={`px-2.5 py-1.5 rounded-xl text-[10.5px] font-black flex items-center gap-1.5 border cursor-pointer transition shrink-0 ${
                      hostOnlyStage
                        ? 'bg-rose-500/20 border-rose-400/50 text-rose-100'
                        : activities.some((a) => a.active)
                          ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-100'
                          : 'bg-slate-900 hover:bg-white/10 border-white/15 text-slate-200'
                    }`}
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5 text-cyan-300" />
                    <span>ابزارها</span>
                    {activities.filter((a) => a.active).length > 0 && (
                      <span className="px-1.5 rounded-full bg-emerald-400 text-slate-950 text-[9px] font-black">
                        {toFaDigits(activities.filter((a) => a.active).length)}
                      </span>
                    )}
                    <ChevronDown className={`w-3 h-3 transition-transform ${stageToolsOpen ? 'rotate-180' : ''}`} />
                  </button>
                  {stageToolsOpen && (
                    <>
                      <div className="fixed inset-0 z-40" onClick={() => setStageToolsOpen(false)} />
                      <div className="fixed top-26 left-3 sm:left-auto sm:translate-x-0 w-64 p-1.5 rounded-2xl bg-[#0b152a] border border-white/15 shadow-2xl z-50 space-y-1 text-right text-[11px]">
                        {canPresent && (
                          <button
                            type="button"
                            onClick={() => {
                              setStageToolsOpen(false);
                              setActivityStudio({ open: true, tab: 'create' });
                            }}
                            className="w-full px-2.5 py-2 rounded-xl bg-gradient-to-l from-cyan-500/20 to-emerald-500/20 hover:brightness-125 border border-emerald-400/35 text-emerald-100 font-black flex items-center justify-between cursor-pointer"
                          >
                            <span className="flex items-center gap-2">
                              <ClipboardList className="w-3.5 h-3.5 text-emerald-300" /> نظرسنجی / سوال / فرم
                            </span>
                            {activities.filter((a) => a.active).length > 0 && (
                              <span className="px-1.5 rounded-full bg-emerald-400 text-slate-950 text-[9px]">
                                {toFaDigits(activities.filter((a) => a.active).length)}
                              </span>
                            )}
                          </button>
                        )}
                        {(canPresent || (canUseMic && canUseCam && canDraw)) && (
                          <button
                            type="button"
                            onClick={() => {
                              setStageToolsOpen(false);
                              void startVoiceCamAndBoard(true);
                            }}
                            className="w-full px-2.5 py-2 rounded-xl hover:bg-amber-400/15 text-amber-200 font-bold flex items-center gap-2 cursor-pointer"
                          >
                            <PenTool className="w-3.5 h-3.5 text-amber-300" />
                            <span>شروع همزمان صدا + تصویر + تخته</span>
                          </button>
                        )}
                        {canPresent && (
                          <button
                            type="button"
                            onClick={() => {
                              const nextLock = !followLock;
                              setFollowLock(nextLock);
                              emitStageSync({ followLock: nextLock });
                              toast(
                                nextLock
                                  ? '🔒 همگام‌سازی خودکار فعال شد — همه فقط صفحه فعال شما را می‌بینند.'
                                  : '🔓 حالت آزاد: شرکت‌کنندگان می‌توانند بین تب‌ها جابجا شوند.',
                                'info'
                              );
                              setStageToolsOpen(false);
                            }}
                            className="w-full px-2.5 py-2 rounded-xl hover:bg-white/10 text-slate-100 font-bold flex items-center justify-between cursor-pointer"
                          >
                            <span className="flex items-center gap-2">
                              {followLock ? (
                                <LiveSyncIcon className="w-3.5 h-3.5 text-emerald-400" />
                              ) : (
                                <Unlock className="w-3.5 h-3.5 text-slate-400" />
                              )}
                              همگام‌سازی خودکار صفحه
                            </span>
                            <span
                              className={`text-[9.5px] px-1.5 py-0.5 rounded font-black ${
                                followLock ? 'bg-emerald-500/25 text-emerald-200' : 'bg-white/10 text-slate-400'
                              }`}
                            >
                              {followLock ? 'فعال' : 'آزاد'}
                            </span>
                          </button>
                        )}
                        {isHost && (
                          <button
                            type="button"
                            onClick={() => {
                              toggleStageLock(!hostOnlyStage);
                              setStageToolsOpen(false);
                            }}
                            className={`w-full px-2.5 py-2 rounded-xl font-bold flex items-center justify-between cursor-pointer ${
                              hostOnlyStage
                                ? 'bg-rose-500/20 text-rose-100 hover:bg-rose-500/30'
                                : 'hover:bg-amber-500/15 text-slate-100'
                            }`}
                          >
                            <span className="flex items-center gap-2">
                              {hostOnlyStage ? (
                                <ShieldBan className="w-3.5 h-3.5 text-rose-300" />
                              ) : (
                                <ShieldOff className="w-3.5 h-3.5 text-slate-300" />
                              )}
                              قفل صحنه (حتی ادمین)
                            </span>
                            <span
                              className={`text-[9.5px] px-1.5 py-0.5 rounded font-black ${
                                hostOnlyStage ? 'bg-rose-500/35 text-rose-100' : 'bg-white/10 text-slate-400'
                              }`}
                            >
                              {hostOnlyStage ? 'بسته' : 'باز'}
                            </span>
                          </button>
                        )}
                        {activeScreenEntry && canPresent && (
                          <button
                            type="button"
                            onClick={() => {
                              setHideSharedScreen((h) => !h);
                              setStageToolsOpen(false);
                            }}
                            className="w-full px-2.5 py-2 rounded-xl hover:bg-violet-500/20 text-violet-200 font-bold flex items-center gap-2 cursor-pointer border-t border-white/10 mt-1 pt-2"
                          >
                            <Monitor className="w-3.5 h-3.5" />
                            <span>{hideSharedScreen ? 'نمایش صفحه اشتراکی' : 'مخفی موقت صفحه (تخته/اسلاید)'}</span>
                          </button>
                        )}
                      </div>
                    </>
                  )}
                </div>
              )}

              {!canPresent && activities.some((a) => a.active) && (
                <button
                  type="button"
                  onClick={() => {
                    const act =
                      activities.find((a) => a.active && !a.submissions?.[self?.socketId || '']) ||
                      activities.find((a) => a.active);
                    if (act) setActiveStudentActivity(act);
                  }}
                  className="px-2.5 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-black flex items-center gap-1 cursor-pointer shadow animate-pulse"
                >
                  <ClipboardList className="w-3.5 h-3.5" />
                  {activities.some((a) => a.active && !a.submissions?.[self?.socketId || ''])
                    ? 'پاسخ به فرم/سوال مدرس'
                    : 'مشاهده نتایج فرم'}
                </button>
              )}
            </div>
          </div>

          {/* 1-Tap Live Screen-Share Companion Banner when opened with ?cast=1 on teacher's laptop/device (dismissible!) */}
          {searchParams.get('cast') === '1' && !castBannerDismissed && canPresent && !self?.screenOn && !localScreenStream && (
            <div className="px-3 py-1.5 rounded-2xl bg-gradient-to-l from-emerald-500/15 to-cyan-500/15 border border-cyan-400/40 flex items-center justify-between gap-2 text-xs shrink-0">
              <span className="font-bold text-cyan-100 truncate">
                🖥️ آماده پخش زنده صفحه این دستگاه
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => void toggleScreen()}
                  className="px-3 py-1 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black cursor-pointer shadow text-[11px]"
                >
                  شروع پخش صفحه 🔴
                </button>
                <button
                  type="button"
                  onClick={() => setCastBannerDismissed(true)}
                  className="p-1 rounded-lg hover:bg-white/10 text-slate-300 cursor-pointer"
                  title="بستن"
                  aria-label="بستن"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {layout === 'stage' ? (
            <>
              {/* Compact Mobile / Tablet (<1024px) Live Camera Strip — ONLY host + allowed active cameras (NO guest placeholders!) */}
              {participants.some((p) => (p.role === 'host' ? p.camOn || p.micOn : p.camOn && canAppearOnStage(p))) && (
                <div className="lg:hidden flex items-center gap-2 overflow-x-auto pb-1 shrink-0">
                  {participants
                    .filter((p) => (p.role === 'host' ? p.camOn || p.micOn : p.camOn && canAppearOnStage(p)))
                    .slice(0, Math.max(maxCameras, 6))
                    .map((p) => (
                      <VideoStreamTile
                        key={`mob-${p.socketId}`}
                        stream={p.socketId === self?.socketId ? localCamStream : remoteStreams[p.socketId] || null}
                        frameBus={p.socketId === self?.socketId ? null : frameBusRef.current}
                        frameKey={p.socketId === self?.socketId ? undefined : `${p.socketId}:cam`}
                        expectingVideo={p.camOn}
                        muted
                        name={p.name}
                        role={p.role}
                        micOn={p.micOn}
                        isLocal={p.socketId === self?.socketId}
                        accentColor={p.avatarColor}
                        compact
                        onReconnect={
                          p.socketId === self?.socketId
                            ? undefined
                            : () => requestRemotePeerMedia(p.socketId, 'cam', true)
                        }
                      />
                    ))}
                </div>
              )}

              {/* Live non-blocking toast pill when teacher switches whiteboard/slides/gallery (never blocks screen sharing!) */}
              {teacherStageNotice && (!activeScreenEntry || hideSharedScreen) && (
                <div className="pointer-events-none absolute top-14 left-1/2 -translate-x-1/2 z-30 px-3 py-1 rounded-full bg-slate-950/90 border border-emerald-400/40 text-emerald-200 text-[11px] font-bold shadow-xl flex items-center gap-1.5 whitespace-nowrap">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                  {teacherStageNotice}
                </div>
              )}

              {/* Active Stage Surface */}
              <div className="flex-1 min-h-0 relative">
                {phoneCastSlides && phoneCastSlides.length > 0 && !hideSharedScreen ? (
                  <div className="w-full h-full relative">
                    <LivePhoneCastPresenter
                      slides={phoneCastSlides}
                      onAddSlides={(more) => setPhoneCastSlides((prev) => (prev ? [...prev, ...more] : more))}
                      onStreamReady={attachPhoneCastStream}
                      onStop={stopActiveScreenShare}
                    />
                    <ScreenAnnotationOverlay
                      strokes={strokes}
                      remoteDrafts={remoteDrafts}
                      remoteLasers={remoteLasers}
                      canAnnotate={canDraw && (self?.role === 'host' || !self?.stageBlocked)}
                      canClear={canPresent || isModerator}
                      authorName={self?.name || 'کاربر'}
                      selfSocketId={self?.socketId}
                      onStrokeDraft={(st) => socketRef.current?.emit('wb:draft', { stroke: st })}
                      onStrokeComplete={(st) => {
                        setStrokes((prev) => (prev.some((x) => x.id === st.id) ? prev : [...prev, st]));
                        socketRef.current?.emit('wb:stroke', st);
                      }}
                      onUndo={() => socketRef.current?.emit('wb:undo', { page: 1, layer: 'screen' })}
                      onClear={() => socketRef.current?.emit('wb:clear', { page: 1, layer: 'screen' })}
                      onLaserMove={handleScreenLaserMove}
                    />
                  </div>
                ) : activeScreenEntry && !hideSharedScreen ? (
                  <div className="w-full h-full relative">
                    <VideoStreamTile
                      stream={activeScreenEntry.stream}
                      frameBus={activeScreenEntry.isLocal ? null : frameBusRef.current}
                      frameKey={activeScreenEntry.isLocal ? undefined : `${activeScreenEntry.socketId}:screen`}
                      expectingVideo={!activeScreenEntry.isLocal}
                      muted={activeScreenEntry.isLocal}
                      name={activeScreenEntry.name}
                      role={activeScreenEntry.role}
                      isScreen
                      large
                      videoTransform={
                        activeScreenEntry.isLocal && stageCamFacing
                          ? `${stageCamMirror ? 'scaleX(-1) ' : ''}scale(${stageCamZoom})`
                          : undefined
                      }
                      frozenFrameUrl={activeScreenEntry.isLocal && stageCamFacing ? stageCamFrozenUrl : null}
                      onReconnect={
                        activeScreenEntry.isLocal
                          ? undefined
                          : () => requestRemotePeerMedia(activeScreenEntry.socketId, 'screen', true)
                      }
                    />
                    {/* Live Pen / Highlighter / Arrow / Shape / Laser Pointer directly over live screen share */}
                    <ScreenAnnotationOverlay
                      strokes={strokes}
                      remoteDrafts={remoteDrafts}
                      remoteLasers={remoteLasers}
                      canAnnotate={canDraw && (self?.role === 'host' || !self?.stageBlocked)}
                      canClear={canPresent || isModerator}
                      authorName={self?.name || 'کاربر'}
                      selfSocketId={self?.socketId}
                      onStrokeDraft={(st) => socketRef.current?.emit('wb:draft', { stroke: st })}
                      onStrokeComplete={(st) => {
                        setStrokes((prev) => (prev.some((x) => x.id === st.id) ? prev : [...prev, st]));
                        socketRef.current?.emit('wb:stroke', st);
                      }}
                      onUndo={() => socketRef.current?.emit('wb:undo', { page: 1, layer: 'screen' })}
                      onClear={() => socketRef.current?.emit('wb:clear', { page: 1, layer: 'screen' })}
                      onLaserMove={handleScreenLaserMove}
                    />
                    {/* Live Overhead / Document Camera Control Toolbar (when teacher casts phone camera to TV stage) */}
                    {activeScreenEntry.isLocal && stageCamFacing && (
                      <div className="absolute bottom-9 left-1/2 -translate-x-1/2 z-20 flex items-center gap-1 p-1 rounded-2xl bg-slate-950/90 border border-cyan-400/45 backdrop-blur-md shadow-2xl text-[10.5px] font-bold">
                        <button
                          type="button"
                          onClick={() => void shareCameraAsStage(stageCamFacing === 'environment' ? 'user' : 'environment')}
                          title="تعویض دوربین پشت / جلو"
                          className="px-2 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-cyan-200 flex items-center gap-1 cursor-pointer"
                        >
                          <SwitchCamera className="w-3.5 h-3.5" />
                          <span className="hidden sm:inline">چرخش</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void toggleStageCamTorch()}
                          title="چراغ‌قوه دوربین"
                          className={`px-2 py-1.5 rounded-xl flex items-center gap-1 cursor-pointer ${
                            stageCamTorch ? 'bg-amber-400 text-slate-950 font-black' : 'bg-white/10 hover:bg-white/20 text-slate-200'
                          }`}
                        >
                          <Flashlight className="w-3.5 h-3.5" />
                          <span className="hidden sm:inline">فلش</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void cycleStageCamZoom()}
                          title="بزرگ‌نمایی دوربین (1x / 1.5x / 2x / 3x)"
                          className={`px-2 py-1.5 rounded-xl flex items-center gap-1 cursor-pointer ${
                            stageCamZoom > 1 ? 'bg-cyan-500 text-slate-950 font-black' : 'bg-white/10 hover:bg-white/20 text-slate-200'
                          }`}
                        >
                          <ZoomIn className="w-3.5 h-3.5" />
                          <span dir="ltr">{stageCamZoom}x</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setStageCamMirror((m) => !m)}
                          title="قرینه افقی تصویر"
                          className={`px-2 py-1.5 rounded-xl flex items-center gap-1 cursor-pointer ${
                            stageCamMirror ? 'bg-violet-500 text-white' : 'bg-white/10 hover:bg-white/20 text-slate-200'
                          }`}
                        >
                          <FlipHorizontal2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={toggleStageCamFreeze}
                          title={stageCamFrozenUrl ? 'ادامه پخش زنده' : 'توقف موقت تصویر (Freeze)'}
                          className={`px-2 py-1.5 rounded-xl flex items-center gap-1 cursor-pointer ${
                            stageCamFrozenUrl ? 'bg-emerald-500 text-slate-950 font-black' : 'bg-white/10 hover:bg-white/20 text-slate-200'
                          }`}
                        >
                          {stageCamFrozenUrl ? <Play className="w-3.5 h-3.5 fill-current" /> : <Pause className="w-3.5 h-3.5" />}
                          <span className="hidden sm:inline">{stageCamFrozenUrl ? 'ادامه' : 'ثابت'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={stopActiveScreenShare}
                          className="px-2.5 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-black flex items-center gap-1 cursor-pointer"
                        >
                          <Square className="w-3 h-3 fill-current" /> توقف
                        </button>
                      </div>
                    )}
                  </div>
                ) : spotlightSocketId ? (() => {
                  const spUser = participants.find((u) => u.socketId === spotlightSocketId && canAppearOnStage(u));
                  if (!spUser) return null;
                  const isMe = spUser.socketId === self?.socketId;
                  return (
                    <div className="w-full h-full relative rounded-2xl overflow-hidden bg-slate-950 border border-amber-400/40">
                      <VideoStreamTile
                        stream={isMe ? localCamStream : remoteStreams[spUser.socketId] || null}
                        frameBus={isMe ? null : frameBusRef.current}
                        frameKey={isMe ? undefined : `${spUser.socketId}:cam`}
                        expectingVideo={spUser.camOn}
                        muted
                        name={spUser.name}
                        role={spUser.role}
                        micOn={spUser.micOn}
                        isLocal={isMe}
                        large
                        accentColor={spUser.avatarColor}
                        onReconnect={isMe ? undefined : () => requestRemotePeerMedia(spUser.socketId, 'cam', true)}
                      />
                      <div className="absolute top-3 right-3 z-20 flex items-center gap-2">
                        {spUser.role === 'host' && (
                          <span className="px-2.5 py-1 rounded-full bg-amber-400 text-slate-950 text-[11px] font-black shadow flex items-center gap-1">
                            <Pin className="w-3 h-3" /> برگزارکننده: {spUser.name}
                          </span>
                        )}
                        {canPresent && (
                          <button
                            type="button"
                            onClick={() => toggleSpotlightUser(null)}
                            className="px-2.5 py-1 rounded-full bg-slate-950/90 hover:bg-rose-500 text-white border border-white/20 text-[11px] font-bold flex items-center gap-1 cursor-pointer shadow"
                          >
                            <PinOff className="w-3 h-3" /> برداشتن تمرکز
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })() : stageTab === 'whiteboard' ? (
                  <Whiteboard
                    layer="simple"
                    page={wbPage}
                    totalPages={wbTotalPages}
                    bg={wbBg}
                    strokes={strokes}
                    canDraw={canDraw && (self?.role === 'host' || !self?.stageBlocked)}
                    isModerator={isModerator}
                    canPresent={canPresent}
                    boardAllowAll={boardAllowAll}
                    authorName={self?.name || ''}
                    selfSocketId={self?.socketId}
                    remoteLasers={remoteLasers}
                    remoteDrafts={remoteDrafts}
                    onStrokeDraft={(st) => socketRef.current?.emit('wb:draft', { stroke: st })}
                    canvasRefExternal={wbCanvasRef}
                    onStrokeComplete={(st) => {
                      setStrokes((prev) => (prev.some((x) => x.id === st.id) ? prev : [...prev, st]));
                      socketRef.current?.emit('wb:stroke', st);
                    }}
                    onDeleteStroke={(id) => {
                      setStrokes((prev) => prev.filter((x) => x.id !== id));
                      socketRef.current?.emit('wb:delete', { id });
                    }}
                    onUndo={() => socketRef.current?.emit('wb:undo', { page: wbPage, layer: 'simple' })}
                    onClear={() => socketRef.current?.emit('wb:clear', { page: wbPage, layer: 'simple' })}
                    onConfigChange={(patch) => socketRef.current?.emit('wb:config', patch)}
                    onLaserMove={(pos) => socketRef.current?.emit('wb:laser', pos)}
                    floatingOverlay={
                      <div className="rounded-2xl bg-[#081020]/95 border border-cyan-400/40 p-2 shadow-2xl backdrop-blur-md space-y-1.5 w-56">
                        {(self?.camOn || hostUser?.camOn) && (
                          <VideoStreamTile
                            stream={
                              self?.camOn
                                ? localCamStream
                                : hostUser
                                  ? remoteStreams[hostUser.socketId] || null
                                  : null
                            }
                            frameBus={self?.camOn ? null : frameBusRef.current}
                            frameKey={self?.camOn ? undefined : hostUser ? `${hostUser.socketId}:cam` : undefined}
                            expectingVideo={Boolean(self?.camOn || hostUser?.camOn)}
                            muted
                            name={self?.camOn ? self.name : hostUser?.name || ''}
                            role={self?.camOn ? self.role : hostUser?.role || 'guest'}
                            micOn={self?.camOn ? self.micOn : hostUser?.micOn}
                            isLocal={Boolean(self?.camOn)}
                            accentColor={self?.camOn ? self.avatarColor : hostUser?.avatarColor}
                            compact
                          />
                        )}
                        <div className="flex items-center justify-between gap-1 text-[10px] font-bold">
                          <button
                            type="button"
                            onClick={toggleMic}
                            className={`flex-1 py-1.5 rounded-xl flex items-center justify-center gap-1 cursor-pointer ${
                              self?.micOn ? 'bg-emerald-600 text-white' : 'bg-white/10 text-slate-200 hover:bg-white/20'
                            }`}
                          >
                            {self?.micOn ? <Mic className="w-3.5 h-3.5" /> : <MicOff className="w-3.5 h-3.5 text-rose-400" />}
                            {self?.micOn ? 'صدا باز' : 'فقط صدا'}
                          </button>
                          <button
                            type="button"
                            onClick={toggleCam}
                            className={`flex-1 py-1.5 rounded-xl flex items-center justify-center gap-1 cursor-pointer ${
                              self?.camOn ? 'bg-cyan-600 text-white' : 'bg-white/10 text-slate-200 hover:bg-white/20'
                            }`}
                          >
                            {self?.camOn ? <Video className="w-3.5 h-3.5" /> : <VideoOff className="w-3.5 h-3.5 text-rose-400" />}
                            {self?.camOn ? 'تصویر باز' : 'فقط تصویر'}
                          </button>
                        </div>
                        {(isModerator || (canUseMic && canUseCam)) && (
                          <div className="grid grid-cols-3 gap-1 text-[9px] font-extrabold">
                            <button
                              type="button"
                              onClick={() => void setBroadcastMode('audio-only')}
                              className={`py-1 rounded-lg cursor-pointer ${
                                self?.micOn && !self?.camOn ? 'bg-emerald-500 text-slate-950' : 'bg-white/5 text-emerald-200 hover:bg-white/10'
                              }`}
                            >
                              فقط صدا
                            </button>
                            <button
                              type="button"
                              onClick={() => void setBroadcastMode('video-only')}
                              className={`py-1 rounded-lg cursor-pointer ${
                                self?.camOn && !self?.micOn ? 'bg-cyan-500 text-slate-950' : 'bg-white/5 text-cyan-200 hover:bg-white/10'
                              }`}
                            >
                              فقط تصویر
                            </button>
                            <button
                              type="button"
                              onClick={() => void setBroadcastMode('off')}
                              className="py-1 rounded-lg bg-white/5 text-rose-300 hover:bg-rose-500/20 cursor-pointer"
                            >
                              قطع هردو
                            </button>
                          </div>
                        )}
                      </div>
                    }
                  />
                ) : (
                  <SlideViewer
                    slide={slide}
                    canPresent={canPresent}
                    files={files}
                    pdfCanvasRefExternal={pdfCanvasRef}
                    onSlideUpdate={(patch) => {
                      setSlide((prev) => ({ ...prev, ...patch }));
                      socketRef.current?.emit('slide:update', patch);
                    }}
                    onUploadFile={handleUploadFile}
                    overlayChildren={
                      <Whiteboard
                        layer="magic"
                        page={slide.page}
                        totalPages={slide.totalPages}
                        bg="white"
                        strokes={strokes}
                        canDraw={canDraw}
                        isModerator={isModerator}
                        canPresent={canPresent}
                        boardAllowAll={boardAllowAll}
                        authorName={self?.name || ''}
                        selfSocketId={self?.socketId}
                        remoteLasers={remoteLasers}
                        remoteDrafts={remoteDrafts}
                        onStrokeDraft={(st) => socketRef.current?.emit('wb:draft', { stroke: st })}
                        canvasRefExternal={magicCanvasRef}
                        onStrokeComplete={(st) => {
                          setStrokes((prev) => (prev.some((x) => x.id === st.id) ? prev : [...prev, st]));
                          socketRef.current?.emit('wb:stroke', st);
                        }}
                        onDeleteStroke={(id) => {
                          setStrokes((prev) => prev.filter((x) => x.id !== id));
                          socketRef.current?.emit('wb:delete', { id });
                        }}
                        onUndo={() => socketRef.current?.emit('wb:undo', { page: slide.page, layer: 'magic' })}
                        onClear={() => socketRef.current?.emit('wb:clear', { page: slide.page, layer: 'magic' })}
                        onConfigChange={(patch) => socketRef.current?.emit('wb:config', patch)}
                        onLaserMove={(pos) => socketRef.current?.emit('wb:laser', pos)}
                      />
                    }
                  />
                )}
              </div>
            </>
          ) : (
            /* Video Conference Gallery Layout */
            <div className="flex-1 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 content-start">
              {activeScreenEntry && (
                <div className="sm:col-span-2 lg:col-span-3 aspect-video max-h-[420px]">
                  <VideoStreamTile
                    stream={activeScreenEntry.stream}
                    frameBus={activeScreenEntry.isLocal ? null : frameBusRef.current}
                    frameKey={activeScreenEntry.isLocal ? undefined : `${activeScreenEntry.socketId}:screen`}
                    expectingVideo={!activeScreenEntry.isLocal}
                    muted={activeScreenEntry.isLocal}
                    name={activeScreenEntry.name}
                    role={activeScreenEntry.role}
                    isScreen
                    large
                    onReconnect={
                      activeScreenEntry.isLocal
                        ? undefined
                        : () => requestRemotePeerMedia(activeScreenEntry.socketId, 'screen', true)
                    }
                  />
                </div>
              )}
              {participants
                .filter((p) =>
                  p.role === 'host'
                    ? true
                    : canAppearOnStage(p) && p.camOn
                )
                .map((p) => (
                <div key={p.socketId} className="flex flex-col gap-1">
                  <VideoStreamTile
                    stream={p.socketId === self?.socketId ? localCamStream : remoteStreams[p.socketId] || null}
                    frameBus={p.socketId === self?.socketId ? null : frameBusRef.current}
                    frameKey={p.socketId === self?.socketId ? undefined : `${p.socketId}:cam`}
                    expectingVideo={p.camOn}
                    muted
                    name={p.name}
                    role={p.role}
                    micOn={p.micOn}
                    isLocal={p.socketId === self?.socketId}
                    accentColor={p.avatarColor}
                    onReconnect={
                      p.socketId === self?.socketId
                        ? undefined
                        : () => requestRemotePeerMedia(p.socketId, 'cam', true)
                    }
                  />
                  {isModerator && p.socketId !== self?.socketId && p.role !== 'host' && (
                    <div className="flex flex-wrap items-center justify-between gap-1 px-2 py-1 rounded-xl bg-slate-900/90 border border-white/10 text-[10px] font-bold">
                      <div className="flex items-center gap-1 flex-wrap">
                        <button
                          type="button"
                          onClick={() =>
                            socketRef.current?.emit(
                              'mod:update-user',
                              { targetSocketId: p.socketId, canMic: !p.canMic, forceMute: p.canMic, notify: !p.canMic },
                              (res?: { ok: boolean }) => {
                                if (res?.ok && !p.canMic) toast('✅ اجازه صدا فعال شد.', 'success');
                              }
                            )
                          }
                          className={`px-1.5 py-0.5 rounded-lg flex items-center gap-0.5 cursor-pointer ${
                            p.canMic ? 'bg-emerald-500/25 text-emerald-200 border border-emerald-400/45' : 'bg-white/5 text-slate-300 hover:bg-emerald-500/15'
                          }`}
                        >
                          <Mic className="w-2.5 h-2.5" /> صدا
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            socketRef.current?.emit(
                              'mod:update-user',
                              { targetSocketId: p.socketId, canCam: !p.canCam, forceCamOff: p.canCam, notify: !p.canCam },
                              (res?: { ok: boolean }) => {
                                if (res?.ok && !p.canCam) toast('✅ اجازه دوربین فعال شد.', 'success');
                              }
                            )
                          }
                          className={`px-1.5 py-0.5 rounded-lg flex items-center gap-0.5 cursor-pointer ${
                            p.canCam ? 'bg-cyan-500/25 text-cyan-200 border border-cyan-400/45' : 'bg-white/5 text-slate-300 hover:bg-cyan-500/15'
                          }`}
                        >
                          <Video className="w-2.5 h-2.5" /> دوربین
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            socketRef.current?.emit(
                              'mod:update-user',
                              { targetSocketId: p.socketId, canMic: true, canCam: true, notify: true },
                              (res?: { ok: boolean }) => {
                                if (res?.ok) toast('✅ اجازه صدا و دوربین ارسال شد.', 'success');
                              }
                            )
                          }
                          className="px-1.5 py-0.5 rounded-lg bg-gradient-to-l from-emerald-600/80 to-cyan-600/80 hover:brightness-110 text-white font-black cursor-pointer"
                        >
                          هردو
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            socketRef.current?.emit(
                              'mod:update-user',
                              { targetSocketId: p.socketId, canBoard: !p.canBoard, notify: !p.canBoard },
                              (res?: { ok: boolean }) => {
                                if (res?.ok && !p.canBoard) toast('✅ اجازه تخته فعال شد.', 'success');
                              }
                            )
                          }
                          className={`px-1.5 py-0.5 rounded-lg flex items-center gap-0.5 cursor-pointer ${
                            p.canBoard ? 'bg-amber-500/25 text-amber-200 border border-amber-400/45' : 'bg-white/5 text-slate-300 hover:bg-amber-500/15'
                          }`}
                        >
                          <PenTool className="w-2.5 h-2.5" /> تخته
                        </button>
                      </div>
                      {(p.canMic || p.canCam || p.canBoard || p.canScreen) && (
                        <button
                          type="button"
                          onClick={() =>
                            socketRef.current?.emit('mod:update-user', {
                              targetSocketId: p.socketId,
                              canMic: false,
                              canCam: false,
                              canBoard: false,
                              canScreen: false,
                              forceMute: true,
                              forceCamOff: true,
                            })
                          }
                          className="px-1.5 py-0.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/40 text-rose-200 cursor-pointer"
                        >
                          قطع
                        </button>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Floating Emoji Reactions */}
          <div className="pointer-events-none absolute inset-x-0 bottom-4 h-44 overflow-hidden z-40">
            {floatingReactions.map((r) => (
              <span
                key={r.id}
                style={{ left: `${r.left}%` }}
                className="animate-float-up absolute bottom-0 text-3xl"
              >
                {r.emoji}
              </span>
            ))}
          </div>
        </section>

        {/* Floating clickable live Chat preview when sidebar is closed */}
        {/* Live Synced Class Countdown Timer (isolated tick clock — zero parent re-render!) */}
        {eduTimer && (
          <ClassCountdownWidget
            timer={eduTimer}
            isModerator={isModerator}
            onUpdateTimer={(next) => {
              setEduTimer(next);
              socketRef.current?.emit('tool:timer', next);
            }}
          />
        )}

        {/* Privacy-Safe Random Student Picker Banner (NEVER exposes student names to other students!) */}
        {eduPick && dismissedPickId !== eduPick.id && (
          <RandomPickerBanner
            pick={eduPick}
            selfSocketId={self?.socketId}
            isModerator={isModerator}
            moderatorResolvedName={
              isModerator
                ? participants.find((p) => p.socketId === eduPick.pickedSocketId)?.name || eduPickModName
                : null
            }
            onRaiseHand={() => {
              socketRef.current?.emit('user:hand', true);
              toast('اعلام آمادگی شما برای معلم ارسال شد!', 'success');
            }}
            onDismissForAll={() => {
              setEduPick(null);
              setEduPickModName(null);
              socketRef.current?.emit('tool:picker', null);
            }}
            onDismissLocal={() => setDismissedPickId(eduPick.id)}
          />
        )}

        {chatPreview && (!sidebarOpen || sideTab !== 'chat') && (
          <button
            type="button"
            onClick={() => {
              setSideTab('chat');
              setSidebarOpen(true);
              setChatPreview(null);
            }}
            className={`absolute left-3 z-30 max-w-[82vw] sm:max-w-xs px-3 py-2 rounded-2xl border shadow-2xl backdrop-blur-md text-right cursor-pointer transition-all hover:scale-[1.02] ${
              eduTimer ? 'bottom-24' : 'bottom-3'
            } ${
              chatPreview.isPrivate
                ? 'bg-amber-950/95 border-amber-400/60 text-amber-100'
                : 'bg-slate-950/95 border-cyan-400/50 text-slate-100'
            }`}
          >
            <div className="flex items-center gap-1.5 text-[10px] font-black text-cyan-300">
              <MessageSquare className="w-3 h-3 shrink-0" />
              <span className="truncate">{chatPreview.label}</span>
              <span className="mr-auto text-[9px] text-slate-400 font-normal">مشاهده چت ←</span>
            </div>
            <p className="text-[11px] truncate mt-0.5">{chatPreview.text}</p>
          </button>
        )}

        {/* Dimmed backdrop on mobile so tapping outside closes Chat / Users drawer smoothly */}
        {sidebarOpen && (
          <div
            onClick={() => setSidebarOpen(false)}
            className="md:hidden absolute inset-0 z-30 bg-black/55 backdrop-blur-[1px]"
          />
        )}

        {/* Left Sidebar: Chat / Participants / Files (slide-over drawer on mobile so stage stays usable!) */}
        {sidebarOpen && (
          <aside className="absolute md:static inset-y-0 left-0 z-40 w-[88vw] max-w-xs md:w-80 shrink-0 border-r border-white/10 bg-[#081020] flex flex-col min-h-0 shadow-2xl md:shadow-none">
            <div className="flex items-center border-b border-white/10 text-xs font-bold">
              <div className="grid grid-cols-3 flex-1">
              <button
                onClick={() => setSideTab('chat')}
                className={`py-2.5 flex items-center justify-center gap-1 border-b-2 transition cursor-pointer ${
                  sideTab === 'chat' ? 'border-cyan-400 text-cyan-300 bg-cyan-500/5' : 'border-transparent text-slate-400'
                }`}
              >
                <MessageSquare className="w-3.5 h-3.5" /> گفتگو
              </button>
              <button
                onClick={() => setSideTab('users')}
                className={`relative py-2.5 flex items-center justify-center gap-1 border-b-2 transition cursor-pointer ${
                  sideTab === 'users' ? 'border-cyan-400 text-cyan-300 bg-cyan-500/5' : 'border-transparent text-slate-400'
                }`}
              >
                <Users className="w-3.5 h-3.5" /> کاربران ({toFaDigits(Math.max(participants.length, roomTotalCount))})
                {isModerator && permRequests.length > 0 && (
                  <span className="min-w-[16px] h-4 px-1 rounded-full bg-amber-400 text-slate-950 text-[9px] font-black flex items-center justify-center animate-pulse">
                    {toFaDigits(permRequests.length)}
                  </span>
                )}
              </button>
              <button
                onClick={() => setSideTab('files')}
                className={`py-2.5 flex items-center justify-center gap-1 border-b-2 transition cursor-pointer ${
                  sideTab === 'files' ? 'border-cyan-400 text-cyan-300 bg-cyan-500/5' : 'border-transparent text-slate-400'
                }`}
              >
                <FolderOpen className="w-3.5 h-3.5" /> فایل‌ها
              </button>
              </div>
              <button
                type="button"
                onClick={() => setSidebarOpen(false)}
                title="بستن پنل"
                className="md:hidden px-2.5 py-2.5 text-slate-400 hover:text-white border-r border-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 min-h-0">
              {sideTab === 'chat' && (
                <ChatPanel
                  selfSocketId={self?.socketId || ''}
                  isModerator={isModerator}
                  canPresent={canPresent}
                  chatLocked={chatLocked}
                  messages={messages}
                  qa={qa}
                  polls={polls}
                  activities={activities}
                  participants={participants}
                  privateTarget={privateTarget}
                  onClearPrivateTarget={() => setPrivateTarget(null)}
                  onSendMessage={(payload) =>
                    socketRef.current?.emit('chat:send', payload, (res: { ok: boolean; error?: string }) => {
                      if (!res.ok && res.error) toast(res.error, 'error');
                    })
                  }
                  onToggleChatLock={(locked) => socketRef.current?.emit('mod:chat-lock', locked)}
                  onUploadFile={handleUploadFile}
                  onAskQA={(q) => socketRef.current?.emit('qa:ask', q)}
                  onUpvoteQA={(id) => socketRef.current?.emit('qa:upvote', id)}
                  onAnswerQA={(id, answerText) => socketRef.current?.emit('qa:answer', { id, answerText })}
                  onCreatePoll={(question, options) => socketRef.current?.emit('poll:create', { question, options })}
                  onVotePoll={(pollId, optionId) => socketRef.current?.emit('poll:vote', { pollId, optionId })}
                  onClosePoll={(pollId) => socketRef.current?.emit('poll:close', pollId)}
                  onOpenActivityStudio={(t) => setActivityStudio({ open: true, tab: t || 'create' })}
                  onOpenStudentActivity={(act) => setActiveStudentActivity(act)}
                />
              )}

              {sideTab === 'users' && (
                <ParticipantsPanel
                  participants={participants}
                  totalCount={roomTotalCount}
                  selfSocketId={self?.socketId || ''}
                  isModerator={isModerator}
                  isHost={isHost}
                  hostOnlyStage={hostOnlyStage}
                  onToggleStageLock={toggleStageLock}
                  permRequests={permRequests}
                  onRespondPermission={respondPermission}
                  onUpdateUser={(payload) =>
                    socketRef.current?.emit('mod:update-user', payload, (res: { ok: boolean; error?: string }) => {
                      if (!res.ok && res.error) {
                        toast(res.error, 'error');
                        return;
                      }
                      const targetUser = participantsRef.current.find((u) => u.socketId === payload.targetSocketId);
                      const targetTitle = targetUser?.role === 'operator' ? 'ادمین/اپراتور' : 'کاربر انتخاب‌شده';
                      if (payload.stageBlocked !== undefined && targetUser) {
                        toast(
                          payload.stageBlocked
                            ? `⛔ دسترسی آمدن روی صفحه برای ${targetTitle} بسته شد.`
                            : `✅ دسترسی آمدن روی صفحه برای ${targetTitle} باز شد.`,
                          'info'
                        );
                        return;
                      }
                      if (payload.notify && targetUser) {
                        const parts: string[] = [];
                        if (payload.canMic) parts.push('صدا');
                        if (payload.canCam) parts.push('دوربین');
                        if (payload.canBoard) parts.push('تخته');
                        if (payload.canScreen) parts.push('صفحه');
                        if (parts.length) {
                          toast(`✅ اجازه ${parts.join(' + ')} فعال شد و اعلان روی صفحه کاربر رفت.`, 'success');
                        }
                      } else if (
                        targetUser &&
                        payload.canMic === false &&
                        payload.canCam === false &&
                        payload.canBoard === false
                      ) {
                        toast(`⛔ همه مجوزهای ${targetTitle} لغو شد.`, 'info');
                      }
                    })
                  }
                  onMuteAll={() => {
                    socketRef.current?.emit('mod:mute-all');
                    toast('میکروفون همه کاربران قطع شد.', 'info');
                  }}
                  onRevokeAllPerms={revokeAllStudentPerms}
                  onKick={(sid) => socketRef.current?.emit('mod:kick', sid)}
                  spotlightSocketId={spotlightSocketId}
                  onSpotlight={canPresent ? (sid) => toggleSpotlightUser(sid) : undefined}
                  onStartPrivateChat={(p) => {
                    setPrivateTarget({ socketId: p.socketId, name: p.name });
                    setSideTab('chat');
                  }}
                  onExportAttendance={exportAttendanceCsv}
                  onOpenAttendanceReport={isModerator ? () => setAttendanceModalOpen(true) : undefined}
                />
              )}

              {sideTab === 'files' && (
                <div className="h-full flex flex-col p-3 gap-2.5 text-xs">
                  <label className="w-full py-2.5 rounded-xl bg-cyan-500/15 border border-cyan-500/30 text-cyan-300 font-bold text-center cursor-pointer hover:bg-cyan-500/25">
                    + آپلود فایل مستقیم در اتاق
                    <input
                      type="file"
                      className="hidden"
                      onChange={async (e) => {
                        const f = e.target.files?.[0];
                        if (f) await handleUploadFile(f);
                        e.target.value = '';
                      }}
                    />
                  </label>
                  <div className="flex-1 overflow-y-auto space-y-2">
                    {files.map((f) => (
                      <div key={f.id} className="p-2.5 rounded-xl bg-white/5 border border-white/10 space-y-1.5">
                        <div className="font-semibold truncate">{f.original_name}</div>
                        <div className="flex items-center justify-between text-[10px] text-slate-400">
                          <span>{f.category}</span>
                          <div className="flex items-center gap-2">
                            {canPresent && (
                              <button
                                onClick={() => {
                                  const isMedia = f.mime_type.startsWith('video/') || f.mime_type.startsWith('audio/');
                                  const patch: Partial<SlideState> = {
                                    mode: isMedia ? 'media' : 'slides',
                                    layout: 'stage',
                                    spotlightSocketId: null,
                                    fileUrl: f.url,
                                    fileName: f.original_name,
                                    fileMime: f.mime_type,
                                    page: 1,
                                    totalPages: 1,
                                    inlineDocPages: undefined,
                                  };
                                  setLayout('stage');
                                  setStageTab('slides');
                                  setHideSharedScreen(true);
                                  setSpotlightSocketId(null);
                                  emitStageSync(patch);
                                  if (typeof window !== 'undefined' && window.innerWidth < 768) {
                                    setSidebarOpen(false);
                                  }
                                }}
                                className="text-cyan-400 hover:underline font-bold cursor-pointer"
                              >
                                نمایش
                              </button>
                            )}
                            <a href={f.url} download={f.original_name} className="text-emerald-400 hover:underline flex items-center gap-0.5">
                              <Download className="w-3 h-3" /> دانلود
                            </a>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </aside>
        )}
      </div>

      {/* Bottom Action Control Bar */}
      <footer className="min-h-16 shrink-0 px-2 sm:px-4 pt-1.5 pb-[max(0.375rem,env(safe-area-inset-bottom))] border-t border-white/10 bg-[#081020] flex items-center justify-between gap-1.5 sm:gap-2 relative">
        <div className="hidden lg:flex items-center gap-2 text-xs text-slate-400 shrink-0">
          <span className="w-2.5 h-2.5 rounded-full bg-emerald-400" />
          <span className="font-bold text-slate-200">{self?.role === 'host' ? self.name : roleLabel(self?.role || '')}</span>
          {self?.role === 'host' && (
            <span className="text-[10px] px-2 py-0.5 rounded bg-cyan-500/15 border border-cyan-400/30 text-cyan-200">برگزارکننده</span>
          )}
        </div>

        <div className="flex items-center gap-1 sm:gap-2 mx-auto overflow-x-auto max-w-full py-0.5 min-w-0">
          <button
            onClick={toggleMic}
            title={
              canUseMic
                ? 'میکروفون — فقط صدا (کلید M)'
                : myPendingMic
                  ? 'در انتظار تأیید مدرس (برای لغو کلیک کنید)'
                  : 'درخواست اجازه میکروفون از مدرس'
            }
            className={`relative overflow-hidden px-2.5 sm:px-3.5 py-2.5 rounded-xl font-bold text-xs flex items-center gap-1.5 transition cursor-pointer shrink-0 ${
              self?.micOn
                ? 'bg-emerald-600 text-white'
                : !canUseMic && myPendingMic
                  ? 'bg-amber-500/25 text-amber-200 border border-amber-400/60 animate-pulse'
                  : !canUseMic
                    ? 'bg-white/5 hover:bg-amber-500/15 text-slate-300 border border-white/15'
                    : 'bg-white/10 hover:bg-white/15 text-slate-200'
            }`}
          >
            {self?.micOn && (
              <span
                ref={micLevelBarRef}
                style={{ width: '8%' }}
                className="absolute bottom-0 right-0 h-1 bg-lime-300 transition-[width] duration-100 pointer-events-none"
              />
            )}
            {self?.micOn ? <Mic className="w-4 h-4" /> : <MicOff className={`w-4 h-4 ${!canUseMic && myPendingMic ? 'text-amber-300' : 'text-rose-400'}`} />}
            {!canUseMic && !self?.micOn && (
              <Lock className="w-2.5 h-2.5 absolute top-1 left-1 text-amber-300" />
            )}
            <span className="text-[10px] sm:text-xs whitespace-nowrap">
              {self?.micOn
                ? 'صدا باز'
                : !canUseMic
                  ? myPendingMic
                    ? 'در انتظار...'
                    : 'اجازه صدا'
                  : 'صدا'}
            </span>
          </button>

          <button
            onClick={toggleCam}
            title={
              canUseCam
                ? 'وبکم / دوربین گوشی — فقط تصویر (کلید V)'
                : myPendingCam
                  ? 'در انتظار تأیید مدرس (برای لغو کلیک کنید)'
                  : 'درخواست اجازه دوربین از مدرس'
            }
            className={`relative px-2.5 sm:px-3.5 py-2.5 rounded-xl font-bold text-xs flex items-center gap-1.5 transition cursor-pointer shrink-0 ${
              self?.camOn
                ? 'bg-cyan-600 text-white'
                : !canUseCam && myPendingCam
                  ? 'bg-amber-500/25 text-amber-200 border border-amber-400/60 animate-pulse'
                  : !canUseCam
                    ? 'bg-white/5 hover:bg-amber-500/15 text-slate-300 border border-white/15'
                    : 'bg-white/10 hover:bg-white/15 text-slate-200'
            }`}
          >
            {self?.camOn ? <Video className="w-4 h-4" /> : <VideoOff className={`w-4 h-4 ${!canUseCam && myPendingCam ? 'text-amber-300' : 'text-rose-400'}`} />}
            {!canUseCam && !self?.camOn && (
              <Lock className="w-2.5 h-2.5 absolute top-1 left-1 text-amber-300" />
            )}
            <span className="text-[10px] sm:text-xs whitespace-nowrap">
              {self?.camOn
                ? isDemoCam
                  ? 'دمو'
                  : 'تصویر باز'
                : !canUseCam
                  ? myPendingCam
                    ? 'در انتظار...'
                    : 'اجازه تصویر'
                  : 'دوربین'}
            </span>
          </button>

          {/* Dedicated 1-Tap Broadcast Mode Menu (Audio-Only / Video-Only / Both / Off) */}
          {(isModerator || (canUseMic && canUseCam)) && (
            <div className="relative shrink-0">
              <button
                type="button"
                onClick={() => setBroadcastMenuOpen((o) => !o)}
                title="انتخاب حالت پخش: فقط صدا / فقط تصویر / صدا و تصویر / خاموش"
                className={`px-2 py-2.5 rounded-xl text-[10px] sm:text-xs font-extrabold border flex items-center gap-1 cursor-pointer transition whitespace-nowrap ${
                  broadcastMenuOpen
                    ? 'bg-cyan-500 text-slate-950 border-cyan-300'
                    : self?.micOn && !self?.camOn
                      ? 'bg-emerald-500/15 border-emerald-400/45 text-emerald-200'
                      : self?.camOn && !self?.micOn
                        ? 'bg-cyan-500/15 border-cyan-400/45 text-cyan-200'
                        : 'bg-white/10 hover:bg-white/15 border-white/15 text-slate-200'
                }`}
              >
                <ChevronUp className={`w-3.5 h-3.5 transition-transform ${broadcastMenuOpen ? 'rotate-180' : ''}`} />
                <span>
                  {self?.micOn && !self?.camOn
                    ? 'فقط صدا'
                    : self?.camOn && !self?.micOn
                      ? 'فقط تصویر'
                      : self?.micOn && self?.camOn
                        ? 'صدا+تصویر'
                        : 'حالت پخش'}
                </span>
              </button>
              {broadcastMenuOpen && (
                <>
                  <div onClick={() => setBroadcastMenuOpen(false)} className="fixed inset-0 z-40" />
                  <div className="fixed bottom-20 right-3 sm:right-auto sm:left-1/2 sm:-translate-x-1/2 w-60 p-1.5 rounded-2xl bg-[#0b1326] border border-cyan-400/40 shadow-2xl z-50 space-y-1 text-right text-xs">
                    <div className="px-2.5 py-1 text-[10px] font-bold text-slate-400 border-b border-white/10">
                      انتخاب حالت پخش زنده
                    </div>
                    <button
                      type="button"
                      onClick={() => void setBroadcastMode('audio-only')}
                      className={`w-full p-2 rounded-xl flex items-center gap-2.5 text-right cursor-pointer transition ${
                        self?.micOn && !self?.camOn ? 'bg-emerald-500/25 border border-emerald-400/50 text-emerald-100' : 'hover:bg-white/10 text-slate-100'
                      }`}
                    >
                      <Mic className="w-4 h-4 text-emerald-400 shrink-0" />
                      <div>
                        <div className="font-black text-[11.5px]">فقط صدا (رادیویی)</div>
                        <div className="text-[9.5px] text-slate-400">میکروفون روشن • دوربین کاملاً خاموش</div>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => void setBroadcastMode('video-only')}
                      className={`w-full p-2 rounded-xl flex items-center gap-2.5 text-right cursor-pointer transition ${
                        self?.camOn && !self?.micOn ? 'bg-cyan-500/25 border border-cyan-400/50 text-cyan-100' : 'hover:bg-white/10 text-slate-100'
                      }`}
                    >
                      <Video className="w-4 h-4 text-cyan-400 shrink-0" />
                      <div>
                        <div className="font-black text-[11.5px]">فقط تصویر (بی‌صدا)</div>
                        <div className="text-[9.5px] text-slate-400">دوربین روشن • میکروفون کاملاً خاموش</div>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => void setBroadcastMode('both')}
                      className={`w-full p-2 rounded-xl flex items-center gap-2.5 text-right cursor-pointer transition ${
                        self?.micOn && self?.camOn ? 'bg-violet-500/25 border border-violet-400/50 text-violet-100' : 'hover:bg-white/10 text-slate-100'
                      }`}
                    >
                      <Cast className="w-4 h-4 text-violet-400 shrink-0" />
                      <div>
                        <div className="font-black text-[11.5px]">صدا و تصویر همزمان</div>
                        <div className="text-[9.5px] text-slate-400">میکروفون + دوربین هر دو فعال</div>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => void setBroadcastMode('off')}
                      className="w-full p-2 rounded-xl flex items-center gap-2.5 text-right hover:bg-rose-500/20 text-rose-200 cursor-pointer transition border-t border-white/10 mt-0.5 pt-2"
                    >
                      <Square className="w-3.5 h-3.5 fill-current text-rose-400 shrink-0" />
                      <span className="font-bold text-[11px]">قطع کامل صدا و تصویر</span>
                    </button>
                  </div>
                </>
              )}
            </div>
          )}

          {!isModerator && !canUseMic && !canUseCam && (
            <button
              type="button"
              onClick={() => requestPermission('both')}
              title={myPendingBoth ? 'لغو درخواست صدا و تصویر' : 'درخواست همزمان اجازه صدا و تصویر از مدرس'}
              className={`hidden sm:flex px-2.5 py-2.5 rounded-xl font-bold text-[11px] items-center gap-1 border transition cursor-pointer ${
                myPendingBoth
                  ? 'bg-amber-500/25 border-amber-400/60 text-amber-200 animate-pulse'
                  : 'bg-amber-500/15 hover:bg-amber-500/25 border-amber-400/35 text-amber-200'
              }`}
            >
              <Hand className="w-3.5 h-3.5" />
              <span className="hidden lg:inline">{myPendingBoth ? 'در انتظار تأیید...' : 'درخواست صدا و تصویر'}</span>
            </button>
          )}

          {self?.camOn && !isDemoCam && (
            <button
              onClick={switchCameraFacing}
              title="چرخش دوربین جلو / پشت (مناسب گوشی)"
              className="hidden sm:flex p-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-cyan-300 cursor-pointer shrink-0"
            >
              <SwitchCamera className="w-4 h-4" />
            </button>
          )}

          <button
            onClick={toggleScreen}
            title={
              canUseScreen
                ? 'اشتراک‌گذاری صفحه نمایش'
                : myPendingScreen
                  ? 'در انتظار تأیید مدرس (برای لغو کلیک کنید)'
                  : 'درخواست اجازه اشتراک صفحه از مدرس'
            }
            className={`relative px-2.5 sm:px-3.5 py-2.5 rounded-xl font-bold text-xs flex items-center gap-1.5 transition cursor-pointer shrink-0 ${
              self?.screenOn
                ? 'bg-violet-600 text-white'
                : !canUseScreen && myPendingScreen
                  ? 'bg-amber-500/25 text-amber-200 border border-amber-400/60 animate-pulse'
                  : !canUseScreen
                    ? 'bg-white/5 hover:bg-amber-500/15 text-slate-300 border border-white/15'
                    : 'bg-white/10 hover:bg-white/15 text-slate-200'
            }`}
          >
            {self?.screenOn ? <MonitorOff className="w-4 h-4" /> : <Monitor className="w-4 h-4" />}
            {!canUseScreen && !self?.screenOn && (
              <Lock className="w-2.5 h-2.5 absolute top-1 left-1 text-amber-300" />
            )}
            <span className="text-[10px] sm:text-xs whitespace-nowrap">
              {self?.screenOn ? 'توقف صفحه' : !canUseScreen ? (myPendingScreen ? 'در انتظار...' : 'اجازه صفحه') : 'اشتراک صفحه'}
            </span>
          </button>

          {/* Direct desktop shortcuts for Whiteboard & Files (always accessible inside «⋯ بیشتر» on smaller screens too!) */}
          <button
            type="button"
            onClick={() => {
              if (!canPresent && followLock) {
                toast('صفحه کلاس به‌صورت خودکار با برگزارکننده همگام است.', 'info');
                return;
              }
              const next = stageTab === 'whiteboard' && layout === 'stage' && (!activeScreenEntry || hideSharedScreen) ? 'slides' : 'whiteboard';
              setLayout('stage');
              setStageTab(next);
              setHideSharedScreen(true);
              setSpotlightSocketId(null);
              if (canPresent) {
                emitStageSync({
                  mode: next === 'whiteboard' ? 'whiteboard' : slide.fileUrl ? 'slides' : 'builtin',
                  layout: 'stage',
                  spotlightSocketId: null,
                });
              }
            }}
            title="تخته سفید (وایت‌برد) / اسلاید"
            className={`hidden xl:flex px-2.5 py-2.5 rounded-xl font-bold text-xs items-center gap-1 transition cursor-pointer shrink-0 ${
              layout === 'stage' && stageTab === 'whiteboard'
                ? 'bg-emerald-500 text-slate-950 font-black'
                : 'bg-white/10 hover:bg-white/15 text-slate-200'
            }`}
          >
            <PenTool className="w-4 h-4" />
            <span className="whitespace-nowrap">تخته</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setSidebarOpen(true);
              setSideTab('files');
            }}
            title="فایل‌ها، PDF، Word و عکس"
            className={`hidden xl:flex px-2.5 py-2.5 rounded-xl font-bold text-xs items-center gap-1 transition cursor-pointer shrink-0 ${
              sidebarOpen && sideTab === 'files'
                ? 'bg-cyan-500/25 text-cyan-200 border border-cyan-400/40'
                : 'bg-white/10 hover:bg-white/15 text-slate-200'
            }`}
          >
            <FolderOpen className="w-4 h-4" />
            <span className="whitespace-nowrap">فایل</span>
          </button>

          {!canPresent && activities.some((a) => a.active) && (
            <button
              type="button"
              onClick={() => {
                const act =
                  activities.find((a) => a.active && !a.submissions?.[self?.socketId || '']) ||
                  activities.find((a) => a.active);
                if (act) setActiveStudentActivity(act);
              }}
              className="px-2.5 py-2.5 rounded-xl bg-amber-400 text-slate-950 font-black text-xs flex items-center gap-1 transition cursor-pointer shrink-0 animate-pulse"
            >
              <ClipboardList className="w-4 h-4" />
              <span className="text-[10px] sm:text-xs whitespace-nowrap">پاسخ فرم</span>
            </button>
          )}

          <button
            onClick={() => socketRef.current?.emit('user:hand', !self?.handRaised)}
            title="بالا بردن دست"
            className={`px-2.5 py-2.5 rounded-xl font-bold text-xs flex items-center gap-1 transition cursor-pointer shrink-0 ${
              self?.handRaised ? 'bg-amber-500 text-slate-950' : 'bg-white/10 hover:bg-white/15 text-slate-200'
            }`}
          >
            <Hand className="w-4 h-4" />
            <span className="hidden md:inline">{self?.handRaised ? 'دست بالاست' : 'دست'}</span>
          </button>

          {/* Keep Active Recording Stop button pinned whenever recording is LIVE */}
          {isModerator && isRecording && (
            <button
              onClick={stopRecording}
              className="px-3 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold flex items-center gap-1.5 shadow-lg shadow-rose-600/30 cursor-pointer shrink-0"
            >
              <Square className="w-3.5 h-3.5 fill-current" />
              <span className="whitespace-nowrap">توقف ضبط (<LiveRecClock active={isRecording} startedAtRef={recStartRef} />)</span>
            </button>
          )}

          {/* Clean «⋯ بیشتر» grouped upward menu — keeps 100% of secondary features without cluttering the bar! */}
          <div className="relative shrink-0">
            <button
              type="button"
              onClick={() => {
                setMoreDockOpen((o) => !o);
                setPermDrawerOpen(false);
                setStageToolsOpen(false);
                setRecMenuOpen(false);
                setShowEmojiMenu(false);
              }}
              title="سایر ابزارها (تخته، فایل، فرم، ضبط جلسه، واکنش، دوربین دمو و دسترسی‌ها)"
              className={`px-2.5 py-2.5 rounded-xl font-bold text-xs flex items-center gap-1 border transition cursor-pointer ${
                moreDockOpen
                  ? 'bg-cyan-500/25 border-cyan-400/50 text-cyan-100'
                  : 'bg-white/10 hover:bg-white/15 border-white/10 text-slate-200'
              }`}
            >
              <MoreHorizontal className="w-4 h-4" />
              <span className="text-[10px] sm:text-xs">بیشتر</span>
            </button>

            {moreDockOpen && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setMoreDockOpen(false)} />
                <div className="fixed bottom-18 left-3 right-3 sm:left-1/2 sm:right-auto sm:-translate-x-1/2 sm:w-72 p-2 rounded-2xl bg-[#0b152a] border border-white/15 shadow-2xl z-50 space-y-1 text-right text-xs">
                  {/* Inline quick emoji reaction strip */}
                  <div className="flex items-center justify-between gap-1 px-1.5 py-1 rounded-xl bg-white/[0.04] border border-white/10 mb-1">
                    {REACTIONS.map((em) => (
                      <button
                        key={em}
                        type="button"
                        onClick={() => {
                          socketRef.current?.emit('room:reaction', em);
                          setMoreDockOpen(false);
                        }}
                        className="w-7 h-7 rounded-lg hover:bg-white/15 text-base flex items-center justify-center transition hover:scale-125 cursor-pointer"
                      >
                        {em}
                      </button>
                    ))}
                  </div>

                  {isModerator && (
                    <div className="pt-1 pb-0.5 space-y-1">
                      <div className="px-2 text-[9.5px] font-bold text-slate-400">ابزارهای آموزشی معلم</div>
                      <div className="grid grid-cols-3 gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setMoreDockOpen(false);
                            setTimerModalOpen(true);
                          }}
                          title="تایمر شمارش معکوس هم‌زمان برای همه دانش‌آموزان (با زنگ پایان)"
                          className={`relative px-1.5 py-2 rounded-xl border text-[10px] font-extrabold flex flex-col items-center gap-1 cursor-pointer transition ${
                            eduTimer?.running
                              ? 'bg-cyan-500/25 border-cyan-400/50 text-cyan-100'
                              : 'bg-white/[0.04] hover:bg-white/10 border-white/10 text-slate-200'
                          }`}
                        >
                          {eduTimer?.running && (
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 absolute top-1 left-1 animate-pulse" />
                          )}
                          <Timer className="w-3.5 h-3.5 text-cyan-300" />
                          <span>تایمر</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setMoreDockOpen(false);
                            setPickerModalOpen(true);
                          }}
                          title="قرعه‌کشی تصادفی دانش‌آموز برای پرسش (با حفظ حریم خصوصی اسامی)"
                          className="px-1.5 py-2 rounded-xl bg-white/[0.04] hover:bg-violet-500/20 border border-white/10 hover:border-violet-400/40 text-slate-200 text-[10px] font-extrabold flex flex-col items-center gap-1 cursor-pointer transition"
                        >
                          <Dices className="w-3.5 h-3.5 text-violet-300" />
                          <span>قرعه‌کشی</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setMoreDockOpen(false);
                            setAttendanceModalOpen(true);
                          }}
                          title="گزارش دقیق حضور و غیاب ساعتی + امتیاز مشارکت + خروجی Excel (.xlsx)"
                          className="px-1.5 py-2 rounded-xl bg-white/[0.04] hover:bg-emerald-500/20 border border-white/10 hover:border-emerald-400/40 text-slate-200 text-[10px] font-extrabold flex flex-col items-center gap-1 cursor-pointer transition"
                        >
                          <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-300" />
                          <span>حضور Excel</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {isModerator && (
                    <button
                      type="button"
                      onClick={() => {
                        setMoreDockOpen(false);
                        setPermDrawerOpen(true);
                      }}
                      className="w-full px-2.5 py-2 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/30 text-emerald-100 font-extrabold flex items-center justify-between cursor-pointer"
                    >
                      <span className="flex items-center gap-2">
                        <ShieldCheck className="w-4 h-4 text-emerald-300" /> دسترسی‌های فعال و مجوزها
                      </span>
                      {(activeGrantedParticipants.length > 0 || permRequests.length > 0) && (
                        <span className="px-1.5 rounded-full bg-emerald-400 text-slate-950 text-[10px] font-black">
                          {toFaDigits(activeGrantedParticipants.length + permRequests.length)}
                        </span>
                      )}
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setMoreDockOpen(false);
                      if (!canPresent && followLock) {
                        toast('صفحه کلاس به‌صورت خودکار با برگزارکننده همگام است.', 'info');
                        return;
                      }
                      const next = stageTab === 'whiteboard' && layout === 'stage' && (!activeScreenEntry || hideSharedScreen) ? 'slides' : 'whiteboard';
                      setLayout('stage');
                      setStageTab(next);
                      setHideSharedScreen(true);
                      setSpotlightSocketId(null);
                      if (canPresent) {
                        emitStageSync({
                          mode: next === 'whiteboard' ? 'whiteboard' : slide.fileUrl ? 'slides' : 'builtin',
                          layout: 'stage',
                          spotlightSocketId: null,
                        });
                      }
                    }}
                    className="w-full px-2.5 py-2 rounded-xl hover:bg-white/10 text-slate-100 font-bold flex items-center gap-2 cursor-pointer"
                  >
                    <PenTool className="w-4 h-4 text-emerald-300" />
                    <span>تخته سفید / اسلاید</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setMoreDockOpen(false);
                      setSidebarOpen(true);
                      setSideTab('files');
                    }}
                    className="w-full px-2.5 py-2 rounded-xl hover:bg-white/10 text-slate-100 font-bold flex items-center gap-2 cursor-pointer"
                  >
                    <FolderOpen className="w-4 h-4 text-cyan-300" />
                    <span>فایل‌ها، PDF، Word و عکس</span>
                  </button>

                  {canPresent && (
                    <button
                      type="button"
                      onClick={() => {
                        setMoreDockOpen(false);
                        setActivityStudio({ open: true, tab: 'create' });
                      }}
                      className="w-full px-2.5 py-2 rounded-xl hover:bg-emerald-500/15 text-emerald-200 font-bold flex items-center gap-2 cursor-pointer"
                    >
                      <ClipboardList className="w-4 h-4 text-emerald-300" />
                      <span>نظرسنجی / سوال / فرم زنده</span>
                    </button>
                  )}

                  {self?.camOn && !isDemoCam && (
                    <button
                      type="button"
                      onClick={() => {
                        setMoreDockOpen(false);
                        switchCameraFacing();
                      }}
                      className="w-full px-2.5 py-2 rounded-xl hover:bg-white/10 text-cyan-200 font-bold flex items-center gap-2 cursor-pointer"
                    >
                      <SwitchCamera className="w-4 h-4" />
                      <span>چرخش دوربین جلو / پشت</span>
                    </button>
                  )}

                  {!self?.camOn && (self?.canCam || isModerator) && (
                    <button
                      type="button"
                      onClick={() => {
                        setMoreDockOpen(false);
                        startVirtualDemoStream();
                      }}
                      className="w-full px-2.5 py-2 rounded-xl hover:bg-cyan-500/15 text-cyan-200 font-bold flex items-center gap-2 cursor-pointer"
                    >
                      <Sparkles className="w-4 h-4" />
                      <span>دوربین مجازی دمو</span>
                    </button>
                  )}

                  {isModerator && !isRecording && (
                    <div className="pt-1.5 mt-1 border-t border-white/10 space-y-1">
                      <button
                        type="button"
                        disabled={!recordingEnabled || recUploading}
                        onClick={() => {
                          setMoreDockOpen(false);
                          startRecording('cloud');
                        }}
                        className="w-full px-2.5 py-2 rounded-xl hover:bg-cyan-500/15 text-right disabled:opacity-40 cursor-pointer"
                      >
                        <div className="font-bold text-cyan-300 flex items-center gap-1.5">
                          <Disc className="w-3.5 h-3.5 text-rose-400" /> ضبط ابری (720p)
                        </div>
                        <div className="text-[10px] text-slate-400 mt-0.5">ذخیره ویدیو + صوت جداگانه در سرور</div>
                      </button>
                      <button
                        type="button"
                        disabled={!recordingEnabled || recUploading}
                        onClick={() => {
                          setMoreDockOpen(false);
                          startRecording('local');
                        }}
                        className="w-full px-2.5 py-2 rounded-xl hover:bg-white/10 text-right disabled:opacity-40 cursor-pointer"
                      >
                        <div className="font-bold text-slate-200 flex items-center gap-1.5">
                          <Download className="w-3.5 h-3.5 text-slate-300" /> ضبط سمت کاربر (دانلود مستقیم)
                        </div>
                      </button>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => {
              if (sidebarOpen && sideTab === 'chat') {
                setSidebarOpen(false);
              } else {
                setSideTab('chat');
                setSidebarOpen(true);
                setChatPreview(null);
              }
            }}
            title="چت همگانی و خصوصی (کلید C)"
            className={`relative px-2.5 sm:px-3 py-2.5 rounded-xl text-[11px] sm:text-xs font-extrabold border flex items-center gap-1 cursor-pointer transition ${
              sidebarOpen && sideTab === 'chat'
                ? 'border-cyan-300 bg-cyan-500 text-slate-950 shadow'
                : 'border-cyan-500/40 bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-200'
            }`}
          >
            <MessageSquare className="w-4 h-4 shrink-0" />
            <span>چت</span>
            {unreadChat > 0 && (!sidebarOpen || sideTab !== 'chat') && (
              <span className="absolute -top-1.5 -left-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-black flex items-center justify-center animate-bounce">
                {toFaDigits(unreadChat)}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              if (sidebarOpen && sideTab === 'users') {
                setSidebarOpen(false);
              } else {
                setSideTab('users');
                setSidebarOpen(true);
              }
            }}
            title="مدیریت کاربران و مجوزها"
            className={`relative px-2 sm:px-2.5 py-2.5 rounded-xl text-[11px] sm:text-xs font-bold border flex items-center gap-1 cursor-pointer transition ${
              sidebarOpen && sideTab === 'users'
                ? 'border-cyan-400/60 bg-cyan-500/20 text-cyan-200'
                : 'border-white/10 bg-white/5 hover:bg-white/10 text-slate-300'
            }`}
          >
            <Users className="w-4 h-4 shrink-0" />
            <span className="text-[10px] sm:text-xs">{toFaDigits(Math.max(participants.length, roomTotalCount))}</span>
            {isModerator && permRequests.length > 0 && (!sidebarOpen || sideTab !== 'users') && (
              <span className="absolute -top-1.5 -left-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-amber-400 text-slate-950 text-[10px] font-black flex items-center justify-center animate-pulse">
                {toFaDigits(permRequests.length)}
              </span>
            )}
          </button>
        </div>
      </footer>

      {/* Invite & Mobile Companion (QR Code) Modal — ONE UNIFIED LINK FOR BOTH GUEST & TEACHER */}
      {inviteModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setInviteModalOpen(false)}>
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-[#0b1222] border border-white/15 p-5 space-y-4 text-xs text-slate-200 shadow-2xl"
          >
            <div className="flex items-center justify-between pb-3 border-b border-white/10">
              <div className="font-extrabold text-sm flex items-center gap-2 text-cyan-300">
                <Smartphone className="w-4 h-4" /> لینک واحد کلاس و اتصال گوشی
              </div>
              <button onClick={() => setInviteModalOpen(false)} className="p-1 rounded-lg hover:bg-white/10 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-col items-center gap-2 p-4 rounded-xl bg-white/[0.04] border border-white/10">
              {qrDataUrl && <img src={qrDataUrl} alt="QR ورود به کلاس" className="w-44 h-44 rounded-xl bg-white p-1.5 shadow-lg" />}
              <p className="text-[11px] text-slate-400 text-center leading-5">
                با دوربین گوشی اسکن کنید تا مستقیم وارد همین کلاس شوید و <b className="text-slate-200">دوربین پشت گوشی</b> (روی جزوه، کتاب یا تخته) یا <b className="text-slate-200">عکس / PDF / Word</b> را روی صحنه اصلی به اشتراک بگذارید. (اشتراک صفحه مستقیم در مرورگر دسکتاپ فعال است.)
              </p>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="text-[11px] text-slate-300 font-bold">
                  لینک کوتاه واحد (مشترک برای مهمان و مدرس):
                </div>
                <button
                  type="button"
                  onClick={() => navigator.clipboard.writeText(slug).then(() => toast(`کد کلاس (${slug}) کپی شد!`, 'success'))}
                  className="px-2 py-0.5 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] font-mono font-black text-amber-300 flex items-center gap-1 cursor-pointer"
                >
                  کد: <span dir="ltr">{slug}</span> <Copy className="w-2.5 h-2.5" />
                </button>
              </div>
              <div className="flex items-center gap-1.5">
                <input
                  readOnly
                  dir="ltr"
                  value={buildRoomShareUrl(slug, roomMeta?.share_code || shareCodeParam)}
                  className="flex-1 px-3 py-2 rounded-xl bg-slate-950 border border-white/10 font-mono text-[11px] text-cyan-300"
                />
                <button
                  onClick={copyInvite}
                  className="px-3 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-600 text-white font-bold flex items-center gap-1 cursor-pointer shrink-0"
                >
                  <Copy className="w-3.5 h-3.5" /> کپی
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2 pt-1 text-[10px]">
                <div className="p-2 rounded-xl bg-cyan-500/10 border border-cyan-500/25 text-cyan-200">
                  <b>حالت مهمان:</b> فقط وارد کردن نام
                </div>
                <div className="p-2 rounded-xl bg-violet-500/10 border border-violet-500/25 text-violet-200">
                  <b>حالت مدرس:</b> نام کاربری و رمز عبور
                </div>
              </div>
            </div>

            <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/25 text-[11px] text-amber-200 leading-5">
              <b>اتصال گوشی به‌عنوان دوربین/صفحه دوم:</b> پس از اسکن QR، از پنل «کاربران» به گوشی نقش <b>ارائه‌دهنده (Presenter)</b> بدهید تا صفحه گوشی یا دوربین پشت را پخش کند (صدای گوشی دوم را ببندید تا اکو نشود).
            </div>

            <details className="rounded-xl bg-sky-500/10 border border-sky-400/25 p-2.5 text-[10.5px] text-slate-200">
              <summary className="cursor-pointer font-bold text-sky-200 select-none flex items-center gap-1.5">
                <Globe className="w-3.5 h-3.5 inline" /> تنظیمات اتصال جهانی و فواصل دور (سراسر دنیا / فیلترشکن / فایروال)
              </summary>
              <div className="mt-2.5 space-y-2 text-[10.5px]">
                <label className="flex items-center justify-between gap-2 p-2 rounded-lg bg-slate-950/60 border border-white/10 cursor-pointer">
                  <div>
                    <div className="font-bold text-white">حالت مسیر دور (بین‌قاره‌ای / نت ضعیف)</div>
                    <div className="text-[9.5px] text-slate-400">
                      بافر صوتی ضدقطعی (۳۰۰ms)، ترمیم بسته گمشده Opus FEC و ویدیوی کم‌مصرف
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={longDistanceMode}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setLongDistanceState(next);
                      setLongDistanceMode(next);
                      toast(next ? '🌐 حالت مسیر دور فعال شد.' : 'حالت عادی فعال شد.', 'info');
                    }}
                    className="w-4 h-4 accent-sky-400 shrink-0"
                  />
                </label>

                <label className="flex items-center justify-between gap-2 p-2 rounded-lg bg-slate-950/60 border border-white/10 cursor-pointer">
                  <div>
                    <div className="font-bold text-white">عبور اجباری از رله امن پورت ۴۴۳ (TURN-TLS)</div>
                    <div className="text-[9.5px] text-slate-400">
                      مناسب شبکه‌های محدود دانشگاهی/اداری یا کشورهایی که UDP مستقیم را می‌بندند
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={forceRelayMode}
                    onChange={async (e) => {
                      const next = e.target.checked;
                      setForceRelayState(next);
                      setForceRelayMode(next);
                      invalidateIceCache();
                      const srvBase = !isStaticTransportActive()
                        ? (IS_STATIC_MODE ? getCustomServerUrl() : '') || window.location.origin
                        : '';
                      const cfg = await buildIceConfiguration({ serverBaseUrl: srvBase, forceRelay: next }).catch(
                        () => DEFAULT_ICE_CONFIG
                      );
                      iceConfigRef.current = cfg;
                      toast(
                        next
                          ? '🛡️ رله امن پورت ۴۴۳ فعال شد — روی «بروزرسانی صدا/تصویر» بزنید یا دوباره وصل شوید.'
                          : 'حالت هوشمند (مستقیم + رله خودکار) فعال شد.',
                        'info'
                      );
                    }}
                    className="w-4 h-4 accent-emerald-400 shrink-0"
                  />
                </label>

                <div className="p-2 rounded-lg bg-slate-950/60 border border-white/10 space-y-1.5">
                  <div className="font-bold text-slate-200 text-[10px]">
                    سرور TURN اختصاصی (اختیاری — آرایه JSON برای coturn / Cloudflare / Metered)
                  </div>
                  <textarea
                    dir="ltr"
                    rows={2}
                    value={customIceInput}
                    onChange={(e) => setCustomIceInput(e.target.value)}
                    placeholder='[{"urls":"turns:turn.example.com:443?transport=tcp","username":"u","credential":"p"}]'
                    className="w-full px-2 py-1.5 rounded-lg bg-slate-900 border border-white/10 text-[10px] font-mono text-sky-200 outline-none focus:border-sky-400 resize-none"
                  />
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={async () => {
                        const trimmed = customIceInput.trim();
                        if (!trimmed) {
                          try { localStorage.removeItem('nc_custom_ice'); } catch {}
                        } else {
                          try {
                            const parsed = JSON.parse(trimmed);
                            if (!Array.isArray(parsed)) throw new Error('not array');
                            localStorage.setItem('nc_custom_ice', JSON.stringify(parsed));
                          } catch {
                            toast('فرمت JSON نامعتبر است. باید یک آرایه معتبر از سرورهای ICE باشد.', 'error');
                            return;
                          }
                        }
                        invalidateIceCache();
                        const srvBase = !isStaticTransportActive()
                          ? (IS_STATIC_MODE ? getCustomServerUrl() : '') || window.location.origin
                          : '';
                        iceConfigRef.current = await buildIceConfiguration({
                          serverBaseUrl: srvBase,
                          forceRelay: forceRelayMode,
                        }).catch(() => DEFAULT_ICE_CONFIG);
                        toast(
                          trimmed
                            ? '✅ سرور TURN اختصاصی ذخیره و فعال شد.'
                            : 'سرور TURN اختصاصی پاک شد (حالت جهانی پیش‌فرض فعال).',
                          'success'
                        );
                      }}
                      className="px-2.5 py-1 rounded-lg bg-sky-500/25 hover:bg-sky-500/35 border border-sky-400/40 text-sky-100 text-[10px] font-bold cursor-pointer"
                    >
                      ذخیره TURN
                    </button>
                    {customIceInput.trim() && (
                      <button
                        type="button"
                        onClick={async () => {
                          setCustomIceInput('');
                          try { localStorage.removeItem('nc_custom_ice'); } catch {}
                          invalidateIceCache();
                          const srvBase = !isStaticTransportActive()
                            ? (IS_STATIC_MODE ? getCustomServerUrl() : '') || window.location.origin
                            : '';
                          iceConfigRef.current = await buildIceConfiguration({
                            serverBaseUrl: srvBase,
                            forceRelay: forceRelayMode,
                          }).catch(() => DEFAULT_ICE_CONFIG);
                          toast('تنظیمات TURN اختصاصی حذف شد.', 'info');
                        }}
                        className="px-2 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-slate-300 text-[10px] cursor-pointer"
                      >
                        حذف
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </details>

            {IS_STATIC_MODE && (
              <details className="rounded-xl bg-white/[0.03] border border-white/10 p-2.5 text-[10.5px] text-slate-300">
                <summary className="cursor-pointer font-bold text-cyan-200 select-none">
                  ⚡ اتصال به سرور اختصاصی سازمانی (ظرفیت تا ۵٬۰۰۰ کاربر همزمان)
                  {getCustomServerUrl() ? ' • متصل' : ' • حالت خودکار بدون سرور'}
                </summary>
                <div className="mt-2 space-y-2">
                  <p className="text-[10px] text-slate-400 leading-5">
                    در حالت پیش‌فرض سیستم با معماری <b>Hub-and-Spoke</b> بدون سرور کار می‌کند. اگر سرور Node.js اختصاصی (لیارا / Render / Docker) دارید، آدرس آن را وارد کنید تا بدون نیاز به ساخت مجدد، همه لینک‌های دعوت مستقیم به آن وصل شوند:
                  </p>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const inp = (e.currentTarget.elements.namedItem('srvUrl') as HTMLInputElement)?.value || '';
                      const saved = setCustomServerUrl(inp);
                      toast(
                        saved
                          ? `✅ به سرور اختصاصی ${saved} متصل شد — صفحه بارگذاری مجدد می‌شود...`
                          : 'بازگشت به حالت خودکار بدون سرور...',
                        'info'
                      );
                      setTimeout(() => window.location.reload(), 450);
                    }}
                    className="flex items-center gap-1.5"
                  >
                    <input
                      name="srvUrl"
                      dir="ltr"
                      defaultValue={getCustomServerUrl()}
                      placeholder="https://my-class-server.ir"
                      className="flex-1 px-2.5 py-1.5 rounded-lg bg-slate-950 border border-white/15 text-[11px] text-white outline-none focus:border-cyan-400"
                    />
                    <button
                      type="submit"
                      className="px-2.5 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-black text-[10.5px] cursor-pointer shrink-0"
                    >
                      ذخیره
                    </button>
                    {getCustomServerUrl() && (
                      <button
                        type="button"
                        onClick={() => {
                          setCustomServerUrl(null);
                          window.location.reload();
                        }}
                        className="px-2 py-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/35 text-rose-200 font-bold text-[10px] cursor-pointer shrink-0"
                      >
                        حذف
                      </button>
                    )}
                  </form>
                </div>
              </details>
            )}
          </div>
        </div>
      )}

      {/* PROMINENT CENTERED STUDENT PERMISSION APPROVED POPUP */}
      {!isModerator && permissionPopup && (
        <div
          dir="rtl"
          className="fixed inset-0 z-[90] bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md rounded-3xl bg-[#0c162b] border-2 border-emerald-400/70 shadow-2xl shadow-emerald-500/25 p-5 sm:p-6 text-center space-y-4">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-emerald-500/20 border border-emerald-400/50 flex items-center justify-center text-emerald-300 shadow-lg">
              <CheckCircle2 className="w-8 h-8" />
            </div>

            <div className="space-y-1">
              <div className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 text-[11px] font-black border border-emerald-400/35">
                <ShieldCheck className="w-3.5 h-3.5" /> دسترسی شما فعال شد
              </div>
              <h3 className="text-base sm:text-lg font-black text-white pt-1">
                {permissionPopup.by} به شما اجازه داد!
              </h3>
              <p className="text-xs text-slate-300 leading-5">
                موارد زیر برای شما باز شدند؛ همین الان با یک لمس روشن کنید:
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2 text-xs font-bold">
              {permissionPopup.granted.mic && (
                <span className="px-3 py-1.5 rounded-xl bg-emerald-500/15 border border-emerald-400/40 text-emerald-200 flex items-center gap-1.5">
                  <Mic className="w-3.5 h-3.5" /> میکروفون (صدا)
                </span>
              )}
              {permissionPopup.granted.cam && (
                <span className="px-3 py-1.5 rounded-xl bg-cyan-500/15 border border-cyan-400/40 text-cyan-200 flex items-center gap-1.5">
                  <Video className="w-3.5 h-3.5" /> دوربین (تصویر)
                </span>
              )}
              {permissionPopup.granted.screen && (
                <span className="px-3 py-1.5 rounded-xl bg-violet-500/15 border border-violet-400/40 text-violet-200 flex items-center gap-1.5">
                  <Monitor className="w-3.5 h-3.5" /> اشتراک صفحه
                </span>
              )}
              {permissionPopup.granted.board && (
                <span className="px-3 py-1.5 rounded-xl bg-amber-500/15 border border-amber-400/40 text-amber-200 flex items-center gap-1.5">
                  <PenTool className="w-3.5 h-3.5" /> نوشتن روی تخته
                </span>
              )}
            </div>

            <div className="space-y-2 pt-1">
              {permissionPopup.granted.mic && permissionPopup.granted.cam && permissionPopup.granted.board && (
                <button
                  type="button"
                  onClick={() => void startVoiceCamAndBoard(true)}
                  className="w-full py-3 rounded-2xl bg-gradient-to-l from-amber-400 via-emerald-400 to-cyan-400 hover:brightness-110 text-slate-950 font-black text-sm shadow-lg flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Mic className="w-4 h-4" />
                  <Video className="w-4 h-4" />
                  <PenTool className="w-4 h-4" />
                  فعال کردن همزمان صدا + دوربین + تخته
                </button>
              )}

              {permissionPopup.granted.mic && permissionPopup.granted.cam ? (
                <>
                  <button
                    type="button"
                    onClick={() => void activateApprovedMedia('both')}
                    className={`w-full rounded-2xl font-black text-sm flex items-center justify-center gap-2 cursor-pointer ${
                      permissionPopup.granted.board
                        ? 'py-2.5 bg-emerald-500/20 hover:bg-emerald-500/35 border border-emerald-400/50 text-emerald-100'
                        : 'py-3 bg-gradient-to-l from-emerald-500 to-cyan-500 hover:brightness-110 text-slate-950 shadow-lg'
                    }`}
                  >
                    <Mic className="w-4 h-4" />
                    <Video className="w-4 h-4" />
                    روشن کردن صدا و تصویر
                  </button>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => void activateApprovedMedia('mic')}
                      className="py-2.5 rounded-xl bg-emerald-600/25 hover:bg-emerald-600/40 border border-emerald-400/40 text-emerald-100 font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Mic className="w-3.5 h-3.5" /> فقط صدا
                    </button>
                    <button
                      type="button"
                      onClick={() => void activateApprovedMedia('cam')}
                      className="py-2.5 rounded-xl bg-cyan-600/25 hover:bg-cyan-600/40 border border-cyan-400/40 text-cyan-100 font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Video className="w-3.5 h-3.5" /> فقط تصویر
                    </button>
                  </div>
                </>
              ) : permissionPopup.granted.mic ? (
                <button
                  type="button"
                  onClick={() => void activateApprovedMedia('mic')}
                  className="w-full py-3 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-sm flex items-center justify-center gap-2 cursor-pointer shadow-lg"
                >
                  <Mic className="w-4 h-4" /> روشن کردن میکروفون
                </button>
              ) : permissionPopup.granted.cam ? (
                <button
                  type="button"
                  onClick={() => void activateApprovedMedia('cam')}
                  className="w-full py-3 rounded-2xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-black text-sm flex items-center justify-center gap-2 cursor-pointer shadow-lg"
                >
                  <Video className="w-4 h-4" /> روشن کردن دوربین
                </button>
              ) : null}

              {permissionPopup.granted.screen && (
                <button
                  type="button"
                  onClick={() => void activateApprovedMedia('screen')}
                  className="w-full py-2.5 rounded-xl bg-violet-600 hover:bg-violet-500 text-white font-bold text-xs flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Monitor className="w-4 h-4" /> اشتراک صفحه / دوربین پشت
                </button>
              )}

              {permissionPopup.granted.board && (
                <button
                  type="button"
                  onClick={() => void activateApprovedMedia('board')}
                  className="w-full py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold text-xs flex items-center justify-center gap-2 cursor-pointer"
                >
                  <PenTool className="w-4 h-4" /> باز کردن تخته سفید و نوشتن
                </button>
              )}

              <button
                type="button"
                onClick={() => setPermissionPopup(null)}
                className="w-full py-2 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 text-xs font-bold cursor-pointer"
              >
                متوجه شدم، بعداً خودم روشن می‌کنم
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TEACHER EDUCATIONAL TOOLS MODALS (Moderator only) */}
      {isModerator && timerModalOpen && (
        <TimerSetupModal
          authorName={self?.name || 'مدرس'}
          activeTimer={eduTimer}
          onStart={(next) => {
            setEduTimer(next);
            socketRef.current?.emit('tool:timer', next);
            toast('تایمر شمارش معکوس برای همه دانش‌آموزان فعال شد.', 'success');
          }}
          onClear={() => {
            setEduTimer(null);
            socketRef.current?.emit('tool:timer', null);
          }}
          onClose={() => setTimerModalOpen(false)}
        />
      )}

      {isModerator && pickerModalOpen && (
        <RandomPickerModal
          participants={participants}
          pickedHistory={pickedHistory}
          activePick={eduPick}
          resolvedModeratorName={
            eduPick
              ? participants.find((p) => p.socketId === eduPick.pickedSocketId)?.name || eduPickModName
              : null
          }
          onPickStudent={(student) => {
            const pk: RandomPickState = {
              id: `pk_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
              pickedSocketId: student.socketId,
              by: self?.name || 'مدرس',
              ts: Date.now(),
            };
            setEduPick(pk);
            setEduPickModName(student.name);
            setPickedHistory((prev) => (prev.includes(student.socketId) ? prev : [...prev, student.socketId]));
            // Broadcast ONLY pickedSocketId — NEVER send student.name on public wire!
            socketRef.current?.emit('tool:picker', pk);
            toast(`🎯 «${student.name}» در قرعه‌کشی انتخاب شد (نام برای سایر دانش‌آموزان مخفی است).`, 'success');
          }}
          onClearPick={() => {
            setEduPick(null);
            setEduPickModName(null);
            socketRef.current?.emit('tool:picker', null);
          }}
          onResetHistory={() => setPickedHistory([])}
          onGrantPermission={(sid, patch) => {
            socketRef.current?.emit('mod:update-user', {
              targetSocketId: sid,
              ...patch,
              notify: true,
            });
            toast('دسترسی برای دانش‌آموز انتخاب‌شده فعال شد!', 'success');
          }}
          onClose={() => setPickerModalOpen(false)}
        />
      )}

      {isModerator && attendanceModalOpen && (
        <AttendanceReportModal
          records={getAttendanceRecordsSnapshot()}
          roomTitle={roomTitle || slug}
          slug={slug}
          onClose={() => setAttendanceModalOpen(false)}
        />
      )}

      {/* PHONE SCREEN CAST & UNIFIED CONTENT SHARE STUDIO */}
      {mobileShareModalOpen && (
        <PhoneScreenCastModal
          isStudent={!isModerator}
          canNativeDisplayMedia={hasDisplayCaptureApi()}
          canWirelessTvCast={hasWirelessTvCastApi(hiddenScreenVideoRef.current || hiddenLocalVideoRef.current)}
          permissionFeedback={screenPermFeedback}
          companionCastUrl={
            typeof window !== 'undefined'
              ? window.location.hash
                ? `${window.location.origin}${window.location.pathname}#/c/${slug}?cast=1`
                : `${window.location.origin}/c/${slug}?cast=1`
              : ''
          }
          roomCode={slug}
          onClose={() => {
            setMobileShareModalOpen(false);
            setScreenPermFeedback(null);
          }}
          onNativeScreenShare={(q, withAudio) => void startNativeDisplayCapture(q, withAudio)}
          onWirelessTvCast={() => void handleWirelessTvCast()}
          onStartPhoneSlidesCast={(slides: PhoneCastSlide[]) => {
            setMobileShareModalOpen(false);
            setHideSharedScreen(false);
            setSpotlightSocketId(null);
            setLayout('stage');
            setPhoneCastSlides(slides);
          }}
          onShareCameraAsStage={(mode: 'environment' | 'user') => void shareCameraAsStage(mode)}
          onShareWebUrl={(url: string, label?: string) => shareWebUrlOnStage(url, label)}
          onUploadStageFile={async (f: File) => {
            setMobileShareModalOpen(false);
            const up = await handleUploadFile(f);
            if (up) {
              setLayout('stage');
              setStageTab('slides');
              setHideSharedScreen(true);
              setSpotlightSocketId(null);
              const nextMode: SlideState['mode'] =
                up.mime_type.startsWith('video/') || up.mime_type.startsWith('audio/') ? 'media' : 'slides';
              emitStageSync({
                mode: nextMode,
                layout: 'stage',
                spotlightSocketId: null,
                fileUrl: up.url,
                fileName: up.original_name,
                fileMime: up.mime_type,
                page: 1,
              });
              toast(`✅ «${up.original_name}» روی صفحه همه دانش‌آموزان نمایش داده شد!`, 'success');
            }
          }}
          onOpenWhiteboard={() => {
            setMobileShareModalOpen(false);
            setLayout('stage');
            setStageTab('whiteboard');
            setHideSharedScreen(true);
            setSpotlightSocketId(null);
            if (canPresent) {
              emitStageSync({ mode: 'whiteboard', layout: 'stage', spotlightSocketId: null });
            }
          }}
          onOpenQrInvite={() => {
            setMobileShareModalOpen(false);
            setInviteModalOpen(true);
          }}
        />
      )}

      {/* STUDENT ON-SCREEN INTERACTIVE ACTIVITY POPUP (Poll / Question / Form) */}
      {!isModerator && activeStudentActivity && (
        <StudentActivityOverlay
          activity={activeStudentActivity}
          selfSocketId={self?.socketId || ''}
          pendingCount={activities.filter((a) => a.active && !a.submissions?.[self?.socketId || '']).length}
          onSubmit={handleSubmitActivity}
          onDismiss={() => {
            const nextPending = activities.find(
              (a) =>
                a.id !== activeStudentActivity.id &&
                a.active &&
                !a.submissions?.[self?.socketId || '']
            );
            setActiveStudentActivity(nextPending || null);
          }}
        />
      )}

      {/* TEACHER ACTIVITY STUDIO MODAL (Create & Live Results / CSV Export) */}
      {canPresent && activityStudio.open && (
        <TeacherActivityStudioModal
          activities={activities}
          studentCount={participants.filter((p) => p.role !== 'host' && p.role !== 'operator').length}
          initialTab={activityStudio.tab}
          onCreate={handleCreateActivity}
          onCloseActivity={(id) => socketRef.current?.emit('activity:close', id)}
          onRepushActivity={(id) => {
            socketRef.current?.emit('activity:repush', id);
            toast('🔄 دوباره روی صفحه همه شرکت‌کنندگان نمایش داده شد.', 'info');
          }}
          onClose={() => setActivityStudio((s) => ({ ...s, open: false }))}
        />
      )}
    </div>
  );
}
