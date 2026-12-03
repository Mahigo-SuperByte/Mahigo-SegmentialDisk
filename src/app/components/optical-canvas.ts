import {isPlatformBrowser} from '@angular/common';
import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  input,
  PLATFORM_ID,
  signal,
  viewChild,
} from '@angular/core';
import {MatIconModule} from '@angular/material/icon';
import {
  DecryptedSmdFile,
  PitSectorGeometry,
  SmdDiskArchive,
} from '../core/smd-types';

function wavelengthToHex(nm: number): string {
  if (nm <= 395) return '#6366f1';
  if (nm <= 425) return '#3b82f6';
  if (nm <= 470) return '#0ea5e9';
  if (nm <= 510) return '#06b6d4';
  return '#10b981';
}

@Component({
  selector: 'app-optical-canvas',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatIconModule],
  template: `
    <section
      class="bg-slate-950 border border-slate-800 rounded-xl overflow-hidden text-slate-100"
      aria-label="Optical Holographic Disk and Microscopic Pit Inspector"
    >
      <div
        class="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 border-b border-slate-800/80 bg-slate-900/70"
      >
        <div class="flex items-center gap-3 min-w-0">
          <span class="text-xs font-medium text-slate-300 whitespace-nowrap">
            Optical Chamber
          </span>
          @if (disk(); as d) {
            <span class="text-xs text-slate-500" aria-hidden="true">·</span>
            <span
              class="text-xs font-mono tabular-nums text-sky-400 truncate"
            >
              {{ d.laserWavelengthNm }}nm · {{ d.discDiameterCm ?? 12 }}cm · {{ d.layers.length }} Holographic
              Planes
            </span>
          }
        </div>

        <div class="flex items-center gap-2">
          <button
            type="button"
            (click)="toggleSpin()"
            class="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            [attr.aria-pressed]="spinning()"
          >
            <mat-icon class="!text-[15px] !w-[15px] !h-[15px]">
              {{ spinning() ? 'pause' : 'play_arrow' }}
            </mat-icon>
            <span>{{ spinning() ? 'Pause Spindle' : 'Spin Spindle' }}</span>
          </button>
        </div>
      </div>

      <div class="relative w-full h-[260px] sm:h-[280px]">
        <canvas
          #opticalCanvas
          data-testid="optical-disk-canvas"
          class="w-full h-full block"
        ></canvas>
      </div>

      @if (activePit(); as pit) {
        <div
          class="grid grid-cols-2 sm:grid-cols-4 gap-px bg-slate-800/80 border-t border-slate-800 text-xs"
        >
          <div class="bg-slate-950 px-3.5 py-2">
            <div class="text-slate-400">Encrypted Pit Bits</div>
            <div class="font-mono tabular-nums text-slate-100 font-medium mt-0.5">
              {{ pit.totalBits.toLocaleString() }} bits
            </div>
          </div>
          <div class="bg-slate-950 px-3.5 py-2">
            <div class="text-slate-400">Pit / Land Ratio</div>
            <div class="font-mono tabular-nums text-slate-100 font-medium mt-0.5">
              {{ (pit.pitDensityRatio * 100).toFixed(1) }}% Pits
            </div>
          </div>
          <div class="bg-slate-950 px-3.5 py-2">
            <div class="text-slate-400">Spiral Track Span</div>
            <div class="font-mono tabular-nums text-slate-100 font-medium mt-0.5">
              T{{ pit.spiralStartTrack }} – T{{ pit.spiralEndTrack }}
            </div>
          </div>
          <div class="bg-slate-950 px-3.5 py-2">
            <div class="text-slate-400">Angular Arc</div>
            <div class="font-mono tabular-nums text-slate-100 font-medium mt-0.5">
              {{ pit.angularStartDeg }}° (+{{ pit.angularSweepDeg }}°)
            </div>
          </div>
        </div>
      }
    </section>
  `,
})
export class OpticalCanvas {
  private readonly platformId = inject(PLATFORM_ID);
  private readonly destroyRef = inject(DestroyRef);
  private readonly canvasRef =
    viewChild<ElementRef<HTMLCanvasElement>>('opticalCanvas');

  readonly disk = input<SmdDiskArchive | null>(null);
  readonly selectedFile = input<DecryptedSmdFile | null>(null);
  readonly selectedLayer = input<number | 'all'>('all');
  readonly isLocked = input<boolean>(true);

