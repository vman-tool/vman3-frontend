import { ExpectedDeathsNode, FieldMapping, SystemConfig, SystemImages, VaSummaryCodOptions } from '../../interface';
import { ChangeDetectorRef, Component, HostListener, ChangeDetectionStrategy } from '@angular/core';
import { FormBuilder, FormGroup, Validators } from '@angular/forms';
import { MatDialog, MatDialogConfig } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { OdkConfigModel, settingsConfigData } from '../../interface';
import { SettingConfigService } from '../../services/settings_configs.service';
import { forkJoin, lastValueFrom } from 'rxjs';
import { AuthService } from 'app/core/services/authentication/auth.service';
import * as privileges from 'app/shared/constants/privileges.constants';
import { GenericIndexedDbService } from 'app/shared/services/indexedDB/generic-indexed-db.service';
import { OBJECTSTORE_VA_QUESTIONS } from 'app/shared/constants/indexedDB.constants';
import { VaRecordsService } from 'app/modules/pcva/services/va-records/va-records.service';
import { DataSyncService } from '../../services/data_sync.service';
import { OBJECTKEY_ODK_QUESTIONS } from 'app/shared/constants/odk.constants';
import { map } from 'rxjs';
import { SharedConfirmationComponent } from 'app/shared/dialogs/shared-confirmation/shared-confirmation.component';


@Component({
  standalone: false,
  selector: 'app-configuration',
  templateUrl: './configuration.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrls: ['./configuration.component.scss'],
})
export class ConfigurationComponent {
  isLoading = true; // Add isLoading state
  hasOdkApiData = false;
  odkApiData: OdkConfigModel | undefined;
  odkApiConfigForm!: FormGroup;
  isSavingOdkConfig = false;
  showOdkPassword = false;
  systemConfigData: SystemConfig | undefined;
  systemConfigForm!: FormGroup;
  isSavingSystemConfig = false;
  fieldMappingData: FieldMapping | undefined;
  fieldMappingForm!: FormGroup;
  vaFieldOptions: any[] = [];
  isSavingFieldMapping = false;
  vaSummaryData: string[] = [];
  isSavingVaSummary = false;
  vaSummaryCodOptions: VaSummaryCodOptions = { include_ccva_default: false, include_pcva: false };

  dataAccess?: any;

  selectedTab = 'system-config'; // Default selected tab

  // Questions Sync Properties
  syncedQuestions?: any[] = [];
  forceChecked: boolean = false;
  isQuestionsSyncing: boolean = false;
  isQuestionsSyncTabLoading: boolean = false;

  // Data Dictionary sub-tabs: 'xform' (upload) | 'server' (ODK sync)
  dictionaryTab: 'xform' | 'server' = 'server';

  // "Override existing labels" - one per tab, both default off (No).
  // Off: only missing labels/languages are filled. On: incoming values replace
  // what is stored for the languages they carry.
  xformOverrideLabels = false;
  syncOverrideLabels = false;

  // xForm upload
  xformFile: File | null = null;
  xformUploading = false;
  xformUploadSuccess = '';
  xformUploadError = '';

  // Data dictionary table
  dictionaryRows: any[] = [];
  dictionaryLanguages: string[] = [];
  dictionaryLoading = false;
  dictionaryError = '';
  dictionarySearch = '';
  dictionaryPage = 1;
  dictionaryPageSize = 10;
  readonly dictionaryPageSizes = [10, 25, 50, 100];

  // Data Dictionary / Expected Number of Deaths sub-tabs
  dictionaryResultsTab: 'dictionary' | 'expected-deaths' = 'dictionary';

  // Expected Number of Deaths
  expectedDeathsTree: ExpectedDeathsNode[] = [];
  expectedDeathsConfigured = false;
  expectedDeathsMaxLevel = 0;
  expectedDeathsLoading = false;
  expectedDeathsError = '';
  expectedDeathsSearch = '';
  expandedDeathsKeys = new Set<string>();

  // Periods (e.g. years) the imported data carries - "total" for a single-
  // period file. The table has one column per VISIBLE period; visibility is
  // toggled via a checkbox dropdown, defaulting to "everything shown". A
  // small bespoke dropdown rather than the shared searchable-multi-select:
  // that component's input echoes the selection as text and grows with it -
  // here the control must stay a fixed width and never show the selection,
  // just drive which table columns are visible.
  expectedDeathsPeriods: string[] = [];
  visiblePeriods: string[] = [];
  yearsDropdownOpen = false;

  // A plain field, not a getter: this feeds *ngFor for the checkbox rows,
  // and a getter returning a fresh array of fresh objects on every
  // change-detection pass makes NgForOf treat every row as removed+re-added
  // on every check - destroying and recreating the checkbox elements
  // constantly, which made clicking one a race against Angular replacing it
  // out from under the click (see recomputeFilteredExpectedDeathsTree for
  // the same lesson learned earlier on this page).
  periodOptions: { value: string; label: string }[] = [];

  toggleYearsDropdown(): void {
    this.yearsDropdownOpen = !this.yearsDropdownOpen;
  }

  isPeriodVisible(period: string): boolean {
    return this.visiblePeriods.includes(period);
  }

  togglePeriodVisibility(period: string): void {
    this.visiblePeriods = this.isPeriodVisible(period)
      ? this.visiblePeriods.filter(p => p !== period)
      : [...this.visiblePeriods, period];
  }

  // Closes the years dropdown on any click outside it. Uses
  // event.composedPath() rather than event.target.closest(...): this page
  // has separate, pre-existing change-detection churn (unrelated to this
  // control - reproduces with none of this session's changes applied) that
  // can detach the clicked element from the live DOM by the time this
  // handler runs. target.closest() on an already-detached node silently
  // returns null even for a click genuinely inside the dropdown; the
  // composed path is a snapshot taken at dispatch time, so it is unaffected.
  @HostListener('document:click', ['$event'])
  onDocumentClickForYearsDropdown(event: MouseEvent): void {
    if (!this.yearsDropdownOpen) return;
    const path = event.composedPath() as HTMLElement[];
    const inside = path.some(el => el?.classList?.contains?.('years-dropdown-wrapper'));
    if (!inside) {
      this.yearsDropdownOpen = false;
    }
  }

