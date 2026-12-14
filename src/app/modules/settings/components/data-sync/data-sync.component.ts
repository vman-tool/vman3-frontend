import { DataSyncService, ActiveSyncStatus } from './../../services/data_sync.service';
import {
  ChangeDetectorRef,
  Component,
  ElementRef,
  OnDestroy,
  OnInit,
  ViewChild,
  ChangeDetectionStrategy
} from '@angular/core';
import { forkJoin, lastValueFrom, map, Subscription } from 'rxjs';
import { DatePipe } from '@angular/common';
import { WebSockettService } from '../../services/web-socket.service';
import { ConfigService } from '../../../../app.service';
import { LocalStorageSettingsService } from '../../services/local_storage.service';
import * as privileges from 'app/shared/constants/privileges.constants';
import { AuthService } from 'app/core/services/authentication/auth.service';
import { MatSnackBar } from '@angular/material/snack-bar';
import * as Papa from 'papaparse';
import { MatDialog } from '@angular/material/dialog';
import { HeaderMappingModalComponent } from '../../dialogs/header-mapping/header-mapping.component';
import { ConfirmResetComponent } from '../../dialogs/confirm-reset/confirm-reset.component';
import { RunCcvaService } from '../../../ccva/services/run-ccva.service';
import { SettingConfigService, BackupSettings } from '../../services/settings_configs.service';
import { GeneralDqaService, DqaAnalyticsConfig, SnapshotStatus } from '../../../data-quality/services/general-dqa.service';
@Component({
  standalone: false,
  selector: 'app-data-sync',
  templateUrl: './data-sync.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './data-sync.component.scss',
})
export class DataSyncComponent implements OnInit, OnDestroy {
  selectedTab = 'data-synchronization';
  totalRecords: number | null = null;
  progress: string | null = null;
  formSubmissionStatus:
    | {
      earliest_date: string;
      latest_date: string;
      available_data_count: number;
    }
    | undefined;
  syncStatusFromSettings?: any; // New property for sync status from settings
  isLoadingSyncStatus: boolean = false; // Loading state for sync status
  elapsedTime: number | null = null;
  // Client-side ticker — increments every second for smooth display
  displayElapsedSec = 0;
  recordsProcessed = 0;
  serverTotal = 0;   // total records on ODK server
  localCount = 0;    // records already in local DB before this sync
  private elapsedTicker: ReturnType<typeof setInterval> | null = null;
  // Fires if no WS message arrives after restoring a running task from localStorage,
  // meaning the task finished while the user was away.
  private wsInactivityTimer: ReturnType<typeof setTimeout> | null = null;
  // Set while a cancel request has been sent but the "cancelled" WS ack hasn't arrived yet
  isCancelling = false;
  private cancelFallbackTimer: ReturnType<typeof setTimeout> | null = null;
  isTaskRunning = false;
  isDataSyncing = false;
  isLoadingFormSubmissionStatus = false;
  // Independent loading states for each tab
  isDataSyncTabLoading: boolean = false; // For Data Synchronization tab
  isSettingsTabLoading: boolean = false; // For Settings tab
  isSyncButtonLoading: boolean = false;
  isInitialDataLoading: boolean = false;

  // syncedQuestions?: any[] = [];
  // forceChecked: boolean = false;
  dataSyncAccess?: any;
  csvData: any[] = [];
  private progressSub: Subscription | null = null;
  message: string | undefined;
  private messageSubscription: Subscription | undefined;
  private currentTaskId: string = '';   // set from API response; never hardcoded
  dataSource: 'api' | 'csv' = 'api';
  selectedFile: File | null = null;
  /** Row count and size of the chosen file, shown before anything is sent. */
  selectedFileRows = 0;
  selectedFileSize = '';
  isParsingFile = false;
  @ViewChild('fileInput') fileInput!: ElementRef;
  requiredHeadersAdditions = ['instanceid'];

  requiredHeaders = [
    'isneonatal',
    'isadult',
    'ischild',
    'ageindays',
    'ageinmonths',
    'ageinyears',
    'id10002',
    'id10003',
    'id10019',
    'id10104',
    'id10105',
    'id10106',
    'id10107',
    'id10120_0',
    'id10161_0',
    'id10172',
    'id10239',
    'id10240',
  ]; // Required headers for CSV data

  fileErrors = '';

  syncHistory: any[] = [];
  isLoadingHistory = false;

  // ── Active sync indicator (Scheduler tab) ────────────────────────────────
  activeSyncStatus: ActiveSyncStatus = { active: false };
  private syncActiveTimer: ReturnType<typeof setTimeout> | null = null;

  // ── Backup Settings ───────────────────────────────────────────────────────
  backupSettings: BackupSettings = { frequency: 'daily', time: '00:00', location: 'local' };
  isBackupLoading = false;
  isBackupSaving = false;

  // ── DQA Analytics Schedule ────────────────────────────────────────────────
  dqaConfig: DqaAnalyticsConfig = { run_hour: 2, enabled: true };
  isDqaConfigLoading = false;
  isDqaSaving = false;
  isDqaRefreshing = false;
  dqaSnapshotStatus: SnapshotStatus | null = null;
  dqaLastComputedAt: string | null = null;
  readonly hourOptions = Array.from({ length: 24 }, (_, i) => i);
  private dqaPollTimer: ReturnType<typeof setTimeout> | null = null;

  csvHeaders: string[] = [];
  mismatchedHeaders: string[] = [];
  mismatchedHeadersAdditinal: string[] = [];
  showMappingModal = false;

