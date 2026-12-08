// import { Component } from '@angular/core';

// @Component({
//   selector: 'app-settings-configs',

//   templateUrl: './settings-configs.component.html',
//   styleUrl: './settings-configs.component.scss'
// })
// export class SettingsConfigsComponent {


//   // Settings for API cron calls
//   daysOfWeek = [
//     { name: 'Monday', value: 'monday', checked: false },
//     { name: 'Tuesday', value: 'tuesday', checked: false },
//     { name: 'Wednesday', value: 'wednesday', checked: false },
//     { name: 'Thursday', value: 'thursday', checked: false },
//     { name: 'Friday', value: 'friday', checked: false },
//     { name: 'Saturday', value: 'saturday', checked: false },
//     { name: 'Sunday', value: 'sunday', checked: false }
//   ];

//   selectedTime: string = '00:00';
//   isSettingsChanged: boolean = false;

//   // Settings for data backup
//   backupSettings = {
//     frequency: 'daily',
//     time: '00:00',
//     location: 'local'
//   };
//   isBackupSettingsChanged: boolean = false;

//   constructor() {}

//   onDayChange() {
//     this.isSettingsChanged = true;
//   }

//   onTimeChange() {
//     this.isSettingsChanged = true;
//   }

//   onBackupSettingsChange() {
//     this.isBackupSettingsChanged = true;
//   }

//   saveSettings() {
//     // Logic to save API cron settings
//     console.log('Saving API cron settings:', this.daysOfWeek, this.selectedTime);
//     this.isSettingsChanged = false;
//   }

//   saveBackupSettings() {
//     // Logic to save backup settings
//     console.log('Saving backup settings:', this.backupSettings);
//     this.isBackupSettingsChanged = false;
//   }
// }


import { Component, Input, OnDestroy, OnInit, ChangeDetectionStrategy } from '@angular/core';
import { MatSnackBar } from '@angular/material/snack-bar';
import { finalize } from 'rxjs/operators';
import { ActiveSyncStatus, LastScheduleFired } from '../../services/data_sync.service';
import { BackupSettings, DataSyncSettingsService, DayOfWeek } from '../../services/data_sync_settings.service';

@Component({
  standalone: false,
  selector: 'app-settings-configs',
  templateUrl: './settings-configs.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrls: ['./settings-configs.component.scss']
})
export class SettingsConfigsComponent implements OnInit, OnDestroy {
  @Input() activeSyncStatus: ActiveSyncStatus = { active: false };

  // Settings for API cron calls
  daysOfWeek: DayOfWeek[] = [
    { name: 'Monday', value: 'monday', checked: false },
    { name: 'Tuesday', value: 'tuesday', checked: false },
    { name: 'Wednesday', value: 'wednesday', checked: false },
    { name: 'Thursday', value: 'thursday', checked: false },
    { name: 'Friday', value: 'friday', checked: false },
    { name: 'Saturday', value: 'saturday', checked: false },
    { name: 'Sunday', value: 'sunday', checked: false }
  ];

  selectedTime: string = '00:00';
  isSettingsChanged: boolean = false;
  isSavingSettings: boolean = false;
  settingsError: string | null = null;

  // Settings for data backup
  backupSettings: BackupSettings = {
    frequency: 'daily',
    time: '00:00',
    location: 'local'
  };
  isBackupSettingsChanged: boolean = false;
  isSavingBackupSettings: boolean = false;
  backupSettingsError: string | null = null;

  // Unified loading state
  isLoadingAllSettings: boolean = false;

  // Individual loading states (for backward compatibility)
  isLoadingSettings: boolean = false;
  isLoadingBackupSettings: boolean = false;

  // Server clock
  serverTime: Date | null = null;
  private serverClockOffset: number = 0;
  private serverClockTicker: ReturnType<typeof setInterval> | null = null;

  constructor(private settingsService: DataSyncSettingsService, private snackBar: MatSnackBar) {}

  ngOnInit(): void {
    this.loadAllSettings();
    this.syncServerClock();
  }

  ngOnDestroy(): void {
    if (this.serverClockTicker) {
      clearInterval(this.serverClockTicker);
      this.serverClockTicker = null;
    }
  }

  private syncServerClock(): void {
    const clientEpochAtRequest = Date.now();
    this.settingsService.getServerTime().subscribe({
      next: (res) => {
        this.serverClockOffset = res.epoch_ms - clientEpochAtRequest;
        this.serverTime = new Date(Date.now() + this.serverClockOffset);
        this.serverClockTicker = setInterval(() => {
          this.serverTime = new Date(Date.now() + this.serverClockOffset);
        }, 1000);
      },
      error: () => { /* silently skip if server-time endpoint unavailable */ }
    });
  }

  // Whether a schedule is currently in effect (at least one day selected -
  // matches the backend's own gate in check_odk_sync_schedule, which skips
  // firing entirely when cron_settings.days is empty). Drives the Active/
  // Idle badge - separate from activeSyncStatus.active, which reflects a
  // sync actually running right now, not whether one is scheduled to.
  get isScheduleConfigured(): boolean {
    return this.daysOfWeek.some(day => day.checked);
  }

