import {isPlatformBrowser} from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  PLATFORM_ID,
  signal,
} from '@angular/core';
import {FormControl, FormGroup, ReactiveFormsModule} from '@angular/forms';
import {MatIconModule} from '@angular/material/icon';
import {DomSanitizer, SafeUrl} from '@angular/platform-browser';
import {formatBytes, getBrandSpec} from '../core/smd-format';
import {SmdStore} from '../core/smd-store';
import {BabyRayLang, DecryptedSmdFile, SmdDiskArchive} from '../core/smd-types';

interface TrilingualPayload {
  format?: string;
  translations?: Partial<
    Record<
      BabyRayLang,
      {title: string; subtitle?: string; body: string}
    >
  >;
}

@Component({
  selector: 'app-file-inspector',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, MatIconModule],
  template: `
    <div class="bg-white border border-slate-200 rounded-xl overflow-hidden">
      @if (file(); as f) {
        <!-- Header -->
        <div class="px-5 py-4 border-b border-slate-200 flex flex-wrap items-start justify-between gap-4">
          <div class="min-w-0">
            <div class="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span class="font-mono">Layer L{{ f.layerIndex }}</span>
              <span aria-hidden="true">·</span>
              <span class="font-mono tabular-nums">{{ formatSize(f.sizeBytes) }}</span>
              <span aria-hidden="true">·</span>
              <span>{{ f.mimeType }}</span>
              <span aria-hidden="true">·</span>
              <span [class]="isReadOnlyFile() ? 'text-amber-700 font-medium' : 'text-emerald-700 font-medium'">
                {{ isReadOnlyFile() ? 'Read-Only Sector' : 'Rewritable Sector' }}
              </span>
              @if (f.sabeeProtected) {
                <span aria-hidden="true">·</span>
                <span class="text-sky-700 font-medium">Sabee Protected</span>
              }
            </div>
            <h3 class="text-base font-semibold text-slate-900 mt-1 truncate">
              {{ f.name }}
            </h3>
          </div>

          <div class="flex items-center gap-2 shrink-0">
            <div class="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                (click)="inspectorTab.set('content')"
                [class]="
                  inspectorTab() === 'content'
                    ? 'px-2.5 py-1 text-xs font-medium bg-white text-slate-900 rounded-md shadow-xs cursor-pointer whitespace-nowrap'
                    : 'px-2.5 py-1 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer whitespace-nowrap'
                "
              >
                Decrypted Content
              </button>
              <button
                type="button"
                (click)="inspectorTab.set('pits')"
                [class]="
                  inspectorTab() === 'pits'
                    ? 'px-2.5 py-1 text-xs font-medium bg-white text-slate-900 rounded-md shadow-xs cursor-pointer whitespace-nowrap'
                    : 'px-2.5 py-1 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer whitespace-nowrap'
                "
              >
                Microscopic Pit Binary
              </button>
            </div>
          </div>
        </div>

        @if (inspectorTab() === 'content') {
          <form [formGroup]="editForm" (ngSubmit)="saveChanges()" class="p-5 space-y-4">
            <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label
                  for="inspect-file-name"
                  class="block text-xs font-medium text-slate-600 mb-1"
                >
                  File Name
                </label>
                <input
                  id="inspect-file-name"
                  type="text"
                  formControlName="name"
                  [readonly]="isReadOnlyFile()"
                  class="w-full px-3 py-1.5 text-sm font-mono bg-white read-only:bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500/30"
                />
              </div>

              <div>
                <label
                  for="inspect-file-layer"
                  class="block text-xs font-medium text-slate-600 mb-1"
                >
                  Holographic Plane
                </label>
                <select
                  id="inspect-file-layer"
                  formControlName="layerIndex"
                  class="w-full px-3 py-1.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500/30"
                >
                  @for (layer of disk().layers; track layer.index) {
                    <option
                      [value]="layer.index"
                      [disabled]="layer.finalized && layer.index !== f.layerIndex"
                    >
                      L{{ layer.index }} ({{ layer.depthUm }} um){{ layer.finalized ? ' — Finalized' : '' }}
                    </option>
                  }
                </select>
              </div>

              <div>
                <label
                  for="inspect-file-notes"
                  class="block text-xs font-medium text-slate-600 mb-1"
                >
                  Sector Notes
                </label>
                <input
                  id="inspect-file-notes"
                  type="text"
                  formControlName="notes"
                  [readonly]="isReadOnlyFile()"
                  class="w-full px-3 py-1.5 text-sm bg-white read-only:bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500/30"
                />
              </div>
            </div>

            <!-- Trilingual Baby-ray Preview when inspecting localized JSON -->
            @if (localizedEntry(); as loc) {
              <div class="p-4 rounded-lg bg-sky-50/70 border border-sky-200 space-y-1.5">
                <div class="text-xs font-medium text-sky-800">
                  Baby-ray Localized View ({{ activeLanguageLabel() }})
                </div>
                <h4 class="text-base font-semibold text-slate-900">{{ loc.title }}</h4>
                @if (loc.subtitle) {
                  <div class="text-xs text-slate-600">{{ loc.subtitle }}</div>
                }
                <p class="text-sm text-slate-800 leading-relaxed pt-1">{{ loc.body }}</p>
              </div>
            }

            <!-- Multimedia Preview (Image / Video / Audio) -->
            @if (safeMediaUrl(); as mUrl) {
              @if (mediaKind() === 'image') {
                <div class="p-3 rounded-lg bg-slate-950 border border-slate-800 flex items-center justify-center">
                  <img
                    [src]="mUrl"
                    [alt]="f.name"
                    referrerpolicy="no-referrer"
                    class="max-h-56 w-auto rounded object-contain"
                  />
                </div>
              } @else if (mediaKind() === 'video') {
                <div class="p-2 rounded-lg bg-slate-950 border border-slate-800">
                  <video
                    [src]="mUrl"
                    controls
                    class="w-full max-h-60 rounded"
                  ></video>
                </div>
              } @else if (mediaKind() === 'audio') {
                <div class="p-3 rounded-lg bg-slate-50 border border-slate-200">
                  <audio [src]="mUrl" controls class="w-full"></audio>
                </div>
              }
            }

            @if (f.textPreview !== null) {
              <div>
                <label
                  for="inspect-file-body"
                  class="block text-xs font-medium text-slate-600 mb-1"
                >
                  Decrypted Payload ({{ isReadOnlyFile() ? 'Read-Only' : 'Editable UTF-8' }})
                </label>
                <textarea
                  id="inspect-file-body"
                  formControlName="textContent"
                  rows="7"
                  [readonly]="isReadOnlyFile()"
                  class="w-full p-3 text-xs font-mono leading-relaxed bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500/30"
                ></textarea>
              </div>
            } @else if (mediaKind() === 'binary') {
              <div class="p-4 rounded-lg bg-slate-50 border border-slate-200 space-y-2">
                <div class="text-xs font-medium text-slate-700">
                  Binary Asset Hex Preview (First 128 bytes)
                </div>
                <pre class="text-xs font-mono text-slate-600 whitespace-pre-wrap break-all">{{ binaryHexPreview() }}</pre>
              </div>
            }

            <div class="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200">
              <div class="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  (click)="store.exportDecryptedFile(f)"
                  class="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer whitespace-nowrap shrink-0"
                >
                  <mat-icon class="!text-[15px] !w-[15px] !h-[15px]">download</mat-icon>
                  <span>Download Decrypted</span>
                </button>

                @if (canDeleteFile()) {
                  <button
                    type="button"
                    (click)="deleteCurrentFile()"
                    class="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-lg cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <mat-icon class="!text-[15px] !w-[15px] !h-[15px]">delete_outline</mat-icon>
                    <span>Delete Sector</span>
                  </button>
                }
              </div>

              @if (!isReadOnlyFile()) {
                <button
                  type="submit"
                  [disabled]="store.busyMessage() !== null"
                  class="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-50 rounded-lg cursor-pointer whitespace-nowrap shrink-0"
                >
                  <mat-icon class="!text-[15px] !w-[15px] !h-[15px]">save</mat-icon>
                  <span>Save & Re-Encrypt</span>
                </button>
              } @else {
                <span class="text-xs text-amber-700">
                  {{ disk().subBrand }} prevents in-place sector modification.
                </span>
              }
            </div>
          </form>
        } @else {
          <div class="p-5 space-y-4">
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div class="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
                <div class="text-slate-500">Ciphertext Size & Pit Bits</div>
                <div class="font-mono tabular-nums text-slate-900 font-medium mt-1">
                  {{ formatSize(f.cipherByteLength) }} · {{ f.pitGeometry.totalBits.toLocaleString() }} optical bits
                </div>
              </div>
              <div class="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
                <div class="text-slate-500">Per-File Cipher SHA-256</div>
                <div class="font-mono text-slate-900 font-medium mt-1 truncate" [title]="f.sha256CipherHex">
                  {{ f.sha256CipherHex }}
                </div>
              </div>
            </div>

            @if (f.sabeeProtected) {
              <div class="p-3.5 rounded-lg bg-sky-50 border border-sky-200 text-xs text-sky-900 flex items-center justify-between gap-2">
                <span>SegmentaryBinaryEncryption (Sabee) Active</span>
                <span class="font-mono tabular-nums font-medium">{{ f.sabeeSegments }} x 16B Segments</span>
              </div>
            }

            <div class="p-4 rounded-lg bg-slate-950 text-slate-100 space-y-3">
              <div>
                <div class="flex items-center justify-between gap-2 text-xs text-slate-400">
                  <span>Microscopic Pit &amp; Reflective Land Groove Track</span>
                  <span class="font-mono text-slate-300">▄ Pit · ▀ Land</span>
                </div>
                <div class="font-mono text-base tracking-tight text-sky-400 mt-2 whitespace-nowrap overflow-x-auto pb-1">
                  {{ f.pitGeometry.pitAsciiPreview }}
                </div>
              </div>

              <div class="pt-2 border-t border-slate-800">
                <div class="text-xs text-slate-400">
                  Encrypted Optical Bitstream (Leading 96 bits)
                </div>
                <div class="font-mono text-xs text-slate-300 mt-1 break-all leading-relaxed">
                  {{ f.pitGeometry.binaryPreview }}
                </div>
              </div>
            </div>

            <div class="text-xs text-slate-600">
              Protocol: <span class="font-mono text-slate-900">{{ f.encryptionProtocol }}</span>
            </div>
          </div>
        }
      } @else {
        <div class="p-8 text-center text-sm text-slate-500">
          Select an encrypted file from the volume index to inspect its decrypted payload and microscopic pit bitstream.
        </div>
      }
    </div>
  `,
})
export class FileInspector {
  private readonly platformId = inject(PLATFORM_ID);
  private readonly sanitizer = inject(DomSanitizer);
  readonly store = inject(SmdStore);
  readonly disk = input.required<SmdDiskArchive>();
  readonly file = input<DecryptedSmdFile | null>(null);