  // ── Danger zone ───────────────────────────────────────────────────────────
  // The values match the backend's `vman_data_source` markers, so a record's
  // origin and the thing being deleted are the same concept end to end.
  readonly resetSourceOptions = [
    {
      value: 'odk_api',
      label: 'API Synchronization',
      description: 'Records pulled from ODK Central',
    },
    {
      value: 'uploaded_csv',
      label: 'File Upload',
      description: 'Records imported from a CSV file',
    },
  ];
  resetSources: { [source: string]: boolean } = { odk_api: false, uploaded_csv: false };
  constructor(
    private dataSyncService: DataSyncService,
    private localStorageSettingsService: LocalStorageSettingsService,
    private configService: ConfigService,
    private webSockettService: WebSockettService,
    // private genericIndexedDbService: GenericIndexedDbService,
    // private vaRecordsService: VaRecordsService,
    private authService: AuthService,
    private snackBar: MatSnackBar,
    private dialog: MatDialog,
    private runCcvaService: RunCcvaService,
    private settingConfigService: SettingConfigService,
    private datePipe: DatePipe,
    private generalDqaService: GeneralDqaService,
    private cdr: ChangeDetectorRef,
  ) { }

  async ngOnInit(): Promise<void> {
    console.log('DataSyncComponent ngOnInit started');
    this.elapsedTime = null;

    // Kicked off first, before the `await` below: forkJoin + a single
    // subscribe (rather than sequential `await this.hasAccess(...)`) matters
    // here, and matters even more that it runs before anything else awaits -
    // hasPrivilege() resolves synchronously on a cached-privileges hit, but
    // `await` always defers through a Promise microtask even for an
    // already-resolved value. If this ran *after* the
    // loadPreviousProgressFromLocalStorage() await below, ngOnInit would
    // already be running as a deferred continuation by the time it started,
    // losing the chance to resolve within Angular's original synchronous
    // check. Done this way, a cache hit sets dataSyncAccess synchronously
    // within ngOnInit itself, before the first check, avoiding NG0100.
    forkJoin({
      canSyncODKData: this.hasAccess([privileges.ODK_DATA_SYNC]),
      // Deleting data is gated harder than syncing it: the backend requires
      // both privileges, so the button is hidden unless the user has both.
      canResetData: this.hasAccess([
        privileges.ODK_DATA_SYNC,
        privileges.SETTINGS_CREATE_SYSTEM_CONFIGS,
      ]),
    }).subscribe(result => {
      this.dataSyncAccess = result;
    })

    await this.loadPreviousProgressFromLocalStorage();
    // Connect to the channel for the task that was running (if any), or skip
    // until a new sync starts and gives us a real task_id.
    if (this.currentTaskId) {
      this.connectWebSocket(this.currentTaskId);
    }

    // Load the initially selected tab (data-synchronization by default)
    this.onTabSelected(this.selectedTab);

    console.log('DataSyncComponent ngOnInit completed');
  }

  onTabSelected(tabName: string) {
    console.log(`Tab selected: ${tabName}`);
    // Stop Scheduler-tab polling when leaving Settings tab
    if (this.selectedTab === 'settings' && tabName !== 'settings') {
      this.stopSyncActivePoll();
    }
    this.selectedTab = tabName;

    // Load data specific to the selected tab
    switch (tabName) {
      case 'data-synchronization':
        this.loadDataSyncTab();
        break;
      case 'settings':
        this.loadSettingsTab();
        break;
      default:
        console.warn(`Unknown tab: ${tabName}`);
    }
  }



  // Independent loading methods for each tab
  loadDataSyncTab() {
    console.log('Loading Data Synchronization tab...');
    this.isDataSyncTabLoading = true;

    // Load sync status data specific to data sync tab
    this.loadSyncStatusFromSettings();
    this.loadSyncHistory();

    // Data sync tab loading completes when sync status is loaded
    // (this is handled in the loadSyncStatusFromSettings callback)
  }




  private async loadSettingsConfig(): Promise<void> {
    try {
      // Load settings configuration from API
      const config = await lastValueFrom(
        this.settingConfigService.getSettingsConfig(true) // Use cache
      );

      console.log('Settings configuration loaded:', config);

      // Simulate loading time for realistic UX
      // await new Promise(resolve => setTimeout(resolve, 800));

    } catch (error) {
      console.error('Error loading settings config:', error);
      throw error;
    }
  }

  loadSyncStatusFromSettings() {
    this.isLoadingSyncStatus = true;
    this.isLoadingFormSubmissionStatus = true;
    this.isInitialDataLoading = true;
    console.log('Loading sync status from API (includes form submission data)...');

    this.dataSyncService.getSyncStatus().subscribe({
      next: (response: any) => {
        this.isLoadingSyncStatus = false;
        this.isLoadingFormSubmissionStatus = false;
        this.isInitialDataLoading = false;
        this.isDataSyncTabLoading = false; // Complete data sync tab loading
        console.log('Sync status API response:', response);

        if (response?.data) {
          this.syncStatusFromSettings = response.data;

          // Also populate form submission status from the same API response
          this.formSubmissionStatus = {
            earliest_date: response.data.earliest_date,
            latest_date: response.data.latest_date,
            available_data_count: response.data.available_data_count || response.data.total_synced_data
          };

          // Initialize totalRecords from sync status data
          this.totalRecords = response.data.total_synced_data || response.data.available_data_count || 0;

          console.log('Sync status loaded from API:', this.syncStatusFromSettings);
          console.log('Form submission status populated:', this.formSubmissionStatus);
          console.log('Total records initialized:', this.totalRecords);
        } else {
          console.log('No sync status data in response, using default');
          // this.initializeDefaultSyncStatus();
        }
        // Settle this immediately rather than waiting for whatever zone
        // tick happens to pick it up - otherwise the spinner stays stuck on
        // isLoadingSyncStatus's old value until some unrelated click forces
        // a render.
        this.cdr.detectChanges();
      },
      error: (error) => {
        this.isLoadingSyncStatus = false;
        this.isLoadingFormSubmissionStatus = false;
        this.isInitialDataLoading = false;
        this.isDataSyncTabLoading = false; // Complete data sync tab loading even on error
        console.error('Error loading sync status from API:', error);
        // this.initializeDefaultSyncStatus();
        this.cdr.detectChanges();
      }
    });
  }

