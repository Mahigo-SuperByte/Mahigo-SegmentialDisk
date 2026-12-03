import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
} from '@angular/core';
import {FormControl, FormGroup, ReactiveFormsModule, Validators} from '@angular/forms';
import {MatIconModule} from '@angular/material/icon';
import {getBrandSpec} from '../core/smd-format';
import {DEMO_UNLOCK_HINTS, SmdStore} from '../core/smd-store';
import {SmdDiskArchive} from '../core/smd-types';

@Component({
  selector: 'app-unlock-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, MatIconModule],
  template: `
    <div class="bg-white border border-slate-200 rounded-xl p-6 w-full">
      <div class="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <!-- Left: Encrypted Header & Key Requirements -->
        <div class="lg:col-span-5 space-y-4">
          <div>
            <div class="flex items-center gap-2 text-xs text-slate-500">
              <span class="font-medium text-amber-700">Encrypted Volume</span>
              <span aria-hidden="true">·</span>
              <span class="font-mono">{{ disk().subBrand }} ({{ disk().extension }})</span>
              <span aria-hidden="true">·</span>
              <span class="font-mono tabular-nums">{{ disk().laserWavelengthNm }}nm</span>
            </div>
            <h2 class="text-lg font-semibold text-slate-900 mt-1">
              Decrypt & Mount Volume
            </h2>
            <p class="text-xs text-slate-600 mt-1">
              {{ disk().description || brandSpec().description }}
            </p>
          </div>

          <dl class="space-y-2.5 pt-3 border-t border-slate-200 text-xs">
            <div class="flex items-center justify-between gap-2">
              <dt class="text-slate-500">Required LaserKey</dt>
              <dd class="font-mono font-medium text-slate-900">{{ disk().requiredKeyId }}</dd>
            </div>
            <div class="flex items-center justify-between gap-2">
              <dt class="text-slate-500">Key Fingerprint</dt>
              <dd class="font-mono font-medium text-slate-900">{{ disk().requiredKeyFingerprint }}</dd>
            </div>
            <div class="flex items-center justify-between gap-2">
              <dt class="text-slate-500">Encrypted Payloads</dt>
              <dd class="font-mono tabular-nums font-medium text-slate-900">
                {{ disk().files.length }} files · {{ disk().layers.length }} layers
              </dd>
            </div>
            <div class="flex items-center justify-between gap-2">
              <dt class="text-slate-500">Protocol</dt>
              <dd class="font-mono text-slate-700">{{ disk().protocol.volumeCipher }}</dd>
            </div>
          </dl>

          @if (demoHint(); as hint) {
            <button
              type="button"
              (click)="fillDemoCredentials(hint.password)"
              class="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-sky-700 bg-sky-50 hover:bg-sky-100 border border-sky-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <mat-icon class="!text-[16px] !w-[16px] !h-[16px]">vpn_key</mat-icon>
              <span>Load Demo Credentials</span>
            </button>
          }
        </div>

        <!-- Right: Password + LaserKey Form -->
        <form [formGroup]="form" (ngSubmit)="submitUnlock()" class="lg:col-span-7 space-y-4">
          <div>
            <div class="flex items-center justify-between gap-2 mb-1.5">
              <label
                for="unlock-password"
                class="block text-sm font-medium text-slate-800"
              >
                Volume Password
              </label>
              <button
                type="button"
                (click)="toggleRecoveryHelp()"
                class="text-xs font-medium text-sky-700 hover:text-sky-800 cursor-pointer"
              >
                Forgot / Mistaken Password?
              </button>
            </div>
            <div class="relative">
              <input
                id="unlock-password"
                [type]="showPassword() ? 'text' : 'password'"
                formControlName="password"
                placeholder="Enter volume encryption password"
                class="w-full px-3.5 py-2 pr-10 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500/30 focus:border-sky-600"
              />
              <button
                type="button"
                (click)="showPassword.set(!showPassword())"
                class="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-800 p-1 cursor-pointer"
                [attr.aria-label]="showPassword() ? 'Hide password' : 'Show password'"
              >
                <mat-icon class="!text-[18px] !w-[18px] !h-[18px]">
                  {{ showPassword() ? 'visibility_off' : 'visibility' }}
                </mat-icon>
              </button>
            </div>
          </div>

          @if (showRecoveryHelp()) {
            <div class="p-3.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-950 space-y-2.5">
              @if (matchingVaultKey(); as vk) {
                @if (vk.volumePasswordRecovery) {
                  <p>
                    A backed-up Volume Password for <span class="font-semibold">{{ vk.label }}</span> ({{ vk.keyId }}) is stored in the <span class="font-semibold">LaserKey Vault</span>.
                  </p>
                  <div class="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      (click)="recoverPasswordFromVault()"
                      class="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-sky-600 hover:bg-sky-700 rounded-md cursor-pointer"
                    >
                      <mat-icon class="!text-[15px] !w-[15px] !h-[15px]">vpn_key</mat-icon>
                      <span>Recover Password from Vault</span>
                    </button>
                    <button
                      type="button"
                      (click)="store.openVaultForKey(disk().requiredKeyId)"
                      class="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-amber-900 bg-white border border-amber-300 hover:bg-amber-100 rounded-md cursor-pointer"
                    >
                      <mat-icon class="!text-[15px] !w-[15px] !h-[15px]">shield</mat-icon>
                      <span>Open LaserKey Vault</span>
                    </button>
                  </div>
                } @else {
                  <p>
                    Check your <span class="font-semibold">LaserKey Vault</span> for {{ disk().requiredKeyId }} recovery details.
                  </p>
                  <button
                    type="button"
                    (click)="store.openVaultForKey(disk().requiredKeyId)"
                    class="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-amber-900 bg-white border border-amber-300 hover:bg-amber-100 rounded-md cursor-pointer"
                  >
                    <mat-icon class="!text-[15px] !w-[15px] !h-[15px]">shield</mat-icon>
                    <span>Open LaserKey Vault</span>
                  </button>
                }
              } @else {
                <p>
                  Required LaserKey {{ disk().requiredKeyId }} is not in the local LaserKey Vault yet. Import your .laserkey file or open the LaserKey Vault.
                </p>
                <button
                  type="button"
                  (click)="store.openVaultForKey(disk().requiredKeyId)"
                  class="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-amber-900 bg-white border border-amber-300 hover:bg-amber-100 rounded-md cursor-pointer"
                >
                  <mat-icon class="!text-[15px] !w-[15px] !h-[15px]">shield</mat-icon>
                  <span>Open LaserKey Vault</span>
                </button>
              }
            </div>
          }

          <div>
            <div class="flex items-center justify-between gap-2 mb-1.5">
              <label
                for="unlock-key-select"
                class="block text-sm font-medium text-slate-800"
              >
                Decryption LaserKey
              </label>
              <label
                for="upload-laserkey-file"
                class="inline-flex items-center gap-1 text-xs font-medium text-sky-700 hover:text-sky-800 cursor-pointer"
              >
                <mat-icon class="!text-[15px] !w-[15px] !h-[15px]">upload_file</mat-icon>
                <span>Import .laserkey file</span>
                <input
                  id="upload-laserkey-file"
                  type="file"
                  accept=".laserkey,.json,.txt"
                  class="sr-only"
                  (change)="onLaserKeyFileSelected($event)"
                />
              </label>
            </div>

            <select
              id="unlock-key-select"
              formControlName="selectedKeyId"
              class="w-full px-3.5 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500/30 focus:border-sky-600"
            >
              <option value="__paste__">Paste custom LaserKey token or JSON below</option>
              @for (key of store.laserKeys(); track key.fingerprint) {
                <option [value]="key.keyId">
                  {{ key.keyId }} — {{ key.label }} ({{ key.wavelengthNm }}nm)
                  {{ key.fingerprint === disk().requiredKeyFingerprint ? ' [Matches Volume]' : '' }}
                </option>
              }
            </select>
          </div>

          @if (form.controls.selectedKeyId.value === '__paste__') {
            <div>
              <label
                for="unlock-key-raw"
                class="block text-xs font-medium text-slate-600 mb-1"
              >
                LaserKey Payload (MSMD-LK::... or JSON)
              </label>
              <textarea
                id="unlock-key-raw"
                formControlName="rawKeyText"
                rows="3"
                placeholder="Paste exported .laserkey JSON or MSMD-LK:: token"
                class="w-full px-3 py-2 text-xs font-mono bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500/30 focus:border-sky-600"
              ></textarea>
            </div>
          }

          @if (store.errorMessage(); as err) {
            <div
              role="alert"
              class="p-3.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-900 text-xs space-y-2.5"
            >
              <div class="flex items-start gap-2.5">
                <mat-icon class="!text-[16px] !w-[16px] !h-[16px] shrink-0 mt-0.5 text-rose-700">
                  error_outline
                </mat-icon>
                <span>{{ err }}</span>
              </div>
              @if (matchingVaultKey(); as vk) {
                @if (vk.volumePasswordRecovery) {
                  <div class="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-rose-200/80">
                    <span class="text-rose-800">
                      Forgotten or mistaken password? The Volume Password for <span class="font-semibold">{{ vk.label }}</span> is available in the LaserKey Vault.
                    </span>
                    <div class="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        (click)="recoverPasswordFromVault()"
                        class="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-white bg-sky-600 hover:bg-sky-700 rounded-md cursor-pointer"
                      >
                        <mat-icon class="!text-[14px] !w-[14px] !h-[14px]">vpn_key</mat-icon>
                        <span>Recover Password</span>
                      </button>
                      <button
                        type="button"
                        (click)="store.openVaultForKey(disk().requiredKeyId)"
                        class="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-rose-900 bg-white border border-rose-300 hover:bg-rose-100 rounded-md cursor-pointer"
                      >
                        <mat-icon class="!text-[14px] !w-[14px] !h-[14px]">shield</mat-icon>
                        <span>Open LaserKey Vault</span>
                      </button>
                    </div>
                  </div>
                }
              }
            </div>
          }

          <div class="flex items-center justify-end pt-1">
            <button
              type="submit"
              [disabled]="store.busyMessage() !== null"
              class="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <mat-icon class="!text-[18px] !w-[18px] !h-[18px]">lock_open</mat-icon>
              <span>
                {{ store.busyMessage() ? 'Decrypting...' : 'Decrypt & Mount Disk' }}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  `,
})
export class UnlockPanel {
  readonly store = inject(SmdStore);
  readonly disk = input.required<SmdDiskArchive>();
  readonly showPassword = signal(false);
  readonly showRecoveryHelp = signal(false);