  // The stored tree, or - while searching - only the branches that match,
  // fully expanded so a match is never hidden behind a collapsed ancestor.
  // A plain field, recomputed explicitly (not a getter): this feeds a
  // recursive *ngTemplateOutlet, and a getter that returns a new array/object
  // graph on every change-detection pass destabilises that recursion badly
  // enough to trip Angular's "infinite change detection" guard (NG0103).
  filteredExpectedDeathsTree: ExpectedDeathsNode[] = [];

  get expectedDeathsSearchTerm(): string {
    return this.expectedDeathsSearch.trim().toLowerCase();
  }

  private recomputeFilteredExpectedDeathsTree(): void {
    const term = this.expectedDeathsSearchTerm;
    if (!term) {
      this.filteredExpectedDeathsTree = this.expectedDeathsTree;
      return;
    }

    const filterNodes = (nodes: ExpectedDeathsNode[]): ExpectedDeathsNode[] =>
      nodes.reduce<ExpectedDeathsNode[]>((acc, node) => {
        const children = filterNodes(node.children || []);
        if (node.label.toLowerCase().includes(term) || children.length) {
          acc.push({ ...node, children });
        }
        return acc;
      }, []);

    this.filteredExpectedDeathsTree = filterNodes(this.expectedDeathsTree);
  }

  onExpectedDeathsSearchChange(): void {
    this.recomputeFilteredExpectedDeathsTree();
  }

  /** Level labels reuse the country-configurable admin_level1-4 labels
   * already set under System Configuration, rather than assuming any fixed
   * set of level names - the xForm hierarchy can be anything. */
  levelLabel(level: number): string {
    const config = this.systemConfigData as any;
    return (config && config[`admin_level${level}`]) || `Level ${level}`;
  }

  toggleExpandDeaths(key: string): void {
    if (this.expandedDeathsKeys.has(key)) this.expandedDeathsKeys.delete(key);
    else this.expandedDeathsKeys.add(key);
  }

  isExpandedDeaths(key: string): boolean {
    return !!this.expectedDeathsSearchTerm || this.expandedDeathsKeys.has(key);
  }

  /** The node's value for a given period, or null if absent. */
  deathsForPeriod(node: ExpectedDeathsNode, period: string): number | null {
    const value = node.expected_deaths?.[period];
    return value == null ? null : value;
  }

  private applyExpectedDeathsPeriods(periods: string[]): void {
    this.expectedDeathsPeriods = periods;
    this.periodOptions = periods.map(p => ({ value: p, label: p === 'total' ? 'Total' : p }));
    // First load: show every period. Later loads: keep whatever the user
    // currently has visible, minus any period that no longer exists.
    this.visiblePeriods = this.visiblePeriods.length
      ? this.visiblePeriods.filter(p => periods.includes(p))
      : periods.slice();
  }

  loadExpectedDeaths(): void {
    this.expectedDeathsLoading = true;
    this.expectedDeathsError = '';
    this.settingConfigService.getExpectedDeaths().subscribe({
      next: (res: any) => {
        const data = res?.data ?? {};
        this.expectedDeathsConfigured = !!data.configured;
        this.expectedDeathsMaxLevel = data.max_level ?? 0;
        this.expectedDeathsTree = data.tree ?? [];
        this.applyExpectedDeathsPeriods(data.periods ?? []);
        this.recomputeFilteredExpectedDeathsTree();
        this.expectedDeathsLoading = false;
        this.cdr.detectChanges();
      },
      error: () => {
        this.expectedDeathsError = 'Could not load expected deaths.';
        this.expectedDeathsLoading = false;
        this.cdr.detectChanges();
      },
    });
  }

  // ── Inline expected-deaths editing (mirrors the dictionary label editor) ──
  // Identified by "<node key>|<period>" so the same row can be edited in
  // several period columns without ambiguity.
  editingDeathsCell: string | null = null;
  editingDeathsValue = '';
  editingDeathsSaving = false;
  editingDeathsError = '';

  private deathsCellKey(key: string, period: string): string { return `${key}|${period}`; }

  isEditingDeaths(key: string, period: string): boolean {
    return this.editingDeathsCell === this.deathsCellKey(key, period);
  }

  startEditDeaths(node: ExpectedDeathsNode, period: string): void {
    this.editingDeathsCell = this.deathsCellKey(node.key, period);
    const current = node.expected_deaths?.[period];
    this.editingDeathsValue = current != null ? String(current) : '';
    this.editingDeathsError = '';
  }

  cancelEditDeaths(): void {
    this.editingDeathsCell = null;
    this.editingDeathsValue = '';
    this.editingDeathsError = '';
  }

  saveEditDeaths(node: ExpectedDeathsNode, period: string): void {
    // The bound <input type="number"> uses Angular's NumberValueAccessor,
    // which writes an actual `number` into editingDeathsValue at runtime
    // despite its `string` type - String() first so .trim() always works.
    const raw = String(this.editingDeathsValue ?? '').trim();
    const value = Number(raw);
    if (!raw || Number.isNaN(value) || value < 0) {
      this.editingDeathsError = 'Enter a valid, non-negative whole number.';
      return;
    }
    // Expected deaths are always whole numbers - decimals are dropped.
    const rounded = Math.round(value);
    const current = node.expected_deaths?.[period];
    if (rounded === current) { this.cancelEditDeaths(); return; }

    this.editingDeathsSaving = true;
    this.settingConfigService.updateExpectedDeaths(node.key, period, rounded).subscribe({
      next: (res: any) => {
        this.editingDeathsSaving = false;
        this.editingDeathsCell = null;
        const data = res?.data;
        if (data?.tree) {
          this.expectedDeathsTree = data.tree;
          this.expectedDeathsMaxLevel = data.max_level ?? this.expectedDeathsMaxLevel;
          this.expectedDeathsConfigured = !!data.configured;
          this.applyExpectedDeathsPeriods(data.periods ?? this.expectedDeathsPeriods);
          this.recomputeFilteredExpectedDeathsTree();
        }
        this.cdr.detectChanges();
      },
      error: (err: any) => {
        this.editingDeathsSaving = false;
        this.editingDeathsError = err?.error?.detail ?? err?.error?.message ?? 'Failed to save.';
        this.cdr.detectChanges();
      },
    });
  }

  // ── Delete an administrative unit (and its whole subtree) ───────────────

  deletingDeathsKey: string | null = null;

