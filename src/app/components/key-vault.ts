import {
  ChangeDetectionStrategy,
  Component,
  inject,
  signal,
} from '@angular/core';
import {FormControl, FormGroup, ReactiveFormsModule, Validators} from '@angular/forms';
import {MatIconModule} from '@angular/material/icon';
import {serializeLaserKeyCompact} from '../core/smd-crypto';
import {SmdStore} from '../core/smd-store';
import {LaserKey} from '../core/smd-types';

@Component({
  selector: 'app-key-vault',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, MatIconModule],
  template: `
    <div class="space-y-6">
      <div class="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 class="text-xl font-semibold text-slate-900">
            Decryption LaserKey Vault
          </h2>
          <p class="text-sm text-slate-600 mt-1">
            LaserKeys provide the optical phase matrix, 256-bit secret material, and escrowed volume password recovery when a volume password is forgotten or mistyped.
          </p>
        </div>

        <label
          for="vault-import-file"
          class="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer whitespace-nowrap shrink-0"
        >
          <mat-icon class="!text-[16px] !w-[16px] !h-[16px]">upload_file</mat-icon>
          <span>Import .laserkey File</span>
          <input
            id="vault-import-file"
            type="file"
            accept=".laserkey,.json,.txt"
            class="sr-only"
            (change)="onFileImport($event)"
          />
        </label>
      </div>

      <div class="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <!-- Create / Import Column -->
        <div class="space-y-6">
          <form
            [formGroup]="createForm"
            (ngSubmit)="createKey()"
            class="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
          >
            <h3 class="text-sm font-semibold text-slate-900">
              Generate New LaserKey
            </h3>
            <div>
              <label
                for="new-key-label"
                class="block text-xs font-medium text-slate-700 mb-1"
              >
                Key Label
              </label>
              <input
                id="new-key-label"
                type="text"
                formControlName="label"
                placeholder="Optical Vault Key"
                class="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500/30"
              />
            </div>

            <div>
              <label
                for="new-key-wavelength"
                class="block text-xs font-medium text-slate-700 mb-1"
              >
                Laser Wavelength Calibration
              </label>
              <select
                id="new-key-wavelength"
                formControlName="wavelengthNm"
                class="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500/30"
              >
                <option [value]="380">380nm — Deep-UV (SmD-X)</option>
                <option [value]="405">405nm — Game / Write-Once (SmD-G / SmD-R)</option>
                <option [value]="445">445nm — Mini Optical (Baby-ray)</option>
                <option [value]="450">450nm — Phase-Change Cobalt (SmD-RW)</option>
                <option [value]="488">488nm — Cyan ISO (SmD-ISO)</option>
                <option [value]="532">532nm — Master Green (SmD-ROM)</option>
              </select>
            </div>

            <button
              type="submit"
              class="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-sky-600 hover:bg-sky-700 rounded-lg cursor-pointer"
            >
              <mat-icon class="!text-[16px] !w-[16px] !h-[16px]">vpn_key</mat-icon>
              <span>Generate LaserKey</span>
            </button>
          </form>

          <form
            [formGroup]="importForm"
            (ngSubmit)="importText()"
            class="bg-white border border-slate-200 rounded-xl p-5 space-y-3"
          >
            <h3 class="text-sm font-semibold text-slate-900">
              Paste LaserKey Token
            </h3>
            <textarea
              formControlName="rawText"
              rows="3"
              aria-label="LaserKey token or JSON"
              placeholder="MSMD-LK::... or .laserkey JSON"
              class="w-full px-3 py-2 text-xs font-mono bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500/30"
            ></textarea>
            <button
              type="submit"
              class="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
            >
              <mat-icon class="!text-[16px] !w-[16px] !h-[16px]">add</mat-icon>
              <span>Import to Vault</span>
            </button>
          </form>
        </div>

        <!-- Keys List -->
        <div class="lg:col-span-2 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div class="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-2">
            <h3 class="text-sm font-semibold text-slate-900">
              Stored LaserKeys ({{ store.laserKeys().length }})
            </h3>
            @if (copiedKeyId(); as cid) {
              <span class="text-xs font-medium text-emerald-700">
                Copied token for {{ cid }}
              </span>
            } @else if (copiedPasswordKeyId(); as pid) {
              <span class="text-xs font-medium text-emerald-700">
                Copied volume password for {{ pid }}
              </span>
            }
          </div>

          <div class="divide-y divide-slate-200">
            @for (key of store.laserKeys(); track key.fingerprint) {
              <div
                [class]="
                  store.highlightedKeyId() === key.keyId
                    ? 'p-4 space-y-3 bg-sky-50/70 ring-1 ring-inset ring-sky-400'
                    : 'p-4 space-y-3 hover:bg-slate-50/70'
                "
              >
                <div class="flex flex-wrap items-center justify-between gap-4">
                  <div class="min-w-0">
                    <div class="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span class="font-mono font-medium text-sky-700">{{ key.keyId }}</span>
                      <span aria-hidden="true">·</span>
                      <span class="font-mono tabular-nums">{{ key.wavelengthNm }}nm</span>
                      <span aria-hidden="true">·</span>
                      <span class="font-mono tabular-nums">{{ key.polarizationDeg }}°</span>
                      @if (key.linkedVolumeLabel) {
                        <span aria-hidden="true">·</span>
                        <span class="font-mono text-slate-700">{{ key.linkedVolumeLabel }}</span>
                      }
                    </div>
                    <div class="text-sm font-medium text-slate-900 mt-0.5">
                      {{ key.label }}
                    </div>
                    <div class="text-xs font-mono text-slate-500 mt-0.5">
                      FP {{ key.fingerprint }} · Phase {{ key.phaseMatrix }}
                    </div>
                  </div>

                  <div class="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      (click)="copyToken(key)"
                      class="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer whitespace-nowrap"
                    >
                      <mat-icon class="!text-[15px] !w-[15px] !h-[15px]">content_copy</mat-icon>
                      <span>Copy Token</span>
                    </button>
                    <button
                      type="button"
                      (click)="store.exportLaserKeyFile(key)"
                      class="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer whitespace-nowrap"
                    >
                      <mat-icon class="!text-[15px] !w-[15px] !h-[15px]">download</mat-icon>
                      <span>.laserkey</span>
                    </button>
                  </div>
                </div>

                @if (key.volumePasswordRecovery; as recoveryPwd) {
                  <div class="flex flex-wrap items-center justify-between gap-3 px-3 py-2.5 rounded-lg bg-slate-50 border border-slate-200 text-xs">
                    <div class="flex flex-wrap items-center gap-2 min-w-0">
                      <mat-icon class="!text-[15px] !w-[15px] !h-[15px] text-amber-600 shrink-0">
                        password
                      </mat-icon>
                      <span class="font-medium text-slate-700">
                        Volume Password Recovery{{ key.linkedVolumeLabel ? ' (' + key.linkedVolumeLabel + ')' : '' }}:
                      </span>
                      <span
                        class="font-mono font-semibold text-slate-900 bg-white border border-slate-200 rounded px-2 py-0.5"
                      >
                        {{ isPasswordRevealed(key.fingerprint) ? recoveryPwd : '••••••••••••' }}
                      </span>
                    </div>

                    <div class="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        (click)="toggleRevealPassword(key.fingerprint)"
                        [attr.aria-label]="
                          (isPasswordRevealed(key.fingerprint) ? 'Hide' : 'Reveal') +
                          ' volume password for ' +
                          key.label
                        "
                        class="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-md cursor-pointer whitespace-nowrap"
                      >
                        <mat-icon class="!text-[14px] !w-[14px] !h-[14px]">
                          {{ isPasswordRevealed(key.fingerprint) ? 'visibility_off' : 'visibility' }}
                        </mat-icon>
                        <span>{{ isPasswordRevealed(key.fingerprint) ? 'Hide Password' : 'Reveal Password' }}</span>
                      </button>

                      <button
                        type="button"
                        (click)="copyVolumePassword(key)"
                        [attr.aria-label]="'Copy volume password for ' + key.label"
                        class="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-md cursor-pointer whitespace-nowrap"
                      >
                        <mat-icon class="!text-[14px] !w-[14px] !h-[14px]">content_copy</mat-icon>
                        <span>Copy Password</span>
                      </button>

                      @if (hasLinkedDisk(key.fingerprint)) {
                        <button
                          type="button"
                          (click)="unlockVolumeForKey(key.fingerprint)"
                          class="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-sky-700 bg-sky-50 border border-sky-200 hover:bg-sky-100 rounded-md cursor-pointer whitespace-nowrap"
                        >
                          <mat-icon class="!text-[14px] !w-[14px] !h-[14px]">lock_open</mat-icon>
                          <span>Go to Volume</span>
                        </button>
                      }
                    </div>
                  </div>
                }
              </div>
            }
          </div>
        </div>
      </div>
    </div>
  `,
})
export class KeyVault {
  readonly store = inject(SmdStore);
  readonly copiedKeyId = signal<string | null>(null);
  readonly copiedPasswordKeyId = signal<string | null>(null);
  readonly revealedPasswords = signal<Record<string, boolean>>({});

