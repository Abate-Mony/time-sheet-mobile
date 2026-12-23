import { formatSecondsAsDuration } from "@/utils/date";
import dayjs from "dayjs";
import { AlertTriangle, Clock3, Coffee, Square, X } from "lucide-react-native";
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

const LONG_SHIFT_SECONDS = 12 * 60 * 60;

type FinishShiftSheetProps = {
  visible: boolean;
  jobTitle: string;
  checkedInAt: string;
  scheduledEnd?: string;
  workedSeconds: number;
  breakSeconds: number;
  breaksTaken: number;
  onBreak: boolean;
  onCancel: () => void;
  onConfirm: () => void;
};

export function FinishShiftSheet({
  visible,
  jobTitle,
  checkedInAt,
  scheduledEnd,
  workedSeconds,
  breakSeconds,
  breaksTaken,
  onBreak,
  onCancel,
  onConfirm,
}: FinishShiftSheetProps) {
  const insets = useSafeAreaInsets();
  const clockIn = dayjs(checkedInAt);
  const isLong = workedSeconds >= LONG_SHIFT_SECONDS;

  const breakLabel =
    breaksTaken > 0
      ? `${breaksTaken} ${breaksTaken === 1 ? "break" : "breaks"} · ${formatSecondsAsDuration(breakSeconds)}`
      : "No breaks";

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onCancel}
    >
      <View style={styles.overlay}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onCancel}
          accessibilityRole="button"
          accessibilityLabel="Keep working and close this sheet"
        />

        <View style={styles.sheet}>
          <View style={styles.handle} />

          <ScrollView
            style={styles.scrollArea}
            contentContainerStyle={styles.content}
            showsVerticalScrollIndicator={false}
            bounces={false}
          >
            <View style={styles.header}>
              <View style={styles.headerIcon}>
                <Clock3 size={21} color="#1E3A5F" />
              </View>

              <Pressable
                onPress={onCancel}
                style={styles.closeButton}
                accessibilityRole="button"
                accessibilityLabel="Close"
                hitSlop={8}
              >
                <X size={20} color="#64748B" />
              </Pressable>
            </View>

            <Text style={styles.title}>Finish this shift?</Text>
            <Text style={styles.subtitle}>
              Check your time before you clock out.
            </Text>
            <Text style={styles.jobTitle} numberOfLines={2}>
              {jobTitle}
            </Text>

            <View style={styles.timeCard}>
              <Text style={styles.timeEyebrow}>TIME WORKED</Text>
              <Text style={styles.timeValue}>
                {formatSecondsAsDuration(workedSeconds)}
              </Text>
              <Text style={styles.timeCaption}>Excluding recorded breaks</Text>
            </View>

            <View style={styles.details}>
              <DetailRow
                label="Clocked in"
                value={clockIn.isValid() ? clockIn.format("HH:mm") : "—"}
              />
              {scheduledEnd ? (
                <DetailRow label="Scheduled end" value={scheduledEnd} />
              ) : null}
              <DetailRow label="Breaks" value={breakLabel} last />
            </View>

            {onBreak ? (
              <View style={[styles.notice, styles.breakNotice]}>
                <Coffee size={17} color="#B45309" />
                <Text style={[styles.noticeText, styles.breakText]}>
                  Your current break will end when you finish the shift.
                </Text>
              </View>
            ) : null}

            {isLong ? (
              <View style={[styles.notice, styles.warningNotice]}>
                <AlertTriangle size={17} color="#B91C1C" />
                <Text style={[styles.noticeText, styles.warningText]}>
                  This is a long shift. If you forgot to clock out earlier,
                  tell your manager so they can correct your hours.
                </Text>
              </View>
            ) : null}
          </ScrollView>

          <View
            style={[
              styles.footer,
              { paddingBottom: Math.max(insets.bottom, 20) },
            ]}
          >
            <Text style={styles.footnote}>
              Your hours will be sent to your manager for review.
            </Text>

            <Pressable
              style={({ pressed }) => [
                styles.confirmButton,
                pressed && styles.confirmPressed,
              ]}
              onPress={onConfirm}
              accessibilityRole="button"
              accessibilityLabel="Confirm and finish shift"
            >
              <Square size={15} color="#FFFFFF" fill="#FFFFFF" />
              <Text style={styles.confirmText}>Confirm clock-out</Text>
            </Pressable>

            <Pressable
              style={styles.keepWorkingButton}
              onPress={onCancel}
              accessibilityRole="button"
            >
              <Text style={styles.keepWorkingText}>Keep working</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