  readonly brandSpec = computed(() => getBrandSpec(this.disk().subBrand));
  readonly demoHint = computed(() => DEMO_UNLOCK_HINTS[this.disk().id] ?? null);
  readonly matchingVaultKey = computed(
    () =>
      this.store
        .laserKeys()
        .find((k) => k.fingerprint === this.disk().requiredKeyFingerprint) ?? null,
  );

  readonly form = new FormGroup({
    password: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required],
    }),
    selectedKeyId: new FormControl('__paste__', {nonNullable: true}),
    rawKeyText: new FormControl('', {nonNullable: true}),
  });

  constructor() {
    effect(() => {
      const d = this.disk();
      const keys = this.store.laserKeys();
      const match = keys.find((k) => k.fingerprint === d.requiredKeyFingerprint);
      this.showRecoveryHelp.set(false);
      this.form.patchValue({
        password: '',
        selectedKeyId: match ? match.keyId : '__paste__',
        rawKeyText: '',
      });
    });
  }

  toggleRecoveryHelp(): void {
    this.showRecoveryHelp.update((v) => !v);
  }

  recoverPasswordFromVault(): void {
    const vk = this.matchingVaultKey();
    if (!vk?.volumePasswordRecovery) return;
    this.form.patchValue({
      password: vk.volumePasswordRecovery,
      selectedKeyId: vk.keyId,
    });
    this.showRecoveryHelp.set(false);
    this.store.clearMessages();
  }

  fillDemoCredentials(password: string): void {
    const match = this.store
      .laserKeys()
      .find((k) => k.fingerprint === this.disk().requiredKeyFingerprint);
    this.form.patchValue({
      password,
      selectedKeyId: match ? match.keyId : '__paste__',
    });
  }

  async onLaserKeyFileSelected(event: Event): Promise<void> {
    const inputEl = event.target as HTMLInputElement;
    const file = inputEl.files?.[0];
    if (!file) return;
    const text = await file.text();
    const imported = this.store.importLaserKeyText(text);
    if (imported) {
      this.form.patchValue({
        selectedKeyId: imported.keyId,
        rawKeyText: '',
      });
    }
    inputEl.value = '';
  }

  async submitUnlock(): Promise<void> {
    const {password, selectedKeyId, rawKeyText} = this.form.getRawValue();
    if (!password.trim()) {
      this.store.errorMessage.set('Please enter the disk password.');
      return;
    }

    if (selectedKeyId === '__paste__') {
      await this.store.unlockDisk(this.disk().id, password, rawKeyText);
      return;
    }

    const keyObj = this.store.laserKeys().find((k) => k.keyId === selectedKeyId);
    if (!keyObj) {
      this.store.errorMessage.set('Selected LaserKey was not found in your vault.');
      return;
    }
    await this.store.unlockDisk(this.disk().id, password, keyObj);
  }
}