  // private initializeDefaultSyncStatus() {
  //   // Set default sync status
  //   this.syncStatusFromSettings = {
  //     last_sync_date: null,
  //     last_sync_data_count: 0,
  //     total_synced_data: 0
  //   };

  //   // Set default form submission status
  //   this.formSubmissionStatus = {
  //     earliest_date: '',
  //     latest_date: '',
  //     available_data_count: 0
  //   };

  //   console.log('Default sync status initialized:', this.syncStatusFromSettings);
  //   console.log('Default form submission status initialized:', this.formSubmissionStatus);
  // }

  debugSyncStatus() {
    console.log('=== DEBUG SYNC STATUS ===');
    console.log('syncStatusFromSettings:', this.syncStatusFromSettings);
    console.log('formSubmissionStatus:', this.formSubmissionStatus);
    console.log('isLoadingSyncStatus:', this.isLoadingSyncStatus);
    console.log('Last sync date:', this.syncStatusFromSettings?.last_sync_date);
    console.log('Formatted date:', this.formatSyncDate(this.syncStatusFromSettings?.last_sync_date));
    console.log('========================');
  }

  debugProgressStatus() {
    console.log('=== DEBUG PROGRESS STATUS ===');
    console.log('isTaskRunning:', this.isTaskRunning);
    console.log('isDataSyncing:', this.isDataSyncing);
    console.log('totalRecords:', this.totalRecords);
    console.log('progress:', this.progress);
    console.log('elapsedTime:', this.elapsedTime);
    console.log('message:', this.message);
    console.log('WebSocket connected:', this.webSockettService ? 'Yes' : 'No');
    console.log('selectedTab:', this.selectedTab);
    console.log('syncStatusFromSettings:', this.syncStatusFromSettings);
    console.log('formSubmissionStatus:', this.formSubmissionStatus);
    console.log('==============================');
  }

  checkBackendSyncStatus() {
    console.log('Checking backend sync status...');
    this.dataSyncService.getSyncStatus().subscribe({
      next: (response: any) => {
        console.log('Backend sync status response:', response);
        if (response?.data) {
          console.log('Backend sync status:', response.data);
          console.log('Backend last sync date:', response.data.last_sync_date);
        } else {
          console.log('No sync status found in backend');
        }
      },
      error: (error) => {
        console.error('Error checking backend sync status:', error);
      }
    });
  }

  forceRefreshSyncStatus() {
    console.log('Force refreshing sync status...');
    // Clear current status
    this.syncStatusFromSettings = undefined;
    this.isLoadingSyncStatus = true;

    // Reload from backend
    setTimeout(() => {
      this.loadSyncStatusFromSettings();
    }, 500);
  }

  setTestSyncStatus() {
    console.log('Test sync status functionality removed - sync status is now updated automatically by backend');
    this.showError('Test sync status functionality has been removed - sync status is now automatic');
  }

  refreshAllStatus() {
    console.log('Refreshing all status data...');

    // Refresh data for the currently selected tab
    this.onTabSelected(this.selectedTab);

    console.log('Tab-specific refresh initiated for:', this.selectedTab);
  }

  updateTotalSyncedData(newTotal: number) {
    // This method is no longer needed - sync status is updated automatically by backend
    console.log('updateTotalSyncedData called but not needed - backend handles sync status automatically');
  }

  showSyncStatusUpdateSuccess(message: string) {
    this.snackBar.open(message, 'Close', {
      horizontalPosition: 'end',
      verticalPosition: 'top',
      duration: 3000,
    });
  }

  manualUpdateSyncStatus() {
    console.log('Manual update sync status functionality removed - sync status is now updated automatically by backend');
    this.showError('Manual update functionality has been removed - sync status is now automatic');
  }

  getSyncStatusSummary(): string {
    if (!this.syncStatusFromSettings) {
      return 'No sync status available';
    }

    const lastSync = this.formatSyncDate(this.syncStatusFromSettings.last_sync_date);
    const totalData = this.syncStatusFromSettings.total_synced_data || 0;
    const lastSyncCount = this.syncStatusFromSettings.last_sync_data_count || 0;

    return `Last sync: ${lastSync} | Total data: ${totalData} | Last sync records: ${lastSyncCount}`;
  }

  getSyncStatusDisplayText(): string {
    if (!this.syncStatusFromSettings?.last_sync_date) {
      return 'Never synced';
    }

    const lastSync = this.formatSyncDate(this.syncStatusFromSettings.last_sync_date);
    const lastSyncCount = this.syncStatusFromSettings.last_sync_data_count || 0;

    if (lastSyncCount > 0) {
      return `Last sync: ${lastSync} (${lastSyncCount} records)`;
    } else {
      return `Last sync: ${lastSync}`;
    }
  }

  getLastSyncDateType(): string {
    if (!this.syncStatusFromSettings?.last_sync_date) {
      return 'undefined';
    }
    return typeof this.syncStatusFromSettings.last_sync_date;
  }

  formatSyncDate(dateString: string | null | undefined): string {
    if (!dateString) return 'Never';
    try {
      const date = new Date(dateString);
      if (isNaN(date.getTime())) return 'Invalid Date';
      return date.toLocaleString('en-US', {
        weekday: 'short',
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'UTC',
        hour12: false,
      }) + ' UTC';
    } catch {
      return 'Invalid Date';
    }
  }

  /**
   * Read the chosen file and describe it. Nothing is sent to the server here -
   * the upload only starts when the user presses the action button, so closing
   * the file browser is never itself a commitment to upload.
   */
  onFileSelected(event: Event): void {
    this.fileErrors = '';
    const input = event.target as HTMLInputElement;
    if (!input.files?.length) { return; }

    const file = input.files[0];
    // Checking the extension as well as the MIME type is deliberate: macOS
    // reports CSVs exported from Excel as application/vnd.ms-excel, which the
    // old type-only test rejected.
    const isCsv = file.type === 'text/csv' || /\.csv$/i.test(file.name);
    if (!isCsv) {
      this.showError('Please select a CSV file.');
      this.resetFileInput();
      return;
    }

    this.selectedFile = file;
    this.selectedFileSize = this.formatFileSize(file.size);
    this.parseCSV(file);
  }

