
import { useTabBarClearance } from "@/hooks/useTabBarClearance";
import { openJob } from "@/utils/openJob";
import { useQuery } from "@tanstack/react-query";
import dayjs from "dayjs";
import utc from "dayjs/plugin/utc";
import { useFocusEffect, useRouter } from "expo-router";
import {
  Briefcase,
  Camera,
  CheckCircle2,
  Coffee,
  FileText,
  MapPin,
  RotateCcw,
  Square,
} from "lucide-react-native";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

dayjs.extend(utc);

import { FinishShiftSheet } from "@/components/FinishShiftSheet";
import { NoActiveShift } from "@/components/NoActiveShift";
import { activeWorkerJob } from "@/utils/activeWorkerJob";
import {
  changeWorkerJobStaus,
  endWorkerBreak,
  startWorkerBreak
} from "@/utils/api-request-functions";
import customFetch from "@/utils/customFetch";
import {
  formatSecondsAsClock,
  formatSecondsAsDuration,
} from "@/utils/date";
import { syncOfflineClockQueue } from "@/utils/offlineClockSync";
import type { CreateJobForm, MyJobsResponse } from "@/utils/types";
import * as Haptics from "expo-haptics";
import { useCallback, useEffect, useMemo, useState } from "react";

type ClockState = "working" | "break" | "done";

interface WorkerBreak {
  startedAt: string;
  endedAt?: string | null;
}

interface WorkerJobWithDetails extends CreateJobForm {
  workerJobDetails: {
    workerStatus:
    | "pending"
    | "accepted"
    | "declined"
    | "in-progress"
    | "completed"
    | "cancelled";
    assignmentId: string;
    acceptedAt: string;
    declinedAt: string;
    checkedInAt: string;
    completedAt: string;
    breaks?: WorkerBreak[];
  };
}