  readonly inspectorTab = signal<'content' | 'pits'>('content');
  readonly safeMediaUrl = signal<SafeUrl | null>(null);

  readonly editForm = new FormGroup({
    name: new FormControl('', {nonNullable: true}),
    layerIndex: new FormControl(0, {nonNullable: true}),
    notes: new FormControl('', {nonNullable: true}),
    textContent: new FormControl('', {nonNullable: true}),
  });

  readonly brandSpec = computed(() => getBrandSpec(this.disk().subBrand));

  readonly mediaKind = computed<'image' | 'video' | 'audio' | 'text' | 'binary'>(() => {
    const f = this.file();
    if (!f) return 'binary';
    if (f.mimeType.startsWith('image/') || /\.(png|jpe?g|gif|webp|svg)$/i.test(f.name)) {
      return 'image';
    }
    if (f.mimeType.startsWith('video/') || /\.(mp4|webm|ogv|mov)$/i.test(f.name)) {
      return 'video';
    }
    if (f.mimeType.startsWith('audio/') || /\.(mp3|wav|ogg|flac)$/i.test(f.name)) {
      return 'audio';
    }
    if (f.textPreview !== null) return 'text';
    return 'binary';
  });

  readonly localizedEntry = computed(() => {
    const f = this.file();
    if (!f?.textPreview) return null;
    try {
      const parsed = JSON.parse(f.textPreview) as TrilingualPayload;
      const lang = this.store.babyRayLanguage();
      return parsed.translations?.[lang] ?? null;
    } catch {
      return null;
    }
  });

