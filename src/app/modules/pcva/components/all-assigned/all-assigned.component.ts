import { ChangeDetectorRef, Component, OnInit, OnDestroy, ChangeDetectionStrategy } from '@angular/core';
import { AllAssignedService } from '../../services/all-assigned/all-assigned.service';
import { Subscription, lastValueFrom } from 'rxjs';
import { MatDialog, MatDialogConfig } from '@angular/material/dialog';
import { ViewVaComponent } from '../../../../shared/dialogs/view-va/view-va.component';
import { CodeVaComponent } from '../../dialogs/code-va/code-va.component';
import { PcvaSettingsService } from 'app/modules/settings/services/pcva-settings.service';
import { SettingConfigService } from 'app/modules/settings/services/settings_configs.service';
import { FieldMapping, settingsConfigData } from 'app/modules/settings/interface';
import { GenericIndexedDbService } from 'app/shared/services/indexedDB/generic-indexed-db.service';
import { OBJECTSTORE_ICD10 } from 'app/shared/constants/indexedDB.constants';
import { OBJECTKEY_ICD10_INDEXDB } from 'app/shared/constants/pcva.constants';

@Component({
  standalone: false,
  selector: 'app-all-assigned',
  templateUrl: './all-assigned.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './all-assigned.component.scss'
})
export class AllAssignedComponent implements OnInit, OnDestroy {
  loadingData: boolean = false;
  current_user?: any;

  /**
   * Fixed columns, replacing Object.keys() of the first record.
   *
   * "Assignments" and "Coders" are deliberately absent: this table shows a
   * coder their own workload, and how many other people hold the same record
   * is neither their business nor useful to them. Dropping them also removes
   * the two widest columns, which is what let the rest fit without scrolling.
   *
   * The two location labels follow the deployment's configured admin levels.
   */
  columns: { key: string; label: string; truncate?: boolean }[] = [
    { key: 'vaId', label: 'VA ID', truncate: true },
    { key: 'region', label: 'Region' },
    { key: 'district', label: 'District' },
    { key: 'interviewDay', label: 'Interview Day' },
    { key: 'interviewerName', label: 'Interviewer', truncate: true },
  ];

  pageNumber: number = 0;
  pageSizeOptions = [10, 20, 50, 100]
  limit: number = 10;
  icdCodes?: any;
  fieldsMapping?: FieldMapping;

  // A coder's assigned set is fetched whole (unpaginated), once - "smart"
  // search means matching on ANY column (VA ID fragment, location,
  // interviewer, ...), which only makes sense once the full set is already
  // in memory; filtering/paging below both happen entirely client-side
  // against this.
  private allAssignedVas: any[] = [];
  displayedVas: any[] = [];
  totalFiltered: number = 0;

  // Auto-search as you type - no Search/Clear buttons. Debounced so every
  // keystroke doesn't re-filter immediately; clearing the box (empty term)
  // falls back to the full set on its own.
  searchTerm: string = '';
  private searchDebounceHandle?: ReturnType<typeof setTimeout>;

  private assignedVasSub?: Subscription;

  constructor(
    private allAssignedService: AllAssignedService,
    public dialog: MatDialog,
    private pcvaSettingsService: PcvaSettingsService,
    private settingConfigService: SettingConfigService,
    private genericIndexedDbService: GenericIndexedDbService,
    private cdr: ChangeDetectorRef
  ){}

  ngOnInit(): void {
    this.current_user = JSON.parse(localStorage.getItem('current_user') || '{}');
    this.loadAssignedVas();
    this.getVASettings();
  }

  ngOnDestroy(): void {
    this.assignedVasSub?.unsubscribe();
    if (this.searchDebounceHandle) clearTimeout(this.searchDebounceHandle);
  }