  /** Recursive count, for the confirmation message - lets the admin know up
   * front that deleting a non-leaf unit also removes everything beneath it,
   * rather than discovering that after confirming. */
  private countDescendants(node: ExpectedDeathsNode): number {
    return node.children.reduce((sum, child) => sum + 1 + this.countDescendants(child), 0);
  }

  confirmDeleteDeaths(node: ExpectedDeathsNode): void {
    const descendants = this.countDescendants(node);
    const dialogConfig = new MatDialogConfig();
    dialogConfig.autoFocus = true;
    dialogConfig.width = '50vw';
    dialogConfig.panelClass = 'cdk-overlay-pane';
    dialogConfig.data = {
      modalMessage: descendants
        ? `Are you sure you want to delete "${node.label}"? This will also delete the ${descendants} administrative unit(s) beneath it.`
        : `Are you sure you want to delete "${node.label}"?`,
      cancelButtonText: 'Cancel',
      confirmationButtonText: 'Delete',
      confirmationButtonColor: 'red',
    };
    this.dialog.open(SharedConfirmationComponent, dialogConfig).afterClosed().subscribe({
      next: (response) => {
        if (response) this.deleteDeaths(node);
      },
    });
  }

  private deleteDeaths(node: ExpectedDeathsNode): void {
    this.deletingDeathsKey = node.key;
    this.settingConfigService.deleteExpectedDeaths(node.key).subscribe({
      next: (res: any) => {
        this.deletingDeathsKey = null;
        const data = res?.data;
        this.expectedDeathsTree = data?.tree ?? [];
        this.expectedDeathsMaxLevel = data?.max_level ?? 0;
        this.expectedDeathsConfigured = !!data?.configured;
        this.applyExpectedDeathsPeriods(data?.periods ?? []);
        this.recomputeFilteredExpectedDeathsTree();
        this.snackBar.open(res?.message ?? `Deleted ${node.label}.`, 'Close', { duration: 3000 });
        this.cdr.detectChanges();
      },
      error: (err: any) => {
        this.deletingDeathsKey = null;
        this.snackBar.open(
          err?.error?.detail ?? err?.error?.message ?? 'Failed to delete.', 'Close', { duration: 4000 }
        );
        this.cdr.detectChanges();
      },
    });
  }

  /** Language shown in the fixed third column. English when available. */
  get dictionaryPrimaryLanguage(): string {
    if (!this.dictionaryLanguages.length) return '';
    return this.dictionaryLanguages.includes('English') ? 'English' : this.dictionaryLanguages[0];
  }

  /** Everything the fourth (selectable) column can show. */
  get dictionaryOtherLanguages(): string[] {
    return this.dictionaryLanguages.filter(l => l !== this.dictionaryPrimaryLanguage);
  }

  /** Currently chosen language for the fourth column. */
  dictionarySecondLanguage = '';

  /** Shape the language list for <app-custom-dropdown>. */
  get dictionaryLanguageOptions(): { value: string; label: string }[] {
    return this.dictionaryOtherLanguages.map(l => ({ value: l, label: l }));
  }

  // ── Inline label editing ───────────────────────────────────────────────────
  // Identified by "<question name>|<language>" so the same question can be
  // edited in either language column without ambiguity.
  editingCell: string | null = null;
  editingText = '';
  editingSaving = false;
  editingError = '';

  private cellKey(name: string, language: string): string { return `${name}|${language}`; }

  isEditing(name: string, language: string): boolean {
    return this.editingCell === this.cellKey(name, language);
  }

  startEditLabel(row: any, language: string): void {
    this.editingCell = this.cellKey(row.name, language);
    this.editingText = (row.labels && row.labels[language]) || '';
    this.editingError = '';
  }

  cancelEditLabel(): void {
    this.editingCell = null;
    this.editingText = '';
    this.editingError = '';
  }

  saveEditLabel(row: any, language: string): void {
    const text = (this.editingText || '').trim();
    if (!text) { this.editingError = 'The label cannot be empty.'; return; }

    // Nothing changed - close without a round trip
    if (text === ((row.labels && row.labels[language]) || '')) { this.cancelEditLabel(); return; }

    this.editingSaving = true;
    this.settingConfigService.updateDictionaryLabel(row.name, language, text).subscribe({
      next: (res: any) => {
        // Patch the row in place so the table does not have to reload
        row.labels = res?.data?.labels ?? { ...(row.labels || {}), [language]: text };
        if (language === this.dictionaryPrimaryLanguage) row.label = text;
        this.editingSaving = false;
        this.cancelEditLabel();
        this.cdr.detectChanges();
      },
      error: (err: any) => {
        this.editingError = err?.error?.detail ?? 'Could not save the label.';
        this.editingSaving = false;
        this.cdr.detectChanges();
      },
    });
  }

  /** Columns rendered: Variable, Type, primary, and the selectable one if any. */
  get dictionaryColumnCount(): number {
    return this.dictionaryLanguages.length
      ? 3 + (this.dictionaryOtherLanguages.length ? 1 : 0)
      : 3;
  }

  /** Name or any label matches the search box. */
  get filteredDictionary(): any[] {
    const term = this.dictionarySearch.trim().toLowerCase();
    if (!term) return this.dictionaryRows;
    return this.dictionaryRows.filter(r =>
      (r.name ?? '').toLowerCase().includes(term) ||
      Object.values(r.labels ?? {}).some((v: any) => String(v).toLowerCase().includes(term)) ||
      (r.label ?? '').toLowerCase().includes(term)
    );
  }

  get dictionaryTotal(): number { return this.filteredDictionary.length; }

  get dictionaryTotalPages(): number {
    return Math.max(1, Math.ceil(this.dictionaryTotal / this.dictionaryPageSize));
  }

  get pagedDictionary(): any[] {
    const start = (this.dictionaryPage - 1) * this.dictionaryPageSize;
    return this.filteredDictionary.slice(start, start + this.dictionaryPageSize);
  }

  get dictRangeStart(): number {
    return this.dictionaryTotal === 0 ? 0 : (this.dictionaryPage - 1) * this.dictionaryPageSize + 1;
  }

  get dictRangeEnd(): number {
    return Math.min(this.dictionaryPage * this.dictionaryPageSize, this.dictionaryTotal);
  }

  get hasDictPrev(): boolean { return this.dictionaryPage > 1; }
  get hasDictNext(): boolean { return this.dictionaryPage < this.dictionaryTotalPages; }

  dictPrevPage(): void { if (this.hasDictPrev) this.dictionaryPage--; }
  dictNextPage(): void { if (this.hasDictNext) this.dictionaryPage++; }

