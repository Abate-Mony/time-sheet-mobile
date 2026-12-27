import { useTabBarClearance } from "@/hooks/useTabBarClearance";
import { getShiftTimezoneInfo, useShiftStartGate } from "@/hooks/shiftgate";
import { useCompanyPlan } from "@/hooks/useCompanyPlan";
import { useAuth } from "@/context/AuthContext";
import {
  cancelShiftGiveaway,
  changeWorkerJobStaus,
  offerShiftGiveaway,
  requestMissedShiftReview,
  toggleChecklistItem,
  withdrawMissedShiftRequest,
  withdrawOpenShiftClaim,
} from "@/utils/api-request-functions";
import customFetch from "@/utils/customFetch";
import { findCachedJob } from "@/utils/findCachedJob";
import dayjs from "dayjs";
import { formatDate, formatShiftDate, formatDuration, formatTimeUntil } from "@/utils/date";
import { buildMapUrl, MAP_SERVICES, type MapService } from "@/utils/mapLinks";
import type { SingleJobResponse } from "@/utils/types";
import { useMutation, useQuery } from "@tanstack/react-query";
import * as SecureStore from "expo-secure-store";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import Toast from "react-native-toast-message";
import {
  AlertCircle,
  AlertTriangle,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronLeft,
  Circle,
  Clock,
  Dot,
  ListChecks,
  MapPin,
  Navigation,
  Paperclip,
  RefreshCw,
  Send,
  Timer,
  X,
} from "lucide-react-native";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  ActivityIndicator,
  Alert,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

const PREFERRED_MAP_STORAGE_KEY = "preferredMapService";

// Apple Maps' web fallback (maps.apple.com) is a real navigation handoff on
// iOS but just opens a webpage on Android — not worth offering there.
const AVAILABLE_MAP_SERVICES =
  Platform.OS === "android" ? MAP_SERVICES.filter(s => s.id !== "apple") : MAP_SERVICES;

type LoadingAction = "accept" | "reject" | "start" | null;

const STATUS_STYLES = {
  pending: { bg: "#FEF3C7", text: "#92400E" },
  accepted: { bg: "#DBEAFE", text: "#1D4ED8" },
  "in-progress": { bg: "#DCFCE7", text: "#166534" },
  completed: { bg: "#D1FAE5", text: "#047857" },
  declined: { bg: "#E2E8F0", text: "#475569" },
  cancelled: { bg: "#FEE2E2", text: "#B91C1C" },
} as const;

