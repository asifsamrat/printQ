import React, { useCallback, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Dimensions,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import * as DocumentPicker from 'expo-document-picker';
import { Ionicons } from '@expo/vector-icons';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import {
  MY_JOBS_PAGE_LIMIT,
  addFilesToJob,
  deleteJob,
  getJobTracking,
  getMyJobs,
  resendJob,
} from '../api/printJobs';
import { ApiError } from '../api/client';
import {
  getLocalJobs,
  isActiveQueueJob,
  mergeLiveJobsWithLocal,
  removeLocalJob,
  removeLocalJobs,
  upsertLocalJob,
} from '../utils/localJobs';
import { saveLocalFile } from '../utils/savedFiles';
import { useAuth } from '../context/AuthContext';
import { colors, radii, spacing, typography } from '../theme/theme';
import { PrintJobTracking } from '../types/api';
import { RootStackParamList } from '../navigation/types';

type Props = NativeStackScreenProps<RootStackParamList, 'MyJobsTab'>;

function formatJobTimestamp(iso?: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const now = new Date();
  const isToday =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();

  if (isToday) {
    return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  }
  const sameYear = date.getFullYear() === now.getFullYear();
  return date.toLocaleDateString([], {
    month: 'short',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
  });
}

function getFileBadge(fileName: string): { icon: keyof typeof Ionicons.glyphMap; color: string; bg: string } {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.pdf')) {
    return { icon: 'document-text', color: '#DC2626', bg: '#FEF2F2' };
  }
  if (lower.endsWith('.doc') || lower.endsWith('.docx')) {
    return { icon: 'document', color: '#2563EB', bg: '#EFF6FF' };
  }
  if (/\.(png|jpe?g|webp|gif)$/.test(lower)) {
    return { icon: 'image', color: '#059669', bg: '#ECFDF5' };
  }
  return { icon: 'document-outline', color: colors.textSecondary, bg: colors.surfaceMuted };
}

