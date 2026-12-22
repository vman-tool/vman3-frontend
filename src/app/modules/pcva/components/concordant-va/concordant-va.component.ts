import { ChangeDetectorRef, Component, OnDestroy, OnInit, ChangeDetectionStrategy } from '@angular/core';
import { Subscription } from 'rxjs';
import { MatDialog, MatDialogConfig } from '@angular/material/dialog';
import { ViewVaComponent } from 'app/shared/dialogs/view-va/view-va.component';
import { SettingConfigService } from 'app/modules/settings/services/settings_configs.service';
import { settingsConfigData } from 'app/modules/settings/interface';
import { ConcordantVaService } from '../../services/concordant-va/concordant-va.service';
import { PcvaSettingsService } from 'app/modules/settings/services/pcva-settings.service';
import { smartSearchFilter } from 'app/shared/utils/smart-search.util';

@Component({
  standalone: false,
  selector: 'app-concordant-va',
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './concordant-va.component.html',
})
export class ConcordantVaComponent implements OnInit, OnDestroy {
  loadingData = false;

  // Fetched whole (unpaginated), once - searched/paginated entirely
  // client-side below, same pattern as Assigned VA/Coded VA's smart search.
  private allConcordantVas: any[] = [];
  displayedVas: any[] = [];
  totalFiltered = 0;
  searchTerm = '';
  private concordantVasSub?: Subscription;

  pageNumber = 0;
  pageSizeOptions = [10, 20, 50, 100];
  limit = 10;

  /** Shown in the caption so the list explains its own threshold. */
  concordanceLevel?: number;
  assignmentLimit?: number;

  columns: { key: string; label: string; truncate?: boolean; emphasise?: boolean }[] = [
    { key: 'vaId', label: 'VA ID', truncate: true },
    { key: 'region', label: 'Region' },
    { key: 'district', label: 'District' },
    { key: 'interviewDay', label: 'Interview Day' },
    { key: 'underlyingCause', label: 'Agreed Underlying CoD', emphasise: true },
  ];

  constructor(
    private concordantVaService: ConcordantVaService,
    private settingConfigService: SettingConfigService,
    private pcvaSettingsService: PcvaSettingsService,
    public dialog: MatDialog,
    private cdr: ChangeDetectorRef,
  ) {}

  ngOnInit(): void {
    this.loadConcordantVas();
    this.loadLabels();
    this.loadThresholds();
  }

  ngOnDestroy(): void {
    this.concordantVasSub?.unsubscribe();
  }

  private loadThresholds(): void {
    this.pcvaSettingsService.getPCVAConfigurations().subscribe({
      next: (response: any) => {
        this.concordanceLevel = response?.data?.concordanceLevel;
        this.assignmentLimit = response?.data?.vaAssignmentLimit;
        this.cdr.detectChanges();
      },
      error: () => {},
    });
  }

  private loadLabels(): void {
    this.settingConfigService.getSettingsConfig().subscribe({
      next: (response: settingsConfigData | null) => {
        const level1 = (response as any)?.system_configs?.admin_level1;
        const level2 = (response as any)?.system_configs?.admin_level2;
        this.columns = this.columns.map(c =>
          c.key === 'region' && level1 ? { ...c, label: level1 } :
          c.key === 'district' && level2 ? { ...c, label: level2 } : c);
        this.cdr.detectChanges();
      },
      error: () => {},
    });
  }

  loadConcordantVas(): void {
    this.loadingData = true;
    this.concordantVasSub?.unsubscribe();
    this.concordantVasSub = this.concordantVaService.getConcordantVARecords({ paging: false }).subscribe({
      next: (response: any) => {
        this.allConcordantVas = response?.data ?? [];
        this.loadingData = false;
        this.applySearchAndPaging();
        this.cdr.detectChanges();
      },
      error: () => {
        this.allConcordantVas = [];
        this.loadingData = false;
        this.applySearchAndPaging();
        this.cdr.detectChanges();
      },
    });
  }

  // Bound to the shared <app-smart-search> box's (searchChange) output,
  // which already debounces internally - this just applies the term.
  onSmartSearch(term: string): void {
    this.searchTerm = term;
    this.pageNumber = 0;
    this.applySearchAndPaging();
    this.cdr.detectChanges();
  }

  private applySearchAndPaging(): void {
    const filtered = smartSearchFilter(this.allConcordantVas, this.columns.map(c => c.key), this.searchTerm);
    this.totalFiltered = filtered.length;
    const start = this.pageNumber * this.limit;
    this.displayedVas = filtered.slice(start, start + this.limit);
  }

  onOpenVA(va: any): void {
    const dialogConfig = new MatDialogConfig();
    dialogConfig.autoFocus = true;
    dialogConfig.width = '95vw';
    dialogConfig.maxWidth = '95vw';
    dialogConfig.height = '90vh';
    dialogConfig.panelClass = 'cdk-overlay-pane';
    dialogConfig.data = { va };
    this.dialog.open(ViewVaComponent, dialogConfig);
  }

  onPageChange(event: any): void {
    this.pageNumber = event?.pageIndex ?? 0;
    this.limit = Number(event?.pageSize ?? this.limit);
    this.applySearchAndPaging();
  }
}