  get lastScheduleFiredDisplay(): string | null {
    const f: LastScheduleFired | null | undefined = this.activeSyncStatus?.last_schedule_fired;
    if (!f) return null;
    // fired_at is "YYYY-MM-DDTHH:MM:SSZ" — extract HH:MM UTC
    const t = f.fired_at?.slice(11, 16) ?? f.time;
    const day = f.day ? f.day.charAt(0).toUpperCase() + f.day.slice(1) : '';
    return `${day} ${t} UTC`;
  }

  get serverTimeDisplay(): string {
    if (!this.serverTime) return '';
    const h = this.serverTime.getUTCHours().toString().padStart(2, '0');
    const m = this.serverTime.getUTCMinutes().toString().padStart(2, '0');
    const s = this.serverTime.getUTCSeconds().toString().padStart(2, '0');
    return `${h}:${m}:${s}`;
  }

  // Unified method to load both settings in one API call
  loadAllSettings(): void {
    this.isLoadingAllSettings = true;
    this.settingsError = null;
    this.backupSettingsError = null;

    this.settingsService.getSyncSettings()
      .pipe(finalize(() => this.isLoadingAllSettings = false))
      .subscribe({
        next: (response) => {
          // Load cron settings
          this.daysOfWeek.forEach(day => {
            day.checked = response.cron_settings.days.includes(day.value);
          });
          this.selectedTime = response.cron_settings.time || '00:00';
          this.isSettingsChanged = false;

          // Load backup settings
          this.backupSettings = response.backup_settings;
          this.isBackupSettingsChanged = false;

          console.log('All settings loaded successfully');
        },
        error: (error: any) => {
          console.error('Error loading settings', error);
          this.settingsError = 'Failed to load settings. Please try again.';
          this.backupSettingsError = 'Failed to load backup settings. Please try again.';
        }
      });
  }

  // Keep individual methods for backward compatibility
  loadSettings(): void {
    this.isLoadingSettings = true;
    this.settingsService.getCronSettings()
      .pipe(finalize(() => this.isLoadingSettings = false))
      .subscribe({
        next: (response: { days: string | string[]; time: string; }) => {
          // Update days of week based on response
          this.daysOfWeek.forEach(day => {
            day.checked = response.days.includes(day.value);
          });
          this.selectedTime = response.time || '00:00';
          this.isSettingsChanged = false;
        },
        error: (error: any) => {
          console.error('Error loading cron settings', error);
          this.settingsError = 'Failed to load settings. Please try again.';
        }
      });
  }

  loadBackupSettings(): void {
    this.isLoadingBackupSettings = true;
    this.settingsService.getBackupSettings()
      .pipe(finalize(() => this.isLoadingBackupSettings = false))
      .subscribe({
        next: (response: BackupSettings) => {
          this.backupSettings = response;
          this.isBackupSettingsChanged = false;
        },
        error: (error: any) => {
          console.error('Error loading backup settings', error);
          this.backupSettingsError = 'Failed to load backup settings. Please try again.';
        }
      });
  }

  onDayChange(): void {
    this.isSettingsChanged = true;
    this.settingsError = null;
  }

  onTimeChange(): void {
    this.isSettingsChanged = true;
    this.settingsError = null;
  }

  onBackupSettingsChange(): void {
    this.isBackupSettingsChanged = true;
    this.backupSettingsError = null;
  }

  saveSettings(): void {
    this.isSavingSettings = true;
    this.settingsError = null;

    this.settingsService.saveCronSettings(this.daysOfWeek, this.selectedTime)
      .pipe(finalize(() => this.isSavingSettings = false))
      .subscribe({
        next: () => {
          this.isSettingsChanged = false;
          // Cache is automatically cleared in the service after saving
          this.snackBar.open('Scheduler saved', 'Close', { duration: 2500 });
        },
        error: (error: any) => {
          console.error('Error saving cron settings', error);
          // Surface the backend's own message (e.g. "ODK API is not
          // configured...") rather than a generic one - it's specific and
          // actionable, telling the user exactly what to fix.
          const message = error?.error?.detail ?? error?.error?.message ?? 'Failed to save settings. Please try again.';
          this.snackBar.open(message, 'Close', { duration: 6000 });
          this.settingsError = message;
          // A rejected save leaves the day checkboxes on the user's
          // unsaved (and rejected) selection - reload what's actually
          // saved, so the Idle/Active badge (isScheduleConfigured, driven
          // by these same checkboxes) doesn't claim a schedule is active
          // when the save that would have enabled it just failed.
          this.loadSettings();
        }
      });
  }

  saveBackupSettings(): void {
    this.isSavingBackupSettings = true;
    this.backupSettingsError = null;

    this.settingsService.saveBackupSettings(this.backupSettings)
      .pipe(finalize(() => this.isSavingBackupSettings = false))
      .subscribe({
        next: () => {
          console.log('Backup settings saved successfully');
          this.isBackupSettingsChanged = false;
          // Cache is automatically cleared in the service after saving
        },
        error: (error: any) => {
          console.error('Error saving backup settings', error);
          this.backupSettingsError = 'Failed to save backup settings. Please try again.';
        }
      });
  }
}
