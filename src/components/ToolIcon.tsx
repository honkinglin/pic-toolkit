import { AppWindow, Clapperboard, FileCode2, Brush, Contact, EyeOff, Grid3x3, MapPinOff, Pipette, ScanLine, ScanText, ArrowRightLeft, Binary, Crop, Eraser, FileImage, FileText, Film, ImageUpscale, LayoutGrid, Minimize2, Scaling, Sparkles, Spline, Stamp, type LucideProps } from 'lucide-react';
import type { AnyToolId } from '../i18n';

const MAP = {
  convert: ArrowRightLeft, compress: Minimize2, resize: Scaling, 'svg-optimizer': FileCode2, icons: AppWindow,
  vectorize: Spline, crop: Crop, bgremove: Eraser, erase: Brush, upscale: ImageUpscale, merge: LayoutGrid, watermark: Stamp, beautify: Sparkles, gif: Film, 'video-to-gif': Clapperboard, color: Pipette, base64: Binary, exif: MapPinOff, redact: EyeOff, grid: Grid3x3, scan: ScanLine, ocr: ScanText, pdf: FileText, 'pdf-to-image': FileImage, 'id-photo': Contact,
} as const;

export default function ToolIcon({ id, ...p }: { id: AnyToolId } & LucideProps) {
  const I = MAP[id];
  return <I strokeWidth={1.75} aria-hidden="true" {...p} />;
}
