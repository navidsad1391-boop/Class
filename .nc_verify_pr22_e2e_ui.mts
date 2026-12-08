import assert from 'node:assert/strict';
import { Window } from '/tmp/hd-pr18/node_modules/happy-dom/lib/index.js';

const win = new Window({ url: 'https://navidsad1391-boop.github.io/Class/#/c/k7m2p9' });
(win as any).crypto = globalThis.crypto;
for (const k of ['window', 'document', 'HTMLElement', 'HTMLCanvasElement', 'Event', 'MouseEvent', 'localStorage', 'FormData', 'getComputedStyle', 'Node', 'Element', 'SVGElement', 'URL', 'URLSearchParams']) {
  if ((win as any)[k] !== undefined) (globalThis as any)[k] = (win as any)[k];
}
Object.defineProperty(globalThis, 'navigator', { configurable: true, get: () => win.navigator });

const React = await import('react');
const { createRoot } = await import('react-dom/client');
const { act } = await import('react');
const { ScreenAnnotationOverlay } = await import('./src/components/classroom/ScreenAnnotationOverlay.tsx');
const {
  ClassCountdownWidget,
  RandomPickerBanner,
  AttendanceReportModal,
} = await import('./src/components/classroom/TeacherEduTools.tsx');
const { ParticipantsPanel } = await import('./src/components/classroom/ParticipantsPanel.tsx');

// 1. ScreenAnnotationOverlay: teacher sees button & expands 7 tools; student sees NO draw toolbar
const sEl = win.document.createElement('div');
win.document.body.appendChild(sEl);
const sr = createRoot(sEl);
await act(async () => {
  sr.render(React.createElement(ScreenAnnotationOverlay, {
    strokes: [],
    remoteLasers: {},
    canAnnotate: true,
    canClear: true,
    authorName: 'استاد',
    onStrokeComplete: () => {},
    onUndo: () => {},
    onClear: () => {},
    onLaserMove: () => {},
  }));
});
assert.ok((sEl.textContent || '').includes('قلم روی صفحه'), 'Teacher should see قلم روی صفحه');
const openBtn = sEl.querySelector('button')!;
await act(async () => { openBtn.click(); });
const titles = Array.from(sEl.querySelectorAll('button')).map((b) => b.getAttribute('title') || '');
for (const expected of ['قلم', 'هایلایتر', 'فلش', 'مستطیل', 'دایره', 'نشانگر لیزری', 'پاک‌کن']) {
  assert.ok(titles.includes(expected), `Missing screen annotation tool: ${expected}`);
}

const svEl = win.document.createElement('div');
win.document.body.appendChild(svEl);
const svr = createRoot(svEl);
await act(async () => {
  svr.render(React.createElement(ScreenAnnotationOverlay, {
    strokes: [],
    remoteLasers: {},
    canAnnotate: false,
    canClear: false,
    authorName: 'دانش‌آموز',
    onStrokeComplete: () => {},
    onUndo: () => {},
    onClear: () => {},
    onLaserMove: () => {},
  }));
});
assert.ok(!(svEl.textContent || '').includes('قلم روی صفحه'), 'Unpermitted student MUST NOT see draw button');

// 2. RandomPickerBanner: STRICT attendee-name privacy
const pick = { id: 'pk_1', pickedSocketId: 'stu-a', by: 'استاد', ts: Date.now() };
const pOther = win.document.createElement('div');
await act(async () => {
  createRoot(pOther).render(React.createElement(RandomPickerBanner, {
    pick, selfSocketId: 'stu-b', isModerator: false, moderatorResolvedName: null,
    onRaiseHand: () => {}, onDismissForAll: () => {}, onDismissLocal: () => {},
  }));
});
assert.ok((pOther.textContent || '').includes('یک دانش‌آموز به‌صورت تصادفی'));
assert.ok(!(pOther.textContent || '').includes('سارا محرمانه'));

const pSelf = win.document.createElement('div');
await act(async () => {
  createRoot(pSelf).render(React.createElement(RandomPickerBanner, {
    pick, selfSocketId: 'stu-a', isModerator: false, moderatorResolvedName: null,
    onRaiseHand: () => {}, onDismissForAll: () => {}, onDismissLocal: () => {},
  }));
});
assert.ok((pSelf.textContent || '').includes('شما در قرعه‌کشی معلم برای پرسش انتخاب شدید'));
assert.ok((pSelf.textContent || '').includes('اعلام آمادگی'));

const pMod = win.document.createElement('div');
await act(async () => {
  createRoot(pMod).render(React.createElement(RandomPickerBanner, {
    pick, selfSocketId: 'host-1', isModerator: true, moderatorResolvedName: 'سارا محرمانه',
    onRaiseHand: () => {}, onDismissForAll: () => {}, onDismissLocal: () => {},
  }));
});
assert.ok((pMod.textContent || '').includes('سارا محرمانه'));

// 3. ClassCountdownWidget: +30s control visible for moderator, hidden for student
const tNow = Date.now();
const tState = { id: 't1', label: 'حل تست ۴', totalSec: 120, remainingSec: 90, running: true, endsAt: tNow + 90_000, by: 'استاد', updatedAt: tNow };
const tmMod = win.document.createElement('div');
const rTmMod = createRoot(tmMod);
await act(async () => {
  rTmMod.render(React.createElement(ClassCountdownWidget, { timer: tState, isModerator: true, onUpdateTimer: () => {} }));
});
assert.ok((tmMod.textContent || '').includes('حل تست ۴'));
assert.ok((tmMod.textContent || '').includes('۳۰ث'));
rTmMod.unmount();

const tmStu = win.document.createElement('div');
const rTmStu = createRoot(tmStu);
await act(async () => {
  rTmStu.render(React.createElement(ClassCountdownWidget, { timer: tState, isModerator: false, onUpdateTimer: () => {} }));
});
assert.ok(!(tmStu.textContent || '').includes('۳۰ث'), 'Student must NOT see moderator timer controls');
rTmStu.unmount();

// 4. AttendanceReportModal & ParticipantsPanel Excel button
const aEl = win.document.createElement('div');
const rA = createRoot(aEl);
await act(async () => {
  rA.render(React.createElement(AttendanceReportModal, {
    records: [{
      key: 'g:1', name: 'زهرا نادری', role: 'guest', roleLabel: 'مهمان',
      online: true, firstJoinedAt: tNow - 600_000, lastSeenAt: tNow, lastLeftAt: null,
      accumulatedMs: 0, activeSince: tNow - 600_000, joinCount: 1,
      chatCount: 2, handCount: 1, activityCount: 1,
      grantedMic: true, grantedCam: false, grantedScreen: false, grantedBoard: false,
    }],
    roomTitle: 'زیست یازدهم',
    slug: 'k7m2p9',
    onClose: () => {},
  }));
});
assert.ok((aEl.textContent || '').includes('خروجی Excel (.xlsx)'));
assert.ok((aEl.textContent || '').includes('زهرا نادری'));
rA.unmount();

const ppMod = win.document.createElement('div');
await act(async () => {
  createRoot(ppMod).render(React.createElement(ParticipantsPanel, {
    participants: [], selfSocketId: 'h1', isModerator: true, isHost: true,
    onUpdateUser: () => {}, onMuteAll: () => {}, onKick: () => {},
    onStartPrivateChat: () => {}, onExportAttendance: () => {}, onOpenAttendanceReport: () => {},
  }));
});
assert.ok((ppMod.textContent || '').includes('Excel'));

console.log('PR22_E2E_EDU_UI_AND_PRIVACY_PASSED');
process.exit(0);
