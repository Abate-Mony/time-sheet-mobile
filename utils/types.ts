// ── User ──────────────────────────────────────────────────────────────────────

import z from "zod";
import { createJobSchema, editProfileSchema } from "./schema";

export type UserRole = "admin" | "manager" | "worker"
export type CreateJobForm = Omit<z.infer<typeof createJobSchema>, "client"> & {
  // Overrides the schema's plain-string form value — see JobClientRef above.
  client?: JobClientRef | null;
};
export type ClientStatus = 'active' | 'inactive'
export type ChargeType = 'hourly' | 'fixed'

// A single uploaded file reference with no display filename — a profile
// photo, as opposed to WorkerDocument which is shown to the user by name.
export interface FileRef {
  url: string
  mimeType?: string
  uploadedAt: string
}

// A worker's self-uploaded document (ID, right-to-work, certifications,
// ...). Optional everywhere it's used — nothing in this app requires a
// worker to have any on file.
export interface WorkerDocument {
  _id: string
  name: string
  url: string
  mimeType?: string
  uploadedAt: string
}

export interface ClientContact {
  name?: string
  role?: string
  email?: string
  phone?: string
  isPrimary: boolean
}

export interface ClientAddress {
  line1?: string
  line2?: string
  city?: string
  county?: string
  postcode?: string
  country?: string
}

export interface Client {
  _id: string
  name: string
  contacts: ClientContact[]
  primaryContact?: ClientContact | null
  phone?: string
  billingEmail?: string
  vatNumber?: string
  address?: ClientAddress
  formattedAddress?: string
  defaultChargeType: ChargeType
  defaultChargeRate: number
  paymentTermsDays: number
  status: ClientStatus
  notes?: string
  createdAt: string
  updatedAt: string
  jobCount?: number
  activeJobCount?: number
}
export interface JobClientRef {
  _id: string;
  name: string;
  status?: ClientStatus;
  contacts?: ClientContact[];
  phone?: string;
  billingEmail?: string;
  address?: ClientAddress;
  defaultChargeType?: ChargeType;
  defaultChargeRate?: number;
}
export interface User {
  _id: string
  email: string
  fullname: string
  role: UserRole
  createdBy?: string
  isVerified: boolean
  isActive: boolean
  lastLogin?: string
  createdAt: string
  updatedAt: string
  phone?: string
  gender?: "Male" | "Female" | "Other" | "Prefer not to say"
  profilePhoto?: FileRef | null
  /** IANA timezone (e.g. "Europe/London") the company's shifts are scheduled in. */
  companyTimezone?: string
}

// Payload shape sent to the API (post-transform: no empty-string gender).
export type EditProfileForm = z.output<typeof editProfileSchema>
// Shape react-hook-form works with (pre-transform: gender can be "" from the placeholder option).
export type EditProfileFormInput = z.input<typeof editProfileSchema>

// ── Notification preferences ─────────────────────────────────────────────────

export type NotificationChannel = "email" | "push" | "inApp"

export type NotificationEvent =
  | "job_assigned"
  | "job_accepted"
  | "job_declined"
  | "worker_checked_in"
  | "worker_late"
  | "worker_checked_out"
  | "job_completed"
  | "geofence_warning"
  | "timesheet_submitted"
  | "timesheet_approved"
  | "timesheet_rejected"
  | "time_off_requested"
  | "time_off_reviewed"
  | "shift_time_changed"

export type EventNotificationPreference = {
  email: boolean
  push: boolean
  inApp: boolean
}

export interface NotificationPreferences {
  _id?: string
  user?: string
  company?: string
  emailEnabled: boolean
  pushEnabled: boolean
  inAppEnabled: boolean
  events: Record<NotificationEvent, EventNotificationPreference>
}

// ── Time off ──────────────────────────────────────────────────────────────────

export type TimeOffType = "vacation" | "sick" | "personal" | "other"
export type TimeOffStatus = "pending" | "approved" | "rejected" | "cancelled"

export interface TimeOffRequest {
  _id: string
  worker: string
  company: string
  startDate: string
  endDate: string
  type: TimeOffType
  reason: string
  status: TimeOffStatus
  reviewedBy?: string | null
  reviewedAt?: string | null
  managerNotes?: string
  createdAt: string
  updatedAt: string
}

// ── Timesheets ────────────────────────────────────────────────────────────────

export type TimesheetPeriodType = "weekly" | "biweekly" | "monthly"