  /** Searching or resizing must return to page 1, or the view can land out of range. */
  onDictionarySearchChange(): void { this.dictionaryPage = 1; }

  onDictionaryPageSizeChange(size: any): void {
    this.dictionaryPageSize = Number(size) || 10;
    this.dictionaryPage = 1;
  }

  // VMan ML Model Properties
  mlModelInfo: any = null;
  mlModelLoading = false;
  mlModelError = '';
  mlUploadFile: File | null = null;
  mlUploading = false;
  mlUploadSuccess = '';
  mlUploadError = '';
  // Nothing here is hand-typed anymore - version, notes, and every metric are
  // always read from the file itself (whoever trained the model controls
  // this, not whoever happens to upload it). Populated by
  // validateSelectedFile() right after a file is chosen (not after upload),
  // so what's about to be deployed is visible before you commit to it.
  // uploadMlModel() is only enabled once this is non-null.
  mlValidating = false;
  mlValidated: { version: string; algorithm: string; notes: string; metrics: any } | null = null;
  // Last successful upload/restore's resolved values, shown in the success
  // banner - same shape, different moment (confirmation vs. pre-upload preview).
  mlUploadDetected: { version: string; notes: string; metrics: any } | null = null;

  // Model Versions table: active entry + history, newest first, paginated.
  mlVersionsPage = 0;
  readonly mlVersionsPageSize = 4;
  mlVersionMenuOpenFor: string | null = null; // archive path of the row whose ⋮ menu is open ('active' for the live one)
  mlVersionActionError = '';
  mlVersionActionBusy = false;

  // Cache state to prevent unnecessary reloads
  private dataLoaded = false;

  constructor(
    private settingConfigService: SettingConfigService,
    private genericIndexedDbService: GenericIndexedDbService,
    private authService: AuthService,
    private vaRecordsService: VaRecordsService,
    private dataSyncService: DataSyncService,
    private fb: FormBuilder,
    private snackBar: MatSnackBar,
    private dialog: MatDialog,
    private cdr: ChangeDetectorRef,
  ) {
    this.odkApiConfigForm = this.fb.group({
      url: ['', [Validators.required, Validators.pattern(/^(https?:\/\/[^\s]+)$/)]],
      username: ['', Validators.required],
      password: ['', Validators.required],
      form_id: ['', Validators.required],
      project_id: ['', Validators.required],
      api_version: ['v1'],
    });

    this.systemConfigForm = this.fb.group({
      app_name: ['', Validators.required],
      page_title: ['', Validators.required],
      page_subtitle: ['', Validators.required],
      admin_level1: ['', Validators.required],
      admin_level2: ['', Validators.required],
      admin_level3: ['', Validators.required],
      // Not every deployment configures a 4th admin level or a map center
      // point - both can be left blank and filled in later.
      admin_level4: [''],
      map_center: [''],
    });

    this.fieldMappingForm = this.fb.group({
      instance_id: ['', Validators.required],
      va_id: ['', Validators.required],
      consent_id: [''],
      location_level1: ['', Validators.required],
      location_level2: [''],
      location_level3: [''],
      location_level4: [''],
      deceased_gender: [''],
      is_adult: ['', Validators.required],
      is_child: ['', Validators.required],
      is_neonate: ['', Validators.required],
      age_years: [''],
      birth_date: [''],
      death_date: [''],
      interview_date: [''],
      submitted_date: [''],
      interviewer_name: ['', Validators.required],
      interviewer_phone: [''],
      interviewer_sex: [''],
    });

    this.refreshVaFieldOptions();
  }

  // vaFieldOptions backs the Field Mapping / VA-Summary search pickers.
  // Previously this only ever ran once, in the constructor - fine when
  // Field Mapping was its own dialog (a fresh component instance, and so a
  // fresh fetch, every time it opened), but now that it lives inline on
  // this page-level component, syncing questions later in the same page
  // session updated IndexedDB correctly without ever refreshing this array,
  // so the search kept showing whatever (possibly empty) snapshot existed
  // when the page first loaded - exactly what a fresh DB reset hits, since
  // any sync happens strictly after that first load.
  private refreshVaFieldOptions(): void {
    this.genericIndexedDbService
      .getData(OBJECTSTORE_VA_QUESTIONS)
      .then((questions) => {
        this.vaFieldOptions = questions?.map((question: any) => ({
          label: question.value?.label,
          value: question.key,
        })) || [];
      });
  }

  // Re-fetches the question dictionary from the backend (which merges in
  // data-driven fields like isadult/ischild/instanceid found on the actual
  // uploaded records - see get_form_questions_service), writes it into
  // IndexedDB, then refreshes vaFieldOptions from that. Unlike
  // refreshVaFieldOptions() alone, this doesn't just re-read whatever
  // IndexedDB already happened to have.
  private async refreshQuestionsFromBackend(): Promise<void> {
    const response: any = await lastValueFrom(this.vaRecordsService.getQuestions());
    if (response?.data) {
      await this.genericIndexedDbService.addDataAsObjectValues(OBJECTSTORE_VA_QUESTIONS, response.data);
      await this.genericIndexedDbService.addDataAsIs(OBJECTSTORE_VA_QUESTIONS, OBJECTKEY_ODK_QUESTIONS, response.data);
    }
    this.refreshVaFieldOptions();
  }

  hasAccess(privileges: string[]) {
    return this.authService.hasPrivilege(privileges);
  }

