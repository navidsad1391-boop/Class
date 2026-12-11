export type UserRole = 'admin' | 'operator' | 'creator' | 'school_manager' | 'student';
export type RoomRole = 'host' | 'operator' | 'presenter' | 'participant' | 'guest';

export interface User {
  permissions?: import('../utils/permissions').AdminPermission[];
  disabled?: boolean;
  id: number;
  name: string;
  email: string;
  phone?: string;
  role: UserRole;
  avatar_color: string;
  bio?: string;
  created_at?: string;
}

export interface OrgSettings {
  id: number;
  brand_name: string;
  brand_en: string;
  tagline: string;
  logo_url: string;
  accent_color: string;
  secondary_color: string;
  support_phone_1: string;
  support_phone_2: string;
  support_hours: string;
  support_email: string;
  company_name: string;
  company_national_id: string;
  company_address: string;
  plan_id: string;
  plan_name: string;
  plan_type: string;
  max_concurrent_users: number;
  max_cameras_edu: number;
  max_cameras_vc: number;
  max_rooms: number;
  plan_expires_at: string;
  recording_quota_hours: number;
  recording_used_seconds: number;
  addon_custom_domain: number;
  addon_iframe: number;
  addon_whitelabel: number;
  addon_exam: number;
}

export interface Room {
  id: number;
  slug: string;
  title: string;
  description: string;
  room_type: 'class' | 'webinar' | 'video_conference';
  owner_id: number;
  owner_name?: string;
  has_password?: boolean;
  password?: string;
  school_name?: string;
  teacher_name?: string;
  teacher_username?: string;
  has_teacher_credentials?: boolean;
  share_code?: string;
  allow_guest: number;
  recording_enabled: number;
  chat_locked: number;
  max_cameras: number;
  max_students?: number; // Simultaneous students; moderators excluded; absent = legacy standalone.
  welcome_message: string;
  status: string;
  expires_at?: string;
  scheduled_at: string;
  registered_count?: number;
  online_count?: number;
  active_videos?: number;
  is_recording?: boolean;
  created_at: string;
}

export interface UploadedFile {
  id: number;
  uploader_id: number | null;
  uploader_name?: string;
  room_id: number | null;
  original_name: string;
  stored_name: string;
  mime_type: string;
  size_bytes: number;
  category: 'slide' | 'pdf' | 'image' | 'video' | 'audio' | 'document';
  url: string;
  created_at: string;
}

export interface Recording {
  id: number;
  room_id: number | null;
  room_title: string;
  title: string;
  recorded_by_name: string;
  resolution: string;
  duration_seconds: number;
  video_url: string;
  video_size: number;
  audio_url: string;
  audio_size: number;
  share_token: string;
  is_public: number;
  views: number;
  created_at: string;
}

export interface Invoice {
  id: number;
  invoice_number: string;
  buyer_name: string;
  buyer_email: string;
  buyer_org?: string;
  items: Array<{ title: string; qty: number; price: number }>;
  subtotal: number;
  discount_amount: number;
  coupon_code: string;
  tax_amount: number;
  total_amount: number;
  payment_method: string;
  tracking_code: string;
  status: string;
  created_at: string;
}

export interface CheckoutSelection {
  planId: string;
  title: string;
  price: number;
  durationMonths?: number;
  subtitle?: string;
  isMainPlan?: boolean;
}

export type PermissionKind = 'mic' | 'cam' | 'both' | 'screen' | 'board' | 'all';

export interface PermissionGrantFlags {
  mic?: boolean;
  cam?: boolean;
  screen?: boolean;
  board?: boolean;
}

export interface PermissionRequestItem {
  id: string;
  socketId: string;
  userName: string;
  avatarColor?: string;
  kind: PermissionKind;
  createdAt: number;
}

export interface LiveParticipant {
  platformAdmin?: boolean;
  socketId: string;
  userId: number | null;
  attendanceId: number;
  name: string;
  email: string;
  avatarColor: string;
  role: RoomRole;
  isGuest: boolean;
  micOn: boolean;
  camOn: boolean;
  screenOn: boolean;
  handRaised: boolean;
  canMic: boolean;
  canCam: boolean;
  canBoard: boolean;
  canScreen: boolean;
  /** When true (set by Host), user (including admin/operator) is blocked from coming onto camera/screen/stage. */
  stageBlocked?: boolean;
  joinedAt: number;
}

export type WhiteboardBg = 'white' | 'dark' | 'chalk' | 'grid' | 'dots' | 'lined' | 'coord' | 'music';

export type WhiteboardTool =
  | 'pen'
  | 'highlighter'
  | 'eraser'
  | 'line'
  | 'rect'
  | 'circle'
  | 'arrow'
  | 'triangle'
  | 'diamond'
  | 'star'
  | 'axes'
  | 'text'
  | 'sticky'
  | 'image';