export interface TimesheetAssignment {
  _id?: string
  title?: string
  date?: string
  startTime?: string
  endTime?: string
  minutes?: number
}

export interface TimesheetSummaryResponse {
  totalJobs: number
  shiftsCount: number
  hasData: boolean
  totalMinutes: number
  totalHours: number
  assignments: TimesheetAssignment[]
}

// ── Job ───────────────────────────────────────────────────────────────────────

export type JobStatus = "draft" | "published" | "completed" | "cancelled"
export type JobPriority = "low" | "medium" | "high" | "urgent"

// Optional single file a manager attaches to a job — e.g. a photo of a door
// passcode or access instructions — visible to assigned workers.
export interface JobAttachment {
  url: string
  filename: string
  mimeType?: string
  uploadedAt: string
}

export interface SiteContact {
  name?: string
  phone?: string
  email?: string
}

// The slim shape a Job carries once it's site-backed — historical facts as
// they were at scheduling time, never re-synced from the live Site.
export interface JobSiteSnapshot {
  name?: string
  contact?: SiteContact
  accessInstructions?: string
  parkingInstructions?: string
}

export interface Job {
  _id: string
  company: string
  client: {
    name?: string
  }
  title: string
  description: string
  /** This day's own task ("Clean room 3"); "" or missing = none */
  task?: string
  location: string
  address: string
  coordinates?: { lat: number; lng: number }
  date: string          // ISO string from the API
  startTime: string     // "HH:mm"
  endTime: string       // "HH:mm"
  hours: number
  status: JobStatus
  priority: JobPriority
  requiredWorkers: number
  supervisor?: string
  payRate: number
  chargeRate: number
  recurringJob: string | null
  notes: string
  instructions: string
  isPublished: boolean
  isDeleted: boolean
  createdBy: string
  createdAt: string
  updatedAt: string
  minutes: number
  attachment?: JobAttachment | null
  siteSnapshot?: JobSiteSnapshot | null
  checklist?: ChecklistItem[]
  // Only on GET /workers/open-shifts entries that are another worker's
  // offered shift rather than a free slot — taken via takeShiftGiveaway.
  giveaway?: OpenShiftGiveaway
}

export interface OpenShiftGiveaway {
  assignmentId: string
  offeredBy: string
  note?: string
  offeredAt: string
}

// Optional on-site task list, shared across every worker assigned to the
// job (not per-worker) — see jobModel.ts's checklist field on the backend.
export interface ChecklistItem {
  _id?: string
  text: string
  done: boolean
}

// ── Job assignment ────────────────────────────────────────────────────────────

export type AssignmentStatus =
  | "pending"
  | "accepted"
  | "declined"
  | "in-progress"
  | "completed"
  | "cancelled"

export interface JobAssignment {
  _id: string
  job: string
  worker: string
  createdBy: string
  email: string
  fullname: string
  status: AssignmentStatus
  acceptedAt?: string
  declinedAt?: string
  checkedInAt?: string
  checkedOutAt?: string
  completedAt?: string
  cancellationReason: string
  workerNotes: string
  managerNotes: string
  hoursWorked: number
  overtimeHours: number
  // Set once a missed-shift request is approved (reviewMissedShiftRequest
  // synthesizes these, same as a normal clock-out) — null/absent otherwise.
  approvedMinutes?: number | null
  payRate: number
  totalPay: number
  pendingApproval?: boolean
  // Open giveaway — set on the giver's assignment while their offer is live;
  // giveawayTakenBy is a taker's claim still waiting on a manager.
  giveawayOfferedAt?: string | null
  giveawayNote?: string
  giveawayTakenBy?: string | null
  createdAt: string
  updatedAt: string

  // ── Missed shift review ──────────────────────────────────────────────
  // Set by the backend's markMissedShifts cron once the job's scheduled
  // end has passed with no checkedInAt at all — status stays "accepted",
  // this is what actually says the shift was missed. The worker then has
  // until missedShiftReviewDeadline to self-report via
  // requestMissedShiftReview/withdrawMissedShiftRequest below.
  missedShiftDetectedAt?: string | null
  missedShiftReviewDeadline?: string | null
  missedShiftReviewStatus?: MissedShiftReviewStatus
  missedShiftRequestedStartTime?: string
  missedShiftRequestedEndTime?: string
  missedShiftReason?: MissedShiftReason
  missedShiftNote?: string
  missedShiftRequestedAt?: string
  // Populated by getJob on the backend — an object once reviewed, absent
  // until then.
  missedShiftReviewedBy?: { _id: string; fullname: string } | null
  missedShiftReviewedAt?: string
  missedShiftReviewNote?: string
  missedShiftApprovedStartTime?: string
  missedShiftApprovedEndTime?: string

