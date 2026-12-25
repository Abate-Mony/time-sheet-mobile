export type AssignmentStatus =
    | "pending"
    | "accepted"
    | "declined"
    | "in-progress"
    | "completed"
    | "cancelled";

export interface WorkerMonthlyStats {
    earnings: number;
    hoursWorked: number;
    completedJobs: number;
    averagePayRate: number;
}

export interface WorkerDashboardStats {
    success: boolean;
    /** Effective worker target; absent on older backend releases. */
    weeklyHoursTarget?: number;

    jobStats: Record<
        AssignmentStatus,
        number
    >;

    monthly: WorkerMonthlyStats;

    totalJobs: number;
}