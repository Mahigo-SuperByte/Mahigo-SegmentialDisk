import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  OnInit,
  output,
  signal,
} from '@angular/core';
import {FormControl, FormGroup, ReactiveFormsModule, Validators} from '@angular/forms';
import {MatIconModule} from '@angular/material/icon';
import {formatBytes} from '../core/smd-format';
import {SmdStore} from '../core/smd-store';
import {SmdDiskArchive} from '../core/smd-types';

@Component({
  selector: 'app-add-file-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, MatIconModule],
  template: `
    <div
      class="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-file-title"
    >
      <div
        class="bg-white border border-slate-200 rounded-xl w-full max-w-xl shadow-xl overflow-hidden"
      >
        <div class="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <div>
            <h2 id="add-file-title" class="text-lg font-semibold text-slate-900">
              Burn Encrypted File to Holographic Layer
            </h2>
            <p class="text-xs text-slate-500 mt-0.5">
              Target: {{ disk().volumeLabel }}{{ disk().extension }}
            </p>
          </div>
          <button
            type="button"
            (click)="closed.emit()"
            aria-label="Close add file dialog"
            class="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
          >
            <mat-icon class="!text-[20px] !w-[20px] !h-[20px]">close</mat-icon>
          </button>
        </div>

        <form [formGroup]="form" (ngSubmit)="submitFile()" class="p-6 space-y-4">
          <div class="flex items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit">
            <button
              type="button"
              (click)="mode.set('text')"
              [class]="
                mode() === 'text'
                  ? 'px-3 py-1.5 text-xs font-medium bg-white text-slate-900 rounded-md shadow-xs cursor-pointer'
                  : 'px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer'
              "
            >
              Create Text Asset
            </button>
            <button
              type="button"
              (click)="mode.set('upload')"
              [class]="
                mode() === 'upload'
                  ? 'px-3 py-1.5 text-xs font-medium bg-white text-slate-900 rounded-md shadow-xs cursor-pointer'
                  : 'px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer'
              "
            >
              Upload Local File
            </button>
          </div>

          @if (mode() === 'upload') {
            <div class="p-4 rounded-lg border border-dashed border-slate-300 bg-slate-50 text-center">
              <label
                for="burn-local-file"
                class="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-sky-700 bg-white border border-sky-200 hover:bg-sky-50 rounded-lg cursor-pointer"
              >
                <mat-icon class="!text-[16px] !w-[16px] !h-[16px]">upload_file</mat-icon>
                <span>Choose File from Device</span>
                <input
                  id="burn-local-file"
                  type="file"
                  class="sr-only"
                  (change)="onFileSelected($event)"
                />
              </label>
              @if (uploadedFile(); as uf) {
                <p class="text-xs font-mono text-slate-700 mt-2">
                  Selected: {{ uf.name }} ({{ formatSize(uf.bytes.length) }})
                </p>
              } @else {
                <p class="text-xs text-slate-500 mt-2">
                  Any file type is encrypted with a unique 256-bit File Encryption Key.
                </p>
              }
            </div>
          }

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                for="add-file-name"
                class="block text-sm font-medium text-slate-800 mb-1"
              >
                File Name
              </label>
              <input
                id="add-file-name"
                type="text"
                formControlName="name"
                placeholder="layer-data.txt"
                class="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500/30"
              />
            </div>

            <div>
              <label
                for="add-file-layer"
                class="block text-sm font-medium text-slate-800 mb-1"
              >
                Target Holographic Layer
              </label>
              <select
                id="add-file-layer"
                formControlName="layerIndex"
                class="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500/30"
              >
                @for (layer of openLayers(); track layer.index) {
                  <option [value]="layer.index">
                    L{{ layer.index }} — {{ layer.name }} ({{ layer.depthUm }} um)
                  </option>
                }
              </select>
            </div>
          </div>

          <div>
            <label
              for="add-file-notes"
              class="block text-sm font-medium text-slate-800 mb-1"
            >
              Sector Notes
            </label>
            <input
              id="add-file-notes"
              type="text"
              formControlName="notes"
              placeholder="Optional encrypted metadata note"
              class="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500/30"
            />
          </div>

          @if (mode() === 'text') {
            <div>
              <label
                for="add-file-content"
                class="block text-sm font-medium text-slate-800 mb-1"
              >
                File Content
              </label>
              <textarea
                id="add-file-content"
                formControlName="textContent"
                rows="6"
                placeholder="Enter text, JSON, markdown, or configuration payload..."
                class="w-full p-3 text-xs font-mono bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500/30"
              ></textarea>
            </div>
          }

          @if (formError(); as err) {
            <div
              role="alert"
              class="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs"
            >
              {{ err }}
            </div>
          }

          <div class="flex items-center justify-end gap-3 pt-2 border-t border-slate-200">
            <button
              type="button"
              (click)="closed.emit()"
              class="px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 rounded-lg cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              [disabled]="openLayers().length === 0 || store.busyMessage() !== null"
              class="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-50 rounded-lg cursor-pointer"
            >
              <mat-icon class="!text-[18px] !w-[18px] !h-[18px]">bolt</mat-icon>
              <span>Encrypt & Burn File</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  `,
})
export class AddFileModal implements OnInit {
  readonly store = inject(SmdStore);
  readonly disk = input.required<SmdDiskArchive>();
  readonly closed = output<void>();