  // ── Manual adjustment ────────────────────────────────────────────────
  // A manager recorded the hours by hand (web "Record hours"). On a missed
  // shift this counts as the review, even on shifts adjusted before the
  // backend started closing the review itself.
  manuallyAdjusted?: boolean
  adjustedBy?: { _id: string; fullname: string } | string | null
  adjustedAt?: string | null
  adjustmentReason?: string
}

export type MissedShiftReviewStatus = "none" | "pending" | "approved" | "declined"
export type MissedShiftReason = "phone_died" | "no_signal" | "forgot_to_clock_in" | "other"

// ── What /workers (getMyJobs) actually returns ────────────────────────────────
// Job fields, but `status` is overridden by the assignment status,
// plus the worker's own timestamps nested under workerJobDetails.

export interface WorkerJobDetails {
  assignmentId: string
  acceptedAt?: string
  declinedAt?: string
  checkedInAt?: string
  checkedOutAt?: string
  completedAt?: string
  hoursWorked: number
  // Self-claimed open shift still awaiting a manager — status is "pending"
  // but the worker has nothing to accept or decline.
  pendingApproval?: boolean
}

export interface WorkerJob extends Omit<Job, "status"> {
  status: AssignmentStatus
  workerJobDetails: WorkerJobDetails
}

// ── Company plan ──────────────────────────────────────────────────────────────

export type CompanyPlanId = "free" | "starter" | "professional" | "enterprise"

export interface PlanLimits {
  maxWorkers: number // -1 = unlimited
  maxJobsPerMonth: number // -1 = unlimited
  features: {
    gpsVerification: boolean
    recurringJobs: boolean
    openShifts: boolean
    advancedReports: boolean
    aiJobAssistant: boolean
    aiDashboardInsights: boolean
    aiDataAssistant: boolean
    externalApiAccess: boolean
  }
}

export interface CompanyPlanInfo {
  success: boolean
  plan: CompanyPlanId
  maxWorkers: number
  limits: PlanLimits
}

// ── API response shapes ───────────────────────────────────────────────────────

export interface LoginResponse {
  user: User
  token: string
}

export interface MyJobsResponse {
  jobs: WorkerJob[]
  page: number
  limit: number
  total: number
  totalPages: number
}

export interface SingleJobResponse {
  job: Omit<Job, "status"> & {
    status: AssignmentStatus | JobStatus
    workerJobDetails: JobAssignment | null
  }
  success: boolean
}

export interface UpdateStatusResponse {
  success: boolean
  message: string
  assignment: JobAssignment
}

// ── Recurring assignments ─────────────────────────────────────────────────────

export interface WorkerRecurringShift {
  jobId: string
  assignmentId: string
  date: string
  startTime: string
  endTime: string
  location?: string
  status: AssignmentStatus
}

export interface WorkerRecurringGroup {
  recurringJobId: string
  title: string
  location?: string
  client?: string
  recurrenceLabel: string
  startTime: string
  endTime: string
  pendingCount: number
  acceptedCount: number
  declinedCount: number
  upcomingCount: number
  nextShift?: { jobId: string; assignmentId: string; date: string; startTime: string; endTime: string }
  shifts: WorkerRecurringShift[]
}

export type DialogState = "confirm" | "loading" | "success" | "partial" | "error" | "empty"
// ── Open-shift claims ────────────────────────────────────────────────────────

// Derived server-side in GET /workers/claims — see getMyClaims.
export type ClaimStatus = "pending" | "approved" | "declined" | "withdrawn" | "cancelled"

export interface OpenShiftClaim {
  _id: string           // the assignment id
  job: Job
  status: AssignmentStatus
  claimStatus: ClaimStatus
  isGiveaway: boolean   // taken from another worker's offer, not a free slot
  claimedAt: string
  acceptedAt?: string
  declinedAt?: string
  cancelledAt?: string
  cancellationReason?: string
}

// ── In-app notification inbox ────────────────────────────────────────────────

export interface InboxNotification {
  _id: string
  type: string
  title: string
  body: string
  link: string | null   // web-style path, e.g. "/worker/jobs/<id>"
  isRead: boolean
  createdAt: string
}