// Shared shape for the Cancel and Release confirmation sheets — same
// pattern as jobcard.tsx's decline modal, matching web's Drawer dialogs.
function ReasonSheet({
  visible,
  title,
  description,
  noteBox,
  reason,
  onReasonChange,
  confirmLabel,
  confirmColor,
  loading,
  onCancel,
  onConfirm,
}: {
  visible: boolean;
  title: string;
  description: string;
  noteBox: { icon: ReactNode; text: string; bg: string; border: string; color: string };
  reason: string;
  onReasonChange: (v: string) => void;
  confirmLabel: string;
  confirmColor: string;
  loading: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <View style={styles.modalBackdrop}>
        <View style={styles.modalSheet}>
          <Text style={styles.modalTitle}>{title}</Text>
          <Text style={styles.modalSubtitle}>{description}</Text>

          <Text style={styles.modalLabel}>
            Reason <Text style={styles.modalLabelOptional}>(optional)</Text>
          </Text>
          <TextInput
            value={reason}
            onChangeText={t => onReasonChange(t.slice(0, 300))}
            placeholder="e.g. I'm unwell, transport issue, personal emergency..."
            placeholderTextColor="#94A3B8"
            multiline
            numberOfLines={4}
            style={styles.modalTextarea}
            editable={!loading}
          />
          <Text style={styles.modalCharCount}>{reason.length}/300</Text>

          <View style={[styles.noteBox, { backgroundColor: noteBox.bg, borderColor: noteBox.border }]}>
            {noteBox.icon}
            <Text style={[styles.noteBoxText, { color: noteBox.color }]}>{noteBox.text}</Text>
          </View>

          <View style={styles.modalActions}>
            <Pressable style={[styles.modalKeepButton, loading && styles.disabled]} disabled={loading} onPress={onCancel}>
              <Text style={styles.modalKeepButtonText}>Keep shift</Text>
            </Pressable>
            <Pressable
              style={[styles.modalConfirmButton, { backgroundColor: confirmColor }, loading && styles.disabled]}
              disabled={loading}
              onPress={onConfirm}
            >
              {loading ? <ActivityIndicator size="small" color="#fff" /> : <Text style={styles.modalConfirmButtonText}>{confirmLabel}</Text>}
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const MISSED_SHIFT_REASON_LABELS: Record<string, string> = {
  phone_died: "Phone died",
  no_signal: "No signal",
  forgot_to_clock_in: "Forgot to clock in",
  other: "Other",
};

// The "Request a review" bottom sheet — for a shift the backend's
// markMissedShifts cron already flagged as missed (no clock-in at all).
// Defaults start/end to the job's scheduled window, same as the design.
function MissedShiftRequestModal({
  visible,
  job,
  loading,
  onCancel,
  onSubmit,
}: {
  visible: boolean;
  job: { title: string; startTime: string; endTime: string } | null;
  loading: boolean;
  onCancel: () => void;
  onSubmit: (input: { startTime: string; endTime: string; reason: string; note?: string }) => void;
}) {
  const [startTime, setStartTime] = useState(job?.startTime ?? "");
  const [endTime, setEndTime] = useState(job?.endTime ?? "");
  const [reason, setReason] = useState("phone_died");
  const [note, setNote] = useState("");

  useEffect(() => {
    if (visible) {
      setStartTime(job?.startTime ?? "");
      setEndTime(job?.endTime ?? "");
      setReason("phone_died");
      setNote("");
    }
  }, [visible, job?.startTime, job?.endTime]);

  if (!job) return null;

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onCancel}>
      <View style={styles.modalBackdrop}>
        <View style={styles.modalSheet}>
          <Text style={styles.modalTitle}>Request a review</Text>
          <Text style={styles.modalSubtitle}>
            {job.title} · scheduled {job.startTime}–{job.endTime}. Your manager will confirm the hours.
          </Text>

          <View style={styles.missedShiftTimeRow}>
            <View style={styles.missedShiftTimeField}>
              <Text style={styles.modalLabel}>Started</Text>
              <TextInput
                value={startTime}
                onChangeText={setStartTime}
                placeholder="HH:mm"
                placeholderTextColor="#94A3B8"
                style={styles.missedShiftTimeInput}
                editable={!loading}
              />
            </View>
            <View style={styles.missedShiftTimeField}>
              <Text style={styles.modalLabel}>Finished</Text>
              <TextInput
                value={endTime}
                onChangeText={setEndTime}
                placeholder="HH:mm"
                placeholderTextColor="#94A3B8"
                style={styles.missedShiftTimeInput}
                editable={!loading}
              />
            </View>
          </View>
          <Text style={styles.missedShiftHint}>Must be within {job.startTime}–{job.endTime}</Text>

          <Text style={[styles.modalLabel, { marginTop: 14 }]}>What happened?</Text>
          <View style={styles.missedShiftReasonRow}>
            {Object.entries(MISSED_SHIFT_REASON_LABELS).map(([value, label]) => (
              <Pressable
                key={value}
                onPress={() => setReason(value)}
                disabled={loading}
                style={[styles.missedShiftChip, reason === value && styles.missedShiftChipActive]}
              >
                <Text style={[styles.missedShiftChipText, reason === value && styles.missedShiftChipTextActive]}>
                  {label}
                </Text>
              </Pressable>
            ))}
          </View>

          <Text style={styles.modalLabel}>
            Note <Text style={styles.modalLabelOptional}>(optional)</Text>
          </Text>
          <TextInput
            value={note}
            onChangeText={t => setNote(t.slice(0, 1000))}
            placeholder="Anything your manager should know"
            placeholderTextColor="#94A3B8"
            multiline
            numberOfLines={3}
            style={styles.modalTextarea}
            editable={!loading}
          />

          <View style={styles.modalActions}>
            <Pressable style={[styles.modalKeepButton, loading && styles.disabled]} disabled={loading} onPress={onCancel}>
              <Text style={styles.modalKeepButtonText}>Cancel</Text>
            </Pressable>
            <Pressable
              style={[styles.modalConfirmButton, { backgroundColor: "#1E3A5F" }, (loading || !startTime || !endTime) && styles.disabled]}
              disabled={loading || !startTime || !endTime}
              onPress={() => onSubmit({ startTime, endTime, reason, note: note.trim() || undefined })}
            >
              {loading ? <ActivityIndicator size="small" color="#fff" /> : <Text style={styles.modalConfirmButtonText}>Submit request</Text>}
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

// A manager recorded this shift's hours by hand. That settles a missed
// shift even when the review fields were never closed (shifts adjusted
// before the backend started doing it), so the worker isn't asked to
// request a review for a shift that's already on their timesheet.
function isRecordedByManager(assignment: { manuallyAdjusted?: boolean; checkedInAt?: string; checkedOutAt?: string }) {
  return !!assignment.manuallyAdjusted && !!assignment.checkedInAt && !!assignment.checkedOutAt;
}

// Computes and renders whichever of the 5 missed-shift states applies right
// now (Main/Pending/Approved/Declined/Closed) — a pure function of
// assignment fields + the current time, not separate screens, since a
// resubmission or a deadline passing needs to flip the card in place
// without navigating anywhere.
function MissedShiftCard({
  job,
  assignment,
  onRequestReview,
  onWithdraw,
  withdrawing,
}: {
  job: { title: string };
  assignment: NonNullable<SingleJobResponse["job"]["workerJobDetails"]>;
  onRequestReview: () => void;
  onWithdraw: () => void;
  withdrawing: boolean;
}) {
  const reviewStatus = assignment.missedShiftReviewStatus ?? "none";
  const deadline = assignment.missedShiftReviewDeadline ? new Date(assignment.missedShiftReviewDeadline) : null;
  const recordedByManager = isRecordedByManager(assignment);
  const isClosed = !!deadline && new Date() > deadline && reviewStatus !== "approved" && !recordedByManager;

  if (reviewStatus === "approved" || recordedByManager) {
    const approvedStart = assignment.missedShiftApprovedStartTime
      ?? (assignment.checkedInAt ? formatDate(assignment.checkedInAt, "HH:mm") : undefined);
    const approvedEnd = assignment.missedShiftApprovedEndTime
      ?? (assignment.checkedOutAt ? formatDate(assignment.checkedOutAt, "HH:mm") : undefined);
    const requestedStart = assignment.missedShiftRequestedStartTime;
    const requestedEnd = assignment.missedShiftRequestedEndTime;
    // The worker never sent hours: the manager recorded them directly.
    const neverRequested = !requestedStart;
    const timesChanged = !neverRequested && (approvedStart !== requestedStart || approvedEnd !== requestedEnd);
    const reviewer = assignment.missedShiftReviewedBy
      ?? (typeof assignment.adjustedBy === "object" ? assignment.adjustedBy : null);
    const reviewedAt = assignment.missedShiftReviewedAt ?? assignment.adjustedAt;
    const note = assignment.missedShiftReviewNote || assignment.adjustmentReason;
    return (
      <View style={[styles.missedShiftCard, { backgroundColor: "#ECFDF5", borderColor: "#A7F3D0" }]}>
        <View style={styles.missedShiftCardHeader}>
          <View style={[styles.missedShiftCardIcon, { backgroundColor: "#D1FAE5" }]}>
            <CheckCircle2 size={18} color="#065F46" />
          </View>
          <View style={styles.missedShiftCardHeaderText}>
            <Text style={[styles.missedShiftCardTitle, { color: "#065F46" }]}>
              Hours approved{assignment.approvedMinutes != null ? ` · ${formatDuration(assignment.approvedMinutes)} recorded` : ""}
            </Text>
            <Text style={[styles.missedShiftCardBody, { color: "#065F46" }]}>
              {neverRequested ? "Your manager recorded these hours. " : timesChanged ? "Your manager changed the time. " : ""}These hours are now on your timesheet.
            </Text>
          </View>
        </View>
        <View style={[styles.missedShiftDl, { borderColor: "#A7F3D0" }]}>
          {timesChanged && (
            <View style={[styles.missedShiftDlRow, { borderColor: "#D1FAE5" }]}>
              <Text style={styles.missedShiftDlLabel}>You asked for</Text>
              <Text style={[styles.missedShiftDlValue, styles.missedShiftDlStrike]}>{requestedStart}–{requestedEnd}</Text>
            </View>
          )}
          <View style={[styles.missedShiftDlRow, { borderColor: "#D1FAE5" }]}>
            <Text style={styles.missedShiftDlLabel}>Approved</Text>
            <Text style={styles.missedShiftDlValue}>{approvedStart}–{approvedEnd}</Text>
          </View>
          {!!reviewer && (
            <View style={styles.missedShiftDlRow}>
              <Text style={styles.missedShiftDlLabel}>By</Text>
              <Text style={styles.missedShiftDlValue}>
                {reviewer.fullname}
                {reviewedAt ? ` · ${formatDate(reviewedAt, "ddd D MMM, HH:mm")}` : ""}
              </Text>
            </View>
          )}
        </View>
        {!!note && (
          <Text style={[styles.missedShiftCardBody, { color: "#065F46" }]}>
            <Text style={{ fontWeight: "700" }}>Manager note: </Text>{note}
          </Text>
        )}
      </View>
    );
  }

  if (reviewStatus === "pending") {
    return (
      <View style={[styles.missedShiftCard, { backgroundColor: "#FFFBEB", borderColor: "#FDE68A" }]}>
        <View style={styles.missedShiftCardHeader}>
          <View style={[styles.missedShiftCardIcon, { backgroundColor: "#FEF3C7" }]}>
            <Clock size={18} color="#92400E" />
          </View>
          <View style={styles.missedShiftCardHeaderText}>
            <Text style={[styles.missedShiftCardTitle, { color: "#92400E" }]}>Review requested</Text>
            <Text style={[styles.missedShiftCardBody, { color: "#92400E" }]}>
              Waiting for your manager. You&apos;ll get a notification when they decide.
            </Text>
          </View>
        </View>
        <View style={[styles.missedShiftDl, { borderColor: "#FDE68A" }]}>
          <View style={[styles.missedShiftDlRow, { borderColor: "#FEF3C7" }]}>
            <Text style={styles.missedShiftDlLabel}>Hours</Text>
            <Text style={styles.missedShiftDlValue}>
              {assignment.missedShiftRequestedStartTime}–{assignment.missedShiftRequestedEndTime}
            </Text>
          </View>
          <View style={[styles.missedShiftDlRow, { borderColor: "#FEF3C7" }]}>
            <Text style={styles.missedShiftDlLabel}>Reason</Text>
            <Text style={styles.missedShiftDlValue}>
              {MISSED_SHIFT_REASON_LABELS[assignment.missedShiftReason ?? ""] ?? assignment.missedShiftReason}
            </Text>
          </View>
          {!!assignment.missedShiftRequestedAt && (
            <View style={styles.missedShiftDlRow}>
              <Text style={styles.missedShiftDlLabel}>Sent</Text>
              <Text style={styles.missedShiftDlValue}>{formatDate(assignment.missedShiftRequestedAt, "ddd D MMM, HH:mm")}</Text>
            </View>
          )}
        </View>
        <Pressable
          style={[styles.missedShiftOutlineBtn, { borderColor: "#FDE68A" }, withdrawing && styles.disabled]}
          disabled={withdrawing}
          onPress={onWithdraw}
        >
          {withdrawing
            ? <ActivityIndicator size="small" color="#92400E" />
            : <Text style={[styles.missedShiftOutlineBtnText, { color: "#92400E" }]}>Withdraw request</Text>}
        </Pressable>
      </View>
    );
  }

  if (isClosed) {
    return (
      <View style={[styles.missedShiftCard, { backgroundColor: "#FFFFFF", borderColor: "#E2E8F0" }]}>
        <View style={styles.missedShiftCardHeader}>
          <View style={[styles.missedShiftCardIcon, { backgroundColor: "#F1F5F9" }]}>
            <AlertTriangle size={18} color="#475569" />
          </View>
          <View style={styles.missedShiftCardHeaderText}>
            <Text style={styles.missedShiftCardTitle}>Review window closed</Text>
            <Text style={[styles.missedShiftCardBody, { color: "#475569" }]}>
              {deadline ? `Requests for this shift closed on ${formatDate(deadline, "ddd D MMM, HH:mm")} (48 hours after it ended). ` : ""}
              Contact your manager if you still need it reviewed.
            </Text>
          </View>
        </View>
      </View>
    );
  }

  if (reviewStatus === "declined") {
    return (
      <View style={[styles.missedShiftCard, { backgroundColor: "#FEF2F2", borderColor: "#FECACA" }]}>
        <View style={styles.missedShiftCardHeader}>
          <View style={[styles.missedShiftCardIcon, { backgroundColor: "#FEE2E2" }]}>
            <X size={18} color="#991B1B" />
          </View>
          <View style={styles.missedShiftCardHeaderText}>
            <Text style={[styles.missedShiftCardTitle, { color: "#991B1B" }]}>Request declined</Text>
            <Text style={[styles.missedShiftCardBody, { color: "#991B1B" }]}>No hours were recorded for this shift.</Text>
          </View>
        </View>
        {!!assignment.missedShiftReviewNote && (
          <View style={styles.missedShiftNoteBox}>
            <Text style={styles.missedShiftNoteBoxLabel}>
              MANAGER NOTE{assignment.missedShiftReviewedBy ? ` · ${assignment.missedShiftReviewedBy.fullname.toUpperCase()}` : ""}
            </Text>
            <Text style={styles.missedShiftNoteBoxText}>{assignment.missedShiftReviewNote}</Text>
          </View>
        )}
        <Pressable style={[styles.missedShiftPrimaryBtn, { backgroundColor: "#1E3A5F" }]} onPress={onRequestReview}>
          <Text style={styles.missedShiftPrimaryBtnText}>Send a new request</Text>
        </Pressable>
        {!!deadline && (
          <View style={styles.missedShiftDeadlineRow}>
            <Clock size={13} color="#991B1B" />
            <Text style={[styles.missedShiftDeadlineText, { color: "#991B1B" }]}>
              You can resend until {formatDate(deadline, "ddd D MMM, HH:mm")}
            </Text>
          </View>
        )}
      </View>
    );
  }

  // "none" — the default state right after the shift gets flagged, no
  // request submitted yet.
  return (
    <>
      <View style={styles.missedShiftBanner}>
        <AlertTriangle size={14} color="#B91C1C" />
        <Text style={styles.missedShiftBannerText}>Shift window missed</Text>
      </View>
      <View style={[styles.missedShiftCard, { backgroundColor: "#FFFFFF", borderColor: "#E2E8F0" }]}>
        <Text style={styles.missedShiftCardTitle}>Worked this shift but couldn&apos;t clock in?</Text>
        <Text style={[styles.missedShiftCardBody, { color: "#475569" }]}>
          Send your hours to your manager. Nothing is paid until they approve it.
        </Text>
        <Pressable style={[styles.missedShiftPrimaryBtn, { backgroundColor: "#1E3A5F" }]} onPress={onRequestReview}>
          <Send size={16} color="#FFFFFF" />
          <Text style={styles.missedShiftPrimaryBtnText}>Request review</Text>
        </Pressable>
        {!!deadline && (
          <View style={styles.missedShiftDeadlineBox}>
            <Clock size={14} color="#92400E" />
            <Text style={styles.missedShiftDeadlineBoxText}>
              Request by <Text style={{ fontWeight: "700" }}>{formatDate(deadline, "ddd D MMM, HH:mm")}</Text>
            </Text>
          </View>
        )}
      </View>
    </>
  );
}

export default function JobDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const tabBarClearance = useTabBarClearance();
  const [loadingAction, setLoadingAction] = useState<LoadingAction>(null);
  const [preferredMap, setPreferredMap] = useState<MapService>("google");

  const [showCancelModal, setShowCancelModal] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [isCancelling, setIsCancelling] = useState(false);

  const [showReleaseModal, setShowReleaseModal] = useState(false);
  const [releaseReason, setReleaseReason] = useState("");
  const [isReleasing, setIsReleasing] = useState(false);

  const [showOfferModal, setShowOfferModal] = useState(false);
  const [offerNote, setOfferNote] = useState("");
  const [isOffering, setIsOffering] = useState(false);
  const [isWithdrawingOffer, setIsWithdrawingOffer] = useState(false);

  const { hasFeature } = useCompanyPlan();
  const canRelease = hasFeature("openShifts");

  useEffect(() => {
    SecureStore.getItemAsync(PREFERRED_MAP_STORAGE_KEY).then(saved => {
      if (saved) setPreferredMap(saved as MapService);
    });
  }, []);

  const chooseMapService = (service: MapService) => {
    setPreferredMap(service);
    SecureStore.setItemAsync(PREFERRED_MAP_STORAGE_KEY, service);
  };

  // Show the job straight away from any list that already has it (jobs,
  // Home, schedule, the active shift — all saved offline too), then fetch
  // the full details. If that can't happen (offline) or fails, the saved copy
  // stays on screen with a "may be out of date" notice instead of an error.
  const cachedJob = useMemo(() => (id ? findCachedJob(id) : null), [id]);

  const { data: job, isLoading, isError, fetchStatus, dataUpdatedAt, isRefetching, refetch } = useQuery({
    queryKey: ["job", id],
    queryFn: async () => {
      const { data } = await customFetch.get<SingleJobResponse>(`/workers/${id}`);
      return data.job;
    },
    enabled: !!id,
    initialData: cachedJob?.job,
    initialDataUpdatedAt: cachedJob?.updatedAt,
  });

  const isOffline = fetchStatus === "paused";
  const showingSavedCopy = !!job && (isOffline || isError);

  const { user } = useAuth();
  const { canStart, minutesUntilStart, hasExpired } = useShiftStartGate(job?.date, job?.startTime, job?.endTime, user?.companyTimezone);
  // Shown under the times when the company's timezone isn't the phone's.
  const timezoneInfo = getShiftTimezoneInfo(job?.date, job?.startTime, job?.endTime, user?.companyTimezone);

  const checklistMutation = useMutation({
    mutationFn: ({ itemId, done }: { itemId: string; done: boolean }) => toggleChecklistItem(id!, itemId, done),
  });

  const act = async (status: "accepted" | "declined" | "in-progress") => {
    if (!id) return;

    const action: LoadingAction =
      status === "accepted" ? "accept" : status === "declined" ? "reject" : "start";

    setLoadingAction(action);

    try {
      const result = await changeWorkerJobStaus(
        id,
        status,
        status === "in-progress" && job ? { jobSnapshot: job } : undefined
      );
      if (!result.success) return;

      if (status === "in-progress") {
        if (result.previousAssignmentClosed) {
          // Not "approved" — just closed and handed to the manager, same
          // framing as the push notification (closeAssignmentAutomatically.ts).
          Toast.show({
            type: "info",
            text1: "Previous shift closed",
            text2: "It was sent to your manager for review.",
          });
        }
        router.replace("/(tabs)/clock");
      } else {
        await refetch();
      }
    } finally {
      setLoadingAction(null);
    }
  };

  const confirmCancel = async () => {
    if (!id) return;
    setIsCancelling(true);
    const result = await changeWorkerJobStaus(id, "cancelled", { reason: cancelReason.trim() || undefined });
    setIsCancelling(false);
    if (result.success) {
      setCancelReason("");
      setShowCancelModal(false);
      await refetch();
    }
  };

  const confirmRelease = async () => {
    if (!id) return;
    setIsReleasing(true);
    const result = await changeWorkerJobStaus(id, "cancelled", {
      reason: releaseReason.trim() || undefined,
      release: true,
    });
    setIsReleasing(false);
    if (result.success) {
      setReleaseReason("");
      setShowReleaseModal(false);
      await refetch();
    }
  };

  const assignment = job?.workerJobDetails;
  const isOffered = !!assignment?.giveawayOfferedAt;

  // Missed shift (never clocked in at all) — see markMissedShifts.ts on
  // the backend. missedShiftDetectedAt being set is the actual signal;
  // job.status stays "accepted" the whole time, nothing else moves it.
  const isMissedShift = !!assignment?.missedShiftDetectedAt
    && assignment.missedShiftReviewStatus !== "approved"
    && !isRecordedByManager(assignment);
  const [showMissedShiftRequest, setShowMissedShiftRequest] = useState(false);
  const [isSubmittingMissedShift, setIsSubmittingMissedShift] = useState(false);
  const [isWithdrawingMissedShift, setIsWithdrawingMissedShift] = useState(false);

  const submitMissedShiftRequest = async (input: { startTime: string; endTime: string; reason: string; note?: string }) => {
    if (!id || !assignment) return;
    setIsSubmittingMissedShift(true);
    const ok = await requestMissedShiftReview(id, assignment._id, input);
    setIsSubmittingMissedShift(false);
    if (ok) setShowMissedShiftRequest(false);
  };

  const withdrawMissedShift = async () => {
    if (!id || !assignment) return;
    setIsWithdrawingMissedShift(true);
    await withdrawMissedShiftRequest(id, assignment._id);
    setIsWithdrawingMissedShift(false);
  };

  const confirmOffer = async () => {
    if (!id || !assignment) return;
    setIsOffering(true);
    const ok = await offerShiftGiveaway(id, assignment._id, offerNote.trim() || undefined);
    setIsOffering(false);
    if (ok) {
      setOfferNote("");
      setShowOfferModal(false);
    }
  };

  const withdrawOffer = async () => {
    if (!id || !assignment) return;
    setIsWithdrawingOffer(true);
    await cancelShiftGiveaway(id, assignment._id);
    setIsWithdrawingOffer(false);
  };

  const [isWithdrawingClaim, setIsWithdrawingClaim] = useState(false);

  const confirmWithdrawClaim = () => {
    if (!assignment) return;
    Alert.alert("Withdraw claim?", "You won't be able to claim this shift again.", [
      { text: "Keep claim", style: "cancel" },
      {
        text: "Withdraw",
        style: "destructive",
        onPress: async () => {
          setIsWithdrawingClaim(true);
          const ok = await withdrawOpenShiftClaim(assignment._id);
          setIsWithdrawingClaim(false);
          if (ok) await refetch();
        },
      },
    ]);
  };

  const heroColor = useMemo(() => {
    if (job?.status === "completed") return "#10B981";
    if (job?.status === "declined") return "#64748B";
    return "#1E3A5F";
  }, [job?.status]);

  const infoRows = job
    ? [
      {
        icon: Timer,
        label: "Duration",
        value:
          job.minutes != null
            ? formatDuration(job.minutes)
            : `${job.startTime}–${job.endTime}`,
      },
      {
        icon: MapPin,
        label: "Location",
        value: job.address || job.location,
      },
      {
        icon: CalendarDays,
        label: "Date",
        value: formatShiftDate(job.date),
      },
    ]
    : [];

  const directionsHref = buildMapUrl(preferredMap, {
    lat: job?.coordinates?.lat,
    lng: job?.coordinates?.lng,
    address: job?.address || job?.location,
  });

  // The job's over either way — no reason to keep offering directions to it.
  const showDirections = !!directionsHref && job?.status !== "completed" && job?.status !== "declined";

  const openDirections = () => {
    if (directionsHref) Linking.openURL(directionsHref);
  };

  // A missed shift overrides the normal status badge — the assignment's
  // own `status` never actually moves off "accepted" for this case (see
  // markMissedShifts.ts), so the badge has to be driven by the
  // missed-shift fields instead, independent of statusStyle below.
  const missedShiftBadge =
    assignment?.missedShiftReviewStatus === "pending" ? { label: "In review", bg: "#FEF3C7", text: "#92400E" } :
      isMissedShift ? { label: "Missed", bg: "#FEE2E2", text: "#B91C1C" } :
        null;

  const statusStyle =
    STATUS_STYLES[(job?.status as keyof typeof STATUS_STYLES) ?? "pending"] ??
    STATUS_STYLES.pending;

  const showSiteSnapshot =
    !!job?.siteSnapshot &&
    !!(job.siteSnapshot.contact?.name || job.siteSnapshot.accessInstructions || job.siteSnapshot.parkingInstructions);

  return (
    <SafeAreaView style={styles.screen} edges={["top"]}>
      <Stack.Screen options={{ headerShown: false }} />

      {isLoading && !job ? (
        <View style={styles.centered}>
          <ActivityIndicator size="large" color="#1E3A5F" />
        </View>
      ) : !job ? (
        // Only when there's no saved copy anywhere — otherwise the job shows.
        <View style={styles.centered}>
          <Text style={styles.emptyText}>
            {isOffline ? "You're offline and this job hasn't been saved yet." : "Couldn't load this job."}
          </Text>
          <Pressable style={styles.retryButton} onPress={() => { refetch() }}>
            <Text style={styles.retryButtonText}>Try again</Text>
          </Pressable>
        </View>
      ) : (
        <ScrollView contentContainerStyle={[styles.content, { paddingBottom: tabBarClearance }]} showsVerticalScrollIndicator={false}>
          <Pressable style={styles.backButton} onPress={() => router.back()}>
            <ChevronLeft size={17} color="#64748B" />
            <Text style={styles.backText}>Back</Text>
          </Pressable>

          {showingSavedCopy && (
            <View style={styles.staleBanner}>
              <View style={styles.flex1}>
                <Text style={styles.staleTitle}>
                  {isOffline ? "You're offline" : "Couldn't refresh this job"}
                </Text>
                <Text style={styles.staleText}>
                  Showing saved info{dataUpdatedAt ? ` from ${dayjs(dataUpdatedAt).format("D MMM, HH:mm")}` : ""} — it may have changed since.
                </Text>
              </View>
              {!isOffline && (
                <Pressable
                  style={[styles.staleRetry, isRefetching && styles.disabled]}
                  disabled={isRefetching}
                  onPress={() => { refetch() }}
                >
                  <Text style={styles.staleRetryText}>{isRefetching ? "Trying…" : "Try again"}</Text>
                </Pressable>
              )}
            </View>
          )}

          <View style={styles.heroCard}>
            <View style={[styles.heroTop, { backgroundColor: heroColor }]}>
              <View style={styles.heroHeaderRow}>
                <View style={styles.heroTitleWrap}>
                  {!!job?.client?.name && (
                    <Text style={styles.clientName}>{job.client.name.toUpperCase()}</Text>
                  )}
                  <Text style={styles.heroTitle}>{job.title}</Text>
                </View>

                <View style={[styles.statusBadge, { backgroundColor: missedShiftBadge?.bg ?? statusStyle.bg }]}>
                  <Text style={[styles.statusBadgeText, { color: missedShiftBadge?.text ?? statusStyle.text }]}>
                    {missedShiftBadge?.label ?? job.status}
                  </Text>
                </View>
              </View>

              <View style={styles.timeRow}>
                <View style={styles.timePill}>
                  <Clock size={13} color="#CBD5E1" />
                  <Text style={styles.timeText}>{job.startTime}</Text>
                </View>

                <View style={styles.timeDivider} />

                <View style={styles.timePill}>
                  <Clock size={13} color="#CBD5E1" />
                  <Text style={styles.timeText}>{job.endTime}</Text>
                </View>

                {!!job.priority && (
                  <View style={styles.priorityBadge}>
                    <Text style={styles.priorityText}>{job.priority}</Text>
                  </View>
                )}
              </View>

              {!!timezoneInfo && (
                <Text style={styles.timezoneNote}>
                  {timezoneInfo.zoneLabel} · {timezoneInfo.localStart}–{timezoneInfo.localEnd} your time
                </Text>
              )}
            </View>

            <View style={styles.infoList}>
              {infoRows.map((row, index) => {
                const Icon = row.icon;
                return (
                  <View
                    key={row.label}
                    style={[styles.infoRow, index < infoRows.length - 1 && styles.infoRowBorder]}
                  >
                    <View style={styles.infoIcon}>
                      <Icon size={15} color="#64748B" />
                    </View>
                    <View style={styles.infoTextWrap}>
                      <Text style={styles.infoLabel}>{row.label.toUpperCase()}</Text>
                      <Text style={styles.infoValue} numberOfLines={1}>
                        {row.value || "—"}
                      </Text>
                    </View>
                  </View>
                );
              })}
            </View>
          </View>

          {!!assignment?.missedShiftDetectedAt && (
            <MissedShiftCard
              job={job}
              assignment={assignment}
              onRequestReview={() => setShowMissedShiftRequest(true)}
              onWithdraw={withdrawMissedShift}
              withdrawing={isWithdrawingMissedShift}
            />
          )}

          {!!job.task?.trim() && (
            <View style={styles.taskCard}>
              <View style={styles.noteHeader}>
                <ListChecks size={15} color="#1D4ED8" />
                <Text style={styles.taskTitle}>TODAY'S TASK</Text>
              </View>
              <Text style={styles.taskBody}>{job.task.trim()}</Text>
            </View>
          )}

          {!!job.description && (
            <View style={styles.noteCard}>
              <View style={styles.noteHeader}>
                <AlertCircle size={15} color="#D97706" />
                <Text style={styles.noteTitle}>MANAGER NOTE</Text>
              </View>
              <Text style={styles.noteBody}>{job.description}</Text>
            </View>
          )}

          {!!job.instructions && (
            <View style={styles.instructionsCard}>
              <Text style={styles.instructionsTitle}>INSTRUCTIONS</Text>
              <Text style={styles.instructionsBody}>{job.instructions}</Text>
            </View>
          )}

          {!!job.checklist && job.checklist.length > 0 && (
            <View style={styles.instructionsCard}>
              <View style={styles.checklistHeader}>
                <ListChecks size={13} color="#64748B" />
                <Text style={styles.instructionsTitle}>
                  CHECKLIST · {job.checklist.filter(i => i.done).length}/{job.checklist.length}
                </Text>
              </View>
              {job.checklist.map((item, i) => (
                <Pressable
                  key={item._id ?? i}
                  disabled={!item._id || checklistMutation.isPending}
                  onPress={() => item._id && checklistMutation.mutate({ itemId: item._id, done: !item.done })}
                  style={styles.checklistRow}
                >
                  {item.done ? (
                    <CheckCircle2 size={18} color="#059669" />
                  ) : (
                    <Circle size={18} color="#CBD5E1" />
                  )}
                  <Text style={[styles.checklistText, item.done && styles.checklistTextDone]}>{item.text}</Text>
                </Pressable>
              ))}
            </View>
          )}

          {!!job.attachment && (
            <Pressable style={styles.attachmentCard} onPress={() => Linking.openURL(job.attachment!.url)}>
              <Paperclip size={15} color="#64748B" />
              <View style={styles.flex1}>
                <Text style={styles.attachmentLabel}>ATTACHMENT</Text>
                <Text style={styles.attachmentFilename} numberOfLines={1}>
                  {job.attachment.filename}
                </Text>
              </View>
            </Pressable>
          )}

          {showSiteSnapshot && (
            <View style={styles.siteCard}>
              {job.siteSnapshot?.contact?.name && (
                <View>
                  <Text style={styles.siteLabel}>SITE CONTACT</Text>
                  <Text style={styles.siteContactName}>{job.siteSnapshot.contact.name}</Text>
                  {job.siteSnapshot.contact.phone && (
                    <Pressable onPress={() => Linking.openURL(`tel:${job.siteSnapshot!.contact!.phone}`)}>
                      <Text style={styles.siteContactPhone}>{job.siteSnapshot.contact.phone}</Text>
                    </Pressable>
                  )}
                </View>
              )}
              {job.siteSnapshot?.accessInstructions && (
                <View>
                  <Text style={styles.siteLabel}>ACCESS INSTRUCTIONS</Text>
                  <Text style={styles.siteBody}>{job.siteSnapshot.accessInstructions}</Text>
                </View>
              )}
              {job.siteSnapshot?.parkingInstructions && (
                <View>
                  <Text style={styles.siteLabel}>PARKING</Text>
                  <Text style={styles.siteBody}>{job.siteSnapshot.parkingInstructions}</Text>
                </View>
              )}
            </View>
          )}

          {job.status === "completed" && (
            <View style={styles.completedCard}>
              <View style={styles.completedIcon}>
                <CheckCircle2 size={17} color="#059669" />
              </View>
              <View style={styles.flex1}>
                <Text style={styles.completedTitle}>Shift completed</Text>
                <Text style={styles.completedBody}>
                  Your hours have been recorded and sent to your manager.
                </Text>
              </View>
            </View>
          )}

          {job.status === "declined" && (
            <View style={styles.declinedCard}>
              <View style={styles.declinedIcon}>
                <X size={17} color="#64748B" />
              </View>
              <View style={styles.flex1}>
                <Text style={styles.declinedTitle}>You declined this shift</Text>
                <Text style={styles.declinedBody}>This job is no longer assigned to you.</Text>
              </View>
            </View>
          )}

          {job.status === "cancelled" && (
            <View style={styles.declinedCard}>
              <View style={styles.declinedIcon}>
                <X size={17} color="#64748B" />
              </View>
              <View style={styles.flex1}>
                <Text style={styles.declinedTitle}>You cancelled this shift</Text>
                <Text style={styles.declinedBody}>This job is no longer assigned to you.</Text>
              </View>
            </View>
          )}

          {job.status === "pending" && assignment?.pendingApproval && (
            <View style={styles.approvalCard}>
              <View style={styles.flex1}>
                <Text style={styles.approvalTitle}>Awaiting manager approval</Text>
                <Text style={styles.approvalBody}>
                  You claimed this shift. Your manager will approve or decline it, and you&apos;ll be notified either way.
                </Text>
              </View>
              <Pressable
                style={[styles.approvalWithdrawButton, isWithdrawingClaim && styles.disabled]}
                disabled={isWithdrawingClaim}
                onPress={confirmWithdrawClaim}
              >
                {isWithdrawingClaim ? (
                  <ActivityIndicator size="small" color="#92400E" />
                ) : (
                  <Text style={styles.approvalWithdrawText}>Withdraw</Text>
                )}
              </Pressable>
            </View>
          )}

          {job.status === "pending" && !assignment?.pendingApproval && (
            <View style={styles.actionRow}>
              <Pressable
                disabled={loadingAction !== null}
                onPress={() => act("declined")}
                style={[styles.declineButton, loadingAction !== null && styles.disabled]}
              >
                {loadingAction === "reject" ? (
                  <ActivityIndicator size="small" color="#64748B" />
                ) : (
                  <>
                    <X size={15} color="#64748B" />
                    <Text style={styles.declineButtonText}>Decline</Text>
                  </>
                )}
              </Pressable>

              <Pressable
                disabled={loadingAction !== null}
                onPress={() => act("accepted")}
                style={[styles.acceptButton, loadingAction !== null && styles.disabled]}
              >
                {loadingAction === "accept" ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <>
                    <Check size={15} color="#FFFFFF" />
                    <Text style={styles.acceptButtonText}>Accept</Text>
                  </>
                )}
              </Pressable>
            </View>
          )}

          {job.status === "in-progress" && (
            <Pressable style={styles.liveButton} onPress={() => router.push("/(tabs)/clock")}>
              <Dot size={34} color="#4ADE80" />
              <Text style={styles.liveButtonText}>Job Live</Text>
            </Pressable>
          )}

          {job.status === "accepted" && (
            canStart ? (
              <Pressable
                disabled={loadingAction !== null}
                onPress={() => act("in-progress")}
                style={[styles.startButton, loadingAction !== null && styles.disabled]}
              >
                {loadingAction === "start" ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <>
                    <Timer size={15} color="#FFFFFF" />
                    <Text style={styles.startButtonText}>Start Working Job</Text>
                  </>
                )}
              </Pressable>
            ) : (
              <View style={styles.waitBox}>
                <Timer size={14} color={hasExpired ? "#B91C1C" : "#94A3B8"} />
                <Text style={[styles.waitText, hasExpired && styles.waitTextExpired]}>
                  {hasExpired ? "Shift window missed" : `Starts in ${formatTimeUntil(minutesUntilStart ?? 0)}`}
                </Text>
              </View>
            )
          )}

          {job.status === "accepted" && isOffered && (
            <View style={styles.offerCard}>
              <View style={styles.flex1}>
                <Text style={styles.offerTitle}>
                  {assignment?.giveawayTakenBy ? "Someone wants this shift" : "Offered to other workers"}
                </Text>
                <Text style={styles.offerBody}>
                  {assignment?.giveawayTakenBy
                    ? "A colleague has asked to take it. It stays yours until your manager approves the handover."
                    : "It's still yours until someone takes it. Keep planning to work it until then."}
                </Text>
              </View>
              {!assignment?.giveawayTakenBy && (
                <Pressable
                  style={[styles.offerWithdrawButton, isWithdrawingOffer && styles.disabled]}
                  disabled={isWithdrawingOffer}
                  onPress={withdrawOffer}
                >
                  {isWithdrawingOffer ? (
                    <ActivityIndicator size="small" color="#6D28D9" />
                  ) : (
                    <Text style={styles.offerWithdrawText}>Take back</Text>
                  )}
                </Pressable>
              )}
            </View>
          )}

          {job.status === "accepted" && !hasExpired && canRelease && !isOffered && (
            <Pressable style={styles.offerButton} onPress={() => setShowOfferModal(true)}>
              <Text style={styles.offerButtonText}>Offer to Others</Text>
            </Pressable>
          )}

          {job.status === "accepted" && !hasExpired && canRelease && (
            <Pressable style={styles.releaseButton} onPress={() => setShowReleaseModal(true)}>
              <Text style={styles.releaseButtonText}>Release Shift</Text>
            </Pressable>
          )}

          {job.status === "accepted" && !hasExpired && (
            <Pressable style={styles.cancelShiftButton} onPress={() => setShowCancelModal(true)}>
              <Text style={styles.cancelShiftButtonText}>Cancel Shift</Text>
            </Pressable>
          )}

          {showDirections && (
            <View style={styles.directionsWrap}>
              <Pressable style={styles.directionsButton} onPress={openDirections}>
                <Navigation size={16} color="#64748B" />
                <Text style={styles.directionsText}>
                  Get Directions via {MAP_SERVICES.find(s => s.id === preferredMap)?.label}
                </Text>
              </Pressable>

              <View style={styles.mapServiceRow}>
                {AVAILABLE_MAP_SERVICES.map(service => (
                  <Pressable
                    key={service.id}
                    onPress={() => chooseMapService(service.id)}
                    style={[styles.mapServiceChip, preferredMap === service.id && styles.mapServiceChipActive]}
                  >
                    <Text
                      style={[
                        styles.mapServiceChipText,
                        preferredMap === service.id && styles.mapServiceChipTextActive,
                      ]}
                    >
                      {service.label}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </View>
          )}
        </ScrollView>
      )}

      {job && (
        <>
          <ReasonSheet
            visible={showCancelModal}
            title="Cancel shift"
            description="If you can no longer work this shift, you can cancel it here. Your manager will be notified."
            noteBox={{
              icon: <AlertTriangle size={16} color="#D97706" style={{ marginTop: 1 }} />,
              text: "Cancelling this shift will remove you from the assignment. Your manager will be notified and may need to find a replacement.",
              bg: "#FFFBEB",
              border: "#FDE68A",
              color: "#92400E",
            }}
            reason={cancelReason}
            onReasonChange={setCancelReason}
            confirmLabel="Cancel shift"
            confirmColor="#E11D48"
            loading={isCancelling}
            onCancel={() => setShowCancelModal(false)}
            onConfirm={confirmCancel}
          />

          <ReasonSheet
            visible={showReleaseModal}
            title="Release shift"
            description="Can't work this shift? Release it and it goes straight into open shifts for another worker to pick up — no need to wait on your manager."
            noteBox={{
              icon: <RefreshCw size={16} color="#2563EB" style={{ marginTop: 1 }} />,
              text: "You'll be removed from this shift and it becomes an open shift for any eligible worker to claim. Your manager is notified either way.",
              bg: "#EFF6FF",
              border: "#BFDBFE",
              color: "#1E40AF",
            }}
            reason={releaseReason}
            onReasonChange={setReleaseReason}
            confirmLabel="Release shift"
            confirmColor="#1E3A5F"
            loading={isReleasing}
            onCancel={() => setShowReleaseModal(false)}
            onConfirm={confirmRelease}
          />

          <ReasonSheet
            visible={showOfferModal}
            title="Offer shift to others"
            description="Put this shift up for any other worker to take. Unlike releasing it, you stay on the shift until someone actually picks it up."
            noteBox={{
              icon: <RefreshCw size={16} color="#6D28D9" style={{ marginTop: 1 }} />,
              text: "Other workers will see it in Open Shifts. If your manager approves shift claims, the handover happens once they approve it.",
              bg: "#F5F3FF",
              border: "#DDD6FE",
              color: "#5B21B6",
            }}
            reason={offerNote}
            onReasonChange={setOfferNote}
            confirmLabel="Offer shift"
            confirmColor="#6D28D9"
            loading={isOffering}
            onCancel={() => setShowOfferModal(false)}
            onConfirm={confirmOffer}
          />

          <MissedShiftRequestModal
            visible={showMissedShiftRequest}
            job={job}
            loading={isSubmittingMissedShift}
            onCancel={() => setShowMissedShiftRequest(false)}
            onSubmit={submitMissedShiftRequest}
          />
        </>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#F5F5F5" },
  centered: { flex: 1, alignItems: "center", justifyContent: "center", gap: 12, padding: 24 },
  content: { padding: 16, paddingBottom: 32, gap: 16 },
  backButton: { flexDirection: "row", alignItems: "center", alignSelf: "flex-start", gap: 3 },
  backText: { color: "#64748B", fontSize: 14, fontWeight: "600" },
  heroCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 18,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    overflow: "hidden",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 5,
    elevation: 2,
  },
  heroTop: { padding: 20 },
  heroHeaderRow: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 12 },
  heroTitleWrap: { flex: 1 },
  clientName: { color: "rgba(255,255,255,0.52)", fontSize: 10, fontWeight: "700", letterSpacing: 1.3, marginBottom: 6 },
  heroTitle: { color: "#FFFFFF", fontSize: 17, lineHeight: 23, fontWeight: "800" },
  statusBadge: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999 },
  statusBadgeText: { fontSize: 10, fontWeight: "800", textTransform: "capitalize" },
  timeRow: { marginTop: 18, flexDirection: "row", alignItems: "center", gap: 10, flexWrap: "wrap" },
  timePill: { flexDirection: "row", alignItems: "center", gap: 7, paddingHorizontal: 11, paddingVertical: 8, borderRadius: 12, backgroundColor: "rgba(255,255,255,0.10)" },
  timeText: { color: "#FFFFFF", fontSize: 14, fontWeight: "800" },
  timezoneNote: { marginTop: 10, color: "#BFDBFE", fontSize: 12, fontWeight: "600" },
  timeDivider: { width: 24, height: 1, backgroundColor: "rgba(255,255,255,0.22)" },
  priorityBadge: { paddingHorizontal: 9, paddingVertical: 5, borderRadius: 999, backgroundColor: "rgba(255,255,255,0.14)" },
  priorityText: { color: "#FFFFFF", fontSize: 10, fontWeight: "700", textTransform: "capitalize" },
  infoList: { paddingHorizontal: 16 },
  infoRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 13 },
  infoRowBorder: { borderBottomWidth: 1, borderBottomColor: "#F1F5F9" },
  infoIcon: { width: 34, height: 34, borderRadius: 12, backgroundColor: "#F8FAFC", borderWidth: 1, borderColor: "#F1F5F9", alignItems: "center", justifyContent: "center" },
  infoTextWrap: { flex: 1 },
  infoLabel: { fontSize: 10, color: "#94A3B8", fontWeight: "700", letterSpacing: 0.5 },
  infoValue: { marginTop: 2, fontSize: 14, color: "#1E293B", fontWeight: "600" },
  taskCard: { padding: 16, borderRadius: 16, backgroundColor: "#EFF6FF", borderWidth: 1, borderColor: "#BFDBFE" },
  taskTitle: { color: "#1D4ED8", fontSize: 12, fontWeight: "800", letterSpacing: 0.5 },
  taskBody: { color: "#0F172A", fontSize: 16, lineHeight: 22, fontWeight: "700" },
  noteCard: { padding: 16, borderRadius: 16, backgroundColor: "#FFFBEB", borderWidth: 1, borderColor: "#FDE68A" },
  noteHeader: { flexDirection: "row", alignItems: "center", gap: 7, marginBottom: 8 },
  noteTitle: { color: "#92400E", fontSize: 12, fontWeight: "800", letterSpacing: 0.5 },
  noteBody: { color: "#92400E", fontSize: 14, lineHeight: 20 },
  instructionsCard: { padding: 16, borderRadius: 16, backgroundColor: "#FFFFFF", borderWidth: 1, borderColor: "#E2E8F0" },
  instructionsTitle: { color: "#94A3B8", fontSize: 11, fontWeight: "800", letterSpacing: 0.5, marginBottom: 7 },
  instructionsBody: { color: "#334155", fontSize: 14, lineHeight: 20 },
  checklistHeader: { flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 2 },
  checklistRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 8 },
  checklistText: { flex: 1, color: "#334155", fontSize: 14 },
  checklistTextDone: { color: "#94A3B8", textDecorationLine: "line-through" },
  attachmentCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 16,
    borderRadius: 16,
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  attachmentLabel: { fontSize: 10, color: "#94A3B8", fontWeight: "700", letterSpacing: 0.5 },
  attachmentFilename: { marginTop: 2, fontSize: 14, color: "#1E293B", fontWeight: "600", textDecorationLine: "underline" },
  siteCard: {
    padding: 16,
    borderRadius: 16,
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#E2E8F0",
    gap: 12,
  },
  siteLabel: { fontSize: 10, color: "#94A3B8", fontWeight: "700", letterSpacing: 0.5, marginBottom: 4 },
  siteContactName: { fontSize: 14, color: "#1E293B", fontWeight: "600" },
  siteContactPhone: { marginTop: 2, fontSize: 12, color: "#64748B" },
  siteBody: { fontSize: 14, color: "#334155", lineHeight: 20 },
  completedCard: { backgroundColor: "#ECFDF5", borderWidth: 1, borderColor: "#A7F3D0", borderRadius: 16, padding: 16, flexDirection: "row", alignItems: "center", gap: 12 },
  completedIcon: { width: 34, height: 34, borderRadius: 999, backgroundColor: "#D1FAE5", alignItems: "center", justifyContent: "center" },
  completedTitle: { color: "#065F46", fontWeight: "800", fontSize: 14 },
  completedBody: { marginTop: 3, color: "#047857", fontSize: 12, lineHeight: 17 },
  declinedCard: { backgroundColor: "#F8FAFC", borderWidth: 1, borderColor: "#E2E8F0", borderRadius: 16, padding: 16, flexDirection: "row", alignItems: "center", gap: 12 },
  declinedIcon: { width: 34, height: 34, borderRadius: 999, backgroundColor: "#F1F5F9", alignItems: "center", justifyContent: "center" },
  declinedTitle: { color: "#334155", fontWeight: "800", fontSize: 14 },
  declinedBody: { marginTop: 3, color: "#64748B", fontSize: 12 },
  actionRow: { flexDirection: "row", gap: 10 },
  declineButton: { flex: 1, height: 46, borderRadius: 12, borderWidth: 1, borderColor: "#E2E8F0", backgroundColor: "#F8FAFC", alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 7 },
  declineButtonText: { color: "#64748B", fontSize: 14, fontWeight: "700" },
  acceptButton: { flex: 1, height: 46, borderRadius: 12, backgroundColor: "#10B981", alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 7 },
  acceptButtonText: { color: "#FFFFFF", fontSize: 14, fontWeight: "800" },
  startButton: { height: 46, borderRadius: 12, backgroundColor: "#1B7B3D", alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 8 },
  startButtonText: { color: "#FFFFFF", fontSize: 14, fontWeight: "800" },
  waitBox: { height: 46, borderRadius: 12, backgroundColor: "#F8FAFC", alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 8 },
  waitText: { fontSize: 13, fontWeight: "600", color: "#64748B" },
  waitTextExpired: { color: "#B91C1C" },
  liveButton: { height: 46, borderRadius: 12, backgroundColor: "#1E3A5F", alignItems: "center", justifyContent: "center", flexDirection: "row" },
  liveButtonText: { color: "#FFFFFF", fontSize: 14, fontWeight: "800", marginLeft: -7 },
  approvalCard: { flexDirection: "row", alignItems: "center", gap: 12, padding: 14, borderRadius: 14, borderWidth: 1, borderColor: "#FDE68A", backgroundColor: "#FFFBEB" },
  approvalTitle: { color: "#92400E", fontSize: 14, fontWeight: "700" },
  approvalBody: { color: "#A16207", fontSize: 12, marginTop: 2, lineHeight: 17 },
  approvalWithdrawButton: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, backgroundColor: "#FFFFFF", borderWidth: 1, borderColor: "#FDE68A", minWidth: 84, alignItems: "center" },
  approvalWithdrawText: { color: "#92400E", fontSize: 13, fontWeight: "700" },
  offerButton: { height: 42, borderRadius: 12, borderWidth: 1, borderColor: "#DDD6FE", backgroundColor: "#F5F3FF", alignItems: "center", justifyContent: "center" },
  offerButtonText: { color: "#6D28D9", fontSize: 14, fontWeight: "700" },
  offerCard: { flexDirection: "row", alignItems: "center", gap: 12, padding: 14, borderRadius: 14, borderWidth: 1, borderColor: "#DDD6FE", backgroundColor: "#F5F3FF" },
  offerTitle: { color: "#5B21B6", fontSize: 14, fontWeight: "700" },
  offerBody: { color: "#6D28D9", fontSize: 12, marginTop: 2, lineHeight: 17 },
  offerWithdrawButton: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, backgroundColor: "#FFFFFF", borderWidth: 1, borderColor: "#DDD6FE", minWidth: 84, alignItems: "center" },
  offerWithdrawText: { color: "#6D28D9", fontSize: 13, fontWeight: "700" },
  releaseButton: { height: 42, borderRadius: 12, borderWidth: 1, borderColor: "#BFDBFE", backgroundColor: "#EFF6FF", alignItems: "center", justifyContent: "center" },
  releaseButtonText: { color: "#1D4ED8", fontSize: 14, fontWeight: "700" },
  cancelShiftButton: { height: 42, borderRadius: 12, borderWidth: 1, borderColor: "#FDE68A", backgroundColor: "#FFFBEB", alignItems: "center", justifyContent: "center" },
  cancelShiftButtonText: { color: "#92400E", fontSize: 14, fontWeight: "700" },
  directionsWrap: { gap: 8 },
  directionsButton: { height: 46, borderRadius: 12, backgroundColor: "#F1F5F9", alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 8 },
  directionsText: { color: "#334155", fontSize: 14, fontWeight: "700" },
  mapServiceRow: { flexDirection: "row", justifyContent: "center", gap: 6 },
  mapServiceChip: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999 },
  mapServiceChipActive: { backgroundColor: "#1E293B" },
  mapServiceChipText: { fontSize: 12, fontWeight: "600", color: "#94A3B8" },
  mapServiceChipTextActive: { color: "#FFFFFF" },
  retryButton: { paddingHorizontal: 16, paddingVertical: 10, borderRadius: 10, backgroundColor: "#1E3A5F" },
  retryButtonText: { color: "#FFFFFF", fontSize: 13, fontWeight: "700" },
  staleBanner: { flexDirection: "row", alignItems: "center", gap: 10, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: "#FDE68A", backgroundColor: "#FFFBEB" },
  staleTitle: { fontSize: 13, fontWeight: "700", color: "#92400E" },
  staleText: { fontSize: 12, color: "#A16207", marginTop: 2, lineHeight: 17 },
  staleRetry: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, backgroundColor: "#FFFFFF", borderWidth: 1, borderColor: "#FDE68A" },
  staleRetryText: { fontSize: 12, fontWeight: "700", color: "#92400E" },
  emptyText: { color: "#94A3B8", fontSize: 14 },
  disabled: { opacity: 0.55 },
  flex1: { flex: 1 },

  // Cancel / Release modals
  modalBackdrop: { flex: 1, backgroundColor: "rgba(15,23,42,0.4)", justifyContent: "flex-end" },
  modalSheet: { backgroundColor: "#FFFFFF", borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, gap: 4 },
  modalTitle: { fontSize: 16, fontWeight: "700", color: "#0F172A" },
  modalSubtitle: { marginTop: 4, fontSize: 13, color: "#64748B", lineHeight: 18 },
  modalLabel: { marginTop: 16, fontSize: 13, fontWeight: "600", color: "#0F172A" },
  modalLabelOptional: { fontWeight: "400", color: "#94A3B8" },
  modalTextarea: {
    marginTop: 8,
    minHeight: 90,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
    color: "#0F172A",
    textAlignVertical: "top",
  },
  modalCharCount: { marginTop: 4, fontSize: 11, color: "#94A3B8", textAlign: "right" },
  noteBox: { marginTop: 12, flexDirection: "row", alignItems: "flex-start", gap: 8, borderWidth: 1, borderRadius: 12, padding: 12 },
  noteBoxText: { flex: 1, fontSize: 12, lineHeight: 17 },
  modalActions: { marginTop: 16, flexDirection: "row", gap: 10 },
  modalKeepButton: { flex: 1, height: 44, borderRadius: 12, borderWidth: 1, borderColor: "#E2E8F0", alignItems: "center", justifyContent: "center" },
  modalKeepButtonText: { fontSize: 13, fontWeight: "700", color: "#0F172A" },
  modalConfirmButton: { flex: 1, height: 44, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  modalConfirmButtonText: { fontSize: 13, fontWeight: "700", color: "#FFFFFF" },

  // ── Missed shift ──────────────────────────────────────────────────────
  missedShiftBanner: {
    height: 46, borderRadius: 12, backgroundColor: "#FEF2F2",
    flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8,
  },
  missedShiftBannerText: { color: "#B91C1C", fontSize: 13, fontWeight: "600" },
  missedShiftCard: { padding: 16, borderRadius: 16, borderWidth: 1, gap: 12 },
  missedShiftCardHeader: { flexDirection: "row", gap: 12, alignItems: "flex-start" },
  missedShiftCardIcon: { width: 36, height: 36, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  missedShiftCardHeaderText: { flex: 1, gap: 3 },
  missedShiftCardTitle: { fontSize: 14, fontWeight: "700", color: "#0F172A" },
  missedShiftCardBody: { fontSize: 12, lineHeight: 17, color: "#0F172A" },
  missedShiftDl: { backgroundColor: "#FFFFFF", borderWidth: 1, borderRadius: 12, paddingHorizontal: 12 },
  missedShiftDlRow: {
    flexDirection: "row", justifyContent: "space-between", alignItems: "center",
    paddingVertical: 8, borderBottomWidth: 1,
  },
  missedShiftDlLabel: { fontSize: 13, color: "#64748B" },
  missedShiftDlValue: { fontSize: 13, fontWeight: "700", color: "#0F172A" },
  missedShiftDlStrike: { fontWeight: "600", color: "#64748B", textDecorationLine: "line-through" },
  missedShiftOutlineBtn: {
    height: 42, borderRadius: 12, borderWidth: 1, backgroundColor: "#FFFFFF",
    alignItems: "center", justifyContent: "center",
  },
  missedShiftOutlineBtnText: { fontSize: 14, fontWeight: "700" },
  missedShiftPrimaryBtn: {
    height: 46, borderRadius: 12, flexDirection: "row", alignItems: "center",
    justifyContent: "center", gap: 8,
  },
  missedShiftPrimaryBtnText: { color: "#FFFFFF", fontSize: 14, fontWeight: "800" },
  missedShiftDeadlineBox: {
    flexDirection: "row", alignItems: "center", gap: 6, fontSize: 12,
    color: "#92400E", backgroundColor: "#FFFBEB", borderWidth: 1, borderColor: "#FDE68A",
    borderRadius: 10, paddingHorizontal: 10, paddingVertical: 8,
  },
  missedShiftDeadlineBoxText: { fontSize: 12, color: "#92400E", flexShrink: 1 },
  missedShiftDeadlineRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  missedShiftDeadlineText: { fontSize: 12 },
  missedShiftNoteBox: {
    backgroundColor: "#FFFFFF", borderWidth: 1, borderColor: "#FECACA", borderRadius: 12,
    paddingHorizontal: 12, paddingVertical: 10, gap: 4,
  },
  missedShiftNoteBoxLabel: { fontSize: 11, fontWeight: "700", letterSpacing: 0.5, color: "#64748B" },
  missedShiftNoteBoxText: { fontSize: 13, lineHeight: 18, color: "#0F172A" },
  missedShiftTimeRow: { flexDirection: "row", gap: 12, marginTop: 14 },
  missedShiftTimeField: { flex: 1, gap: 6 },
  missedShiftTimeInput: {
    height: 46, borderWidth: 1, borderColor: "#E2E8F0", borderRadius: 12,
    paddingHorizontal: 12, fontSize: 16, fontWeight: "700", color: "#0F172A", backgroundColor: "#F8FAFC",
  },
  missedShiftHint: { marginTop: -4, fontSize: 12, color: "#64748B" },
  missedShiftReasonRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 8 },
  missedShiftChip: {
    height: 36, paddingHorizontal: 14, borderRadius: 999, borderWidth: 1,
    borderColor: "#E2E8F0", backgroundColor: "#FFFFFF", alignItems: "center", justifyContent: "center",
  },
  missedShiftChipActive: { borderColor: "#1E3A5F", backgroundColor: "#1E3A5F" },
  missedShiftChipText: { fontSize: 13, fontWeight: "600", color: "#334155" },
  missedShiftChipTextActive: { color: "#FFFFFF" },
});
