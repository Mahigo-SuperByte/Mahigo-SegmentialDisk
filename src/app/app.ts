import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  OnInit,
  signal,
} from '@angular/core';
import {FormControl, ReactiveFormsModule} from '@angular/forms';
import {MatIconModule} from '@angular/material/icon';
import {AddFileModal} from './components/add-file-modal';
import {AuthModal} from './components/auth-modal';
import {CreateDiskModal} from './components/create-disk-modal';
import {FileInspector} from './components/file-inspector';
import {FormatSpecs} from './components/format-specs';
import {GameConsole} from './components/game-console';
import {KeyVault} from './components/key-vault';
import {OpticalCanvas} from './components/optical-canvas';
import {SmdLogo} from './components/smd-logo';
import {UnlockPanel} from './components/unlock-panel';
import {formatBytes} from './core/smd-format';
import {SmdStore, WorkspaceView} from './core/smd-store';

export type {WorkspaceView};

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-root',
  imports: [
    ReactiveFormsModule,
    MatIconModule,
    SmdLogo,
    OpticalCanvas,
    UnlockPanel,
    FileInspector,
    GameConsole,
    CreateDiskModal,
    AuthModal,
    AddFileModal,
    KeyVault,
    FormatSpecs,
  ],
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App implements OnInit {
  readonly store = inject(SmdStore);

  readonly smdGViewMode = signal<'console' | 'files'>('console');
  readonly showCreateModal = signal<boolean>(false);
  readonly showAddFileModal = signal<boolean>(false);
  readonly searchQuery = signal<string>('');
  readonly searchControl = new FormControl('', {nonNullable: true});

  readonly filteredFiles = computed(() => {
    const q = this.searchQuery().trim().toLowerCase();
    const files = this.store.visibleFiles();
    if (!q) return files;
    return files.filter(
      (f) =>
        f.name.toLowerCase().includes(q) ||
        f.mimeType.toLowerCase().includes(q) ||
        f.notes.toLowerCase().includes(q),
    );
  });

  readonly totalMountedBytes = computed(() => {
    const session = this.store.activeSession();
    if (!session) return 0;
    return session.decryptedFiles.reduce((sum, f) => sum + f.sizeBytes, 0);
  });

  readonly activeLayerObject = computed(() => {
    const disk = this.store.activeDisk();
    const layerIdx = this.store.selectedLayerIndex();
    if (!disk || layerIdx === 'all') return null;
    return disk.layers.find((l) => l.index === layerIdx) ?? null;
  });

  readonly babyRaySubtitle = computed(() => {
    const lang = this.store.babyRayLanguage();
    if (lang === 'ja') {
      return '8cm ミニ光ディスク · 日本語 · বাংলা · English トライリンガルアーカイブ';
    }
    if (lang === 'bn') {
      return '৮ সেমি মিনি অপটিক্যাল ডিস্ক · 日本語 · বাংলা · English ত্রি-ভাষিক আর্কাইভ';
    }
    return '8cm Mini Optical Disc · Japanese · Bengali · English Trilingual Media';
  });

  ngOnInit(): void {
    void this.store.init();
  }

  selectDiskAndResetView(diskId: string): void {
    this.store.selectDisk(diskId);
    this.smdGViewMode.set('console');
  }

  onSearchInput(): void {
    this.searchQuery.set(this.searchControl.value);
  }

  async onImportDiskFile(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    const buf = await file.arrayBuffer();
    this.store.importDiskBinary(new Uint8Array(buf));
    this.store.setActiveView('workbench');
    this.smdGViewMode.set('console');
    input.value = '';
  }

  formatSize(bytes: number): string {
    return formatBytes(bytes);
  }

  isDiskMounted(diskId: string): boolean {
    return Boolean(this.store.mountedMap()[diskId]);
  }
}
