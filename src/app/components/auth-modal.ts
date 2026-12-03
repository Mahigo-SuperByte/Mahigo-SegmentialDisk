import {ChangeDetectionStrategy, Component, inject, signal} from '@angular/core';
import {
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import {MatIconModule} from '@angular/material/icon';
import {SmdStore} from '../core/smd-store';

@Component({
  selector: 'app-auth-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, MatIconModule],
  template: `
    <div
      class="fixed inset-0 z-[60] bg-slate-950/55 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
    >
      <div
        class="bg-white border border-slate-200 rounded-xl w-full max-w-md shadow-xl overflow-hidden"
      >
        <div class="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <div>
            <h2 id="auth-modal-title" class="text-lg font-semibold text-slate-900">
              {{ mode() === 'login' ? 'Sign In to Mahigo Account' : 'Create Mahigo Account' }}
            </h2>
            <p class="text-xs text-slate-500 mt-0.5">
              Save created SegmentialDisks to your Account in addition to IndexedDB.
            </p>
          </div>
          <button
            type="button"
            (click)="store.closeAuthModal()"
            aria-label="Close sign in dialog"
            class="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
          >
            <mat-icon class="!text-[20px] !w-[20px] !h-[20px]">close</mat-icon>
          </button>
        </div>

        <div class="p-6 space-y-4">
          <div class="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              (click)="setMode('login')"
              [class]="
                mode() === 'login'
                  ? 'py-1.5 text-xs font-medium bg-white text-slate-900 rounded-md shadow-xs cursor-pointer'
                  : 'py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer'
              "
            >
              Sign In
            </button>
            <button
              type="button"
              (click)="setMode('register')"
              [class]="
                mode() === 'register'
                  ? 'py-1.5 text-xs font-medium bg-white text-slate-900 rounded-md shadow-xs cursor-pointer'
                  : 'py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer'
              "
            >
              Create Account
            </button>
          </div>

          <div class="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600 flex items-start gap-2">
            <mat-icon class="!text-[16px] !w-[16px] !h-[16px] text-sky-700 shrink-0 mt-0.5">
              storage
            </mat-icon>
            <span>
              Your local disks already auto-save in browser IndexedDB. Signing in syncs them to your Mahigo Account too.
            </span>
          </div>

          <form [formGroup]="form" (ngSubmit)="submit()" class="space-y-3.5">
            @if (mode() === 'register') {
              <div>
                <label
                  for="auth-display-name"
                  class="block text-sm font-medium text-slate-800 mb-1"
                >
                  Display Name
                </label>
                <input
                  id="auth-display-name"
                  type="text"
                  formControlName="displayName"
                  placeholder="Mahigo Archivist"
                  class="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500/30 focus:border-sky-600"
                />
              </div>
            }

            <div>
              <label
                for="auth-email"
                class="block text-sm font-medium text-slate-800 mb-1"
              >
                Email Address
              </label>
              <input
                id="auth-email"
                type="email"
                formControlName="email"
                placeholder="archivist@mahigo.io"
                class="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500/30 focus:border-sky-600"
              />
            </div>

            <div>
              <label
                for="auth-password"
                class="block text-sm font-medium text-slate-800 mb-1"
              >
                Account Password
              </label>
              <input
                id="auth-password"
                type="password"
                formControlName="password"
                placeholder="Minimum 6 characters"
                class="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500/30 focus:border-sky-600"
              />
            </div>

            @if (localError() || store.authError(); as err) {
              <div
                role="alert"
                class="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs"
              >
                {{ err }}
              </div>
            }

            <div class="pt-1 space-y-2">
              <button
                type="submit"
                [disabled]="store.authBusy()"
                class="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-50 rounded-lg cursor-pointer"
              >
                <mat-icon class="!text-[18px] !w-[18px] !h-[18px]">
                  {{ mode() === 'login' ? 'login' : 'person_add' }}
                </mat-icon>
                <span>
                  @if (store.authBusy()) {
                    {{ mode() === 'login' ? 'Signing In...' : 'Creating Account...' }}
                  } @else {
                    {{ mode() === 'login' ? 'Sign In & Sync Disks' : 'Create Account & Save Disks' }}
                  }
                </span>
              </button>

              <button
                type="button"
                (click)="store.closeAuthModal()"
                class="w-full px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
              >
                Continue with IndexedDB Auto-Save
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  `,
})
export class AuthModal {
  readonly store = inject(SmdStore);
  readonly mode = signal<'login' | 'register'>('login');
  readonly localError = signal<string | null>(null);

  readonly form = new FormGroup({
    displayName: new FormControl('', {nonNullable: true}),
    email: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.email],
    }),
    password: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.minLength(6)],
    }),
  });

  setMode(next: 'login' | 'register'): void {
    this.mode.set(next);
    this.localError.set(null);
    this.store.authError.set(null);
  }

  async submit(): Promise<void> {
    this.localError.set(null);
    const val = this.form.getRawValue();
    const cleanEmail = val.email.trim();
    const cleanName = val.displayName.trim();

    if (!cleanEmail || !cleanEmail.includes('@')) {
      this.localError.set('Please enter a valid email address.');
      return;
    }
    if (this.mode() === 'register' && cleanName.length < 2) {
      this.localError.set('Display name must be at least 2 characters.');
      return;
    }
    if (val.password.length < 6) {
      this.localError.set('Password must be at least 6 characters.');
      return;
    }

    if (this.mode() === 'login') {
      await this.store.loginAccount({
        email: cleanEmail,
        password: val.password,
      });
    } else {
      await this.store.registerAccount({
        email: cleanEmail,
        displayName: cleanName,
        password: val.password,
      });
    }
  }
}