  ngOnInit(): void {
    // Only load data if not already loaded
    if (!this.dataLoaded) {
      this.loadOdkApiData();
    }

    // forkJoin + a single subscribe (rather than sequential `await
    // this.hasAccess(...)` calls) matters here: hasPrivilege() resolves
    // synchronously on a cached-privileges hit, but `await` always defers
    // through a Promise microtask even for an already-resolved value -
    // landing in the gap between Angular's initial check and its dev-mode
    // verification pass, and throwing NG0100. forkJoin of all-synchronous
    // sources also emits synchronously, so this sets dataAccess atomically
    // and, on a cache hit, within ngOnInit itself before the first check.
    forkJoin({
      addSystemConfigs: this.hasAccess([privileges.SETTINGS_CREATE_SYSTEM_CONFIGS]),
      updateSystemConfigs: this.hasAccess([privileges.SETTINGS_UPDATE_SYSTEM_CONFIGS]),
      viewSystemConfigs: this.hasAccess([privileges.SETTINGS_VIEW_SYSTEM_CONFIGS]),
      addODKSettings: this.hasAccess([privileges.SETTINGS_CREATE_ODK_DETAILS]),
      updateODKSettings: this.hasAccess([privileges.SETTINGS_UPDATE_ODK_DETAILS]),
      viewODKSettings: this.hasAccess([privileges.SETTINGS_VIEW_ODK_DETAILS]),
      addFieldMapping: this.hasAccess([privileges.SETTINGS_CREATE_FIELD_MAPPING]),
      updateFieldMapping: this.hasAccess([privileges.SETTINGS_UPDATE_FIELD_MAPPING]),
      viewFieldMapping: this.hasAccess([privileges.SETTINGS_VIEW_FIELD_MAPPING]),
      addSummaryFields: this.hasAccess([privileges.SETTINGS_CREATE_VA_SUMMARY]),
      updateSummaryFields: this.hasAccess([privileges.SETTINGS_UPDATE_VA_SUMMARY]),
      viewSummaryFields: this.hasAccess([privileges.SETTINGS_VIEW_VA_SUMMARY]),
      updateSystemImages: this.hasAccess([privileges.SETTINGS_UPDATE_SYSTEM_IMAGES]),
      canSyncODKQuestions: this.hasAccess([privileges.ODK_QUESTIONS_SYNC]),
    }).subscribe(result => {
      this.dataAccess = result;
    })
  }

  loadOdkApiData(): void {
    this.isLoading = true; // Start isLoading
    this.settingConfigService.getSettingsConfig().subscribe({
      next: async (data: settingsConfigData | null) => {
        this.hasOdkApiData = !!data;
        if (this.hasOdkApiData && data) {
          this.odkApiData = data.odk_api_configs;
          this.odkApiConfigForm.patchValue(
            this.odkApiData && Object.keys(this.odkApiData).length
              ? this.odkApiData
              : {
                url: 'https://central.iact.co.tz',
                username: 'admin@vman.net',
                password: 'password',
                form_id: 'WHOVA_V1_5_3_TZV1',
                project_id: '2',
                api_version: 'v1',
              }
          );
          this.systemConfigData = data?.system_configs;
          this.systemConfigForm.patchValue(
            this.systemConfigData && Object.keys(this.systemConfigData).length
              ? this.systemConfigData
              : {
                app_name: 'VMan3',
                page_title: 'Ministry of Health XY',
                page_subtitle: 'Verbal Autopsy Data Management',
                admin_level1: 'Region',
                admin_level2: 'District',
                admin_level3: 'Ward',
                admin_level4: 'Village',
                map_center: '[-6.3, 34.8]',
              }
          );
          this.fieldMappingData = data?.field_mapping;
          this.fieldMappingForm.patchValue(this.fieldMappingData || {});
          this.vaSummaryData = data?.va_summary || [];
          this.vaSummaryCodOptions = data?.va_summary_cod_options || { include_ccva_default: false, include_pcva: false };
        }
        this.isLoading = false; // Stop isLoading
        this.dataLoaded = true; // Mark data as loaded
        this.cdr.detectChanges();
      },
      error: (error) => {
        console.error('Failed to load ODK API data:', error);
        this.isLoading = false; // Stop isLoading even on error
        this.cdr.detectChanges();
      },
    });
  }

  // Method to force refresh data
  refreshData(): void {
    this.dataLoaded = false;
    this.settingConfigService.clearCache();
    this.loadOdkApiData();
  }

  onVaSummaryFieldsChange(next: string[]): void {
    this.vaSummaryData = next;
  }

  saveVaSummaryFields(): void {
    this.isSavingVaSummary = true;
    forkJoin([
      this.settingConfigService.saveConnectionData('va_summary', this.vaSummaryData),
      this.settingConfigService.saveConnectionData('va_summary_cod_options', this.vaSummaryCodOptions),
    ]).subscribe({
      next: () => {
        this.isSavingVaSummary = false;
        this.snackBar.open('VA Summary configuration saved successfully', 'Close', {
          duration: 3000,
        });
        this.refreshData();
        this.cdr.detectChanges();
      },
      error: (error) => {
        this.isSavingVaSummary = false;
        const errorMessage =
          error?.error?.detail ??
          error?.error?.message ??
          error?.message ??
          'Failed to save VA summary fields';
        this.snackBar.open(errorMessage, 'Close', {
          duration: 6000,
          panelClass: ['error-snackbar'],
        });
        this.cdr.detectChanges();
      },
    });
  }

  saveOdkApiConfig(): void {
    if (this.odkApiConfigForm.valid) {
      this.isSavingOdkConfig = true;
      this.settingConfigService
        .saveConnectionData('odk_api_configs', this.odkApiConfigForm.value)
        .subscribe({
          next: () => {
            this.isSavingOdkConfig = false;
            this.snackBar.open('ODK API configuration saved successfully', 'Close', {
              duration: 3000,
            });
            this.refreshData();
            this.cdr.detectChanges();
          },
          error: (error) => {
            this.isSavingOdkConfig = false;
            const errorMessage =
              error?.error?.detail ??
              error?.error?.message ??
              error?.message ??
              'Failed to save ODK API configuration';
            this.snackBar.open(errorMessage, 'Close', {
              duration: 6000,
              panelClass: ['error-snackbar'],
            });
            this.cdr.detectChanges();
          },
        });
    } else {
      this.odkApiConfigForm.markAllAsTouched();
      this.snackBar.open('ODK API configuration form is invalid', 'Close', {
        duration: 3000,
      });
    }
  }

  private static readonly REQUIRED_SYSTEM_CONFIG_LABELS: Record<string, string> = {
    app_name: 'Application Name',
    page_title: 'Page Title',
    page_subtitle: 'Page Subtitle',
    admin_level1: 'Admin Level 1',
    admin_level2: 'Admin Level 2',
    admin_level3: 'Admin Level 3',
  };

