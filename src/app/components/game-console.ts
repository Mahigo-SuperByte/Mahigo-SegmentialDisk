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
  createInitialGameState,
  GameInputState,
  GameRuntimeState,
  ParsedSmdGamePackage,
  parseSmdGamePackage,
  project3DPoint,
  stepGameFrame,
} from '../core/smd-game-emu';
import {DecryptedSmdFile, SmdDiskArchive} from '../core/smd-types';

@Component({
  selector: 'app-game-console',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatIconModule],
  host: {
    '(window:keydown)': 'onKeyDown($event)',
    '(window:keyup)': 'onKeyUp($event)',
  },
  template: `
    <div class="bg-white border border-slate-200 rounded-xl overflow-hidden">
      @if (parseError(); as err) {
        <div class="p-6 text-sm text-rose-700 bg-rose-50">
          {{ err }}
        </div>
      } @else if (gamePkg(); as pkg) {
        <!-- Top Game Disc Header -->
        <div class="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
          <div>
            <div class="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span class="font-mono font-medium text-sky-700">{{ pkg.metadata.discId }}</span>
              <span aria-hidden="true">·</span>
              <span>{{ pkg.metadata.cpuArch }}</span>
              <span aria-hidden="true">·</span>
              <span class="text-emerald-700 font-medium">Sabee Decrypted</span>
            </div>
            <h3 class="text-lg font-semibold text-slate-900 mt-0.5">
              {{ pkg.metadata.title }} — {{ pkg.metadata.subtitle }}
            </h3>
          </div>

          <div class="flex flex-wrap items-center gap-2">
            <div class="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                (click)="setRenderMode('3D')"
                [class]="
                  renderMode() === '3D'
                    ? 'px-2.5 py-1 text-xs font-medium bg-white text-slate-900 rounded-md shadow-xs cursor-pointer whitespace-nowrap'
                    : 'px-2.5 py-1 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer whitespace-nowrap'
                "
              >
                3D Perspective
              </button>
              <button
                type="button"
                (click)="setRenderMode('2D')"
                [class]="
                  renderMode() === '2D'
                    ? 'px-2.5 py-1 text-xs font-medium bg-white text-slate-900 rounded-md shadow-xs cursor-pointer whitespace-nowrap'
                    : 'px-2.5 py-1 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer whitespace-nowrap'
                "
              >
                2D Tactical
              </button>
            </div>

            <button
              type="button"
              (click)="toggleRunning()"
              class="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-sky-600 hover:bg-sky-700 rounded-lg cursor-pointer whitespace-nowrap"
            >
              <mat-icon class="!text-[16px] !w-[16px] !h-[16px]">
                {{ running() ? 'pause' : 'play_arrow' }}
              </mat-icon>
              <span>{{ running() ? 'Pause CPU' : 'Run Game' }}</span>
            </button>

            <button
              type="button"
              (click)="resetGame()"
              class="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer whitespace-nowrap"
            >
              <mat-icon class="!text-[16px] !w-[16px] !h-[16px]">replay</mat-icon>
              <span>Reset</span>
            </button>
          </div>
        </div>

        <div class="grid grid-cols-1 lg:grid-cols-12">
          <!-- Playable 32-Bit Game Screen -->
          <div class="lg:col-span-8 bg-slate-950 p-4 flex flex-col gap-3">
            <div class="relative rounded-lg overflow-hidden border border-slate-800 bg-slate-950">
              <canvas
                #gameCanvas
                data-testid="smdg-game-canvas"
                class="w-full h-[320px] block"
              ></canvas>
            </div>

            <!-- On-Screen Console Controls + Keyboard Legend -->
            <div class="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-300">
              <div class="flex items-center gap-1.5">
                <button
                  type="button"
                  (mousedown)="setVirtualInput('left', true)"
                  (mouseup)="setVirtualInput('left', false)"
                  (mouseleave)="setVirtualInput('left', false)"
                  (touchstart)="setVirtualInput('left', true)"
                  (touchend)="setVirtualInput('left', false)"
                  class="px-2.5 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-100 cursor-pointer"
                >
                  Left
                </button>
                <button
                  type="button"
                  (mousedown)="setVirtualInput('up', true)"
                  (mouseup)="setVirtualInput('up', false)"
                  (mouseleave)="setVirtualInput('up', false)"
                  (touchstart)="setVirtualInput('up', true)"
                  (touchend)="setVirtualInput('up', false)"
                  class="px-2.5 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-100 cursor-pointer"
                >
                  Up
                </button>
                <button
                  type="button"
                  (mousedown)="setVirtualInput('down', true)"
                  (mouseup)="setVirtualInput('down', false)"
                  (mouseleave)="setVirtualInput('down', false)"
                  (touchstart)="setVirtualInput('down', true)"
                  (touchend)="setVirtualInput('down', false)"
                  class="px-2.5 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-100 cursor-pointer"
                >
                  Down
                </button>
                <button
                  type="button"
                  (mousedown)="setVirtualInput('right', true)"
                  (mouseup)="setVirtualInput('right', false)"
                  (mouseleave)="setVirtualInput('right', false)"
                  (touchstart)="setVirtualInput('right', true)"
                  (touchend)="setVirtualInput('right', false)"
                  class="px-2.5 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-100 cursor-pointer"
                >
                  Right
                </button>
                <button
                  type="button"
                  (click)="pulseFire()"
                  class="px-3 py-1.5 rounded bg-sky-600 hover:bg-sky-500 text-white font-medium cursor-pointer ml-1"
                >
                  Fire Pulse
                </button>
              </div>
              <span class="font-mono text-slate-400">
                WASD / Arrows + Space
              </span>
            </div>
          </div>

          <!-- 32-Bit x86 Registers & Parsed JS Modules -->
          <div class="lg:col-span-4 border-t lg:border-t-0 lg:border-l border-slate-200 p-4 space-y-4 bg-slate-50">
            <div>
              <div class="text-xs font-semibold text-slate-800">
                32-Bit Custom x86 Core
              </div>
              <div class="grid grid-cols-2 gap-2 mt-2 font-mono tabular-nums text-xs">
                <div class="bg-white border border-slate-200 rounded px-2.5 py-1.5">
                  <span class="text-slate-400">EAX</span>
                  <div class="text-slate-900 font-medium">{{ hex32(hudState().cpu.eax) }}</div>
                </div>
                <div class="bg-white border border-slate-200 rounded px-2.5 py-1.5">
                  <span class="text-slate-400">EBX</span>
                  <div class="text-slate-900 font-medium">{{ hex32(hudState().cpu.ebx) }}</div>
                </div>
                <div class="bg-white border border-slate-200 rounded px-2.5 py-1.5">
                  <span class="text-slate-400">ECX</span>
                  <div class="text-slate-900 font-medium">{{ hex32(hudState().cpu.ecx) }}</div>
                </div>
                <div class="bg-white border border-slate-200 rounded px-2.5 py-1.5">
                  <span class="text-slate-400">EIP</span>
                  <div class="text-slate-900 font-medium">{{ hex32(hudState().cpu.eip) }}</div>
                </div>
              </div>
            </div>

            <div class="pt-3 border-t border-slate-200 space-y-2 text-xs">
              <div class="flex justify-between">
                <span class="text-slate-500">Score / Wave</span>
                <span class="font-mono tabular-nums font-medium text-slate-900">
                  {{ hudState().score }} · Wave {{ hudState().wave }}
                </span>
              </div>
              <div class="flex justify-between">
                <span class="text-slate-500">Shield Integrity</span>
                <span class="font-mono tabular-nums font-medium text-slate-900">
                  {{ hudState().shield }} / {{ pkg.functions.shieldMax }}
                </span>
              </div>
              <div class="flex justify-between">
                <span class="text-slate-500">x86 Cycles</span>
                <span class="font-mono tabular-nums text-slate-800">
                  {{ hudState().cpu.cycleCount.toLocaleString() }}
                </span>
              </div>
            </div>

            <div class="pt-3 border-t border-slate-200">
              <div class="text-xs font-semibold text-slate-800 mb-1.5">
                Parsed Sabee JS Game Modules
              </div>
              <div class="flex flex-wrap gap-1.5 text-xs font-mono text-slate-700">
                @for (fnName of pkg.parsedJsModules; track fnName) {
                  <span class="bg-white border border-slate-200 rounded px-2 py-0.5">
                    {{ fnName }}()
                  </span>
                }
              </div>
            </div>
          </div>
        </div>
      }
    </div>
  `,
})
export class GameConsole {
  private readonly platformId = inject(PLATFORM_ID);
  private readonly destroyRef = inject(DestroyRef);
  private readonly canvasRef =
    viewChild<ElementRef<HTMLCanvasElement>>('gameCanvas');

