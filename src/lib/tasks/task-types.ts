import {
  CheckSquare,
  FileText,
  MessageCircle,
  Phone,
  RefreshCw,
  Video,
  type LucideIcon,
} from 'lucide-react';
import { tStatic } from '@/lib/i18n/t';

/** Mirrors the CHECK constraint in 048_task_types.sql. */
export type TaskType =
  | 'call'
  | 'whatsapp'
  | 'meeting'
  | 'follow_up'
  | 'proposal'
  | 'other';

export const TASK_TYPES: {
  value: TaskType;
  label: string;
  icon: LucideIcon;
}[] = [
  { value: 'follow_up', label: tStatic('tasks.type.follow_up'), icon: RefreshCw },
  { value: 'call', label: tStatic('tasks.type.call'), icon: Phone },
  { value: 'whatsapp', label: tStatic('tasks.type.whatsapp'), icon: MessageCircle },
  { value: 'meeting', label: tStatic('tasks.type.meeting'), icon: Video },
  { value: 'proposal', label: tStatic('tasks.type.proposal'), icon: FileText },
  { value: 'other', label: tStatic('tasks.type.other'), icon: CheckSquare },
];

export const DEFAULT_TASK_TYPE: TaskType = 'follow_up';

export function getTaskType(value: string | null | undefined) {
  return (
    TASK_TYPES.find((t) => t.value === value) ??
    TASK_TYPES.find((t) => t.value === DEFAULT_TASK_TYPE)!
  );
}
