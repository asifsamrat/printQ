import { apiRequest } from './client';
import { NotificationItem } from '../types/api';

export async function getNotifications(limit = 50): Promise<NotificationItem[]> {
  // The API wraps the list: { notifications: [...] }.
  const res = await apiRequest<{ notifications?: NotificationItem[] } | NotificationItem[]>(
    `/notifications?limit=${limit}`
  );
  if (Array.isArray(res)) return res;
  return Array.isArray(res?.notifications) ? res.notifications : [];
}

export async function getUnreadCount(): Promise<number> {
  const res = await apiRequest<{ unread_count?: number }>('/notifications/unread/count');
  return typeof res?.unread_count === 'number' ? res.unread_count : 0;
}

export async function markNotificationRead(id: string): Promise<void> {
  await apiRequest(`/notifications/${id}/read`, { method: 'PATCH' });
}

export async function markAllNotificationsRead(): Promise<void> {
  await apiRequest('/notifications/read-all', { method: 'POST' });
}