  readonly disk = input.required<SmdDiskArchive>();
  readonly files = input.required<DecryptedSmdFile[]>();

  readonly running = signal<boolean>(true);
  readonly renderMode = signal<'3D' | '2D'>('3D');
  readonly parseError = signal<string | null>(null);
  readonly gamePkg = computed<ParsedSmdGamePackage | null>(() => {
    try {
      return parseSmdGamePackage(this.files());
    } catch {
      return null;
    }
  });

  private runtimeState: GameRuntimeState | null = null;
  readonly hudState = signal<GameRuntimeState>({
    mode: '3D',
    status: 'playing',
    playerX: 0,
    playerY: 0,
    score: 0,
    highScore: 0,
    shield: 5,
    wave: 1,
    ticks: 0,
    cooldownMs: 0,
    nextEntityId: 1,
    entities: [],
    projectiles: [],
    cpu: {
      eax: 0,
      ebx: 0x32583836,
      ecx: 1,
      edx: 0x405,
      esi: 0x100000,
      edi: 0x200000,
      esp: 0x7ffffff0,
      eip: 0x401000,
      eflags: 0x202,
      cycleCount: 0,
    },
  });

  private readonly inputState: GameInputState = {
    left: false,
    right: false,
    up: false,
    down: false,
    fire: false,
  };
  private rafId: number | null = null;
  private lastTs = 0;

