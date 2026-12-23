import type { LucideProps } from 'lucide-react';
import type { AnyToolId } from '../i18n';
import { TOOL_ICONS } from './toolIcons';

export default function ToolIcon({ id, ...p }: { id: AnyToolId } & LucideProps) {
  const I = TOOL_ICONS[id];
  return <I strokeWidth={1.75} aria-hidden="true" {...p} />;
}