  async getVASettings(): Promise<void> {
    // TODO: Use ICD10/ICD11 depending on user settings.
    if (!this.icdCodes) {
      const codes = await this.genericIndexedDbService.getDataObjectStore(OBJECTSTORE_ICD10, OBJECTKEY_ICD10_INDEXDB);
      this.icdCodes = codes?.value;
    }

    if (!this.fieldsMapping) {
      try {
        const response = await lastValueFrom(this.settingConfigService.getSettingsConfig());
        if (response != null) {
          this.fieldsMapping = response.field_mapping;
          const level1 = (response as any)?.system_configs?.admin_level1;
          const level2 = (response as any)?.system_configs?.admin_level2;
          if (level1) { this.columns = this.columns.map(c => c.key === 'region' ? { ...c, label: level1 } : c); }
          if (level2) { this.columns = this.columns.map(c => c.key === 'district' ? { ...c, label: level2 } : c); }
        }
      } catch (error: any) {
        console.error('Error fetching settings config:', error);
      }
    }
  }

  loadAssignedVas(): void {
    this.loadingData = true;
    this.assignedVasSub?.unsubscribe();
    this.assignedVasSub = this.allAssignedService.getAssignedVARecords(
      { paging: false },
      "false",
      undefined,
      this.current_user?.uuid
    ).subscribe({
      next: (response: any) => {
        this.allAssignedVas = response?.data ?? [];
        this.loadingData = false;
        this.applySearchAndPaging();
        // Neither this HTTP response nor the setTimeout in
        // onSearchTermChange() below run inside a template event Angular
        // already checks afterwards on its own - without this, the table
        // (and the loading spinner going away) never actually renders the
        // update, exactly like VaFiltersComponent's own forkJoin callback
        // before it got the same fix.
        this.cdr.detectChanges();
      },
      error: () => {
        this.allAssignedVas = [];
        this.loadingData = false;
        this.applySearchAndPaging();
        this.cdr.detectChanges();
      },
    });
  }

  // 200ms is enough to feel instant on a coder's own assigned set while not
  // re-filtering on every single keystroke.
  onSearchTermChange(): void {
    if (this.searchDebounceHandle) clearTimeout(this.searchDebounceHandle);
    this.searchDebounceHandle = setTimeout(() => {
      this.pageNumber = 0;
      this.applySearchAndPaging();
      this.cdr.detectChanges();
    }, 200);
  }

  // Matches if the term appears anywhere (not just as a prefix) in ANY
  // visible column's value - a coder might only remember a fragment of a
  // VA ID, or want to search by location/interviewer instead of the ID.
  private applySearchAndPaging(): void {
    const term = this.searchTerm.trim().toLowerCase();
    const filtered = term
      ? this.allAssignedVas.filter(va =>
          this.columns.some(c => String(va?.[c.key] ?? '').toLowerCase().includes(term))
        )
      : this.allAssignedVas;

    this.totalFiltered = filtered.length;
    const start = this.pageNumber * this.limit;
    this.displayedVas = filtered.slice(start, start + this.limit);
  }

  onPageChange(event: any) {
    this.pageNumber = event?.pageIndex ?? 0;
    this.limit = Number(event?.pageSize ?? this.limit);
    this.applySearchAndPaging();
  }

  onOpenVA(va: any){
    let dialogConfig = new MatDialogConfig();
    dialogConfig.autoFocus = true;
    dialogConfig.width = "95vw";
    dialogConfig.height = "90vh";
    dialogConfig.panelClass = "cdk-overlay-pane"
    dialogConfig.data = {
      va: va,
    }
    this.dialog.open(ViewVaComponent, dialogConfig)
  }

  async onCodeVA(va: any){
    await this.getVASettings();

    let dialogConfig = new MatDialogConfig();
    dialogConfig.autoFocus = true;
    dialogConfig.width = "95vw";
    dialogConfig.height = "90vh";
    dialogConfig.panelClass = "cdk-overlay-pane"
    dialogConfig.data = {
      va: va,
      current_user: this.current_user,
      icdCodes: this.icdCodes?.map((code: any) => {
        return {
          label: `${code?.code} - ${code?.name}`,
          value: code?.uuid,
          code: code?.code,
          name: code?.name,
        }
      }),
      fieldsMapping: this.fieldsMapping
    }
    this.dialog.open(CodeVaComponent, dialogConfig).afterClosed().subscribe((response: any) => {
      if(response){
        this.loadAssignedVas();
      }
    })
  }

}
