import {ChangeDetectionStrategy, Component} from '@angular/core';
import {ALL_SUB_BRANDS, getBrandSpec} from '../core/smd-format';
import {SmdLogo} from './smd-logo';

@Component({
  selector: 'app-format-specs',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [SmdLogo],
  template: `
    <div class="space-y-6">
      <div class="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 class="text-xl font-semibold text-slate-900">
            Mahigo SegmentialDisk (SmD) Format Specifications
          </h2>
          <p class="text-sm text-slate-600 mt-1 max-w-3xl">
            Every SmD sub-brand uses CD/DVD-inspired optical disc branding, calibrated laser wavelengths, microscopic pit binary encoding, and LaserKey + Password protection for images, videos, files, and 32-bit x86 game discs.
          </p>
        </div>

        <div class="flex items-center gap-5 bg-white border border-slate-200 rounded-xl px-4 py-2.5">
          <div class="flex items-center gap-2">
            <app-smd-logo variant="SmD" [size]="44" />
            <span class="text-xs font-medium text-slate-700">Standard 12cm</span>
          </div>
          <div class="h-6 w-px bg-slate-200"></div>
          <div class="flex items-center gap-2">
            <app-smd-logo variant="SmD-G" [size]="44" />
            <span class="text-xs font-medium text-slate-700">Game 32-Bit x86</span>
          </div>
          <div class="h-6 w-px bg-slate-200"></div>
          <div class="flex items-center gap-2">
            <app-smd-logo variant="Baby-ray" [size]="44" />
            <span class="text-xs font-medium text-slate-700">Mini 8cm JA/BN/EN</span>
          </div>
        </div>
      </div>

      <div class="bg-white border border-slate-200 rounded-xl overflow-x-auto">
        <table class="w-full text-left border-collapse text-sm">
          <thead>
            <tr class="border-b border-slate-200 bg-slate-50 text-xs text-slate-600">
              <th class="py-3 px-4 font-semibold">Sub-Brand</th>
              <th class="py-3 px-4 font-semibold">Extension</th>
              <th class="py-3 px-4 font-semibold">Diameter</th>
              <th class="py-3 px-4 font-semibold">Wavelength</th>
              <th class="py-3 px-4 font-semibold">Pit Encoding</th>
              <th class="py-3 px-4 font-semibold">Encryption</th>
              <th class="py-3 px-4 font-semibold">Capabilities</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-200">
            @for (spec of specs; track spec.subBrand) {
              <tr class="hover:bg-slate-50/70">
                <td class="py-3.5 px-4 align-top">
                  <div class="font-semibold text-slate-900">{{ spec.subBrand }}</div>
                  <div class="text-xs text-slate-500 mt-0.5">{{ spec.mediaStyle }}</div>
                </td>
                <td class="py-3.5 px-4 font-mono text-sky-700 font-medium align-top">
                  {{ spec.extension }}
                </td>
                <td class="py-3.5 px-4 font-mono tabular-nums text-slate-700 align-top">
                  {{ spec.discDiameterCm }}cm
                </td>
                <td class="py-3.5 px-4 font-mono tabular-nums text-slate-800 align-top">
                  {{ spec.laserWavelengthNm }}nm
                </td>
                <td class="py-3.5 px-4 font-mono text-xs text-slate-700 align-top">
                  {{ spec.pitEncoding }}
                </td>
                <td class="py-3.5 px-4 text-xs text-slate-700 align-top">
                  @if (spec.encryptionMode === 'Sabee-AES-256-GCM') {
                    <span class="font-medium text-sky-700">Sabee + AES-256-GCM</span>
                  } @else {
                    <span>AES-256-GCM (FEK)</span>
                  }
                </td>
                <td class="py-3.5 px-4 text-xs text-slate-700 align-top">
                  @if (spec.supportsGameExecution) {
                    <span>32-Bit x86 Game · Read-Only · Clone to SmD-RW</span>
                  } @else if (spec.supportedLanguages) {
                    <span>JA / BN / EN Media · Unlimited Layers</span>
                  } @else if (spec.canEdit && spec.canDelete) {
                    <span>Read · Append · Edit · Delete</span>
                  } @else if (spec.canAppend) {
                    <span>Read · Append New Layers (Write-Once)</span>
                  } @else {
                    <span>Read-Only · Clone to SmD-RW</span>
                  }
                </td>
              </tr>
            }
          </tbody>
        </table>
      </div>
    </div>
  `,
})
export class FormatSpecs {
  readonly specs = ALL_SUB_BRANDS.map((b) => getBrandSpec(b));
}
