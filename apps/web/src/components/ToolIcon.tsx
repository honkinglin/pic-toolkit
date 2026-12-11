import { AppWindow, ArrowRightLeft, Crop, Eraser, FileText, LayoutGrid, Minimize2, Scaling, Spline, Stamp, type LucideProps } from 'lucide-react';
import type { AnyToolId } from '../i18n';

const MAP = {
  convert: ArrowRightLeft, compress: Minimize2, resize: Scaling, icons: AppWindow,
  vectorize: Spline, crop: Crop, bgremove: Eraser, merge: LayoutGrid, watermark: Stamp, pdf: FileText,
} as const;

export default function ToolIcon({ id, ...p }: { id: AnyToolId } & LucideProps) {
  const I = MAP[id];
  return <I strokeWidth={1.75} aria-hidden="true" {...p} />;
}