  constructor() {
    afterNextRender(() => {
      if (!isPlatformBrowser(this.platformId)) return;
      this.initLoop();
      this.destroyRef.onDestroy(() => {
        if (this.rafId !== null) cancelAnimationFrame(this.rafId);
      });
    });

    effect(() => {
      const pkg = this.gamePkg();
      if (!pkg) {
        this.parseError.set(
          'This SmD-G disc does not contain a runnable game-metadata.json / game-code.js package.',
        );
        return;
      }
      this.parseError.set(null);
      this.runtimeState = createInitialGameState(pkg, this.renderMode());
      this.hudState.set(this.runtimeState);
    });
  }

  private initLoop(): void {
    const loop = (ts: number) => {
      const dt = this.lastTs ? (ts - this.lastTs) / 1000 : 0.016;
      this.lastTs = ts;
      const pkg = this.gamePkg();
      if (pkg && this.runtimeState && this.running()) {
        this.runtimeState = stepGameFrame(
          this.runtimeState,
          this.inputState,
          pkg,
          dt,
        );
        if (this.runtimeState.ticks % 6 === 0) {
          this.hudState.set(this.runtimeState);
        }
      }
      if (pkg && this.runtimeState) {
        this.drawFrame(pkg, this.runtimeState);
      }
      this.rafId = requestAnimationFrame(loop);
    };
    this.rafId = requestAnimationFrame(loop);
  }