export default function ClockScreen() {
  const router = useRouter();
  const tabBarClearance = useTabBarClearance();

  const {
    data,
    isLoading,
    isError,
    refetch,
  } = useQuery(activeWorkerJob());

  const job = data?.job as WorkerJobWithDetails | null | undefined;

  const [note, setNote] = useState("");
  const [showNote, setShowNote] = useState(false);
  const [isBreakActionLoading, setIsBreakActionLoading] = useState(false);
  const [showFinishSheet, setShowFinishSheet] = useState(false);
  // Summary shown after clocking out, until the worker taps Done. It belongs
  // to one shift: this tab stays mounted, so without the job id a summary
  // from an earlier shift used to reappear on the next shift's clock screen.
  const [doneSnapshot, setDoneSnapshot] = useState<{
    jobId: string;
    jobTitle: string;
    elapsedSeconds: number;
    breakSeconds: number;
    breaksTaken: number;
  } | null>(null);

  const [, forceTick] = useState(0);

  useEffect(() => {
    const id = setInterval(() => forceTick((t) => t + 1), 1000);
    return () => clearInterval(id);
  }, []);

  // The next accepted shift that hasn't finished yet. `start` limits the
  // server to jobs dated today or later (it filters job.date >= start), but
  // it sorts by date only — not start time — and today's list can include a
  // shift that's already over. So fetch a few and pick the earliest one
  // still ahead, by date then start time.
  const { data: nextShiftData, refetch: refetchNextShift } = useQuery({
    queryKey: ["jobs", "accepted", "next"],
    queryFn: async () => {
      const { data } = await customFetch.get<MyJobsResponse>("/workers", {
        params: {
          status: "accepted",
          start: dayjs().format("YYYY-MM-DD"),
          limit: 20,
        },
      });

      const now = dayjs();
      const upcoming = data.jobs
        .map(job => {
          // job.date is UTC midnight of the shift's own day.
          const day = dayjs.utc(job.date).format("YYYY-MM-DD");
          const start = dayjs(`${day} ${job.startTime}`);
          let end = dayjs(`${day} ${job.endTime}`);
          if (!end.isAfter(start)) end = end.add(1, "day"); // overnight shift
          return { job, start, end };
        })
        .filter(({ end }) => end.isAfter(now))
        .sort((a, b) => a.start.valueOf() - b.start.valueOf());

      return upcoming[0]?.job ?? null;
    },
    enabled: !isLoading && data?.job === null,
  });

  // Tab navigator keeps this screen mounted on switching away — refetch on
  // every return to the tab, not just the first mount, same fix as Home,
  // Jobs, Profile and Schedule. Matters most here: clocking in/out on
  // another device (or this one, via a route that isn't this screen) should
  // never leave this tab showing a stale "not clocked in" state.
  useFocusEffect(
    useCallback(() => {
      refetch();
      refetchNextShift();
      // Catches a reconnect that happened while the app stayed
      // foregrounded (walked back into signal without backgrounding) —
      // app-launch/foreground is already covered globally in _layout.tsx.
      syncOfflineClockQueue();
    }, [refetch, refetchNextShift])
  );

  const workerJobDetails = job?.workerJobDetails;
  const breaksList = workerJobDetails?.breaks ?? [];
  const openBreak = breaksList.find((b) => !b.endedAt);

  const timing = useMemo(() => {
    if (!job?.startTime || !job?.endTime) {
      return {
        totalSeconds: 0,
        scheduledStart: null,
        scheduledEnd: null,
      };
    }

    const today = dayjs().format("YYYY-MM-DD");
    const scheduledStart = dayjs(`${today} ${job.startTime}`);
    let scheduledEnd = dayjs(`${today} ${job.endTime}`);

    // Same start and end (e.g. 00:00–00:00) is a full day, like overnight.
    if (!scheduledEnd.isAfter(scheduledStart)) {
      scheduledEnd = scheduledEnd.add(1, "day");
    }

    return {
      totalSeconds: scheduledEnd.diff(scheduledStart, "second"),
      scheduledStart,
      scheduledEnd,
    };
  }, [job]);

  // A summary for a different shift than the one now running is stale.
  const summary = doneSnapshot && (!job || job._id === doneSnapshot.jobId) ? doneSnapshot : null;
  // Another shift is running now: forget the old summary for good, so it
  // can't come back once that shift ends some other way.
  if (doneSnapshot && job && job._id !== doneSnapshot.jobId) setDoneSnapshot(null);

  const closeSummary = () => {
    setDoneSnapshot(null);
    setNote("");
    setShowNote(false);
    router.replace("/(tabs)");
  };

  function renderSummary(snap: NonNullable<typeof doneSnapshot>) {
    return (
      <SafeAreaView edges={["top"]} style={styles.screen}>
        <ScrollView
          contentContainerStyle={[styles.content, { paddingBottom: tabBarClearance }]}
        >
          <View style={styles.completeCard}>
            <View style={styles.completeHeader}>
              <View style={styles.completeIcon}>
                <CheckCircle2 size={32} color="#FFFFFF" />
              </View>

              <Text style={styles.completeTitle}>
                Shift Complete!
              </Text>

              <Text style={styles.completeSubtitle}>
                {snap.jobTitle.split("—")[0]?.trim()}
              </Text>
            </View>

            <View style={styles.completeBody}>
              <View style={styles.statsRow}>
                <StatCard
                  label="Total Time"
                  value={formatSecondsAsDuration(
                    snap.elapsedSeconds
                  )}
                />
                <StatCard
                  label="Break Time"
                  value={formatSecondsAsDuration(
                    snap.breakSeconds
                  )}
                />
                <StatCard
                  label="Breaks Taken"
                  value={String(snap.breaksTaken)}
                />
              </View>

              <View style={styles.infoBox}>
                <Text style={styles.infoText}>
                  ✓ Your hours have been recorded automatically and
                  sent to your manager.
                </Text>
              </View>

              <Pressable style={styles.outlineButton}>
                <Camera size={16} color="#94A3B8" />
                <Text style={styles.outlineButtonText}>
                  Upload Site Photos
                </Text>
              </Pressable>

              {!showNote ? (
                <Pressable
                  style={styles.outlineButton}
                  onPress={() => setShowNote(true)}
                >
                  <FileText size={16} color="#94A3B8" />
                  <Text style={styles.outlineButtonText}>
                    Add a Note
                  </Text>
                </Pressable>
              ) : (
                <TextInput
                  value={note}
                  onChangeText={setNote}
                  placeholder="Any notes for your manager..."
                  placeholderTextColor="#94A3B8"
                  multiline
                  numberOfLines={4}
                  textAlignVertical="top"
                  style={styles.textArea}
                />
              )}

              <Pressable
                style={styles.primaryButton}
                onPress={closeSummary}
              >
                <Text style={styles.primaryButtonText}>Done</Text>
              </Pressable>
            </View>
          </View>
        </ScrollView>
      </SafeAreaView>
    );
  }

  if (isError) {
    return (
      <SafeAreaView edges={["top"]} style={styles.centered}>
        <Text style={styles.errorTitle}>Could not load active job</Text>
        <Pressable style={styles.primaryButton} onPress={() => refetch()}>
          <Text style={styles.primaryButtonText}>Try Again</Text>
        </Pressable>
      </SafeAreaView>
    );
  }

  if (summary) {
    return renderSummary(summary);
  }

  if (!isLoading && data?.job === null) {
    return (
      <SafeAreaView edges={["top"]} style={styles.screen}>
        <ScrollView contentContainerStyle={[styles.content, { paddingBottom: tabBarClearance }]}>
          <NoActiveShift nextShift={nextShiftData} />
        </ScrollView>
      </SafeAreaView>
    );
  }

  if (isLoading || !job || !workerJobDetails) {
    return (
      <SafeAreaView edges={["top"]} style={styles.centered}>
        <ActivityIndicator size="large" />
      </SafeAreaView>
    );
  }

  const now = dayjs();
  const checkedInAt = dayjs(workerJobDetails.checkedInAt);

  const elapsedSeconds = Math.max(
    now.diff(checkedInAt, "second"),
    0
  );

  const breakSeconds = breaksList.reduce((total, b) => {
    const breakStart = dayjs(b.startedAt);
    const breakEnd = b.endedAt ? dayjs(b.endedAt) : now;

    return (
      total +
      Math.max(breakEnd.diff(breakStart, "second"), 0)
    );
  }, 0);

  const currentBreakSeconds = openBreak
    ? Math.max(now.diff(dayjs(openBreak.startedAt), "second"), 0)
    : 0;

  const progress =
    timing.totalSeconds > 0
      ? Math.min(
        Math.max(
          (elapsedSeconds / timing.totalSeconds) * 100,
          0
        ),
        100
      )
      : 0;

  const clockState: ClockState = openBreak
      ? "break"
      : "working";

  const displayedSeconds =
    clockState === "working"
      ? elapsedSeconds
      : currentBreakSeconds;

  const clock = formatSecondsAsClock(displayedSeconds);

  const startBreak = async () => {
    try {
      setIsBreakActionLoading(true);
      await startWorkerBreak(job._id!);
      await refetch();
    } finally {
      setIsBreakActionLoading(false);
    }
  };

  const endBreak = async () => {
    try {
      setIsBreakActionLoading(true);
      await endWorkerBreak(job._id!);
      await refetch();
    } finally {
      setIsBreakActionLoading(false);
    }
  };

  const finish = async () => {
    const snapshot = {
      jobId: job._id!,
      jobTitle: job.title ?? "",
      elapsedSeconds,
      breakSeconds,
      breaksTaken: breaksList.length,
    };
    const result = await changeWorkerJobStaus(job._id!, "completed");
    // Only celebrate once the clock-out has actually gone through (or been
    // queued offline). If the server refused it, the worker is still on
    // shift and the error toast says why — stay on the clock screen.
    if (!result.success) {
      await refetch();
      return;
    }
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setDoneSnapshot(snapshot);
  };


  return (
    <SafeAreaView edges={["top"]} style={styles.screen}>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: tabBarClearance }]}
      >
        <Pressable
          onPress={() => openJob(job._id!)}
        >


          <View style={styles.jobCard}

          >
            <View style={styles.jobIcon}>
              <Briefcase size={15} color="#1E3A5F" />
            </View>

            <View style={styles.jobInfo}>
              <Text style={styles.mutedLabel}>Current Job</Text>
              <Text style={styles.jobTitle} numberOfLines={1}>
                {job.title}
              </Text>
            </View>

            <View style={styles.scheduleInfo}>
              <Text style={styles.scheduleLabel}>Scheduled</Text>
              <Text style={styles.scheduleTime}>
                {job.startTime}–{job.endTime}
              </Text>
            </View>
          </View>
        </Pressable>

        <View
          style={[
            styles.timerCard,
            clockState === "break" && styles.timerCardBreak,
          ]}
        >
          <View style={styles.stateRow}>
            <View
              style={[
                styles.statusDot,
                clockState === "break" && styles.statusDotBreak,
              ]}
            />

            <Text
              style={[
                styles.stateText,
                clockState === "break" && styles.stateTextBreak,
              ]}
            >
              {clockState === "break"
                ? "ON BREAK"
                : "RECORDING HOURS"}
            </Text>
          </View>

          <Text style={styles.timerText}>
            {clock.h}:{clock.m}:{clock.s}
          </Text>

          <Text style={styles.timerCaption}>
            {clockState === "break"
              ? "break duration"
              : "time elapsed"}
          </Text>

          {clockState === "working" && breakSeconds > 0 && (
            <View style={styles.breakBadge}>
              <Coffee size={13} color="#94A3B8" />
              <Text style={styles.breakBadgeText}>
                Break: {formatSecondsAsDuration(breakSeconds)} ·{" "}
                {breaksList.length} taken
              </Text>
            </View>
          )}

          <View style={styles.locationRow}>
            <MapPin size={13} color="#64748B" />
            <Text style={styles.locationText} numberOfLines={1}>
              {job.location}
            </Text>
          </View>

          <View style={styles.progressTrack}>
            <View
              style={[
                styles.progressFill,
                { width: `${progress}%` },
              ]}
            />
          </View>
        </View>

        {clockState === "working" && (
          <View style={styles.actionRow}>
            <Pressable
              style={[
                styles.breakButton,
                isBreakActionLoading && styles.disabled,
              ]}
              onPress={startBreak}
              disabled={isBreakActionLoading}
            >
              {isBreakActionLoading ? (
                <ActivityIndicator size="small" />
              ) : (
                <Coffee size={17} color="#B45309" />
              )}

              <Text style={styles.breakButtonText}>
                Take Break
              </Text>
            </Pressable>

            <Pressable
              style={styles.finishButton}
              onPress={() => setShowFinishSheet(true)}
            >
              <Square
                size={14}
                color="#FFFFFF"
                fill="#FFFFFF"
              />
              <Text style={styles.finishButtonText}>
                Finish Work
              </Text>
            </Pressable>
          </View>
        )}

        {clockState === "break" && (
          <View style={styles.breakActions}>
            <Pressable
              style={[
                styles.resumeButton,
                isBreakActionLoading && styles.disabled,
              ]}
              onPress={endBreak}
              disabled={isBreakActionLoading}
            >
              {isBreakActionLoading ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <RotateCcw size={17} color="#FFFFFF" />
              )}

              <Text style={styles.resumeButtonText}>
                Resume Work
              </Text>
            </Pressable>

            <Pressable
              style={styles.finishInsteadButton}
              onPress={() => setShowFinishSheet(true)}
            >
              <Square size={14} color="#475569" fill="#475569" />
              <Text style={styles.finishInsteadText}>
                Finish Shift Instead
              </Text>
            </Pressable>
          </View>
        )}

        <View style={styles.statsRow}>
          <StatCard
            label="Clocked In"
            value={dayjs(workerJobDetails.checkedInAt).format(
              "HH:mm"
            )}
          />
          <StatCard
            label="Billable"
            value={formatSecondsAsDuration(
              Math.max(elapsedSeconds - breakSeconds, 0)
            )}
          />
          <StatCard
            label="Est. Finish"
            value={job.endTime ?? "--:--"}
          />
        </View>
      </ScrollView>

      <FinishShiftSheet
        visible={showFinishSheet}
        jobTitle={job.title ?? "Your shift"}
        checkedInAt={workerJobDetails.checkedInAt!}
        scheduledEnd={job.endTime}
        workedSeconds={Math.max(elapsedSeconds - breakSeconds, 0)}
        breakSeconds={breakSeconds}
        breaksTaken={breaksList.length}
        onBreak={clockState === "break"}
        onCancel={() => setShowFinishSheet(false)}
        onConfirm={() => {
          setShowFinishSheet(false);
          finish();
        }}
      />
    </SafeAreaView>
  );
}

