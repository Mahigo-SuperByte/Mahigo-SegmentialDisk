import {ChangeDetectionStrategy, Component, input} from '@angular/core';

@Component({
  selector: 'app-smd-logo',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <svg
      [attr.width]="size()"
      [attr.height]="size()"
      viewBox="0 0 64 40"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      class="shrink-0"
    >
      <!-- CD/DVD-inspired optical disc ring arc beneath geometric mark -->
      <ellipse
        cx="32"
        cy="31.5"
        rx="27"
        ry="5.5"
        stroke="#0284c7"
        stroke-width="1.8"
      />
      <ellipse
        cx="32"
        cy="31.5"
        rx="11"
        ry="2.2"
        fill="#0f172a"
      />
      <path
        d="M11 29.5C15.5 27.6 23.2 26.5 32 26.5C40.8 26.5 48.5 27.6 53 29.5"
        stroke="#38bdf8"
        stroke-width="1.2"
        stroke-linecap="round"
      />
      @if (variant() === 'SmD-G') {
        <text
          x="32"
          y="21"
          text-anchor="middle"
          fill="#0f172a"
          font-family="Plus Jakarta Sans, sans-serif"
          font-weight="800"
          font-style="italic"
          font-size="16"
          letter-spacing="-0.5"
        >
          SmD·G
        </text>
      } @else if (variant() === 'Baby-ray') {
        <text
          x="32"
          y="20"
          text-anchor="middle"
          fill="#0284c7"
          font-family="Plus Jakarta Sans, sans-serif"
          font-weight="800"
          font-style="italic"
          font-size="12.5"
          letter-spacing="-0.3"
        >
          Baby-ray
        </text>
      } @else {
        <text
          x="32"
          y="21"
          text-anchor="middle"
          fill="#0f172a"
          font-family="Plus Jakarta Sans, sans-serif"
          font-weight="800"
          font-style="italic"
          font-size="17"
          letter-spacing="-0.5"
        >
          SmD
        </text>
      }
    </svg>
  `,
})
export class SmdLogo {
  readonly variant = input<'SmD' | 'SmD-G' | 'Baby-ray'>('SmD');
  readonly size = input<number>(48);
}