  readonly spinning = signal<boolean>(false);
  private angleOffset = 0;
  private rafId: number | null = null;
  private resizeObserver: ResizeObserver | null = null;

  readonly activePit = computed<PitSectorGeometry | null>(() => {
    const file = this.selectedFile();
    if (file) return file.pitGeometry;
    const d = this.disk();
    if (d && d.files.length > 0) return d.files[0].pitGeometry;
    return null;
  });

  constructor() {
    afterNextRender(() => {
      if (!isPlatformBrowser(this.platformId)) return;
      const canvasEl = this.canvasRef()?.nativeElement;
      if (!canvasEl) return;

      this.resizeObserver = new ResizeObserver(() => this.draw());
      this.resizeObserver.observe(canvasEl);
      this.draw();

      this.destroyRef.onDestroy(() => {
        if (this.rafId !== null) {
          cancelAnimationFrame(this.rafId);
        }
        this.resizeObserver?.disconnect();
      });
    });

    effect(() => {
      // Trigger redraw whenever disk, selection, or lock state changes
      this.disk();
      this.selectedFile();
      this.selectedLayer();
      this.isLocked();
      if (isPlatformBrowser(this.platformId)) {
        this.draw();
      }
    });
  }

  toggleSpin(): void {
    const next = !this.spinning();
    this.spinning.set(next);
    if (next) {
      const tick = () => {
        if (!this.spinning()) return;
        this.angleOffset = (this.angleOffset + 0.015) % (Math.PI * 2);
        this.draw();
        this.rafId = requestAnimationFrame(tick);
      };
      this.rafId = requestAnimationFrame(tick);
    } else if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private draw(): void {
    const canvas = this.canvasRef()?.nativeElement;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.floor(rect.width);
    const height = Math.floor(rect.height);
    if (canvas.width !== width * dpr || canvas.height !== height * dpr) {
      canvas.width = width * dpr;
      canvas.height = height * dpr;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.scale(dpr, dpr);

    // Background field & fine calibration grid
    ctx.fillStyle = '#070b14';
    ctx.fillRect(0, 0, width, height);

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.07)';
    ctx.lineWidth = 1;
    for (let x = 0; x < width; x += 28) {
      ctx.beginPath();
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, height);
      ctx.stroke();
    }
    for (let y = 0; y < height; y += 28) {
      ctx.beginPath();
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(width, y + 0.5);
      ctx.stroke();
    }

    const d = this.disk();
    if (!d) {
      ctx.fillStyle = '#94a3b8';
      ctx.font = '500 13px "DM Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Select or create a SegmentialDisk to inspect', width / 2, height / 2);
      ctx.restore();
      return;
    }

    const laserColor = wavelengthToHex(d.laserWavelengthNm);
    const splitX = width >= 620 ? Math.floor(width * 0.43) : width;

    // 1. Draw Holographic Optical Platter (left zone)
    const cx = Math.floor(splitX * 0.5);
    const cy = Math.floor(height * 0.5);
    const trayR = Math.max(64, Math.min(splitX, height) * 0.42);
    const isMiniDisc = d.subBrand === 'Baby-ray' || d.discDiameterCm === 8;
    const maxR = isMiniDisc ? Math.round(trayR * 0.72) : trayR;
    const innerR = maxR * 0.24;