  parseCSV(file: File): void {
    this.isParsingFile = true;
    this.selectedFileRows = 0;
    Papa.parse(file, {
      header: true,
      skipEmptyLines: true,
      complete: (result: any) => {
        this.csvHeaders = result.meta.fields || [];
        // Keep the rows: updateCsvHeaders() rewrites the file from them, and
        // without this they were never captured - header mapping produced an
        // empty CSV.
        this.csvData = result.data || [];
        this.selectedFileRows = this.csvData.length;
        this.isParsingFile = false;
        this.checkHeaders();
      },
      error: () => {
        this.isParsingFile = false;
        this.fileErrors = 'This file could not be read as CSV.';
        this.showError(this.fileErrors);
        this.resetFileInput();
      },
    });
  }

  /**
   * Validate the headers of the chosen file.
   *
   * Validation happens at selection time so problems surface immediately, but
   * it no longer triggers the upload - that is the action button's job.
   */
  checkHeaders(): void {
    // Real ODK Central CSV exports join a submission's group path onto each
    // field name with '-' (e.g. "consented-presets-id10002"), so comparing
    // csvHeaders literally against bare question ids rejected every
    // real-world export here - the backend applies this same cleaning
    // before insert (settings_routes.py's upload_csv), so matching against
    // it too keeps this check consistent with what actually gets uploaded.
    const cleanedHeaders = this.csvHeaders.map((h) =>
      this.cleanOdkColumnName(h).toLowerCase()
    );

    this.mismatchedHeaders = this.requiredHeaders.filter(
      (header) => !cleanedHeaders.includes(header.toLowerCase())
    );

    this.mismatchedHeadersAdditinal = this.requiredHeadersAdditions.filter(
      (header) => !cleanedHeaders.includes(header.toLowerCase())
    );

    if (this.mismatchedHeaders.length > 0) {
      this.fileErrors = `Missing required headers: ${this.mismatchedHeaders.join(
        ', '
      )}`;
      this.showError(this.fileErrors);
      this.resetFileInput();
    }
  }

  /**
   * Strip an ODK group prefix from a column name, keeping the last segment
   * - e.g. "orgunit-region" -> "region". Mirrors clean_odk_column_name in
   * the backend's app/shared/utils/odk_columns.py so the pre-upload check
   * here agrees with what the server actually stores. A trailing segment
   * shorter than 3 characters (e.g. the "-a" in "...-id10013-a") is folded
   * back into the segment before it rather than kept on its own, since a
   * bare "a" is never a real question id.
   */
  private cleanOdkColumnName(col: string, sep = '-'): string {
    const parts = col.split(sep);
    while (parts.length > 1 && parts[parts.length - 1].length < 3) {
      parts[parts.length - 2] = parts[parts.length - 2] + sep + parts[parts.length - 1];
      parts.pop();
    }
    return parts[parts.length - 1];
  }

