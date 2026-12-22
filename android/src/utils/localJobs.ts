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

/**
 * Formats the live queue dial label matching Customer Web My Jobs:
 * - `W#` while in the station waiting list
 * - static `serial_number` when completed
 * - live `queue_position` (decrements as jobs ahead complete or move to waiting list), falling back to `serial_number`
 */
export function formatQueueSerialLabel(
  job: Pick<PrintJobTracking, 'waiting_number' | 'queue_position' | 'serial_number' | 'status'>
): string {
  if (job.waiting_number != null) {
    return `W${job.waiting_number}`;
  }
  if (job.status === 'COMPLETED') {
    return job.serial_number != null ? `${job.serial_number}` : '—';
  }
  if (job.queue_position != null) {
    return `${job.queue_position}`;
  }
  if (job.serial_number != null) {
    return `${job.serial_number}`;
  }
  return '—';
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
  liveJobs: PrintJobTracking[],
  options: { removeIds?: string[]; pruneMissingActive?: boolean; keepIds?: string[] } = {}
): Promise<PrintJobTracking[]> {
  const existing = await getLocalJobs();
  const byId = new Map<string, PrintJobTracking>();
  const liveIds = new Set(liveJobs.map((j) => j.id));
  const removeIds = new Set(options.removeIds || []);
  const keepIds = new Set(options.keepIds || []);
  existing.forEach((j) => {
    if (removeIds.has(j.id)) return;
    // When the server list is authoritative, an active job it no longer returns was
    // deleted or resent elsewhere; keep finished jobs as local history.
    if (
      options.pruneMissingActive &&
      isActiveQueueJob(j) &&
      !liveIds.has(j.id) &&
      !keepIds.has(j.id)
    ) {
      return;
    }
    byId.set(j.id, j);
  });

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
      } else if (live.status === 'OWNER_ABSENT') {
        await addLocalNotification({
          title: 'Moved to waiting list',
          message: `You were not present at ${live.station_name || 'the print station'}${
            live.waiting_number != null ? ` (waiting #W${live.waiting_number})` : ''
          }.`,
          type: 'QUEUE_WAITING',
        });
      } else if (live.status === 'CANCELLED') {
        await addLocalNotification({
          title: 'Print job removed',
          message: `${live.station_name || 'The print station'} removed your print job.`,
          type: 'QUEUE_CANCELLED',
        });
      }
    }
    // Reset nullable live tracking fields from the server response because Go `omitempty`
    // omits null `queue_position`/`waiting_number` when a job leaves the main queue or finishes.
    byId.set(
      live.id,
      prev
        ? {
            ...prev,
            ...live,
            waiting_number: live.waiting_number ?? undefined,
            queue_position: live.queue_position ?? undefined,
            queue_count: live.queue_count ?? undefined,
            last_finished_serial: live.last_finished_serial ?? undefined,
            total_station_serial: live.total_station_serial ?? undefined,
            called_at: live.called_at ?? undefined,
            started_at: live.started_at ?? undefined,
            completed_at: live.completed_at ?? undefined,
          }
        : live
    );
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