    if (isMiniDisc) {
      ctx.beginPath();
      ctx.arc(cx, cy, trayR, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.2)';
      ctx.setLineDash([4, 4]);
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Polycarbonate holographic platter rim
    const platterGrad = ctx.createRadialGradient(cx, cy, innerR, cx, cy, maxR);
    platterGrad.addColorStop(0, '#0f172a');
    platterGrad.addColorStop(0.5, isMiniDisc ? '#0c4a6e' : '#172554');
    platterGrad.addColorStop(0.85, '#0f172a');
    platterGrad.addColorStop(1, '#1e293b');

    ctx.beginPath();
    ctx.arc(cx, cy, maxR, 0, Math.PI * 2);
    ctx.fillStyle = platterGrad;
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
    ctx.stroke();

    // Concentric holographic plane tracks
    const layerCount = Math.max(1, d.layers.length);
    const ringStep = (maxR - innerR - 8) / layerCount;
    const activeLayerFilter = this.selectedLayer();

    for (let i = 0; i < layerCount; i++) {
      const r = innerR + 6 + (i + 0.5) * ringStep;
      const isLayerFocused =
        activeLayerFilter === 'all' || activeLayerFilter === d.layers[i].index;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.strokeStyle = isLayerFocused
        ? 'rgba(56, 189, 248, 0.28)'
        : 'rgba(148, 163, 184, 0.1)';
      ctx.lineWidth = Math.max(1, ringStep * 0.35);
      ctx.stroke();
    }

    // Encrypted file sector arcs on holographic planes
    const selectedId = this.selectedFile()?.id ?? null;
    for (const entry of d.files) {
      const layerPos = Math.max(
        0,
        d.layers.findIndex((l) => l.index === entry.layerIndex),
      );
      const r = innerR + 6 + (layerPos + 0.5) * ringStep;
      const startRad =
        (entry.pitGeometry.angularStartDeg * Math.PI) / 180 + this.angleOffset;
      const endRad =
        startRad + (entry.pitGeometry.angularSweepDeg * Math.PI) / 180;
      const isSelected = !this.isLocked() && entry.id === selectedId;

      ctx.beginPath();
      ctx.arc(cx, cy, r, startRad, endRad);
      ctx.strokeStyle = this.isLocked()
        ? 'rgba(245, 158, 11, 0.45)'
        : isSelected
          ? laserColor
          : 'rgba(56, 189, 248, 0.55)';
      ctx.lineWidth = isSelected ? Math.max(3, ringStep * 0.55) : Math.max(2, ringStep * 0.32);
      ctx.stroke();
    }

    // Spindle hole
    ctx.beginPath();
    ctx.arc(cx, cy, innerR, 0, Math.PI * 2);
    ctx.fillStyle = '#070b14';
    ctx.fill();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.4)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, innerR * 0.45, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
    ctx.stroke();

    // Laser pickup lens & beam pointing at active file sector or center lock
    const targetFile = this.selectedFile();
    let targetR = innerR + (maxR - innerR) * 0.55;
    let targetAngle = -Math.PI * 0.25 + this.angleOffset;
    if (targetFile) {
      const lp = Math.max(
        0,
        d.layers.findIndex((l) => l.index === targetFile.layerIndex),
      );
      targetR = innerR + 6 + (lp + 0.5) * ringStep;
      targetAngle =
        ((targetFile.pitGeometry.angularStartDeg +
          targetFile.pitGeometry.angularSweepDeg * 0.4) *
          Math.PI) /
          180 +
        this.angleOffset;
    }

    const spotX = cx + Math.cos(targetAngle) * targetR;
    const spotY = cy + Math.sin(targetAngle) * targetR;
    const armOriginX = cx + maxR + 18;
    const armOriginY = cy + maxR * 0.55;

