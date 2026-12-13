import AsyncStorage from '@react-native-async-storage/async-storage';
import { NotificationItem, PrintJobTracking } from '../types/api';

const LOCAL_JOBS_KEY = 'printq_local_jobs';
const LOCAL_NOTIFS_KEY = 'printq_local_notifications';

export const ACTIVE_QUEUE_STATUSES = new Set([
  'QUEUED',
  'CALLED',
  'PRINTING',
  'OWNER_ABSENT',
]);

export function isActiveQueueJob(job: Pick<PrintJobTracking, 'status'>): boolean {
  return ACTIVE_QUEUE_STATUSES.has(job.status);
}

export async function getLocalJobs(): Promise<PrintJobTracking[]> {
  try {
    const raw = await AsyncStorage.getItem(LOCAL_JOBS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function setLocalJobs(jobs: PrintJobTracking[]): Promise<void> {
  await AsyncStorage.setItem(LOCAL_JOBS_KEY, JSON.stringify(jobs));
}

export async function upsertLocalJob(job: PrintJobTracking): Promise<PrintJobTracking[]> {
  const existing = await getLocalJobs();
  const idx = existing.findIndex((j) => j.id === job.id);
  const next =
    idx >= 0
      ? existing.map((j, i) => (i === idx ? { ...j, ...job } : j))
      : [job, ...existing];
  await setLocalJobs(next);
  return next;
}

export async function removeLocalJob(jobId: string): Promise<PrintJobTracking[]> {
  const existing = await getLocalJobs();
  const next = existing.filter((j) => j.id !== jobId);
  await setLocalJobs(next);
  return next;
}

export async function removeLocalJobs(jobIds: string[]): Promise<PrintJobTracking[]> {
  const idSet = new Set(jobIds);
  const existing = await getLocalJobs();
  const next = existing.filter((j) => !idSet.has(j.id));
  await setLocalJobs(next);
  return next;
}

/**
 * Merges live queue updates from the backend into the offline local job store,
 * preserving local history and generating offline notifications on status transitions.
 */
export async function mergeLiveJobsWithLocal(
  liveJobs: PrintJobTracking[]
): Promise<PrintJobTracking[]> {
  const existing = await getLocalJobs();
  const byId = new Map<string, PrintJobTracking>();
  existing.forEach((j) => byId.set(j.id, j));

  for (const live of liveJobs) {
    const prev = byId.get(live.id);
    if (prev && prev.status !== live.status) {
      if (live.status === 'CALLED') {
        await addLocalNotification({
          title: 'Your turn in queue!',
          message: `Job at ${live.station_name || 'Print Station'} is called (#${
            live.serial_number ?? live.queue_position ?? ''
          }).`,
          type: 'QUEUE_CALLED',
        });
      } else if (live.status === 'PRINTING') {
        await addLocalNotification({
          title: 'Printing started',
          message: `${live.file_name || live.file_names?.[0] || 'Your document'} is now printing.`,
          type: 'QUEUE_PRINTING',
        });
      } else if (live.status === 'COMPLETED') {
        await addLocalNotification({
          title: 'Print completed',
          message: `Ready for pickup at ${live.station_name || 'Print Station'}.`,
          type: 'QUEUE_COMPLETED',
        });
      }
    }
    byId.set(live.id, prev ? { ...prev, ...live } : live);
  }

  const merged = Array.from(byId.values()).sort(
    (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
  );
  await setLocalJobs(merged);
  return merged;
}

export async function getLocalNotifications(): Promise<NotificationItem[]> {
  try {
    const raw = await AsyncStorage.getItem(LOCAL_NOTIFS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function addLocalNotification(params: {
  title: string;
  message: string;
  type?: string;
}): Promise<NotificationItem[]> {
  const existing = await getLocalNotifications();
  const item: NotificationItem = {
    id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    user_id: 'local',
    type: params.type || 'LOCAL',
    title: params.title,
    message: params.message,
    is_read: false,
    created_at: new Date().toISOString(),
  };
  const next = [item, ...existing].slice(0, 50);
  await AsyncStorage.setItem(LOCAL_NOTIFS_KEY, JSON.stringify(next));
  return next;
}

export async function markLocalNotificationRead(id: string): Promise<NotificationItem[]> {
  const existing = await getLocalNotifications();
  const next = existing.map((n) => (n.id === id ? { ...n, is_read: true } : n));
  await AsyncStorage.setItem(LOCAL_NOTIFS_KEY, JSON.stringify(next));
  return next;
}

export async function markAllLocalNotificationsRead(): Promise<NotificationItem[]> {
  const existing = await getLocalNotifications();
  const next = existing.map((n) => ({ ...n, is_read: true }));
  await AsyncStorage.setItem(LOCAL_NOTIFS_KEY, JSON.stringify(next));
  return next;
}