export interface NotificationsPage {
  notifications: InboxNotification[]
  page: number
  totalPages: number
  total: number
  unreadCount: number
}

// ── Overtime (GET /workers/me/overtime) ───────────────────────────────────────

export type OvertimeStatus = "pending" | "approved" | "rejected"

export interface OvertimeItem {
  assignmentId: string
  job: { _id: string; title: string; date: string; location: string }
  actualMinutes: number
  approvedMinutes: number
  overtimeMinutes: number
  overtimeStatus: OvertimeStatus
  overtimeReviewedAt: string | null
  managerNotes: string | null
  checkedOutAt: string | null
  // "auto_closed" means the shift never got a real clock-out at all — the
  // system force-closed it (closeAssignmentAutomatically.ts) and the
  // recorded finish time is only ever its best automatic guess. Distinct
  // from ordinary overtime (the worker's own clock-out just ran long).
  clockOutReason: string | null
}

// ── Earnings (GET /workers/me/earnings) ──────────────────────────────────────

export type EarningsPeriod = "week" | "month"

export interface EarningsTotals {
  amount: number
  minutes: number
  shifts: number
}

export interface EarnedTotals extends EarningsTotals {
  /** Pay at the base rate — amount minus overtimeAmount. */
  regularAmount: number
  /** Manager-approved overtime pay only, already included in amount. */
  overtimeAmount: number
}

export interface EarningsShift {
  assignmentId: string
  job: Pick<Job, "_id" | "title" | "date" | "startTime" | "endTime" | "minutes" | "location">
  kind: "earned" | "upcoming"   // completed vs. accepted/in-progress (estimate)
  minutes: number
  payRate: number
  amount: number
  overtimePendingMinutes: number
}

// ── Route optimization (GET /workers/me/route) ───────────────────────────────
// Straight-line (haversine) nearest-neighbor ordering — no paid routing API,
// so distances are an as-the-crow-flies approximation, not real road distance.

export interface RouteStopResult {
  jobId: string
  order: number
  distanceFromPreviousKm: number
  title: string
  location: string
  address: string
  startTime: string
  endTime: string
  coordinates: { lat: number; lng: number }
}

export interface RouteSkippedJob {
  jobId: string
  title: string
}

export interface MyRouteResponse {
  date: string
  totalDistanceKm: number
  stops: RouteStopResult[]
  /** Jobs that day with no saved coordinates — left out of the route rather than guessed at. */
  skipped: RouteSkippedJob[]
}

export interface EarningsResponse {
  period: { type: EarningsPeriod; offset: number; start: string; end: string }
  earned: EarnedTotals
  upcoming: EarningsTotals
  /** Overtime pay awaiting manager approval — not included in earned.amount. */
  pendingOvertimeAmount: number
  shifts: EarningsShift[]
}

// ── Weekly availability (GET/PUT /availability/me) ───────────────────────────

export type AvailabilityDayStatus = "available" | "unavailable" | "hours"

export interface AvailabilityDay {
  day: number             // ISO weekday: 1 = Monday … 7 = Sunday
  status: AvailabilityDayStatus
  start: string | null    // "HH:mm", only for "hours"
  end: string | null
}

export interface MyAvailability {
  days: AvailabilityDay[]
  note: string
  isSet: boolean
  updatedAt: string | null
}

// ── Contacts (GET /workers/me/contacts) ──────────────────────────────────────

export interface ManagerContact {
  _id: string
  fullname: string
  role: "manager" | "admin" | "owner"
  email: string | null
  phone: string | null
  photoUrl: string | null
}

export interface MyContactsResponse {
  company: {
    name: string
    phone: string | null
    website: string | null
    logoUrl: string | null
  }
  managers: ManagerContact[]
}

// ── Team directory (GET /workers/me/team) ────────────────────────────────────

export interface TeamMate {
  _id: string
  fullname: string
  role: "owner" | "admin" | "manager" | "worker"
  photoUrl: string | null
}

export interface MyTeamResponse {
  teammates: TeamMate[]
}

// ── Work locations (GET /workers/me/locations) ───────────────────────────────

export interface WorkLocation {
  location: string
  address: string | null
  coordinates: { lat: number; lng: number } | null
  lastWorkedAt: string
  visitCount: number
}

export interface MyLocationsResponse {
  locations: WorkLocation[]
}