export interface WhiteboardStroke {
  id: string;
  page: number;
  layer: 'simple' | 'magic' | 'screen';
  tool: WhiteboardTool;
  color: string;
  width: number;
  points: Array<{ x: number; y: number }>;
  text?: string;
  filled?: boolean;
  dashed?: boolean;
  opacity?: number;
  stickyBg?: string;
  imageData?: string;
  author: string;
  authorSocketId?: string;
}

export interface ClassTimerState {
  id: string;
  label: string;
  totalSec: number;
  remainingSec: number;
  running: boolean;
  endsAt: number | null;
  by: string;
  updatedAt: number;
}

/**
 * Privacy-preserving random student pick event broadcast to the room.
 * NEVER includes `pickedName` on the public broadcast wire so other students cannot see names!
 */
export interface RandomPickState {
  id: string;
  pickedSocketId: string;
  by: string;
  ts: number;
}

export interface ChatMessage {
  id: string;
  senderSocketId: string;
  senderName: string;
  senderRole: RoomRole;
  senderColor: string;
  text: string;
  fileUrl?: string;
  fileName?: string;
  fileMime?: string;
  channel?: 'public' | 'teacher';
  privateToSocketId?: string;
  privateToName?: string;
  timestamp: string;
}

export type ActivityType = 'poll' | 'question' | 'form';
export type ActivityFieldType = 'single' | 'multi' | 'text' | 'textarea' | 'yesno' | 'rating' | 'number';

export interface ActivityField {
  id: string;
  label: string;
  type: ActivityFieldType;
  options?: string[];
  correctOption?: string;
  required?: boolean;
  placeholder?: string;
}

export interface ActivitySubmission {
  socketId: string;
  userName: string;
  avatarColor?: string;
  answers: Record<string, string | string[]>;
  score?: number;
  totalGradable?: number;
  submittedAt: string;
}

export interface LiveActivity {
  id: string;
  type: ActivityType;
  title: string;
  description?: string;
  fields: ActivityField[];
  required: boolean;
  showResults: boolean;
  active: boolean;
  pushNonce: number;
  createdBy: string;
  createdAt: string;
  submissions: Record<string, ActivitySubmission>;
}

export interface QAItem {
  id: string;
  authorName: string;
  question: string;
  upvotes: number;
  upvoters: string[];
  answered: boolean;
  answerText?: string;
  timestamp: string;
}

export interface PollItem {
  id: string;
  question: string;
  options: Array<{ id: string; text: string; votes: number }>;
  voters: Record<string, string>;
  active: boolean;
  createdBy: string;
}

export interface SlideState {
  mode: 'whiteboard' | 'slides' | 'media' | 'builtin' | 'gallery' | 'screen' | 'web';
  fileUrl: string;
  fileName: string;
  fileMime: string;
  page: number;
  totalPages: number;
  builtinDeckIndex: number;
  magicBoardOverlay: boolean;
  mediaPlaying: boolean;
  mediaTime: number;
  inlineDocPages?: string[];
  /** Unified teacher stage sync — every student automatically follows whatever the teacher activates! */
  layout?: 'stage' | 'gallery';
  spotlightSocketId?: string | null;
  followLock?: boolean;
  updatedBy?: string;
  syncSeq?: number;
  webUrl?: string;
}

/** ============================================================
 *  پنل سازنده و مدیر —culate
 * ============================================================ */

/* پکیج/اشتراکی که مدیر می‌خرید و برای مدرسه تخصیص می‌دهد */
export interface PackagePlan {
  id: number;
  name: string;                 // نام پکیج (مثلاً «پکیج starter» یا «پکیج پیشرفته»)
  slug: string;
  price_toman: number;
  max_classes: number;          // حداکثر کلاس‌هایی که مدرسه می‌تواند بسازد
  max_students_per_class: number; // حداکثر دانش‌آموز در هر کلاس
  duration_months: number;
  features: string[];
  active: number;
}

/* مدرسه‌ی که سازنده می‌سازد و به یک پکیج متصل است */
export interface School {
  manager_name?: string;
  manager_login?: string;
  invite_code?: string;
  id: number;
  name: string;
  slug: string;
  owner_id: number;             // کاربرِ سازنده که escola را ساخته
  package_id: number | null;    // پکیج فعالِ escola
  package_expires_at: string | null;
  max_classes_override: number | null;   // تجاوز دستی مدیر (null = از پکیج)
  max_students_override: number | null;  // تجاوز دستی مدیر (null = از پکیج)
  created_at: string;
}

/* کلاس تکی یا کلاس مدرسه — همان «اتاق» با محدودیت‌های مدرسه */
export interface SchoolClass {
  room_id?: number;
  share_code?: string;
  teacher_username?: string;
  id: number;
  school_id: number;
  title: string;
  slug: string;
  teacher_id: number | null;
  student_count: number;
  max_students: number;
  status: 'active' | 'expired' | 'draft';
  created_at: string;
}

/* ವ Forest limit check result */
export interface LimitCheck {
  ok: boolean;
  reason?: string;
  current?: number;
  limit?: number;
}
