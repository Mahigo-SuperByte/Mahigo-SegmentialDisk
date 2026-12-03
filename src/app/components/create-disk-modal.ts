import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  output,
  signal,
} from '@angular/core';
import {FormControl, FormGroup, ReactiveFormsModule, Validators} from '@angular/forms';
import {MatIconModule} from '@angular/material/icon';
import {ALL_SUB_BRANDS, getBrandSpec} from '../core/smd-format';
import {SmdStore} from '../core/smd-store';
import {LaserKey, SmdSubBrand} from '../core/smd-types';

@Component({
  selector: 'app-create-disk-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, MatIconModule],
  template: `
    <div
      class="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-disk-title"
    >
      <div
        class="bg-white border border-slate-200 rounded-xl w-full max-w-2xl max-h-[90vh] overflow-y-auto shadow-xl"
      >
        <div class="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <div>
            <h2 id="create-disk-title" class="text-lg font-semibold text-slate-900">
              Create SegmentialDisk Archive
            </h2>
            <p class="text-xs text-slate-500 mt-0.5">
              Master an encrypted multi-layer holographic optical disk with Password + LaserKey protection.
            </p>
          </div>
          <button
            type="button"
            (click)="closed.emit()"
            aria-label="Close create disk dialog"
            class="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
          >
            <mat-icon class="!text-[20px] !w-[20px] !h-[20px]">close</mat-icon>
          </button>
        </div>

        @if (createdResult(); as result) {
          <div class="p-6 space-y-4">
            <div class="p-4 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900">
              <div class="flex items-center gap-2 font-medium text-sm">
                <mat-icon class="!text-[18px] !w-[18px] !h-[18px]">check_circle</mat-icon>
                <span>
                  {{ result.volumeLabel }}{{ result.extension }} created and mounted
                </span>
              </div>
              <p class="text-xs text-emerald-800 mt-1">
                Back up your Decryption LaserKey now. Without both your password and this LaserKey, files on this disk cannot be decrypted.
              </p>
              <p class="text-xs font-medium text-emerald-900 mt-2">
                @if (store.currentUser(); as user) {
                  Saved automatically to Account ({{ user.email }}) and IndexedDB.
                } @else {
                  Saved automatically in browser IndexedDB.
                }
              </p>
            </div>

            <div class="bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-2 text-xs">
              <div class="flex justify-between">
                <span class="text-slate-500">LaserKey ID</span>
                <span class="font-mono font-medium text-slate-900">{{ result.laserKey.keyId }}</span>
              </div>
              <div class="flex justify-between">
                <span class="text-slate-500">Optical Wavelength</span>
                <span class="font-mono text-slate-900">{{ result.laserKey.wavelengthNm }}nm · {{ result.laserKey.polarizationDeg }}°</span>
              </div>
              <div class="flex justify-between">
                <span class="text-slate-500">Fingerprint</span>
                <span class="font-mono text-slate-900">{{ result.laserKey.fingerprint }}</span>
              </div>
            </div>

            <div class="flex flex-wrap items-center justify-end gap-3 pt-2">
              <button
                type="button"
                (click)="store.exportLaserKeyFile(result.laserKey)"
                class="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
              >
                <mat-icon class="!text-[16px] !w-[16px] !h-[16px]">download</mat-icon>
                <span>Download .laserkey Backup</span>
              </button>
              <button
                type="button"
                (click)="closed.emit()"
                class="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-sky-600 hover:bg-sky-700 rounded-lg cursor-pointer"
              >
                <span>Open Mounted Disk</span>
              </button>
            </div>
          </div>
        } @else {
          <form [formGroup]="form" (ngSubmit)="submitCreate()" class="p-6 space-y-4">
            @if (store.currentUser(); as user) {
              <div class="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center justify-between gap-3">
                <div class="flex items-center gap-2">
                  <mat-icon class="!text-[16px] !w-[16px] !h-[16px] text-emerald-700 shrink-0">
                    cloud_done
                  </mat-icon>
                  <span>
                    Saving to Account (<span class="font-medium">{{ user.email }}</span>) + IndexedDB Auto-Save
                  </span>
                </div>
              </div>
            } @else {
              <div class="p-3 rounded-lg bg-sky-50 border border-sky-200 text-xs text-slate-800 flex flex-wrap items-center justify-between gap-3">
                <div class="flex items-start gap-2">
                  <mat-icon class="!text-[16px] !w-[16px] !h-[16px] text-sky-700 shrink-0 mt-0.5">
                    storage
                  </mat-icon>
                  <div>
                    <div class="font-medium text-slate-900">
                      Auto-saving locally in IndexedDB
                    </div>
                    <div class="text-slate-600 mt-0.5">
                      Create disks immediately, or sign in to also save them to your Account.
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  (click)="store.openAuthModal()"
                  class="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-sky-800 bg-white border border-sky-300 hover:bg-sky-100 rounded-md cursor-pointer whitespace-nowrap shrink-0"
                >
                  <mat-icon class="!text-[14px] !w-[14px] !h-[14px]">login</mat-icon>
                  <span>Sign In to Save to Account</span>
                </button>
              </div>
            }

            <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  for="create-volume-label"
                  class="block text-sm font-medium text-slate-800 mb-1"
                >
                  Volume Label
                </label>
                <input
                  id="create-volume-label"
                  type="text"
                  formControlName="volumeLabel"
                  placeholder="ARCHIVE_VAULT_02"
                  class="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500/30 focus:border-sky-600"
                />
              </div>

              <div>
                <label
                  for="create-sub-brand"
                  class="block text-sm font-medium text-slate-800 mb-1"
                >
                  Sub-Brand Format
                </label>
                <select
                  id="create-sub-brand"
                  formControlName="subBrand"
                  (change)="onBrandChange()"
                  class="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500/30 focus:border-sky-600"
                >
                  @for (brand of subBrands; track brand) {
                    <option [value]="brand">
                      {{ brand }} ({{ getSpec(brand).extension }})
                    </option>
                  }
                </select>
              </div>
            </div>

            <div class="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700 space-y-1">
              <div class="font-medium text-slate-900">
                {{ selectedSpec().fullName }} ({{ selectedSpec().extension }})
              </div>
              <p class="text-slate-600">{{ selectedSpec().description }}</p>
              <div class="flex flex-wrap gap-x-3 gap-y-1 pt-1 font-mono text-slate-500">
                <span>Laser: {{ selectedSpec().laserWavelengthNm }}nm</span>
                <span>·</span>
                <span>Encoding: {{ selectedSpec().pitEncoding }}</span>
                <span>·</span>
                <span>{{ selectedSpec().unlimitedLayers ? 'Unlimited Holographic Stacking' : 'Fixed Layer Master' }}</span>
              </div>
            </div>

            <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  for="create-layer-count"
                  class="block text-sm font-medium text-slate-800 mb-1"
                >
                  Initial Holographic Layers
                </label>
                <input
                  id="create-layer-count"
                  type="number"
                  min="1"
                  max="24"
                  formControlName="layerCount"
                  class="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500/30 focus:border-sky-600"
                />
              </div>

              <div>
                <label
                  for="create-publisher"
                  class="block text-sm font-medium text-slate-800 mb-1"
                >
                  Publisher Metadata
                </label>
                <input
                  id="create-publisher"
                  type="text"
                  formControlName="publisher"
                  placeholder="Mahigo Optical Studio"
                  class="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500/30 focus:border-sky-600"
                />
              </div>
            </div>

            <div>
              <label
                for="create-description"
                class="block text-sm font-medium text-slate-800 mb-1"
              >
                Archive Description
              </label>
              <input
                id="create-description"
                type="text"
                formControlName="description"
                placeholder="Encrypted optical asset container"
                class="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500/30 focus:border-sky-600"
              />
            </div>

            <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  for="create-password"
                  class="block text-sm font-medium text-slate-800 mb-1"
                >
                  Encryption Password
                </label>
                <input
                  id="create-password"
                  type="password"
                  formControlName="password"
                  placeholder="Required master password"
                  class="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500/30 focus:border-sky-600"
                />
              </div>

              <div>
                <label
                  for="create-laserkey-mode"
                  class="block text-sm font-medium text-slate-800 mb-1"
                >
                  LaserKey Binding
                </label>
                <select
                  id="create-laserkey-mode"
                  formControlName="existingLaserKeyId"
                  class="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500/30 focus:border-sky-600"
                >
                  <option value="__new__">Generate New Dedicated LaserKey</option>
                  @for (key of store.laserKeys(); track key.fingerprint) {
                    <option [value]="key.keyId">
                      Use {{ key.keyId }} — {{ key.label }}
                    </option>
                  }
                </select>
              </div>
            </div>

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
                [disabled]="store.busyMessage() !== null"
                class="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-50 rounded-lg cursor-pointer"
              >
                <mat-icon class="!text-[18px] !w-[18px] !h-[18px]">album</mat-icon>
                <span>Master Encrypted Disk</span>
              </button>
            </div>
          </form>
        }
      </div>
    </div>
  `,
})
export class CreateDiskModal {
  readonly store = inject(SmdStore);
  readonly closed = output<void>();