  readonly mode = signal<'text' | 'upload'>('text');
  readonly formError = signal<string | null>(null);
  readonly uploadedFile = signal<{
    name: string;
    mimeType: string;
    bytes: Uint8Array;
  } | null>(null);

  readonly openLayers = computed(() =>
    this.disk().layers.filter((l) => !l.finalized),
  );

  readonly form = new FormGroup({
    name: new FormControl('holographic-note.txt', {
      nonNullable: true,
      validators: [Validators.required],
    }),
    layerIndex: new FormControl(0, {nonNullable: true}),
    notes: new FormControl('', {nonNullable: true}),
    textContent: new FormControl('', {nonNullable: true}),
  });

  ngOnInit(): void {
    const firstOpen = this.openLayers()[0];
    if (firstOpen) {
      this.form.controls.layerIndex.setValue(firstOpen.index);
    }
  }

  formatSize(bytes: number): string {
    return formatBytes(bytes);
  }

  async onFileSelected(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    const buffer = await file.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    this.uploadedFile.set({
      name: file.name,
      mimeType: this.inferMimeType(file.name, file.type),
      bytes,
    });
    this.form.controls.name.setValue(file.name);
    input.value = '';
  }

  private inferMimeType(fileName: string, browserType: string): string {
    if (browserType) return browserType;
    const lower = fileName.toLowerCase();
    if (lower.endsWith('.png')) return 'image/png';
    if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
    if (lower.endsWith('.webp')) return 'image/webp';
    if (lower.endsWith('.gif')) return 'image/gif';
    if (lower.endsWith('.svg')) return 'image/svg+xml';
    if (lower.endsWith('.mp4')) return 'video/mp4';
    if (lower.endsWith('.webm')) return 'video/webm';
    if (lower.endsWith('.mp3')) return 'audio/mpeg';
    if (lower.endsWith('.wav')) return 'audio/wav';
    if (lower.endsWith('.json')) return 'application/json';
    if (lower.endsWith('.js')) return 'application/javascript';
    if (lower.endsWith('.md')) return 'text/markdown';
    if (lower.endsWith('.txt')) return 'text/plain';
    return 'application/octet-stream';
  }

  async submitFile(): Promise<void> {
    this.formError.set(null);
    const val = this.form.getRawValue();
    if (!val.name.trim()) {
      this.formError.set('File name is required.');
      return;
    }

    let contentBytes: Uint8Array;
    let mimeType = 'text/plain';

    if (this.mode() === 'upload') {
      const uf = this.uploadedFile();
      if (!uf) {
        this.formError.set('Please select a file from your device.');
        return;
      }
      contentBytes = uf.bytes;
      mimeType = uf.mimeType;
    } else {
      if (!val.textContent.trim()) {
        this.formError.set('Please enter file content before burning.');
        return;
      }
      contentBytes = new TextEncoder().encode(val.textContent);
      if (val.name.endsWith('.json')) mimeType = 'application/json';
      else if (val.name.endsWith('.md')) mimeType = 'text/markdown';
      else if (val.name.endsWith('.csv')) mimeType = 'text/csv';
    }

    const ok = await this.store.addFileToDisk(this.disk().id, {
      name: val.name.trim(),
      mimeType,
      contentBytes,
      layerIndex: Number(val.layerIndex),
      notes: val.notes,
    });

    if (ok) {
      this.closed.emit();
    } else if (this.store.errorMessage()) {
      this.formError.set(this.store.errorMessage());
    }
  }
}