  saveSystemConfig(): void {
    if (this.systemConfigForm.valid) {
      this.isSavingSystemConfig = true;
      this.settingConfigService
        .saveConnectionData('system_configs', this.systemConfigForm.value)
        .subscribe({
          next: () => {
            this.isSavingSystemConfig = false;
            this.snackBar.open('System configuration saved successfully', 'Close', {
              duration: 3000,
            });
            this.refreshData();
            this.cdr.detectChanges();
          },
          error: (error) => {
            this.isSavingSystemConfig = false;
            const errorMessage =
              error?.error?.detail ??
              error?.error?.message ??
              error?.message ??
              'Failed to save system configuration';
            this.snackBar.open(errorMessage, 'Close', {
              duration: 6000,
              panelClass: ['error-snackbar'],
            });
            this.cdr.detectChanges();
          },
        });
    } else {
      this.systemConfigForm.markAllAsTouched();
      const missingLabels = Object.entries(ConfigurationComponent.REQUIRED_SYSTEM_CONFIG_LABELS)
        .filter(([key]) => this.systemConfigForm.get(key)?.invalid)
        .map(([, label]) => label);
      const message = missingLabels.length
        ? `Please fill in the following required fields: ${missingLabels.join(', ')}`
        : 'System configuration form is invalid';
      this.snackBar.open(message, 'Close', {
        duration: 6000,
        panelClass: ['error-snackbar'],
      });
    }
  }

  // Labels for the fields required across CCVA/PCVA/DQA - kept in sync with
  // the backend's REQUIRED_FIELD_MAPPING_LABELS in odk_configs.py, which is
  // the real source of truth (this list only drives the client-side message;
  // the backend still validates on save regardless of what the form sends).
  private static readonly REQUIRED_FIELD_MAPPING_LABELS: Record<string, string> = {
    instance_id: 'Instance ID',
    va_id: 'VA ID',
    location_level1: 'Location Level 1',
    interviewer_name: 'Interviewer Name',
    is_adult: 'Is Adult',
    is_child: 'Is Child',
    is_neonate: 'Is Neonate',
  };

  saveFieldMapping(): void {
    if (this.fieldMappingForm.valid) {
      this.isSavingFieldMapping = true;
      this.settingConfigService
        .saveConnectionData('field_mapping', this.fieldMappingForm.value)
        .subscribe({
          next: () => {
            this.isSavingFieldMapping = false;
            this.snackBar.open('Field mapping saved successfully', 'Close', {
              duration: 3000,
            });
            this.refreshData();
            this.cdr.detectChanges();
          },
          error: (error) => {
            this.isSavingFieldMapping = false;
            const errorMessage =
              error?.error?.detail ??
              error?.error?.message ??
              error?.message ??
              'Failed to save field mapping';
            this.snackBar.open(errorMessage, 'Close', {
              duration: 6000,
              panelClass: ['error-snackbar'],
            });
            this.cdr.detectChanges();
          },
        });
    } else {
      this.fieldMappingForm.markAllAsTouched();
      const missingLabels = Object.entries(ConfigurationComponent.REQUIRED_FIELD_MAPPING_LABELS)
        .filter(([key]) => this.fieldMappingForm.get(key)?.invalid)
        .map(([, label]) => label);
      const message = missingLabels.length
        ? `Please map the following required fields: ${missingLabels.join(', ')}`
        : 'Field mapping form is invalid';
      this.snackBar.open(message, 'Close', {
        duration: 6000,
        panelClass: ['error-snackbar'],
      });
    }
  }

  // Question Sync Methods

  loadQuestionsSyncTab() {
    console.log('Loading Questions Synchronization tab...');
    this.isQuestionsSyncTabLoading = true;
    this.loadDataDictionary();
    this.loadExpectedDeaths();

    // Load questions data
    this.loadQuestions().then(() => {
      this.isQuestionsSyncTabLoading = false;
      console.log('Questions Synchronization tab loaded');
      this.cdr.detectChanges();
    }).catch((error) => {
      console.error('Error loading questions tab:', error);
      this.isQuestionsSyncTabLoading = false;
      this.cdr.detectChanges();
    });
  }

  private async loadQuestions(): Promise<void> {
    try {
      // Load questions from IndexedDB or API
      this.syncedQuestions = await this.genericIndexedDbService.getData(
        OBJECTSTORE_VA_QUESTIONS
      );

      // If no questions found, try to sync them
      if (!this.syncedQuestions?.length) {
        await this.syncQuestionsIfNeeded();
      }
    } catch (error) {
      console.error('Error loading questions:', error);
      throw error;
    }
  }

  async syncQuestionsIfNeeded() {
    this.isQuestionsSyncing = true;

    // this.syncedQuestions = await this.indexedDBService.getQuestions();
    this.syncedQuestions = await this.genericIndexedDbService.getData(
      OBJECTSTORE_VA_QUESTIONS
    );

    if (!this.syncedQuestions?.length) {
      console.log('No synced questions found, starting sync...');
      this.syncedQuestions = await lastValueFrom(
        this.vaRecordsService.getQuestions().pipe(
          map(async (response: any) => {
            if (response?.data) {
              // await this.indexedDBService.addQuestions(response?.data);
              // await this.indexedDBService.addQuestionsAsObject(response?.data);

              await this.genericIndexedDbService.addDataAsObjectValues(
                OBJECTSTORE_VA_QUESTIONS,
                response?.data
              );
              await this.genericIndexedDbService.addDataAsIs(
                OBJECTSTORE_VA_QUESTIONS,
                OBJECTKEY_ODK_QUESTIONS,
                response?.data
              );

              // Sync status will be updated automatically by backend - no manual update needed

              // return await this.indexedDBService.getQuestions();
              return await this.genericIndexedDbService.getData(
                OBJECTSTORE_VA_QUESTIONS
              );
            }
          })
        )
      );
    }

    if (!this.syncedQuestions) {
      console.error('Failed to sync questions.');
    } else {
      console.log(`${this.syncedQuestions.length} questions synced.`);
      this.refreshVaFieldOptions();
    }

    this.isQuestionsSyncing = false;
    this.cdr.detectChanges();
  }

