import {
  AlertCircle,
  Ban,
  CheckCircle2,
  Clock,
  HelpCircle,
  Loader2,
} from 'lucide-react';
import type { TaskStatus } from '../types/meeting';
import { getStatusVisual } from '../utils/formatters';

interface StatusIndicatorProps {
  status: TaskStatus;
  overdue?: boolean;
}

export function StatusIndicator({ status, overdue = false }: StatusIndicatorProps) {
  const visual = getStatusVisual(status, overdue);

  const renderIcon = () => {
    if (overdue && status !== 'Completed') return <AlertCircle className="h-3.5 w-3.5 shrink-0" />;
    switch (status) {
      case 'Completed':
        return <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />;
      case 'In Progress':
        return <Loader2 className="h-3.5 w-3.5 shrink-0" />;
      case 'Needs Clarification':
        return <HelpCircle className="h-3.5 w-3.5 shrink-0" />;
      case 'Blocked':
        return <Ban className="h-3.5 w-3.5 shrink-0" />;
      default:
        return <Clock className="h-3.5 w-3.5 shrink-0" />;
    }
  };

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-medium whitespace-nowrap shrink-0 ${visual.bgClass} ${visual.textClass} ${visual.borderClass}`}
    >
      {renderIcon()}
      <span>{visual.label}</span>
    </span>
  );
}