  setRenderMode(mode: '3D' | '2D'): void {
    this.renderMode.set(mode);
    if (this.runtimeState) {
      this.runtimeState = {...this.runtimeState, mode};
    }
  }

  toggleRunning(): void {
    this.running.update((r) => !r);
  }

  resetGame(): void {
    const pkg = this.gamePkg();
    if (!pkg) return;
    this.runtimeState = createInitialGameState(pkg, this.renderMode());
    this.hudState.set(this.runtimeState);
    this.running.set(true);
  }

  setVirtualInput(key: keyof GameInputState, active: boolean): void {
    this.inputState[key] = active;
  }

  pulseFire(): void {
    this.inputState.fire = true;
    setTimeout(() => {
      this.inputState.fire = false;
    }, 120);
  }

  onKeyDown(ev: KeyboardEvent): void {
    const tag = (ev.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (ev.key === 'ArrowLeft' || ev.key === 'a' || ev.key === 'A') {
      this.inputState.left = true;
    } else if (ev.key === 'ArrowRight' || ev.key === 'd' || ev.key === 'D') {
      this.inputState.right = true;
    } else if (ev.key === 'ArrowUp' || ev.key === 'w' || ev.key === 'W') {
      this.inputState.up = true;
    } else if (ev.key === 'ArrowDown' || ev.key === 's' || ev.key === 'S') {
      this.inputState.down = true;
    } else if (ev.key === ' ') {
      this.inputState.fire = true;
    }
  }

  onKeyUp(ev: KeyboardEvent): void {
    if (ev.key === 'ArrowLeft' || ev.key === 'a' || ev.key === 'A') {
      this.inputState.left = false;
    } else if (ev.key === 'ArrowRight' || ev.key === 'd' || ev.key === 'D') {
      this.inputState.right = false;
    } else if (ev.key === 'ArrowUp' || ev.key === 'w' || ev.key === 'W') {
      this.inputState.up = false;
    } else if (ev.key === 'ArrowDown' || ev.key === 's' || ev.key === 'S') {
      this.inputState.down = false;
    } else if (ev.key === ' ') {
      this.inputState.fire = false;
    }
  }

  hex32(val: number): string {
    return `0x${(val >>> 0).toString(16).toUpperCase().padStart(8, '0')}`;
  }

  private drawFrame(pkg: ParsedSmdGamePackage, state: GameRuntimeState): void {
    const canvas = this.canvasRef()?.nativeElement;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.floor(rect.width);
    const h = Math.floor(rect.height);
    if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
      canvas.width = w * dpr;
      canvas.height = h * dpr;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.scale(dpr, dpr);

    // Background space
    ctx.fillStyle = '#050814';
    ctx.fillRect(0, 0, w, h);

    if (state.mode === '3D') {
      // 3D Software-Projected Wireframe Optical Corridor (PS1 / Saturn / N64 style)
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.22)';
      ctx.lineWidth = 1;
      for (let z = 1; z <= 9; z += 1.5) {
        const zShift = z - ((state.ticks * 0.08) % 1.5);
        if (zShift <= 0.4) continue;
        const tl = project3DPoint(-1.1, 0.85, zShift, w, h);
        const br = project3DPoint(1.1, -0.85, zShift, w, h);
        ctx.strokeRect(tl.sx, tl.sy, br.sx - tl.sx, br.sy - tl.sy);
      }

      // Corner perspective lines
      const corners = [
        [-1.1, 0.85],
        [1.1, 0.85],
        [1.1, -0.85],
        [-1.1, -0.85],
      ];
      for (const [cx, cy] of corners) {
        const near = project3DPoint(cx, cy, 0.8, w, h);
        const far = project3DPoint(cx, cy, 10, w, h);
        ctx.beginPath();
        ctx.moveTo(near.sx, near.sy);
        ctx.lineTo(far.sx, far.sy);
        ctx.stroke();
      }

      // Entities sorted far-to-near
      const sorted = [...state.entities].sort((a, b) => b.z - a.z);
      for (const ent of sorted) {
        const p = project3DPoint(ent.x, ent.y, ent.z, w, h);
        const r = Math.max(5, 85 * p.scale);
        ctx.fillStyle = ent.kind === 'beacon' ? '#10b981' : pkg.assets.targetColor;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        if (ent.kind === 'beacon') {
          ctx.arc(p.sx, p.sy, r, 0, Math.PI * 2);
        } else {
          ctx.moveTo(p.sx, p.sy - r);
          ctx.lineTo(p.sx + r, p.sy);
          ctx.lineTo(p.sx, p.sy + r);
          ctx.lineTo(p.sx - r, p.sy);
          ctx.closePath();
        }
        ctx.fill();
        ctx.stroke();
      }

      // Projectiles in 3D
      ctx.fillStyle = '#38bdf8';
      for (const proj of state.projectiles) {
        const p = project3DPoint(proj.x, proj.y, proj.z, w, h);
        const r = Math.max(2, 26 * p.scale);
        ctx.beginPath();
        ctx.arc(p.sx, p.sy, r, 0, Math.PI * 2);
        ctx.fill();
      }

      // Player 3D reticle ship
      const playerProj = project3DPoint(state.playerX, state.playerY, 1.35, w, h);
      ctx.strokeStyle = pkg.assets.shipColor;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(playerProj.sx, playerProj.sy - 14);
      ctx.lineTo(playerProj.sx + 20, playerProj.sy + 12);
      ctx.lineTo(playerProj.sx, playerProj.sy + 4);
      ctx.lineTo(playerProj.sx - 20, playerProj.sy + 12);
      ctx.closePath();
      ctx.stroke();
    } else {
      // 2D Tactical Plane (Top-down arcade mode)
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.12)';
      ctx.lineWidth = 1;
      for (let x = 0; x < w; x += 40) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
        ctx.stroke();
      }
      for (let y = 0; y < h; y += 40) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }

      const to2DX = (x: number) => w * 0.5 + x * (w * 0.42);
      const to2DY = (z: number) => h - (z / 10) * (h * 0.85) - 24;

      for (const ent of state.entities) {
        const ex = to2DX(ent.x);
        const ey = to2DY(ent.z);
        ctx.fillStyle = ent.kind === 'beacon' ? '#10b981' : pkg.assets.targetColor;
        ctx.beginPath();
        ctx.arc(ex, ey, 9, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.fillStyle = '#38bdf8';
      for (const proj of state.projectiles) {
        ctx.fillRect(to2DX(proj.x) - 2, to2DY(proj.z) - 6, 4, 12);
      }

      const px = to2DX(state.playerX);
      const py = h - 30;
      ctx.fillStyle = pkg.assets.shipColor;
      ctx.beginPath();
      ctx.moveTo(px, py - 14);
      ctx.lineTo(px + 14, py + 10);
      ctx.lineTo(px - 14, py + 10);
      ctx.closePath();
      ctx.fill();
    }

    // Minimal Canvas HUD
    ctx.fillStyle = '#e2e8f0';
    ctx.font = '600 12px "IBM Plex Mono", monospace';
    ctx.textAlign = 'left';
    ctx.fillText(`SCORE ${state.score}   WAVE ${state.wave}   SHIELD ${state.shield}`, 14, 22);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#38bdf8';
    ctx.fillText(`${state.mode} · x86-SmD32`, w - 14, 22);

    if (state.status === 'gameover') {
      ctx.fillStyle = 'rgba(5, 8, 20, 0.78)';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.font = '700 20px "Plus Jakarta Sans", sans-serif';
      ctx.fillText('SIMULATION COMPLETE — PRESS RESET', w / 2, h / 2);
    }

    ctx.restore();
  }
}
