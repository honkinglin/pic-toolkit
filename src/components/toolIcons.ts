/** Which icon stands for which tool. Kept free of JSX so scripts/og.mjs can load it in Node. */
import { AppWindow, Palette, LayoutDashboard, GalleryVertical, PenLine, MonitorSmartphone, Clapperboard, FileCode2, Brush, Contact, EyeOff, Grid3x3, MapPinOff, Pipette, ScanLine, ScanText, ArrowRightLeft, Binary, Crop, Eraser, FileImage, FileText, Film, ImageUpscale, LayoutGrid, Minimize2, Scaling, Sparkles, Spline, SquareSplitHorizontal, Stamp } from 'lucide-react';

export const TOOL_ICONS = {
  convert: ArrowRightLeft, compress: Minimize2, resize: Scaling, 'image-pack': MonitorSmartphone, 'svg-optimizer': FileCode2, icons: AppWindow,
  vectorize: Spline, crop: Crop, bgremove: Eraser, erase: Brush, upscale: ImageUpscale, compare: SquareSplitHorizontal, filters: Palette, merge: LayoutGrid, collage: LayoutDashboard, 'long-screenshot': GalleryVertical, watermark: Stamp, annotate: PenLine, beautify: Sparkles, gif: Film, 'video-to-gif': Clapperboard, color: Pipette, base64: Binary, exif: MapPinOff, redact: EyeOff, grid: Grid3x3, scan: ScanLine, ocr: ScanText, pdf: FileText, 'pdf-to-image': FileImage, 'id-photo': Contact,
} as const;