function StatCard({
  label,
  value,
}: {
  label: string;
  value: string;
}) {
  return (
    <View style={styles.statCard}>
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: "#F5F5F5",

  },

  content: {
    padding: 16,
    gap: 16,
    paddingBottom: 32,
  },

  centered: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    padding: 24,
    backgroundColor: "#F5F5F5",
  },

  errorTitle: {
    fontSize: 16,
    fontWeight: "700",
    color: "#0F172A",
    marginBottom: 14,
  },

  jobCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    paddingHorizontal: 16,
    paddingVertical: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },

  jobIcon: {
    width: 34,
    height: 34,
    borderRadius: 12,
    backgroundColor: "#E8EEF5",
    justifyContent: "center",
    alignItems: "center",
  },

  jobInfo: {
    flex: 1,
  },

  mutedLabel: {
    fontSize: 12,
    color: "#94A3B8",
    fontWeight: "500",
  },

  jobTitle: {
    marginTop: 2,
    fontSize: 14,
    fontWeight: "700",
    color: "#0F172A",
  },

  scheduleInfo: {
    alignItems: "flex-end",
  },

  scheduleLabel: {
    fontSize: 10,
    color: "#94A3B8",
  },

  scheduleTime: {
    marginTop: 2,
    fontSize: 12,
    color: "#334155",
    fontWeight: "700",
  },

  timerCard: {
    backgroundColor: "#0F172A",
    borderRadius: 24,
    padding: 28,
    alignItems: "center",
    overflow: "hidden",
  },

  timerCardBreak: {
    backgroundColor: "#78350F",
  },

  stateRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 16,
  },

  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 999,
    backgroundColor: "#34D399",
  },

  statusDotBreak: {
    backgroundColor: "#FBBF24",
  },

  stateText: {
    fontSize: 11,
    fontWeight: "700",
    color: "#94A3B8",
    letterSpacing: 1.5,
  },

  stateTextBreak: {
    color: "#FBBF24",
  },

  timerText: {
    fontSize: 54,
    lineHeight: 62,
    fontWeight: "800",
    color: "#FFFFFF",
    fontVariant: ["tabular-nums"],
    letterSpacing: -2,
  },

  timerCaption: {
    fontSize: 12,
    color: "#64748B",
    fontWeight: "500",
  },

  breakBadge: {
    marginTop: 16,
    borderRadius: 999,
    backgroundColor: "rgba(255,255,255,0.06)",
    paddingHorizontal: 14,
    paddingVertical: 7,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },

  breakBadgeText: {
    fontSize: 12,
    color: "#94A3B8",
  },

  locationRow: {
    marginTop: 20,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    maxWidth: 250,
  },

  locationText: {
    fontSize: 12,
    color: "#64748B",
    flexShrink: 1,
  },

  progressTrack: {
    width: "100%",
    height: 4,
    backgroundColor: "rgba(255,255,255,0.08)",
    borderRadius: 999,
    marginTop: 22,
    overflow: "hidden",
  },

  progressFill: {
    height: "100%",
    backgroundColor: "#0066FF",
    borderRadius: 999,
  },

  actionRow: {
    flexDirection: "row",
    gap: 12,
  },

  breakButton: {
    flex: 1,
    height: 56,
    borderRadius: 16,
    backgroundColor: "#FFFBEB",
    borderWidth: 1,
    borderColor: "#FDE68A",
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: 8,
  },

  breakButtonText: {
    fontSize: 14,
    fontWeight: "700",
    color: "#B45309",
  },

  finishButton: {
    flex: 1,
    height: 56,
    borderRadius: 16,
    backgroundColor: "#1E3A5F",
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: 8,
  },

  finishButtonText: {
    fontSize: 14,
    fontWeight: "700",
    color: "#FFFFFF",
  },

  breakActions: {
    gap: 12,
  },

  resumeButton: {
    height: 56,
    borderRadius: 16,
    backgroundColor: "#10B981",
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: 8,
  },

  resumeButtonText: {
    color: "#FFFFFF",
    fontSize: 14,
    fontWeight: "700",
  },

  finishInsteadButton: {
    height: 46,
    borderRadius: 12,
    backgroundColor: "#F1F5F9",
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: 8,
  },

  finishInsteadText: {
    color: "#475569",
    fontSize: 14,
    fontWeight: "600",
  },

  statsRow: {
    flexDirection: "row",
    gap: 10,
  },

  statCard: {
    flex: 1,
    minHeight: 68,
    borderRadius: 12,
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#E2E8F0",
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 8,
    paddingVertical: 10,
  },

  statValue: {
    fontSize: 14,
    fontWeight: "800",
    color: "#0F172A",
    fontVariant: ["tabular-nums"],
    textAlign: "center",
  },

  statLabel: {
    marginTop: 3,
    fontSize: 10,
    fontWeight: "500",
    color: "#94A3B8",
    textAlign: "center",
  },

  completeCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 24,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    overflow: "hidden",
  },

  completeHeader: {
    backgroundColor: "#10B981",
    padding: 30,
    alignItems: "center",
  },

  completeIcon: {
    width: 64,
    height: 64,
    borderRadius: 999,
    backgroundColor: "rgba(255,255,255,0.20)",
    justifyContent: "center",
    alignItems: "center",
    marginBottom: 14,
  },

  completeTitle: {
    fontSize: 24,
    fontWeight: "800",
    color: "#FFFFFF",
  },

  completeSubtitle: {
    marginTop: 4,
    fontSize: 13,
    color: "rgba(255,255,255,0.75)",
  },

  completeBody: {
    padding: 18,
    gap: 12,
  },

  infoBox: {
    backgroundColor: "#EFF6FF",
    borderWidth: 1,
    borderColor: "#DBEAFE",
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },

  infoText: {
    fontSize: 12,
    lineHeight: 17,
    textAlign: "center",
    color: "#64748B",
  },

  outlineButton: {
    minHeight: 46,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    backgroundColor: "#FFFFFF",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingHorizontal: 14,
  },

  outlineButtonText: {
    fontSize: 14,
    fontWeight: "600",
    color: "#334155",
  },

  textArea: {
    minHeight: 100,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    borderRadius: 12,
    padding: 12,
    backgroundColor: "#FFFFFF",
    color: "#334155",
    fontSize: 14,
  },

  primaryButton: {
    minHeight: 48,
    borderRadius: 12,
    backgroundColor: "#1E3A5F",
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 18,
  },

  primaryButtonText: {
    color: "#FFFFFF",
    fontSize: 14,
    fontWeight: "700",
  },

  disabled: {
    opacity: 0.55,
  },
});