  readonly createForm = new FormGroup({
    label: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required],
    }),
    wavelengthNm: new FormControl(380, {nonNullable: true}),
  });

  readonly importForm = new FormGroup({
    rawText: new FormControl('', {nonNullable: true}),
  });

  isPasswordRevealed(fingerprint: string): boolean {
    return Boolean(this.revealedPasswords()[fingerprint]);
  }

  toggleRevealPassword(fingerprint: string): void {
    this.revealedPasswords.update((map) => ({
      ...map,
      [fingerprint]: !map[fingerprint],
    }));
  }

  hasLinkedDisk(fingerprint: string): boolean {
    return this.store.disks().some((d) => d.requiredKeyFingerprint === fingerprint);
  }

  unlockVolumeForKey(fingerprint: string): void {
    this.store.openVolumeByKeyFingerprint(fingerprint);
  }

  async copyVolumePassword(key: LaserKey): Promise<void> {
    if (!key.volumePasswordRecovery) return;
    try {
      await navigator.clipboard.writeText(key.volumePasswordRecovery);
      this.copiedPasswordKeyId.set(key.keyId);
      setTimeout(() => this.copiedPasswordKeyId.set(null), 2000);
    } catch {
      this.store.noticeMessage.set(
        `${key.label} Volume Password: ${key.volumePasswordRecovery}`,
      );
    }
  }

  async createKey(): Promise<void> {
    const {label, wavelengthNm} = this.createForm.getRawValue();
    await this.store.createNewLaserKey(
      label.trim() || 'Optical Reference Key',
      Number(wavelengthNm),
    );
    this.createForm.controls.label.setValue('');
  }

  importText(): void {
    const raw = this.importForm.controls.rawText.value;
    const key = this.store.importLaserKeyText(raw);
    if (key) {
      this.importForm.controls.rawText.setValue('');
    }
  }

  async onFileImport(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    const text = await file.text();
    this.store.importLaserKeyText(text);
    input.value = '';
  }

  async copyToken(key: LaserKey): Promise<void> {
    const token = serializeLaserKeyCompact(key);
    try {
      await navigator.clipboard.writeText(token);
      this.copiedKeyId.set(key.keyId);
      setTimeout(() => this.copiedKeyId.set(null), 2000);
    } catch {
      this.store.noticeMessage.set(`LaserKey token: ${token.slice(0, 44)}...`);
    }
  }
}