  readonly subBrands = ALL_SUB_BRANDS;
  readonly selectedBrandSignal = signal<SmdSubBrand>('SmD-X');
  readonly selectedSpec = computed(() => getBrandSpec(this.selectedBrandSignal()));
  readonly formError = signal<string | null>(null);
  readonly createdResult = signal<{
    volumeLabel: string;
    extension: string;
    laserKey: LaserKey;
  } | null>(null);

  readonly form = new FormGroup({
    volumeLabel: new FormControl('ARCHIVE_VAULT_02', {
      nonNullable: true,
      validators: [Validators.required],
    }),
    subBrand: new FormControl<SmdSubBrand>('SmD-X', {nonNullable: true}),
    layerCount: new FormControl(3, {nonNullable: true}),
    publisher: new FormControl('Mahigo Optical Studio', {nonNullable: true}),
    description: new FormControl('Encrypted multi-layer holographic archive', {
      nonNullable: true,
    }),
    password: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required],
    }),
    existingLaserKeyId: new FormControl('__new__', {nonNullable: true}),
  });

  getSpec(brand: SmdSubBrand) {
    return getBrandSpec(brand);
  }

  onBrandChange(): void {
    const brand = this.form.controls.subBrand.value;
    this.selectedBrandSignal.set(brand);
    this.form.controls.layerCount.setValue(getBrandSpec(brand).defaultLayers);
  }

  async submitCreate(): Promise<void> {
    this.formError.set(null);
    const val = this.form.getRawValue();
    if (!val.volumeLabel.trim()) {
      this.formError.set('Volume label is required.');
      return;
    }
    if (!val.password.trim()) {
      this.formError.set('Please set a volume encryption password.');
      return;
    }

    const res = await this.store.createDisk({
      volumeLabel: val.volumeLabel.trim().toUpperCase().replace(/\s+/g, '_'),
      subBrand: val.subBrand,
      publisher: val.publisher,
      description: val.description,
      password: val.password,
      existingLaserKeyId:
        val.existingLaserKeyId === '__new__' ? undefined : val.existingLaserKeyId,
      layerCount: Math.max(1, Number(val.layerCount) || 2),
      seedReadme: true,
    });

    if (res) {
      this.createdResult.set({
        volumeLabel: res.disk.volumeLabel,
        extension: res.disk.extension,
        laserKey: res.laserKey,
      });
    } else if (this.store.errorMessage()) {
      this.formError.set(this.store.errorMessage());
    }
  }
}