  async onSyncQuestions() {
    this.isQuestionsSyncing = true;
    this.syncedQuestions = undefined;

    if (!this.forceChecked) {
      this.syncedQuestions = await lastValueFrom(
        this.vaRecordsService.getQuestions().pipe(
          map(async (response: any) => {
            if (response?.data) {
              // await this.indexedDBService.addQuestions(response?.data);
              // return await this.indexedDBService.getQuestions();

              await this.genericIndexedDbService.addDataAsObjectValues(
                OBJECTSTORE_VA_QUESTIONS,
                response?.data
              );
              await this.genericIndexedDbService.addDataAsIs(
                OBJECTSTORE_VA_QUESTIONS,
                OBJECTKEY_ODK_QUESTIONS,
                response?.data
              );

              return await this.genericIndexedDbService.getData(
                OBJECTSTORE_VA_QUESTIONS
              );
            }
          })
        )
      );
    }

    if (!this.syncedQuestions) {
      this.syncedQuestions = await lastValueFrom(
        this.dataSyncService.syncQuestions(this.syncOverrideLabels).pipe(
          map(async (response: any) => {
            // await this.indexedDBService.addQuestions(response?.data);
            // this.forceChecked = !this.forceChecked;
            // return await this.indexedDBService.getQuestions();

            await this.genericIndexedDbService.addDataAsObjectValues(
              OBJECTSTORE_VA_QUESTIONS,
              response?.data
            );
            await this.genericIndexedDbService.addDataAsIs(
              OBJECTSTORE_VA_QUESTIONS,
              OBJECTKEY_ODK_QUESTIONS,
              response?.data
            );

            this.forceChecked = !this.forceChecked;

            // Sync status will be updated automatically by backend - no manual update needed

            return await this.genericIndexedDbService.getData(
              OBJECTSTORE_VA_QUESTIONS
            );
          })
        )
      );
    }

    this.isQuestionsSyncing = false;
    this.refreshVaFieldOptions();
    this.cdr.detectChanges();
  }

  onForceCheck(event: any, isChecked: boolean) {
    this.forceChecked = event.target.checked;
  }

  // ── VMan ML Model methods ──────────────────────────────────────────────────

  loadMlModelInfo(): void {
    this.mlModelLoading = true;
    this.mlModelError = '';
    this.settingConfigService.getMlModelInfo().subscribe({
      next: (res: any) => {
        this.mlModelInfo = res?.data ?? null;
        this.mlModelLoading = false;
        this.cdr.detectChanges();
      },
      error: () => {
        this.mlModelError = 'Failed to load model information.';
        this.mlModelLoading = false;
        this.cdr.detectChanges();
      },
    });
  }

  onXformFileSelect(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0] ?? null;
    this.xformUploadSuccess = '';
    this.xformUploadError = '';

