import type { ActionItem, DateFormatPreference, PriorityLevel, TaskStatus } from '../types/meeting';

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function toLocalIsoDate(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function formatDisplayDate(
  isoDate: string | null | undefined,
  format: DateFormatPreference = 'YYYY-MM-DD'
): string {
  if (!isoDate) return 'Unscheduled';
  const match = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return isoDate;
  const [, year, month, day] = match;

  if (format === 'DD/MM/YYYY') {
    return `${day}/${month}/${year}`;
  }
  if (format === 'MMM D, YYYY') {
    const mIdx = Math.max(0, Math.min(11, Number(month) - 1));
    return `${MONTH_NAMES[mIdx]} ${Number(day)}, ${year}`;
  }
  return `${year}-${month}-${day}`;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function isTaskOverdue(task: Pick<ActionItem, 'due_date' | 'status' | 'is_overdue'>): boolean {
  if (task.status === 'Completed') return false;
  if (typeof task.is_overdue === 'boolean') return task.is_overdue;
  if (!task.due_date) return false;
  const today = toLocalIsoDate();
  return task.due_date < today;
}

export function getStatusVisual(status: TaskStatus, overdue: boolean): {
  label: string;
  textClass: string;
  bgClass: string;
  borderClass: string;
} {
  if (overdue && status !== 'Completed') {
    return {
      label: 'Overdue',
      textClass: 'text-red-700',
      bgClass: 'bg-red-50',
      borderClass: 'border-red-200',
    };
  }
  switch (status) {
    case 'Completed':
      return {
        label: 'Completed',
        textClass: 'text-emerald-700',
        bgClass: 'bg-emerald-50',
        borderClass: 'border-emerald-200',
      };
    case 'In Progress':
      return {
        label: 'In Progress',
        textClass: 'text-blue-700',
        bgClass: 'bg-blue-50',
        borderClass: 'border-blue-200',
      };
    case 'Needs Clarification':
      return {
        label: 'Needs Clarification',
        textClass: 'text-orange-700',
        bgClass: 'bg-orange-50',
        borderClass: 'border-orange-200',
      };
    case 'Blocked':
      return {
        label: 'Blocked',
        textClass: 'text-rose-700',
        bgClass: 'bg-rose-50',
        borderClass: 'border-rose-200',
      };
    default:
      return {
        label: 'Pending',
        textClass: 'text-amber-700',
        bgClass: 'bg-amber-50',
        borderClass: 'border-amber-200',
      };
  }
}

export function getPriorityColorClass(priority: PriorityLevel): string {
  switch (priority) {
    case 'High':
      return 'text-red-700 font-semibold';
    case 'Low':
      return 'text-slate-600 font-medium';
    default:
      return 'text-blue-700 font-medium';
  }
}