function DetailRow({
  label,
  value,
  last = false,
}: {
  label: string;
  value: string;
  last?: boolean;
}) {
  return (
    <View style={[styles.detailRow, !last && styles.detailDivider]}>
      <Text style={styles.detailLabel}>{label}</Text>
      <Text style={styles.detailValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: "flex-end",
    alignItems: "center",
    backgroundColor: "rgba(15, 23, 42, 0.55)",
  },
  sheet: {
    width: "100%",
    maxWidth: 520,
    maxHeight: "90%",
    overflow: "hidden",
    backgroundColor: "#FFFFFF",
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
  },
  handle: {
    alignSelf: "center",
    width: 38,
    height: 4,
    marginTop: 10,
    borderRadius: 99,
    backgroundColor: "#CBD5E1",
  },
  scrollArea: {
    flexShrink: 1,
  },
  content: {
    paddingHorizontal: 22,
    paddingTop: 14,
    paddingBottom: 20,
  },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  headerIcon: {
    width: 46,
    height: 46,
    borderRadius: 15,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#EAF0F6",
  },
  closeButton: {
    width: 40,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 20,
    backgroundColor: "#F8FAFC",
  },
  title: {
    marginTop: 16,
    fontSize: 24,
    fontWeight: "800",
    letterSpacing: -0.5,
    color: "#0F172A",
  },
  subtitle: {
    marginTop: 5,
    fontSize: 14,
    lineHeight: 20,
    color: "#64748B",
  },
  jobTitle: {
    marginTop: 12,
    fontSize: 14,
    fontWeight: "600",
    color: "#334155",
  },
  timeCard: {
    marginTop: 20,
    padding: 20,
    borderRadius: 20,
    backgroundColor: "#1E3A5F",
  },
  timeEyebrow: {
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 1.2,
    color: "#BFD2E7",
  },
  timeValue: {
    marginTop: 5,
    fontSize: 34,
    fontWeight: "800",
    fontVariant: ["tabular-nums"],
    color: "#FFFFFF",
  },
  timeCaption: {
    marginTop: 3,
    fontSize: 12,
    color: "#C7D7E8",
  },
  details: {
    marginTop: 18,
    paddingHorizontal: 16,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    borderRadius: 16,
  },
  detailRow: {
    minHeight: 48,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 12,
  },
  detailDivider: {
    borderBottomWidth: 1,
    borderBottomColor: "#F1F5F9",
  },
  detailLabel: {
    fontSize: 13,
    color: "#64748B",
  },
  detailValue: {
    flexShrink: 1,
    fontSize: 13,
    fontWeight: "700",
    textAlign: "right",
    fontVariant: ["tabular-nums"],
    color: "#0F172A",
  },
  notice: {
    marginTop: 12,
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    padding: 13,
    borderWidth: 1,
    borderRadius: 14,
  },
  breakNotice: {
    backgroundColor: "#FFFBEB",
    borderColor: "#FDE68A",
  },
  warningNotice: {
    backgroundColor: "#FEF2F2",
    borderColor: "#FECACA",
  },
  noticeText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 18,
  },
  breakText: {
    color: "#92400E",
  },
  warningText: {
    color: "#991B1B",
  },
  footer: {
    paddingHorizontal: 22,
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: "#F1F5F9",
    backgroundColor: "#FFFFFF",
  },
  footnote: {
    marginBottom: 12,
    fontSize: 12,
    lineHeight: 17,
    textAlign: "center",
    color: "#64748B",
  },
  confirmButton: {
    height: 52,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    borderRadius: 15,
    backgroundColor: "#1E3A5F",
  },
  confirmPressed: {
    opacity: 0.85,
  },
  confirmText: {
    fontSize: 15,
    fontWeight: "700",
    color: "#FFFFFF",
  },
  keepWorkingButton: {
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  keepWorkingText: {
    fontSize: 14,
    fontWeight: "700",
    color: "#475569",
  },
});