    if (file && !/\.(xlsx|xls)$/i.test(file.name)) {
      this.xformFile = null;
      this.xformUploadError = 'An xForm must be an XLSForm workbook (.xlsx or .xls).';
      input.value = '';
      return;
    }
    this.xformFile = file;
  }

  clearXformFile(): void {
    this.xformFile = null;
    this.xformUploadSuccess = '';
    this.xformUploadError = '';
  }

  loadDataDictionary(): void {
    this.dictionaryLoading = true;
    this.dictionaryError = '';
    this.settingConfigService.getDataDictionary().subscribe({
      next: (res: any) => {
        this.dictionaryRows = res?.data?.questions ?? [];
        this.dictionaryLanguages = res?.data?.languages ?? [];
        // Keep the chosen second language if it still exists after a refresh,
        // otherwise fall back to the first available one.
        const others = this.dictionaryOtherLanguages;
        if (!others.includes(this.dictionarySecondLanguage)) {
          this.dictionarySecondLanguage = others[0] ?? '';
        }
        this.dictionaryLoading = false;
        this.cdr.detectChanges();
      },
      error: () => {
        this.dictionaryError = 'Could not load the data dictionary.';
        this.dictionaryLoading = false;
        this.cdr.detectChanges();
      },
    });
  }

  uploadXform(): void {
    if (!this.xformFile) {
      this.xformUploadError = 'Please select an xForm workbook first.';
      return;
    }

    const form = new FormData();
    form.append('file', this.xformFile);
    form.append('override_labels', String(this.xformOverrideLabels));

    this.xformUploading = true;
    this.xformUploadSuccess = '';
    this.xformUploadError = '';

    this.settingConfigService.uploadXform(form).subscribe({
      next: (res: any) => {
        const d = res?.data ?? {};
        this.xformUploadSuccess = res?.message ?? 'xForm uploaded successfully.';
        if (d.unmatched_count) {
          this.xformUploadSuccess +=
            ` ${d.unmatched_count} question(s) in the xForm are not in the dictionary and were skipped.`;
        }
        if (d.expected_deaths) {
          this.xformUploadSuccess +=
            ` Expected deaths: ${d.expected_deaths.nodes_created} administrative unit(s) added.`;
        }
        this.xformUploading = false;
        this.xformFile = null;
        // Refresh so the enriched labels/languages are visible immediately.
        // Field Mapping's search also needs a real backend re-fetch here
        // (not just a re-read of whatever IndexedDB already had) - it's the
        // backend call that merges in data-driven fields like isadult/
        // ischild/instanceid from the actual uploaded records, which the
        // enrich-only xForm upload itself never adds to the dictionary.
        this.loadQuestionsSyncTab();
        this.loadDataDictionary();
        this.loadExpectedDeaths();
        this.refreshQuestionsFromBackend();
        this.cdr.detectChanges();
      },
      error: (err: any) => {
        this.xformUploadError =
          err?.error?.detail ?? err?.error?.message ?? 'Upload failed. Please check the file and try again.';
        this.xformUploading = false;
        this.cdr.detectChanges();
      },
    });
  }

  onMlFileSelect(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.mlUploadFile = input.files?.[0] ?? null;
    this.mlUploadSuccess = '';
    this.mlUploadError = '';
    this.mlUploadDetected = null;
    this.mlValidated = null;
    if (this.mlUploadFile) {
      this.validateSelectedFile();
    }
  }

  /** Inspects the selected file immediately (no deploy) so detected metrics,
   * or a clear validation error, show up right after picking the file -
   * not only after clicking Upload. See settings_routes.py's /ml-model/validate. */
  validateSelectedFile(): void {
    if (!this.mlUploadFile) { return; }
    const form = new FormData();
    form.append('file', this.mlUploadFile);

    this.mlValidating = true;
    this.mlUploadError = '';
    this.mlValidated = null;

    this.settingConfigService.validateMlModel(form).subscribe({
      next: (res: any) => {
        const d = res?.data ?? {};
        this.mlValidated = { version: d.version, algorithm: d.algorithm, notes: d.notes, metrics: d.metrics };
        this.mlValidating = false;
        this.cdr.detectChanges();
      },
      error: (err: any) => {
        this.mlUploadError = err?.error?.detail ?? 'This file could not be validated.';
        this.mlUploadFile = null; // invalid file - don't leave it selected/uploadable
        this.mlValidating = false;
        this.cdr.detectChanges();
      },
    });
  }

  uploadMlModel(): void {
    if (!this.mlUploadFile || !this.mlValidated) {
      this.mlUploadError = 'Select a valid .pkl file first.';
      return;
    }

    // Nothing to send but the file itself - version/notes/metrics are all
    // read from it server-side (see /ml-model/validate above and
    // upload_ml_model in settings_routes.py).
    const form = new FormData();
    form.append('file', this.mlUploadFile);

    this.mlUploading = true;
    this.mlUploadSuccess = '';
    this.mlUploadError = '';
    this.mlUploadDetected = null;

    this.settingConfigService.uploadMlModel(form).subscribe({
      next: (res: any) => {
        this.mlModelInfo = res?.data ?? this.mlModelInfo;
        this.mlVersionsPage = 0;
        this.mlUploadSuccess = `Model ${res?.data?.version} uploaded successfully.`;
        if (res?.data) {
          this.mlUploadDetected = {
            version: res.data.version,
            notes: res.data.notes,
            metrics: res.data.metrics,
          };
        }
        this.mlUploadFile = null;
        this.mlValidated = null;
        this.mlUploading = false;
        this.cdr.detectChanges();
      },
      error: (err: any) => {
        this.mlUploadError = err?.error?.detail ?? 'Upload failed. Please try again.';
        this.mlUploading = false;
        this.cdr.detectChanges();
      },
    });
  }

  fmtPct(v: number | null | undefined): string {
    if (v == null) return '—';
    return (v * 100).toFixed(1) + '%';
  }

  // ── Model Versions table: active + history combined, paginated ─────────────

  /** Active entry first (synthetic row, archive=null, isActive=true), then
   * history newest-replaced-first (the registry stores it oldest-first). */
  get mlAllVersions(): any[] {
    if (!this.mlModelInfo) { return []; }
    const active = {
      archive: null,
      version: this.mlModelInfo.version,
      algorithm: this.mlModelInfo.algorithm,
      trained_at: this.mlModelInfo.trained_at,
      replaced_at: null,
      isActive: true,
    };
    const history = (this.mlModelInfo.history ?? []).slice().reverse()
      .map((h: any) => ({ ...h, isActive: false }));
    return [active, ...history];
  }

  get mlVersionsTotalPages(): number {
    return Math.max(1, Math.ceil(this.mlAllVersions.length / this.mlVersionsPageSize));
  }

  get mlPagedVersions(): any[] {
    const start = this.mlVersionsPage * this.mlVersionsPageSize;
    return this.mlAllVersions.slice(start, start + this.mlVersionsPageSize);
  }

  mlVersionsPrevPage(): void {
    if (this.mlVersionsPage > 0) { this.mlVersionsPage--; }
  }

  mlVersionsNextPage(): void {
    if (this.mlVersionsPage < this.mlVersionsTotalPages - 1) { this.mlVersionsPage++; }
  }

  toggleVersionMenu(key: string, event?: Event): void {
    event?.stopPropagation();
    this.mlVersionMenuOpenFor = this.mlVersionMenuOpenFor === key ? null : key;
  }

  @HostListener('document:click')
  closeVersionMenu(): void {
    this.mlVersionMenuOpenFor = null;
  }

  confirmRestoreVersion(row: any): void {
    this.mlVersionMenuOpenFor = null;
    const dialogConfig = new MatDialogConfig();
    dialogConfig.autoFocus = true;
    dialogConfig.width = '50vw';
    dialogConfig.panelClass = 'cdk-overlay-pane';
    dialogConfig.data = {
      modalMessage: `Re-deploy ${row.version} (${row.algorithm})? The current active model `
        + `(${this.mlModelInfo?.version}) will be archived, not lost - you can restore it again later.`,
      cancelButtonText: 'Cancel',
      confirmationButtonText: 'Reload',
      confirmationButtonColor: 'blue',
    };
    this.dialog.open(SharedConfirmationComponent, dialogConfig).afterClosed().subscribe({
      next: (response) => { if (response) this.restoreVersion(row.archive); },
    });
  }

  private restoreVersion(archive: string): void {
    this.mlVersionActionError = '';
    this.mlVersionActionBusy = true;
    this.settingConfigService.restoreMlModelVersion(archive).subscribe({
      next: (res: any) => {
        this.mlModelInfo = res?.data ?? this.mlModelInfo;
        this.mlVersionsPage = 0;
        this.mlVersionActionBusy = false;
        this.cdr.detectChanges();
      },
      error: (err: any) => {
        this.mlVersionActionError = err?.error?.detail ?? 'Could not restore that version.';
        this.mlVersionActionBusy = false;
        this.cdr.detectChanges();
      },
    });
  }

  confirmDeleteVersion(row: any): void {
    this.mlVersionMenuOpenFor = null;
    const dialogConfig = new MatDialogConfig();
    dialogConfig.autoFocus = true;
    dialogConfig.width = '50vw';
    dialogConfig.panelClass = 'cdk-overlay-pane';
    dialogConfig.data = {
      modalMessage: `Permanently delete ${row.version} (${row.algorithm})? This removes the archived `
        + `file and cannot be undone.`,
      cancelButtonText: 'Cancel',
      confirmationButtonText: 'Delete',
      confirmationButtonColor: 'red',
    };
    this.dialog.open(SharedConfirmationComponent, dialogConfig).afterClosed().subscribe({
      next: (response) => { if (response) this.deleteVersion(row.archive); },
    });
  }

  private deleteVersion(archive: string): void {
    this.mlVersionActionError = '';
    this.mlVersionActionBusy = true;
    this.settingConfigService.deleteMlModelVersion(archive).subscribe({
      next: (res: any) => {
        this.mlModelInfo = res?.data ?? this.mlModelInfo;
        // If deleting emptied the current page (e.g. last row on the last
        // page), step back a page rather than showing a page with 0 rows.
        if (this.mlVersionsPage > 0 && this.mlPagedVersions.length === 0) { this.mlVersionsPage--; }
        this.mlVersionActionBusy = false;
        this.cdr.detectChanges();
      },
      error: (err: any) => {
        this.mlVersionActionError = err?.error?.detail ?? 'Could not delete that version.';
        this.mlVersionActionBusy = false;
        this.cdr.detectChanges();
      },
    });
  }
}