export function MyJobsScreen({ navigation }: Props) {
  const {
    user,
    guestName,
    hasBackendSession,
    guestJobIds,
    removeGuestJobId,
    removeGuestJobIds,
    addGuestJobId,
  } = useAuth();
  const [jobs, setJobs] = useState<PrintJobTracking[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [offlineQueue, setOfflineQueue] = useState(false);
  const [expandedDetails, setExpandedDetails] = useState<Record<string, boolean>>({});
  const [menuJob, setMenuJob] = useState<PrintJobTracking | null>(null);
  const [menuAnchor, setMenuAnchor] = useState({ top: 100, right: 16 });
  const [busyJobId, setBusyJobId] = useState<string | null>(null);
  const [clearingAll, setClearingAll] = useState(false);
  const menuBtnRefs = useRef<Record<string, any>>({});

  const openJobMenu = (job: PrintJobTracking) => {
    const ref = menuBtnRefs.current[job.id];
    const screenWidth = Dimensions.get('window').width;
    if (ref?.measureInWindow) {
      ref.measureInWindow((x: number, y: number, width: number, height: number) => {
        setMenuAnchor({
          top: y + height + 4,
          right: Math.max(12, screenWidth - (x + width)),
        });
        setMenuJob(job);
      });
    } else {
      setMenuAnchor({ top: 120, right: 16 });
      setMenuJob(job);
    }
  };

  const handleAddFiles = async (job: PrintJobTracking) => {
    setMenuJob(null);
    const result = await DocumentPicker.getDocumentAsync({
      multiple: true,
      copyToCacheDirectory: true,
    });
    if (result.canceled || !result.assets || result.assets.length === 0) {
      return;
    }
    setBusyJobId(job.id);
    try {
      const picked = result.assets.map((a) => ({
        uri: a.uri,
        name: a.name,
        mimeType: a.mimeType,
      }));
      await addFilesToJob(job.id, picked);
      await Promise.all(
        picked.map((f) =>
          saveLocalFile({ uri: f.uri, name: f.name, mimeType: f.mimeType }).catch(() => null)
        )
      );
      const existingNames = job.file_names?.length
        ? job.file_names
        : job.file_name
        ? [job.file_name]
        : [];
      const updated = await upsertLocalJob({
        ...job,
        file_names: [...existingNames, ...picked.map((p) => p.name)],
      });
      setJobs(updated);
      await loadJobs();
    } catch (err: any) {
      Alert.alert('Add File Failed', err?.message || 'Could not add file to print job.');
    } finally {
      setBusyJobId(null);
    }
  };

  const loadJobs = useCallback(async () => {
    try {
      const cached = await getLocalJobs();
      if (cached.length > 0) {
        setJobs(cached);
        setLoading(false);
      }

      // Connect to server ONLY for active live queue updates
      if (hasBackendSession) {
        const live = await getMyJobs();
        const liveList = Array.isArray(live) ? live : [];
        const merged = await mergeLiveJobsWithLocal(liveList, {
          // A full (non-truncated) server list is authoritative for active jobs.
          pruneMissingActive: liveList.length < MY_JOBS_PAGE_LIMIT,
          keepIds: guestJobIds,
        });
        setJobs(merged);
        setOfflineQueue(false);
      } else {
        const activeIds = Array.from(
          new Set([
            ...guestJobIds,
            ...cached.filter(isActiveQueueJob).map((j) => j.id),
          ])
        );
        if (activeIds.length > 0) {
          let anyOk = false;
          const goneIds: string[] = [];
          const tracked = await Promise.all(
            activeIds.map(async (id) => {
              try {
                const t = await getJobTracking(id);
                anyOk = true;
                return t;
              } catch (err) {
                // 404: the job was deleted or resent elsewhere — stop tracking it.
                if (err instanceof ApiError && err.status === 404) {
                  anyOk = true;
                  goneIds.push(id);
                }
                return null;
              }
            })
          );
          const valid = tracked.filter((j): j is PrintJobTracking => j !== null);
          if (goneIds.length > 0) {
            await removeGuestJobIds(goneIds);
          }
          if (valid.length > 0 || goneIds.length > 0) {
            const merged = await mergeLiveJobsWithLocal(valid, { removeIds: goneIds });
            setJobs(merged);
          }
          setOfflineQueue(!anyOk);
        } else {
          setOfflineQueue(false);
        }
      }
    } catch {
      setOfflineQueue(true);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [hasBackendSession, guestJobIds, removeGuestJobIds]);

  useFocusEffect(
    useCallback(() => {
      void loadJobs();
      const interval = setInterval(() => {
        void loadJobs();
      }, 4000);
      return () => clearInterval(interval);
    }, [loadJobs])
  );

  const activeJobs = jobs
    .filter((j) => j.status !== 'COMPLETED')
    .sort((a, b) => {
      const sa = a.serial_number ?? Number.MAX_SAFE_INTEGER;
      const sb = b.serial_number ?? Number.MAX_SAFE_INTEGER;
      if (sa !== sb) return sa - sb;
      return new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
    });

  const completedJobs = jobs.filter((j) => j.status === 'COMPLETED');

  const handleResend = async (job: PrintJobTracking) => {
    setMenuJob(null);
    setBusyJobId(job.id);
    try {
      const newJob = await resendJob(job.id);
      if (newJob?.id) {
        // The server deletes the original job on resend, so drop it locally too.
        await removeLocalJob(job.id);
        if (!hasBackendSession) {
          await removeGuestJobId(job.id);
        }
        await upsertLocalJob({
          ...job,
          ...newJob,
          id: newJob.id,
          status: newJob.status || 'QUEUED',
          serial_number: newJob.serial_number,
          waiting_number: undefined,
          queue_position: undefined,
          created_at: newJob.created_at || new Date().toISOString(),
        });
        if (!hasBackendSession) {
          await addGuestJobId(newJob.id);
        }
      }
      await loadJobs();
    } catch (err: any) {
      Alert.alert('Resend Failed', err?.message || 'Could not resend print job.');
    } finally {
      setBusyJobId(null);
    }
  };

  const handleDelete = (job: PrintJobTracking) => {
    setMenuJob(null);
    Alert.alert('Delete Print Job', 'Are you sure you want to remove this print job?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          setBusyJobId(job.id);
          try {
            // Delete on the server for every status; otherwise the next live refresh
            // brings finished jobs straight back into the list.
            try {
              await deleteJob(job.id);
            } catch {
              // Remove from local storage even when offline
            }
            const next = await removeLocalJob(job.id);
            if (!hasBackendSession) {
              await removeGuestJobId(job.id);
            }
            setJobs(next);
          } finally {
            setBusyJobId(null);
          }
        },
      },
    ]);
  };

  const handleClearGroup = (targetJobs: PrintJobTracking[], title: string, message: string) => {
    if (targetJobs.length === 0) return;
    Alert.alert(title, message, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'All Clear',
        style: 'destructive',
        onPress: async () => {
          setClearingAll(true);
          try {
            await Promise.all(
              targetJobs.map(async (j) => {
                try {
                  await deleteJob(j.id);
                } catch {
                  // Continue clearing locally
                }
              })
            );
            if (!hasBackendSession) {
              await removeGuestJobIds(targetJobs.map((j) => j.id));
            }
            const next = await removeLocalJobs(targetJobs.map((j) => j.id));
            setJobs(next);
          } finally {
            setClearingAll(false);
          }
        },
      },
    ]);
  };

  const renderJobCard = (job: PrintJobTracking, idx: number, isCompletedList: boolean) => {
    const isQueueActive =
      job.status === 'QUEUED' ||
      job.status === 'CALLED' ||
      job.status === 'PRINTING' ||
      job.status === 'OWNER_ABSENT';

    const fileNamesList =
      job.file_names && job.file_names.length > 0
        ? job.file_names
        : job.file_name
          ? [job.file_name]
          : [`Document #${idx + 1}`];

    const isStationOffline = job.station_is_open === false;
    const isNotDeliveredOffline = isStationOffline && job.status === 'QUEUED';

    const liveSerial =
      job.waiting_number != null
        ? `W${job.waiting_number}`
        : isCompletedList || job.status === 'COMPLETED'
          ? job.serial_number != null
            ? `${job.serial_number}`
            : '—'
          : job.queue_position != null
            ? `${job.queue_position}`
            : job.serial_number != null
              ? `${job.serial_number}`
              : '—';

    const jobId = job.serial_number != null ? `${job.serial_number}` : '—';
    const timestamp = formatJobTimestamp(job.created_at);
    const isExpanded = Boolean(expandedDetails[job.id]);
    const isWaiting = job.waiting_number != null;

    return (
      <View
        key={job.id}
        style={[styles.jobCard, isQueueActive ? styles.jobCardActive : styles.jobCardCompleted]}
      >
        {/* Top Row: Station Avatar + Name + id pill | Timestamp + Menu */}
        <View style={styles.cardTopRow}>
          <View style={styles.stationLeft}>
            <View style={styles.stationAvatar}>
              {job.station_name ? (
                <Text style={styles.stationAvatarText}>
                  {job.station_name.trim().charAt(0).toUpperCase()}
                </Text>
              ) : (
                <Ionicons name="print" size={15} color="#FFFFFF" />
              )}
            </View>
            <View style={styles.stationInfoCol}>
              <View style={styles.stationTitleWrap}>
                <Text style={styles.stationName} numberOfLines={1}>
                  {job.station_name || 'Printing Station'}
                </Text>
                {jobId !== '—' && (
                  <View style={styles.idPill}>
                    <Text style={styles.idPillText}>id:{jobId}</Text>
                  </View>
                )}
              </View>
              {Boolean(job.station_email) && (
                <View style={styles.stationEmailRow}>
                  <Ionicons name="mail-outline" size={12} color="#000000" />
                  <Text style={styles.stationEmailText} numberOfLines={1}>
                    {job.station_email}
                  </Text>
                </View>
              )}
            </View>
          </View>

          <View style={styles.cardTopRight}>
            {Boolean(timestamp) && <Text style={styles.timestampText}>{timestamp}</Text>}
            <TouchableOpacity
              ref={(el) => {
                menuBtnRefs.current[job.id] = el;
              }}
              onPress={() => openJobMenu(job)}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              style={styles.menuBtn}
              disabled={busyJobId === job.id}
              accessibilityRole="button"
              accessibilityLabel={`Job actions for ${job.station_name || 'print job'}`}
              accessibilityState={{ expanded: menuJob?.id === job.id, disabled: busyJobId === job.id }}
            >
              {busyJobId === job.id ? (
                <ActivityIndicator size="small" color={colors.primary} />
              ) : (
                <Ionicons name="ellipsis-vertical" size={16} color={colors.textMuted} />
              )}
            </TouchableOpacity>
          </View>
        </View>

        {/* Show / Hide Details toggle */}
        <View style={styles.detailsToggleWrap}>
          <TouchableOpacity
            onPress={() =>
              setExpandedDetails((prev) => ({ ...prev, [job.id]: !prev[job.id] }))
            }
            activeOpacity={0.7}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            accessibilityRole="button"
            accessibilityLabel={isExpanded ? 'Hide job details' : 'Show job details'}
            accessibilityState={{ expanded: isExpanded }}
          >
            <Text style={styles.detailsToggleText}>
              {isExpanded ? 'Hide Details' : 'Show Details'}
            </Text>
          </TouchableOpacity>
        </View>

        {isExpanded && (
          <View style={styles.detailsBody}>
            <View style={styles.fileList}>
              {fileNamesList.map((fName, fIdx) => {
                const badge = getFileBadge(fName);
                return (
                  <View key={`${job.id}-f-${fIdx}`} style={styles.fileItem}>
                    <View style={[styles.fileIconBox, { backgroundColor: badge.bg }]}>
                      <Ionicons name={badge.icon} size={14} color={badge.color} />
                    </View>
                    <Text style={styles.fileNameText} numberOfLines={1}>
                      {fName}
                    </Text>
                  </View>
                );
              })}
            </View>

            <Text style={styles.specsText}>
              {job.copies} {job.copies === 1 ? 'copy' : 'copies'} •{' '}
              {job.color_mode === 'COLOR' ? 'Color' : 'Black & White'} • {job.paper_size}
              {job.double_sided ? ' • Double-sided' : ''}
            </Text>

            {Boolean(job.message) && (
              <View style={styles.noteBox}>
                <Text style={styles.noteText}>
                  <Text style={styles.noteLabel}>Note: </Text>
                  {job.message}
                </Text>
              </View>
            )}
          </View>
        )}

        {/* Bottom Serial Dial or Offline Notice (for active jobs) */}
        {!isCompletedList && (
          <View style={styles.dialSection}>
            {job.status === 'CANCELLED' || job.status === 'FAILED' ? (
              <View style={[styles.offlineBox, styles.cancelledBox]}>
                <View style={styles.offlineTitleRow}>
                  <Ionicons name="close-circle-outline" size={15} color="#B91C1C" />
                  <Text style={[styles.offlineTitle, styles.cancelledTitle]}>
                    {job.status === 'FAILED' ? 'Print failed' : 'Removed by station'}
                  </Text>
                </View>
                <Text style={[styles.offlineSub, styles.cancelledSub]}>
                  Use Resend to queue it again
                </Text>
              </View>
            ) : isNotDeliveredOffline ? (
              <View style={styles.offlineBox}>
                <View style={styles.offlineTitleRow}>
                  <Ionicons name="time-outline" size={15} color="#B45309" />
                  <Text style={styles.offlineTitle}>Not delivered yet</Text>
                </View>
                <Text style={styles.offlineSub}>Station is currently offline</Text>
              </View>
            ) : (
              <View style={styles.dialWrapper}>
                <View
                  style={[
                    styles.dialCircle,
                    isWaiting ? styles.dialCircleWaiting : styles.dialCircleActive,
                  ]}
                >
                  <View
                    style={[
                      styles.tickTop,
                      { backgroundColor: isWaiting ? '#FBBF24' : '#34D399' },
                    ]}
                  />
                  <View
                    style={[
                      styles.tickBottom,
                      { backgroundColor: isWaiting ? '#FBBF24' : '#34D399' },
                    ]}
                  />
                  <View
                    style={[
                      styles.tickLeft,
                      { backgroundColor: isWaiting ? '#FBBF24' : '#34D399' },
                    ]}
                  />
                  <View
                    style={[
                      styles.tickRight,
                      { backgroundColor: isWaiting ? '#FBBF24' : '#34D399' },
                    ]}
                  />
                  <Text
                    style={[
                      styles.dialNumber,
                      { color: isWaiting ? '#B45309' : colors.primaryDark },
                    ]}
                  >
                    {liveSerial}
                  </Text>
                </View>
                <Text
                  style={[
                    styles.dialCaption,
                    { color: isWaiting ? '#D97706' : colors.primary },
                  ]}
                >
                  QUEUE
                </Text>
              </View>
            )}
          </View>
        )}
      </View>
    );
  };

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              void loadJobs();
            }}
            colors={[colors.primary]}
          />
        }
      >
        {!hasBackendSession && (
          <View style={styles.guestBanner}>
            <Ionicons name="person-circle-outline" size={18} color={colors.primaryDark} />
            <Text style={styles.guestBannerText}>Sending as {user?.name || guestName}</Text>
          </View>
        )}

        {offlineQueue && activeJobs.length > 0 && (
          <View style={styles.offlineQueueBanner}>
            <Ionicons name="cloud-offline-outline" size={15} color="#B45309" />
            <Text style={styles.offlineQueueBannerText}>
              Live queue offline — showing locally saved jobs
            </Text>
          </View>
        )}

        {jobs.length === 0 ? (
          <View style={styles.emptyCard}>
            <Ionicons name="print-outline" size={44} color={colors.textMuted} />
            <Text style={styles.emptyCardText}>You haven&apos;t submitted any print jobs yet.</Text>
            <TouchableOpacity
              style={styles.sendDocBtn}
              onPress={() => navigation.navigate('StationsTab')}
              activeOpacity={0.85}
            >
              <Text style={styles.sendDocBtnText}>Send Document</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <View style={styles.sectionsWrap}>
            {/* In Queue Section */}
            {activeJobs.length > 0 && (
              <View style={styles.sectionBlock}>
                <View style={styles.sectionHeader}>
                  <View style={styles.sectionTitleRow}>
                    <Ionicons name="time-outline" size={18} color={colors.primary} />
                    <Text style={styles.sectionTitle}>IN QUEUE ({activeJobs.length})</Text>
                  </View>
                  <TouchableOpacity
                    style={styles.clearAllBtn}
                    disabled={clearingAll}
                    onPress={() =>
                      handleClearGroup(
                        activeJobs,
                        'Clear All In-Queue Jobs',
                        `Are you sure you want to remove all ${activeJobs.length} job(s) from the queue?`
                      )
                    }
                  >
                    <Ionicons name="trash-outline" size={13} color="#DC2626" />
                    <Text style={styles.clearAllText}>
                      {clearingAll ? 'Clearing...' : 'All Clear'}
                    </Text>
                  </TouchableOpacity>
                </View>

                <View style={styles.cardList}>
                  {activeJobs.map((job, idx) => renderJobCard(job, idx, false))}
                </View>
              </View>
            )}

            {/* Recent Completed Jobs Section */}
            <View style={[styles.sectionBlock, styles.completedSection]}>
              <View style={styles.sectionHeader}>
                <View style={styles.sectionTitleRow}>
                  <Ionicons name="checkmark-circle-outline" size={18} color={colors.primary} />
                  <Text style={styles.sectionTitle}>
                    RECENT COMPLETED JOBS ({completedJobs.length})
                  </Text>
                </View>
                {completedJobs.length > 0 && (
                  <TouchableOpacity
                    style={styles.clearAllBtn}
                    disabled={clearingAll}
                    onPress={() =>
                      handleClearGroup(
                        completedJobs,
                        'Clear Completed Jobs',
                        `Are you sure you want to clear all ${completedJobs.length} completed job(s)?`
                      )
                    }
                  >
                    <Ionicons name="trash-outline" size={13} color="#DC2626" />
                    <Text style={styles.clearAllText}>
                      {clearingAll ? 'Clearing...' : 'All Clear'}
                    </Text>
                  </TouchableOpacity>
                )}
              </View>

              {completedJobs.length === 0 ? (
                <View style={styles.completedEmptyBox}>
                  <Text style={styles.completedEmptyText}>No print jobs completed yet.</Text>
                </View>
              ) : (
                <View style={styles.cardList}>
                  {completedJobs.map((job, idx) => renderJobCard(job, idx, true))}
                </View>
              )}
            </View>
          </View>
        )}
      </ScrollView>

      {/* Dropdown Menu anchored directly below the three-dot button */}
      <Modal
        visible={menuJob !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setMenuJob(null)}
      >
        <Pressable style={styles.modalBackdrop} onPress={() => setMenuJob(null)}>
          <Pressable
            style={[styles.dropdownMenu, { top: menuAnchor.top, right: menuAnchor.right }]}
            onPress={(e) => e.stopPropagation()}
          >
            {menuJob && (
              <>
                {menuJob.status !== 'COMPLETED' && menuJob.status !== 'CANCELLED' && (
                  <TouchableOpacity
                    style={styles.actionRow}
                    onPress={() => handleAddFiles(menuJob)}
                  >
                    <Ionicons name="document-attach-outline" size={16} color={colors.primary} />
                    <Text style={styles.actionText}>Add File</Text>
                  </TouchableOpacity>
                )}

                <TouchableOpacity
                  style={styles.actionRow}
                  onPress={() => handleResend(menuJob)}
                >
                  <Ionicons name="refresh-outline" size={16} color={colors.primary} />
                  <Text style={styles.actionText}>Resend</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.actionRow}
                  onPress={() => handleDelete(menuJob)}
                >
                  <Ionicons name="trash-outline" size={16} color={colors.danger} />
                  <Text style={[styles.actionText, { color: colors.danger }]}>Delete</Text>
                </TouchableOpacity>
              </>
            )}
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F1F5F9',
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F1F5F9',
  },
  scrollContent: {
    padding: spacing.lg,
    paddingBottom: 36,
    flexGrow: 1,
  },
  guestBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    backgroundColor: colors.primaryLight,
    marginBottom: spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radii.md,
  },
  guestBannerText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.primaryDark,
  },
  offlineQueueBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FEF3C7',
    marginBottom: spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 7,
    borderRadius: radii.md,
  },
  offlineQueueBannerText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#B45309',
  },
  emptyCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: radii.lg,
    padding: 32,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    marginTop: spacing.md,
  },
  emptyCardText: {
    fontSize: 14,
    color: colors.textSecondary,
    marginTop: spacing.md,
    textAlign: 'center',
  },
  sendDocBtn: {
    marginTop: spacing.lg,
    backgroundColor: colors.primary,
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: radii.md,
  },
  sendDocBtnText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  sectionsWrap: {
    gap: 24,
  },
  sectionBlock: {
    gap: spacing.md,
  },
  completedSection: {
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: 20,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  sectionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
  },
  sectionTitle: {
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.6,
    color: '#334155',
  },
  clearAllBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radii.sm,
  },
  clearAllText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#DC2626',
  },
  cardList: {
    gap: spacing.md,
  },
  jobCard: {
    borderRadius: radii.lg,
    borderWidth: 1,
    padding: 14,
  },
  jobCardActive: {
    backgroundColor: '#F7FEF9',
    borderColor: '#A7F3D0',
  },
  jobCardCompleted: {
    backgroundColor: '#FFFFFF',
    borderColor: colors.border,
  },
  cardTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  stationLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  stationAvatar: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stationAvatarText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
  },
  stationInfoCol: {
    flex: 1,
  },
  stationTitleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  stationName: {
    fontSize: 15,
    fontWeight: '700',
    color: '#000000',
    maxWidth: '75%',
  },
  stationEmailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 2,
  },
  stationEmailText: {
    fontSize: 11,
    fontWeight: '500',
    color: '#000000',
    flex: 1,
  },
  idPill: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  idPillText: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  cardTopRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  timestampText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.textMuted,
  },
  menuBtn: {
    padding: 4,
  },
  detailsToggleWrap: {
    marginTop: 8,
    paddingLeft: 44,
  },
  detailsToggleText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.primaryDark,
  },
  detailsBody: {
    marginTop: 10,
    paddingLeft: 44,
    gap: 8,
  },
  fileList: {
    gap: 6,
  },
  fileItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  fileIconBox: {
    width: 24,
    height: 24,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fileNameText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
    color: colors.text,
  },
  specsText: {
    fontSize: 12,
    fontWeight: '500',
    color: colors.textSecondary,
  },
  noteBox: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.sm,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  noteText: {
    fontSize: 12,
    color: colors.textSecondary,
  },
  noteLabel: {
    fontWeight: '700',
    color: colors.text,
  },
  dialSection: {
    marginTop: 14,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    alignItems: 'center',
  },
  offlineBox: {
    width: '100%',
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: radii.md,
    paddingVertical: 10,
    paddingHorizontal: 14,
    alignItems: 'center',
  },
  offlineTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  offlineTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: '#B45309',
  },
  offlineSub: {
    fontSize: 11,
    color: '#D97706',
    marginTop: 2,
  },
  cancelledBox: {
    backgroundColor: '#FEF2F2',
    borderColor: '#FECACA',
  },
  cancelledTitle: {
    color: '#B91C1C',
  },
  cancelledSub: {
    color: '#DC2626',
  },
  dialWrapper: {
    alignItems: 'center',
  },
  dialCircle: {
    width: 60,
    height: 60,
    borderRadius: 30,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  dialCircleActive: {
    borderColor: colors.primary,
    backgroundColor: '#ECFDF5',
  },
  dialCircleWaiting: {
    borderColor: '#F59E0B',
    backgroundColor: '#FFFBEB',
  },
  tickTop: {
    position: 'absolute',
    top: 4,
    width: 2,
    height: 4,
    borderRadius: 1,
  },
  tickBottom: {
    position: 'absolute',
    bottom: 4,
    width: 2,
    height: 4,
    borderRadius: 1,
  },
  tickLeft: {
    position: 'absolute',
    left: 4,
    width: 4,
    height: 2,
    borderRadius: 1,
  },
  tickRight: {
    position: 'absolute',
    right: 4,
    width: 4,
    height: 2,
    borderRadius: 1,
  },
  dialNumber: {
    fontSize: 20,
    fontWeight: '900',
  },
  dialCaption: {
    marginTop: 4,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  completedEmptyBox: {
    borderRadius: radii.md,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.border,
    backgroundColor: '#FFFFFF',
    paddingVertical: 20,
    alignItems: 'center',
  },
  completedEmptyText: {
    fontSize: 12,
    color: colors.textMuted,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  dropdownMenu: {
    position: 'absolute',
    width: 156,
    backgroundColor: '#FFFFFF',
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 4,
    shadowColor: '#000',
    shadowOpacity: 0.14,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 9,
    paddingHorizontal: 10,
    borderRadius: radii.sm,
  },
  actionText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.text,
  },
});