  readonly activeLanguageLabel = computed(() => {
    const lang = this.store.babyRayLanguage();
    if (lang === 'ja') return '日本語 · Japanese';
    if (lang === 'bn') return 'বাংলা · Bengali';
    return 'English';
  });

  readonly isReadOnlyFile = computed(() => {
    const f = this.file();
    if (!f) return true;
    const spec = this.brandSpec();
    const layer = this.disk().layers.find((l) => l.index === f.layerIndex);
    return !spec.canEdit || f.finalized || Boolean(layer?.finalized);
  });

  readonly canDeleteFile = computed(() => {
    const f = this.file();
    if (!f) return false;
    const spec = this.brandSpec();
    const layer = this.disk().layers.find((l) => l.index === f.layerIndex);
    return spec.canDelete && !f.finalized && !layer?.finalized;
  });

  readonly binaryHexPreview = computed(() => {
    const f = this.file();
    if (!f) return '';
    return Array.from(f.contentBytes.slice(0, 128))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join(' ');
  });

  constructor() {
    effect((onCleanup) => {
      const f = this.file();
      if (!f) {
        this.safeMediaUrl.set(null);
        return;
      }

      this.editForm.patchValue({
        name: f.name,
        layerIndex: f.layerIndex,
        notes: f.notes,
        textContent: f.textPreview ?? '',
      });
      if (this.isReadOnlyFile()) {
        this.editForm.controls.layerIndex.disable();
      } else {
        this.editForm.controls.layerIndex.enable();
      }

      const kind = this.mediaKind();
      if (
        isPlatformBrowser(this.platformId) &&
        (kind === 'image' || kind === 'video' || kind === 'audio')
      ) {
        const copy = new Uint8Array(f.contentBytes);
        const blob = new Blob([copy.buffer], {type: f.mimeType});
        const objUrl = URL.createObjectURL(blob);
        this.safeMediaUrl.set(this.sanitizer.bypassSecurityTrustUrl(objUrl));
        onCleanup(() => URL.revokeObjectURL(objUrl));
      } else {
        this.safeMediaUrl.set(null);
      }
    });
  }

  formatSize(bytes: number): string {
    return formatBytes(bytes);
  }

  async saveChanges(): Promise<void> {
    const f = this.file();
    if (!f || this.isReadOnlyFile()) return;
    const val = this.editForm.getRawValue();
    const bytes =
      f.textPreview !== null
        ? new TextEncoder().encode(val.textContent)
        : f.contentBytes;

    await this.store.editFileOnDisk(this.disk().id, f.id, {
      name: val.name,
      contentBytes: bytes,
      notes: val.notes,
      layerIndex: Number(val.layerIndex),
    });
  }

  deleteCurrentFile(): void {
    const f = this.file();
    if (!f) return;
    this.store.deleteFileFromDisk(this.disk().id, f.id);
  }
}
