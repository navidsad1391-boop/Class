import type { User } from '../types';

export const ADMIN_PERMISSIONS = {
  schools_manage: 'ساخت و ویرایش مدارس و ظرفیت‌ها',
  rooms_manage: 'ساخت و مدیریت کلاس‌ها',
  monitor: 'مشاهده آمار مدارس و کلاس‌ها',
  classroom_enter: 'ورود به کلاس با امکانات ادمین برنامه',
  support_view: 'مشاهده و پاسخ پشتیبانی',
  support_access: 'ورود پشتیبانی به حساب کاربران',
  billing_manage: 'مدیریت اشتراک و تنظیمات سامانه',
} as const;
export type AdminPermission = keyof typeof ADMIN_PERMISSIONS;
export function hasPermission(user: Pick<User, 'role' | 'permissions' | 'disabled'> | null | undefined, permission: AdminPermission): boolean {
  return Boolean(user && !user.disabled && (user.role === 'creator' || (user.role === 'admin' && user.permissions?.includes(permission))));
}
export function cleanPermissions(raw: unknown): AdminPermission[] {
  return Array.isArray(raw) ? [...new Set(raw.filter((value): value is AdminPermission => typeof value === 'string' && Object.hasOwn(ADMIN_PERMISSIONS, value)))] : [];
}