  private formatFileSize(bytes: number): string {
    if (bytes < 1024) { return `${bytes} B`; }
    if (bytes < 1024 * 1024) { return `${(bytes / 1024).toFixed(1)} KB`; }
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  resetFileInput(): void {
    if (this.fileInput?.nativeElement) {
      this.fileInput.nativeElement.value = '';
    }
    this.selectedFile = null;
    this.selectedFileRows = 0;
    this.selectedFileSize = '';
    this.csvData = [];
    this.csvHeaders = [];
  }

  /** Discard the chosen file without touching any error already shown. */
  clearSelectedFile(): void {
    this.resetFileInput();
    this.fileErrors = '';
  }

  // ── Action button ────────────────────────────────────────────────────────

  get syncButtonLabel(): string {
    return this.dataSource === 'csv'
      ? 'Start Data Upload'
      : 'Start Data Synchronization';
  }

  get syncButtonBusyLabel(): string {
    return this.dataSource === 'csv' ? 'Uploading...' : 'Initiating Sync...';
  }

  get isSyncButtonBusy(): boolean {
    return this.isSyncButtonLoading || this.isDataSyncing || this.isParsingFile;
  }

  /** A CSV run needs a readable file with no outstanding header errors. */
  get canStartSync(): boolean {
    if (this.isSyncButtonBusy) { return false; }
    if (this.dataSource === 'csv') {
      return !!this.selectedFile && !this.fileErrors;
    }
    return !this.fileErrors;
  }

  /**
   * Single entry point for both methods, so the button can validate before it
   * commits to anything.
   */
  startSync(): void {
    if (!this.dataSource) {
      this.showError('Please choose a synchronization method.');
      return;
    }

    if (this.dataSource === 'api') {
      this.manualSync();
      return;
    }

    if (!this.selectedFile) {
      this.showError('Please choose a CSV file before starting the upload.');
      return;
    }
    if (this.fileErrors) {
      this.showError(this.fileErrors);
      return;
    }

    // Optional headers that are missing get mapped first; the dialog rewrites
    // the file and then uploads it.
    if (this.mismatchedHeadersAdditinal.length > 0) {
      this.openHeaderMap();
      return;
    }

    this.uploadFile();
  }

  showError(message: string): void {
    this.snackBar.open(message, 'Close', {
      horizontalPosition: 'end',
      verticalPosition: 'top',
      duration: 5000,
      panelClass: ['error-snackbar']
    });
  }

  uploadFile(): void {
    if (!this.selectedFile) {
      this.showError('No file selected');
      this.isDataSyncing = false;
      return;
    }

    const formData = new FormData();
    formData.append('file', this.selectedFile);
    formData.append('unique_id', 'instanceid');

    this.isDataSyncing = true; // Show loading state

    this.dataSyncService.csvDataUpload(formData).subscribe({
      next: async (response: any) => {
        if (response?.data) {
          // The backend reports how many rows actually landed, which is not the
          // same as the number of rows in the file: records whose instanceid is
          // already stored are skipped. Reporting the file's row count made a
          // re-upload look like a full import while the totals did not move.
          const message = response.message
            || `Uploaded ${response.data.inserted ?? 0} record(s).`;
          if (response.data.inserted === 0) {
            this.showWarning(message);
          } else {
            this.showSuccess(message);
          }
        }
      },
      error: (error) => {
        console.error('Error uploading CSV:', error);
        this.resetFileInput();
        this.isDataSyncing = false;
        this.showError(
          error?.error?.detail || error?.error?.message || 'Failed to upload CSV'
        );
        // The backend records failed uploads too, so the history is worth
        // refreshing even when the upload did not succeed.
        this.loadSyncHistory();
      },
      complete: () => {
        this.resetFileInput();
        this.loadSyncStatusFromSettings(); // Refresh sync status (includes form submission data)
        this.loadSyncHistory();            // File uploads appear in the history
        this.isDataSyncing = false; // Hide loading state
      },
    });
  }

  showSuccess(message: string): void {
    this.snackBar.open(message, 'Close', {
      horizontalPosition: 'end',
      verticalPosition: 'top',
      duration: 5000,
    });
  }

  /** An upload that completed but changed nothing is not a success. */
  showWarning(message: string): void {
    this.snackBar.open(message, 'Close', {
      horizontalPosition: 'end',
      verticalPosition: 'top',
      duration: 8000,
    });
  }

  // ── Danger zone ───────────────────────────────────────────────────────────

  onResetSourceChange(source: string, checked: boolean): void {
    this.resetSources = { ...this.resetSources, [source]: checked };
  }

  get selectedResetSources(): string[] {
    return Object.keys(this.resetSources).filter(key => this.resetSources[key]);
  }

  get hasResetSelection(): boolean {
    return this.selectedResetSources.length > 0;
  }

  /**
   * Open the confirmation dialog. Nothing is deleted here - the dialog fetches
   * the exact counts, requires the word DELETE to be typed, and performs the
   * delete itself, so this method never holds the ability to destroy data.
   */
  onResetData(): void {
    const sources = this.selectedResetSources;
    if (!sources.length) { return; }

    const labels = this.resetSourceOptions
      .filter(option => sources.includes(option.value))
      .map(option => option.label)
      .join(' and ');

    this.dialog
      .open(ConfirmResetComponent, {
        width: '32rem',
        maxWidth: '95vw',
        disableClose: true,   // an accidental backdrop click should not dismiss this
        data: { sources, labels },
      })
      .afterClosed()
      .subscribe((result: any) => {
        if (!result?.deleted) { return; }

        this.showSuccess(result.response?.message || 'Data deleted.');
        this.resetSources = { odk_api: false, uploaded_csv: false };

        // Every figure on this page is now out of date.
        this.loadSyncStatusFromSettings();
        this.loadSyncHistory();
      });
  }

  loadSettingsTab() {
    console.log('Loading Settings tab...');
    this.loadSettingsConfig().then(() => {
      this.isSettingsTabLoading = false;
    }).catch((error) => {
      console.error('Error loading settings tab:', error);
      this.isSettingsTabLoading = false;
    });
    this.loadDqaConfig();
    this.loadBackupSettings();
    this.startSyncActivePoll();
  }

  private startSyncActivePoll(): void {
    this.stopSyncActivePoll();
    this.pollSyncActive();
  }

  private pollSyncActive(): void {
    this.dataSyncService.getActiveSyncStatus().subscribe({
      next: status => {
        this.activeSyncStatus = status;
        // Continue polling every 5s while on the Settings tab
        if (this.selectedTab === 'settings') {
          this.syncActiveTimer = setTimeout(() => this.pollSyncActive(), 5000);
        }
      },
    });
  }

  private stopSyncActivePoll(): void {
    if (this.syncActiveTimer) {
      clearTimeout(this.syncActiveTimer);
      this.syncActiveTimer = null;
    }
  }

  loadBackupSettings(): void {
    this.isBackupLoading = true;
    this.settingConfigService.getBackupSettings().subscribe({
      next: r => {
        if (r?.data) this.backupSettings = r.data;
        this.isBackupLoading = false;
      },
      error: () => { this.isBackupLoading = false; },
    });
  }

  saveBackupSettings(): void {
    this.isBackupSaving = true;
    this.settingConfigService.saveBackupSettings(this.backupSettings).subscribe({
      next: r => {
        if (r?.data) this.backupSettings = r.data;
        this.isBackupSaving = false;
        this.snackBar.open('Backup settings saved', 'Close', { duration: 2500 });
      },
      error: () => {
        this.isBackupSaving = false;
        this.snackBar.open('Failed to save backup settings', 'Close', { duration: 3000 });
      },
    });
  }

  loadDqaConfig(): void {
    this.isDqaConfigLoading = true;
    this.generalDqaService.getDqaAnalyticsConfig().subscribe({
      next: r => {
        if (r?.data) this.dqaConfig = r.data;
        this.isDqaConfigLoading = false;
      },
      error: () => { this.isDqaConfigLoading = false; },
    });
    this.generalDqaService.getAnalyticsSnapshot().subscribe({
      next: r => {
        this.dqaSnapshotStatus  = r?.data?.status ?? null;
        this.dqaLastComputedAt  = r?.data?.computed_at ?? null;
      },
    });
  }

  saveDqaSchedule(): void {
    this.isDqaSaving = true;
    this.generalDqaService.saveDqaAnalyticsConfig(this.dqaConfig).subscribe({
      next: r => {
        if (r?.data) this.dqaConfig = r.data;
        this.isDqaSaving = false;
        this.snackBar.open('Schedule saved', 'Close', { duration: 2500 });
      },
      error: () => {
        this.isDqaSaving = false;
        this.snackBar.open('Failed to save schedule', 'Close', { duration: 3000 });
      },
    });
  }

  recomputeDqaAnalytics(): void {
    if (this.isDqaRefreshing || this.dqaSnapshotStatus === 'running') return;
    this.isDqaRefreshing = true;
    this.generalDqaService.refreshAnalytics().subscribe({
      next: () => {
        this.dqaSnapshotStatus = 'running';
        this.isDqaRefreshing = false;
        this.snackBar.open('Analytics computation started', 'Close', { duration: 3000 });
        this.startDqaPoll();
      },
      error: () => {
        this.isDqaRefreshing = false;
        this.snackBar.open('Failed to start computation', 'Close', { duration: 3000 });
      },
    });
  }

  private startDqaPoll(): void {
    this.clearDqaPoll();
    this.dqaPollTimer = setTimeout(() => this.pollDqaStatus(), 4000);
  }

  private pollDqaStatus(): void {
    this.generalDqaService.getAnalyticsSnapshot().subscribe({
      next: r => {
        const s = r?.data?.status ?? null;
        this.dqaSnapshotStatus = s;
        if (r?.data?.computed_at) this.dqaLastComputedAt = r.data.computed_at;
        if (s === 'running') {
          this.dqaPollTimer = setTimeout(() => this.pollDqaStatus(), 5000);
        }
      },
    });
  }

  private clearDqaPoll(): void {
    if (this.dqaPollTimer) {
      clearTimeout(this.dqaPollTimer);
      this.dqaPollTimer = null;
    }
  }

  formatHour(h: number): string {
    if (h === 0)  return '12:00 AM (midnight)';
    if (h < 12)  return `${h}:00 AM`;
    if (h === 12) return '12:00 PM (noon)';
    return `${h - 12}:00 PM`;
  }

  hasAccess(privileges: string[]) {
    return this.authService.hasPrivilege(privileges);
  }
  // formsubmission_status method removed - data now comes from loadSyncStatusFromSettings()

  manualSync() {
    this.isDataSyncing = true;
    this.isSyncButtonLoading = true;
    // Reset completion state so the guard doesn't block the new sync's messages
    this.serverTotal = 0;
    this.localCount = 0;
    this.recordsProcessed = 0;
    this.progress = '0';
    this.displayElapsedSec = 0;

    // Show sync starting message
    this.showSyncStatusUpdateSuccess('Manual sync starting...');

    // Refresh total records count before starting sync
    this.loadSyncStatusFromSettings();

    this.dataSyncService.syncData().subscribe({
      next: async (response: any) => {
        console.log('Manual sync initiated:', response);

        if (response.download_status === true && response.task_id) {
          // Connect WebSocket to this specific task's progress channel
          this.connectWebSocket(response.task_id);
          this.isTaskRunning = true;
          this.showSyncStatusUpdateSuccess('Sync in progress... Monitoring via WebSocket');
        }

        this.isDataSyncing = false;
        this.isSyncButtonLoading = false; // Hide button loading state

        this.snackBar.open(
          `${response.status ?? response.status ?? 'Data sync initiated'}`,
          'Close',
          {
            horizontalPosition: 'end',
            verticalPosition: 'top',
            duration: 3000,
          }
        );
      },
      error: (error) => {
        console.error('Error during data sync:', error);
        this.isDataSyncing = false;
        this.isSyncButtonLoading = false; // Hide button loading state on error

        this.isTaskRunning = false;
        // this.triggersService.triggerCCVAListFunction();
        console.log(error.error.detail);
        this.snackBar.open(
          `${error.error.detail ?? error.error.message ?? 'Failed to data sync'
          }`,
          'Close',
          {
            horizontalPosition: 'end',
            verticalPosition: 'top',
            duration: 3000,
          }
        );
      },
    });
  }

  onCancel() {
    if (this.isCancelling) return;
    this.isCancelling = true;

    this.dataSyncService.cancelSync().subscribe({
      next: () => {
        // Immediately clear the running UI — don't wait for the WS "cancelled"
        // message.  isCancelling=true blocks any incoming "running" WS messages
        // from re-enabling isTaskRunning until the "cancelled" ack arrives.
        this.clearElapsedTicker();
        this.clearWsInactivityTimer();
        this.isTaskRunning = false;
        this.isSyncButtonLoading = false;
        this.localStorageSettingsService.removeItem('odk_progress');

        // 30 s fallback: if the "cancelled" WS message never arrives (e.g. task
        // already finished before the flag was checked), reset state and reload.
        this.clearCancelFallbackTimer();
        this.cancelFallbackTimer = setTimeout(() => {
          this.isCancelling = false;
          this.loadSyncStatusFromSettings();
          this.loadSyncHistory();
        }, 30000);
      },
      error: () => {
        this.clearElapsedTicker();
        this.clearWsInactivityTimer();
        this.isTaskRunning = false;
        this.isSyncButtonLoading = false;
        this.isCancelling = false;
        this.localStorageSettingsService.removeItem('odk_progress');
      },
    });
  }



  // WebSocket connection — always keyed to the specific task_id
  private connectWebSocket(taskId: string): void {
    this.webSockettService.disconnect();
    if (this.messageSubscription) {
      this.messageSubscription.unsubscribe();
      this.messageSubscription = undefined;
    }
    this.currentTaskId = taskId;
    this.webSockettService.connect(
      `${this.configService.API_URL_WS}/odk_progress/${taskId}`
    );
    this.messageSubscription = this.webSockettService.messages.subscribe(
      (data: string) => {
        try {
          const parsedData = JSON.parse(data);
          this.updateProgress(parsedData);
        } catch (error) {
          this.elapsedTime = null;
          console.error('Error parsing WebSocket message:', error);
        }
      }
    );
  }

  private updateProgress(parsedData: any): void {
    if (!parsedData) return;

    // Cancel inactivity timer — a live message has arrived
    this.clearWsInactivityTimer();

    // Ignore intermediate progress while cancellation is in progress.
    // Only let terminal status messages (cancelled/completed/error) through.
    if (this.isCancelling && parsedData.status === 'running') return;

    this.totalRecords = parsedData.total_records;
    this.progress = Math.round(parsedData.progress).toFixed(0).toString();
    this.elapsedTime = parsedData.elapsed_time ?? null;
    this.recordsProcessed = parsedData.records_processed ?? 0;
    this.message = JSON.stringify(parsedData);

    if (parsedData.server_total != null) this.serverTotal = parsedData.server_total;
    if (parsedData.local_count != null) this.localCount = parsedData.local_count;

    // Sync client-side ticker to authoritative server elapsed time
    if (parsedData.elapsed_time != null) {
      this.displayElapsedSec = Math.round(parsedData.elapsed_time);
    }

    // Start client-side ticker on first non-complete message
    if (!this.elapsedTicker && parsedData.status !== 'completed' && parsedData.status !== 'error') {
      this.startElapsedTicker();
    }

    // Sync completed
    if (parsedData.progress >= 100 || parsedData.status === 'completed') {
      // Guard: already handled AND no pending cancel to acknowledge
      if (!this.isTaskRunning && !this.isCancelling) return;
      this.clearElapsedTicker();
      this.clearWsInactivityTimer();
      this.clearCancelFallbackTimer();
      this.isTaskRunning = false;
      this.isSyncButtonLoading = false;
      this.isCancelling = false;
      this.localStorageSettingsService.removeItem('odk_progress');
      this.showSyncStatusUpdateSuccess(
        `Sync completed — ${(this.recordsProcessed ?? 0).toLocaleString()} new records synced.`
      );
      setTimeout(() => {
        this.loadSyncStatusFromSettings();
        this.loadSyncHistory();
      }, 1500);
      return;
    }

    // Sync cancelled by user
    if (parsedData.status === 'cancelled') {
      this.clearElapsedTicker();
      this.clearWsInactivityTimer();
      this.clearCancelFallbackTimer();
      this.isTaskRunning = false;
      this.isSyncButtonLoading = false;
      this.isCancelling = false;
      this.localStorageSettingsService.removeItem('odk_progress');
      this.showSyncStatusUpdateSuccess(
        `Sync cancelled — ${(this.recordsProcessed ?? 0).toLocaleString()} records were saved.`
      );
      setTimeout(() => {
        this.loadSyncStatusFromSettings();
        this.loadSyncHistory();
      }, 1000);
      return;
    }

    // Sync errored
    if (parsedData.status === 'error') {
      if (!this.isTaskRunning) return;
      this.clearElapsedTicker();
      this.clearWsInactivityTimer();
      this.isTaskRunning = false;
      this.isSyncButtonLoading = false;
      this.isCancelling = false;
      this.localStorageSettingsService.removeItem('odk_progress');
      return;
    }

    this.isTaskRunning = true;

    // Re-arm the "gone silent" watchdog on every live message, not just once
    // when restoring progress after a page reload (startWsInactivityTimer's
    // only other caller). Without this, a WS message is the only thing that
    // ever clears it - if the connection drops mid-sync (a network blip, the
    // backend restarting, a backgrounded tab throttling the socket) nothing
    // notices: isTaskRunning stays true forever, the bar freezes at
    // whatever it last showed, and the only way out was a manual refresh.
    this.startWsInactivityTimer();

    this.localStorageSettingsService.setItemWithTTL(
      'odk_progress',
      {
        taskId: this.currentTaskId,
        totalRecords: this.totalRecords,
        progress: this.progress,
        elapsedTime: this.elapsedTime,
        recordsProcessed: this.recordsProcessed,
        serverTotal: this.serverTotal,
        localCount: this.localCount,
        message: this.message,
      },
      1000 * 60 * 60
    );
  }

  private async loadPreviousProgressFromLocalStorage(): Promise<void> {
    const odkProgress = this.localStorageSettingsService.getItemWithTTL('odk_progress');
    if (odkProgress) {
      this.currentTaskId = odkProgress.taskId ?? '';
      this.totalRecords = odkProgress.totalRecords;
      this.progress = odkProgress.progress;
      this.elapsedTime = odkProgress.elapsedTime ?? null;
      this.recordsProcessed = odkProgress.recordsProcessed ?? 0;
      this.displayElapsedSec = Math.round(odkProgress.elapsedTime ?? 0);
      this.serverTotal = odkProgress.serverTotal ?? 0;
      this.localCount = odkProgress.localCount ?? 0;
      this.message = odkProgress.message;
      const pct = parseInt(odkProgress.progress ?? '0', 10);
      if (pct > 0 && pct < 100) {
        this.isTaskRunning = true;
        this.startElapsedTicker();
        // If the task finished while the user was away, no WS messages will
        // arrive.  After 15 s with no activity, treat the sync as done.
        this.startWsInactivityTimer();
      }
    }
  }

  ngOnDestroy() {
    if (this.messageSubscription) {
      this.messageSubscription.unsubscribe();
    }
    this.clearElapsedTicker();
    this.clearWsInactivityTimer();
    this.clearCancelFallbackTimer();
    this.clearDqaPoll();
    this.stopSyncActivePoll();
    this.webSockettService.disconnect();
  }

  // ── Smooth elapsed-time ticker ──────────────────────────────────────────

  private startElapsedTicker(): void {
    this.clearElapsedTicker();
    this.elapsedTicker = setInterval(() => { this.displayElapsedSec++; }, 1000);
  }

  private clearElapsedTicker(): void {
    if (this.elapsedTicker) {
      clearInterval(this.elapsedTicker);
      this.elapsedTicker = null;
    }
  }

  /**
   * Re-armed on every live progress message (see updateProgress), not just
   * once when restoring a running task after a page reload - so it also
   * catches a *live* sync going silent (WebSocket dropped mid-sync: a
   * network blip, the backend restarting, a backgrounded tab throttling the
   * socket), not only "the task finished while this tab was closed".
   *
   * Either way the recovery is the same: stop treating the task as running
   * and pull the real status from the backend - a small, targeted refresh
   * of just this page's own data, not a full browser reload. Without this,
   * a dropped connection left the progress bar frozen at its last value
   * forever, with no way out except a manual page refresh.
   */
  private startWsInactivityTimer(): void {
    this.clearWsInactivityTimer();
    this.wsInactivityTimer = setTimeout(() => {
      if (this.isTaskRunning) {
        this.isTaskRunning = false;
        this.isSyncButtonLoading = false;
        this.clearElapsedTicker();
        this.localStorageSettingsService.removeItem('odk_progress');
        this.loadSyncStatusFromSettings();
        this.loadSyncHistory();
      }
    }, 15000);
  }

  private clearWsInactivityTimer(): void {
    if (this.wsInactivityTimer) {
      clearTimeout(this.wsInactivityTimer);
      this.wsInactivityTimer = null;
    }
  }

  private clearCancelFallbackTimer(): void {
    if (this.cancelFallbackTimer) {
      clearTimeout(this.cancelFallbackTimer);
      this.cancelFallbackTimer = null;
    }
  }

  // ── Derived progress helpers ────────────────────────────────────────────

  get recordsPerSecond(): number {
    if (!this.displayElapsedSec || !this.recordsProcessed) return 0;
    return this.recordsProcessed / this.displayElapsedSec;
  }

  get estimatedSecondsRemaining(): number | null {
    const pct = parseFloat(this.progress ?? '0');
    const rps = this.recordsPerSecond;
    if (pct <= 0 || pct >= 100 || !rps) return null;
    return Math.round(((this.totalRecords ?? 0) * (1 - pct / 100)) / rps);
  }

  fmtDuration(sec: number): string {
    if (sec < 60) return `${sec}s`;
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return s === 0 ? `${m}m` : `${m}m ${s}s`;
  }



  // Clean up subscriptions and WebSocket connections
  private cleanUp(): void {
    if (this.messageSubscription) {
      this.messageSubscription.unsubscribe();
    }
    this.webSockettService.disconnect();
  }

  openHeaderMap() {
    const dialogRef = this.dialog.open(HeaderMappingModalComponent, {
      data: {
        mismatchedHeaders: this.mismatchedHeadersAdditinal,
        csvHeaders: this.csvHeaders,
        requiredHeaders: this.requiredHeadersAdditions,
      },
    });

    dialogRef
      .afterClosed()
      .subscribe((mappedHeaders: { [key: string]: string }) => {
        if (
          Object.keys(mappedHeaders).length ===
          this.requiredHeadersAdditions.length
        ) {
          this.updateCsvHeaders(mappedHeaders);
          this.uploadFile();
        } else {
          this.showError('Header mapping is incomplete. Please try again.');
          this.isDataSyncing = false;
          this.resetFileInput();
        }
      });
  }

  updateCsvHeaders(mappedHeaders: { [key: string]: string }) {
    const newHeaders = [...this.csvHeaders];
    Object.entries(mappedHeaders).forEach(([requiredHeader, csvHeader]) => {
      const index = newHeaders.findIndex(
        (h) => h.toLowerCase() === csvHeader.toLowerCase()
      );
      if (index !== -1) {
        newHeaders[index] = requiredHeader;
      }
    });

    // Create a new CSV with updated headers
    const newCsvData = this.csvData.map((row) => {
      const newRow: any = {};
      this.csvHeaders.forEach((oldHeader, index) => {
        newRow[newHeaders[index]] = row[oldHeader];
      });
      return newRow;
    });

    const newCsv = Papa.unparse(newCsvData);

    // Create a new File object with the updated CSV content
    this.selectedFile = new File([newCsv], this.selectedFile!.name, {
      type: 'text/csv',
    });

    // Update the csvHeaders with the new headers
    this.csvHeaders = newHeaders;
  }

  loadSyncHistory(): void {
    this.isLoadingHistory = true;
    this.dataSyncService.getSyncHistory(20).subscribe({
      next: (response: any) => {
        this.syncHistory = response?.data ?? [];
        this.isLoadingHistory = false;
        this.cdr.detectChanges();
      },
      error: () => {
        this.syncHistory = [];
        this.isLoadingHistory = false;
        this.cdr.detectChanges();
      },
    });
  }

  fmtHistoryDuration(sec: number): string {
    if (!sec || sec < 1) return '< 1s';
    if (sec < 60) return `${Math.round(sec)}s`;
    const m = Math.floor(sec / 60);
    const s = Math.round(sec % 60);
    return s === 0 ? `${m}m` : `${m}m ${s}s`;
  }

  getDataRangeText(): string {
    if (!this.formSubmissionStatus?.earliest_date || !this.formSubmissionStatus?.latest_date) {
      return 'No data range';
    }

    const earliest = new Date(this.formSubmissionStatus.earliest_date);
    const latest = new Date(this.formSubmissionStatus.latest_date);
    const daysDiff = Math.ceil((latest.getTime() - earliest.getTime()) / (1000 * 3600 * 24));

    if (daysDiff <= 1) {
      return '1 day';
    } else if (daysDiff <= 30) {
      return `${daysDiff} days`;
    } else if (daysDiff <= 365) {
      const months = Math.ceil(daysDiff / 30);
      return `${months} month${months > 1 ? 's' : ''}`;
    } else {
      const years = Math.floor(daysDiff / 365);
      const remainingMonths = Math.ceil((daysDiff % 365) / 30);
      if (remainingMonths > 0) {
        return `${years}y ${remainingMonths}m`;
      }
      return `${years} year${years > 1 ? 's' : ''}`;
    }
  }

}
