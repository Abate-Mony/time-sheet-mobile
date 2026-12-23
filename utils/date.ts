import dayjs from "dayjs"

export function minutesToHours(minutes: number | null | undefined): number {
    return Number(((minutes ?? 0) / 60).toFixed(0))
}

export function formatDuration(minutes: number | null | undefined): string {
    const total = Math.max(Math.round(minutes ?? 0), 0)
    const h = Math.floor(total / 60)
    const m = total % 60
    if (h === 0) return `${m}m`
    return m > 0 ? `${h}h ${m}m` : `${h}h`
}

// For a future point in time rather than an elapsed/worked span (e.g. "starts
// in…") — those can legitimately be days out, where formatDuration's "72h 0m"
// stops being readable. Anything under 24h still reads as hours/minutes.
export function formatTimeUntil(minutes: number | null | undefined): string {
    const total = Math.max(Math.round(minutes ?? 0), 0)
    const days = Math.floor(total / 1440)
    if (days === 0) return formatDuration(total)
    const remainingHours = Math.floor((total % 1440) / 60)
    return remainingHours > 0 ? `${days}d ${remainingHours}h` : `${days}d`
}

export function formatSecondsAsClock(seconds: number) {
    const total = Math.max(Math.round(seconds), 0)
    const h = Math.floor(total / 3600)
    const m = Math.floor((total % 3600) / 60)
    const s = total % 60
    return {
        h: String(h).padStart(2, '0'),
        m: String(m).padStart(2, '0'),
        s: String(s).padStart(2, '0'),
    }
}

export function formatSecondsAsDuration(seconds: number): string {
    return formatDuration(seconds / 60)
}

export function formatDate(date: string | Date | undefined, pattern = "ddd, D MMM"): string {
    if (!date) return "Date TBC"
    return dayjs(date).format(pattern)
}

// For a shift's calendar day (job.date / shift.date) — NOT for real moments
// in time like claimedAt or deadlines (use formatDate for those). The server
// stores the shift day as UTC midnight ("2026-11-11T00:00:00.000Z"); read in
// the phone's local time, anywhere behind UTC (e.g. the US) that's still the
// evening before, so the shift showed a day early. Keeping only the Y-M-D
// part makes dayjs read it as that calendar day in any timezone.
export function formatShiftDate(date: string | Date | undefined, pattern = "ddd, D MMM"): string {
    if (!date) return "Date TBC"
    const ymd = (typeof date === "string" ? date : date.toISOString()).slice(0, 10)
    return dayjs(ymd).format(pattern)
}