    ctx.beginPath();
    ctx.moveTo(armOriginX, armOriginY);
    ctx.lineTo(spotX, spotY);
    ctx.strokeStyle = this.isLocked() ? '#f59e0b' : laserColor;
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 3]);
    ctx.stroke();
    ctx.setLineDash([]);

    // Focal spot
    ctx.beginPath();
    ctx.arc(spotX, spotY, 4.5, 0, Math.PI * 2);
    ctx.fillStyle = this.isLocked() ? '#fbbf24' : '#ffffff';
    ctx.fill();
    ctx.strokeStyle = this.isLocked() ? '#f59e0b' : laserColor;
    ctx.lineWidth = 2;
    ctx.stroke();

    // Platter caption
    ctx.fillStyle = '#94a3b8';
    ctx.font = '500 11px "IBM Plex Mono", monospace';
    ctx.textAlign = 'left';
    ctx.fillText(
      this.isLocked() ? 'STATE: ENCRYPTED' : `MOUNTED: ${d.subBrand}`,
      14,
      22,
    );

    // 2. Right Zone: Microscopic Pit & Land Groove Waveform + Holographic Stack
    if (width >= 620) {
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(splitX + 0.5, 12);
      ctx.lineTo(splitX + 0.5, height - 12);
      ctx.stroke();

      const rightX = splitX + 20;
      const rightW = width - rightX - 20;

      // Top section: Microscopic Pit & Land Cross-Section
      ctx.fillStyle = '#cbd5e1';
      ctx.font = '600 12px "Plus Jakarta Sans", sans-serif';
      ctx.fillText('Microscopic Pit & Land Binary Groove', rightX, 24);

      const pit = this.activePit();
      if (pit && pit.runs.length > 0) {
        const grooveY = 56;
        const grooveH = 64;

        // Groove housing
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(rightX, grooveY, rightW, grooveH);
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.2)';
        ctx.strokeRect(rightX + 0.5, grooveY + 0.5, rightW - 1, grooveH - 1);

        // Reflective substrate baseline
        const landY = grooveY + 20;
        const pitDepth = 22;

        let cursorX = rightX + 8;
        const pxPerT = 3.2;

        ctx.beginPath();
        ctx.moveTo(cursorX, landY);
        for (const run of pit.runs) {
          const runW = run.lengthT * pxPerT;
          if (cursorX + runW > rightX + rightW - 8) break;

          const levelY = run.isPit ? landY + pitDepth : landY;
          ctx.lineTo(cursorX, levelY);
          ctx.lineTo(cursorX + runW, levelY);

          if (run.isPit) {
            ctx.fillStyle = this.isLocked()
              ? 'rgba(245, 158, 11, 0.25)'
              : 'rgba(14, 165, 233, 0.28)';
            ctx.fillRect(cursorX, landY, runW, pitDepth);
          }
          cursorX += runW;
        }
        ctx.strokeStyle = this.isLocked() ? '#f59e0b' : '#38bdf8';
        ctx.lineWidth = 1.75;
        ctx.stroke();

        // Legend & scale
        ctx.fillStyle = '#94a3b8';
        ctx.font = '400 11px "IBM Plex Mono", monospace';
        ctx.fillText(
          `EFM Runs (3T–11T) · ${pit.binaryPreview.slice(0, 32)}...`,
          rightX,
          grooveY + grooveH + 18,
        );
      } else {
        ctx.fillStyle = '#64748b';
        ctx.font = '400 12px "DM Sans", sans-serif';
        ctx.fillText(
          'No sectors burned yet. Add a file to generate microscopic pit grooves.',
          rightX,
          90,
        );
      }

      // Bottom section: Multi-Layer Holographic Z-Depth Stack
      const stackTop = 164;
      ctx.fillStyle = '#cbd5e1';
      ctx.font = '600 12px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(
        `Holographic Z-Depth Stack (${d.layers.length} Active Planes)`,
        rightX,
        stackTop,
      );

      const barAreaY = stackTop + 14;
      const maxDisplayed = Math.min(d.layers.length, 6);
      const barH = 11;
      const gap = 5;

      for (let i = 0; i < maxDisplayed; i++) {
        const layer = d.layers[i];
        const y = barAreaY + i * (barH + gap);
        const layerFileCount = d.files.filter(
          (f) => f.layerIndex === layer.index,
        ).length;
        const isActive =
          activeLayerFilter === 'all' || activeLayerFilter === layer.index;

        ctx.fillStyle = isActive
          ? 'rgba(30, 41, 59, 0.95)'
          : 'rgba(15, 23, 42, 0.6)';
        ctx.fillRect(rightX, y, rightW - 140, barH);
        ctx.strokeStyle =
          activeLayerFilter === layer.index
            ? laserColor
            : 'rgba(148, 163, 184, 0.2)';
        ctx.strokeRect(rightX + 0.5, y + 0.5, rightW - 141, barH - 1);

        // Filled data occupancy bar
        const fillRatio = Math.min(1, 0.12 + layerFileCount * 0.22);
        ctx.fillStyle = layer.finalized ? '#d97706' : laserColor;
        ctx.fillRect(rightX + 1, y + 1, (rightW - 142) * fillRatio, barH - 2);

        ctx.fillStyle = '#94a3b8';
        ctx.font = '400 11px "IBM Plex Mono", monospace';
        ctx.fillText(
          `L${layer.index} · ${layer.depthUm}um · ${layerFileCount} file${layerFileCount === 1 ? '' : 's'}`,
          rightX + rightW - 130,
          y + 9,
        );
      }

      if (d.layers.length > maxDisplayed) {
        ctx.fillStyle = '#38bdf8';
        ctx.font = '400 11px "IBM Plex Mono", monospace';
        ctx.fillText(
          `+${d.layers.length - maxDisplayed} deeper planes stacked`,
          rightX,
          barAreaY + maxDisplayed * (barH + gap) + 10,
        );
      }
    }

    ctx.restore();
  }
}
