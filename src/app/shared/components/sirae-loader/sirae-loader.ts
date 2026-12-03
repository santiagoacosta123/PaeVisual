import { Component, Input } from '@angular/core';
import { CommonModule } from '@angular/common';

let siguienteIdLoader = 0;

@Component({
  selector: 'app-sirae-loader',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div
      class="sirae-ld-wrap"
      [class.sirae-ld-card]="!sinTarjeta"
      [class.sirae-ld-compact]="compacto"
      role="status"
      aria-live="polite"
    >
      <div class="sirae-ld-orbit" aria-hidden="true">
        <span class="sirae-ld-halo"></span>
        <svg class="sirae-ld-svg" viewBox="0 0 68 68" fill="none">
          <defs>
            <linearGradient [attr.id]="gradId" x1="0" y1="0" x2="68" y2="68" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stop-color="#F5B81F" />
              <stop offset="65%" stop-color="#16a34a" />
              <stop offset="100%" stop-color="#16a34a" stop-opacity="0" />
            </linearGradient>
          </defs>
          <circle cx="34" cy="34" r="30" stroke="#f1f5f9" stroke-width="3" />
          <circle
            cx="34"
            cy="34"
            r="30"
            [attr.stroke]="'url(#' + gradId + ')'"
            stroke-width="3.5"
            stroke-linecap="round"
            stroke-dasharray="120 75"
          />
        </svg>
        <span class="sirae-ld-brand">
          <img src="sirae.png" alt="" width="34" height="34" />
        </span>
      </div>

      <p class="sirae-ld-title">{{ titulo }}</p>
      <p *ngIf="subtitulo" class="sirae-ld-sub">{{ subtitulo }}</p>

      <div class="sirae-ld-track" aria-hidden="true">
        <div class="sirae-ld-bar"></div>
      </div>
    </div>
  `,
  styles: [`
    :host {
      display: block;
      width: 100%;
    }
    @keyframes siraeLdSpin {
      to { transform: rotate(360deg); }
    }
    @keyframes siraeLdHalo {
      0%, 100% { transform: scale(0.95); opacity: 0.45; }
      50% { transform: scale(1.12); opacity: 0.85; }
    }
    @keyframes siraeLdFlow {
      0% { transform: translateX(-100%); }
      100% { transform: translateX(220%); }
    }
    .sirae-ld-wrap {
      position: relative;
      text-align: center;
      padding: 18px 16px;
    }
    .sirae-ld-card {
      overflow: hidden;
      border-radius: 20px;
      border: 1px solid #e9edf2;
      background: #ffffff;
      padding: 28px 24px 24px;
      box-shadow: 0 10px 30px -18px rgba(15, 23, 42, 0.14);
    }
    .sirae-ld-compact.sirae-ld-card {
      padding: 18px 16px;
      border-radius: 16px;
    }
    .sirae-ld-compact.sirae-ld-wrap:not(.sirae-ld-card) {
      padding: 12px 8px;
    }
    .sirae-ld-orbit {
      position: relative;
      width: 68px;
      height: 68px;
      margin: 0 auto 14px;
      display: grid;
      place-items: center;
    }
    .sirae-ld-compact .sirae-ld-orbit {
      width: 52px;
      height: 52px;
      margin-bottom: 10px;
    }
    .sirae-ld-halo {
      position: absolute;
      inset: 4px;
      border-radius: 9999px;
      background: radial-gradient(circle, rgba(245, 184, 31, 0.28) 0%, rgba(22, 163, 74, 0.12) 60%, transparent 75%);
      animation: siraeLdHalo 1.9s ease-in-out infinite;
    }
    .sirae-ld-svg {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      animation: siraeLdSpin 1.25s linear infinite;
    }
    .sirae-ld-brand {
      position: relative;
      width: 38px;
      height: 38px;
      border-radius: 11px;
      background: #ffffff;
      padding: 2px;
      box-shadow: 0 4px 12px -2px rgba(15, 23, 42, 0.18);
      display: grid;
      place-items: center;
    }
    .sirae-ld-compact .sirae-ld-brand {
      width: 30px;
      height: 30px;
      border-radius: 9px;
    }
    .sirae-ld-brand img {
      width: 100%;
      height: 100%;
      border-radius: 9px;
      display: block;
      object-fit: cover;
    }
    .sirae-ld-compact .sirae-ld-brand img {
      border-radius: 7px;
    }
    .sirae-ld-title {
      margin: 0;
      font-size: 14px;
      font-weight: 700;
      color: #1e293b;
      line-height: 1.35;
    }
    .sirae-ld-compact .sirae-ld-title {
      font-size: 13px;
    }
    .sirae-ld-sub {
      margin: 4px 0 0;
      font-size: 12px;
      font-weight: 500;
      color: #64748b;
    }
    .sirae-ld-track {
      width: 210px;
      max-width: 100%;
      height: 4px;
      margin: 12px auto 0;
      border-radius: 9999px;
      background: #f1f5f9;
      overflow: hidden;
    }
    .sirae-ld-compact .sirae-ld-track {
      width: 150px;
      height: 3px;
      margin-top: 10px;
    }
    .sirae-ld-bar {
      width: 45%;
      height: 100%;
      border-radius: 9999px;
      background: linear-gradient(90deg, #F5B81F, #16a34a);
      animation: siraeLdFlow 1.35s ease-in-out infinite;
    }
    @media (prefers-reduced-motion: reduce) {
      .sirae-ld-halo,
      .sirae-ld-svg,
      .sirae-ld-bar {
        animation: none !important;
      }
    }
  `]
})
export class SiraeLoaderComponent {
  readonly gradId = `sirae-ld-grad-${++siguienteIdLoader}`;

  @Input() titulo = 'Cargando información...';
  @Input() subtitulo = '';
  @Input() compacto = false;
  @Input() sinTarjeta = false;
}
