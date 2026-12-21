import { ChangeDetectorRef, Component, EventEmitter, Input, OnInit, ChangeDetectionStrategy } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { FilterService } from '../../../services/filter.service';
import { FormsModule, ReactiveFormsModule } from '@angular/forms';
import { CommonModule } from '@angular/common';
import { SharedModule } from '../../../shared.module';
import { CustomDropdownComponent } from '../../../components/custom-dropdown/custom-dropdown.component';
import { UsersService } from 'app/modules/settings/services/users.service';
import { forkJoin } from 'rxjs';
import { FieldMapping, settingsConfigData, SystemConfig } from 'app/modules/settings/interface';
import { SettingConfigService } from 'app/modules/settings/services/settings_configs.service';
import { ListRecordsService } from 'app/modules/records/services/list-records/list-records.service';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import {
  LocationTreeSelectComponent,
  LocationLevel,
  LocationSelection,
} from 'app/shared/components/location-tree-select/location-tree-select.component';

@Component({
  selector: 'app-va-filters',
  standalone: true,

  imports: [
    FormsModule,
    CommonModule,
    SharedModule,
    FormsModule,
    CustomDropdownComponent,
    MatProgressSpinnerModule,
    LocationTreeSelectComponent,
  ],
  templateUrl: './va-filters.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './va-filters.component.scss',
})
export class VaFiltersComponent implements OnInit {
  // Both default false so every existing consumer (VA Records, CCVA, the
  // dashboard graphs, etc.) renders/behaves exactly as before - only Data
  // Map opts into the reordered "location first" layout and immediate
  // (no-Apply-click) location filtering.
  @Input() locationFirst = false;
  @Input() autoApplyLocation = false;

  selectedDateType?: string = 'death_date';
  // Plain "yyyy-MM-dd" strings, not Date objects - a native <input type="date">
  // only ever round-trips that exact string format through its value property;
  // assigning it a genuine Date object (as applyFilterFromQueryParams used to)
  // gets silently coerced via Date.toString() into something like "Wed Apr 01
  // 2026 ...", which the browser treats as an invalid date and renders blank -
  // exactly the "filter bar still shows default" symptom the query-param-seeded
  // flow hit, since the manual Apply flow never had this problem (the picker's
  // own (change) event already hands ngModel a "yyyy-MM-dd" string).
  startDate?: string;
  endDate?: string;
  // A user can now filter by a combination of places spanning several admin
  // levels at once (e.g. one region OR one ward elsewhere), matching how
  // access_limit restrictions work.
  selectedLocations: LocationSelection[] = [];
  current_user?: any

  isLoading: boolean = true;
  isExporting: boolean = false;
  resetSelection = new EventEmitter<void>();
  closeDropdown = new EventEmitter<void>();

  resultsFilterOptions = [
    { value: 'both', label: 'With Both CCVA & PCVA' },
    { value: 'all', label: 'All Records' },

    { value: 'ccva_only', label: 'With CCVA Only' },
    { value: 'pcva_only', label: 'With PCVA Only' }
  ];

  systemConfigData?: SystemConfig;
  fieldMappingData?: FieldMapping;
  // The admin levels this user can filter by - unrestricted users get all
  // configured levels starting at Region; a location-restricted user only
  // gets levels at or below their own (see initLocationAccess()).
  locationTypes: LocationLevel[] = [];
  // This user's own access_limit, translated into the tree's selection
  // shape - when non-empty, the location tree roots at these places instead
  // of Region, since that's all this user has permission to see anyway.
  creatorBoundary: LocationSelection[] = [];

  constructor(
    private filterService: FilterService,
    private usersService: UsersService,
    private settingConfigService: SettingConfigService,
    private listRecordsService: ListRecordsService,
    private route: ActivatedRoute,
    private cdr: ChangeDetectorRef
  ) { }

  ngOnInit(): void {
    // A navigation can arrive with an explicit date-range intent (e.g. the
    // dashboard's Monthly Submission chart's "View" action, which carries
    // start_date/end_date as query params) - in that case, seed the filter
    // from it instead of blindly resetting to blank, so the page a data
    // manager lands on actually reflects what they clicked through to see.
    const params = this.route.snapshot.queryParamMap;
    const startParam = params.get('start_date');
    const endParam = params.get('end_date');
    const dateTypeParam = params.get('date_type');
    if (startParam || endParam) {
      this.applyFilterFromQueryParams(startParam, endParam, dateTypeParam);
    } else {
      this.resetFilterData();
    }
    this.initLocationAccess();
  }

  private applyFilterFromQueryParams(startParam: string | null, endParam: string | null, dateTypeParam: string | null): void {
    // start_date/end_date already arrive as "yyyy-MM-dd" - exactly what the
    // <input type="date"> underneath needs, no Date object required (see the
    // comment on the startDate/endDate fields above).
    this.startDate = startParam ?? undefined;
    this.endDate = endParam ?? undefined;
    // Falls back to this component's own default (Date of Death) rather than
    // leaving it unset, since the backend's date-range filter always
    // compares against SOME date field (interview_date when none is given)
    // - the dropdown should show whichever field actually got used.
    this.selectedDateType = dateTypeParam ?? this.selectedDateType;
    this.filterService.setFilterData({
      start_date: startParam ?? undefined,
      end_date: endParam ?? undefined,
      locations: [],
      date_type: this.selectedDateType,
      ccva_graph_db_source: true,
    });
  }

  dateTypeOptions: { value: string; label: string }[] = [
    { value: 'submission_date', label: 'Submission Date' },
    { value: 'interview_date', label: 'Interview Date' },
    { value: 'death_date', label: 'Date of Death' },
  ];

  private computeDateTypeOptions(): void {
    const fm = this.fieldMappingData;
    if (!fm) return;
    const opts: { value: string; label: string }[] = [];
    if (fm.submitted_date) opts.push({ value: 'submission_date', label: 'Submission Date' });
    if (fm.interview_date) opts.push({ value: 'interview_date', label: 'Interview Date' });
    if (fm.death_date) opts.push({ value: 'death_date', label: 'Date of Death' });
    if (opts.length) this.dateTypeOptions = opts;
  }

  resetFilterData() {
    // Notify filterService of the reset
    this.filterService.setFilterData({
      locations: [],
      start_date: undefined,
      end_date: undefined,
      date_type: undefined,
      ccva_graph_db_source: true,
    } as any);
  }

  // Figures out which admin levels this user may filter by, and - if their
  // own access is itself restricted - which place(s) the location tree
  // should root at. Previously this fetched the FULL unscoped value list for
  // whichever single field the access_limit happened to name, then got
  // raced/overwritten by a second, unrelated fetch - the actual bug behind
  // a level-2-restricted user seeing every location in the tree. The tree
  // component now owns its own (correctly scoped) fetching, so this just
  // needs to establish the boundary, not the values within it.
  // forkJoin + a single subscribe (rather than sequential `await
  // lastValueFrom(...)` calls) matters here: each of these can resolve
  // synchronously on a cache hit, but `await` always defers through a
  // Promise microtask even for an already-resolved value - landing in the
  // gap between Angular's initial check and its dev-mode verification pass,
  // and throwing NG0100 on this exact component (isLoading flipping
  // false->true after the check that already rendered the loading state).
  // forkJoin of all-synchronous sources also emits synchronously, so this
  // sets everything atomically, within ngOnInit itself on a cache hit.
  initLocationAccess(): void {
    this.current_user = JSON.parse(localStorage.getItem("current_user") || "{}");

    forkJoin({
      settingsConfig: this.settingConfigService.getSettingsConfig(),
      userRoles: this.usersService.getUserRoles(this.current_user?.uuid),
    }).subscribe(({ settingsConfig, userRoles }) => {
      if (settingsConfig) {
        this.systemConfigData = settingsConfig.system_configs;
        this.fieldMappingData = settingsConfig.field_mapping;
        this.computeDateTypeOptions();
      }

      const allLevels: LocationLevel[] = [
        { label: this.systemConfigData?.admin_level1 || '', value: this.fieldMappingData?.location_level1 || '', level: 1 },
        { label: this.systemConfigData?.admin_level2 || '', value: this.fieldMappingData?.location_level2 || '', level: 2 },
        { label: this.systemConfigData?.admin_level3 || '', value: this.fieldMappingData?.location_level3 || '', level: 3 },
        { label: this.systemConfigData?.admin_level4 || '', value: this.fieldMappingData?.location_level4 || '', level: 4 },
      ];

      const access_limit = (userRoles as any)?.data?.access_limit;

      // Supports both the legacy shape (a single top-level `field` shared by
      // all limit_by items) and the current shape (each item carries its own
      // `field`).
      const legacyField: string = access_limit?.field ?? '';
      this.creatorBoundary = (access_limit?.limit_by || [])
        .map((item: any) => {
          const field = item?.field || legacyField;
          const levelDef = allLevels.find(l => l.value === field);
          return field && item?.value != null ? {
            field,
            field_label: levelDef?.label || field,
            label: item?.label || item?.value,
            value: item?.value,
          } : null;
        })
        .filter((item: any): item is LocationSelection => !!item);

      const boundaryLevels = this.creatorBoundary
        .map(b => allLevels.find(l => l.value === b.field)?.level ?? 0)
        .filter((l: number) => l > 0);
      const boundaryLevel = boundaryLevels.length ? Math.min(...boundaryLevels) : 0;

      this.locationTypes = allLevels
        .filter(l => l.label && l.value)
        .filter(l => boundaryLevel === 0 || l.level >= boundaryLevel);

      // Pre-check the user's own place(s) as a starting point, matching the
      // previous behavior - actual filtering still only takes effect once
      // they click Apply, same as any other filter here.
      if (this.creatorBoundary.length) {
        this.selectedLocations = this.creatorBoundary;
      }

      this.isLoading = false;
      // Settle this immediately - this whole callback runs off an HTTP
      // response, which doesn't itself trigger Angular's change detection in
      // this app (same reasoning as loadStatistics()/loadRecords() elsewhere
      // in this codebase). Without this, the *ngIf="!isLoading" filter
      // section - along with the startDate/endDate/selectedDateType already
      // seeded from query params in ngOnInit - stays stuck on whatever was
      // last rendered (typically the loading spinner, hiding the filter
      // fields entirely) until some unrelated template event elsewhere in
      // the app happens to trigger a check.
      this.cdr.detectChanges();
    });
  }

  applyFilters(): void {
    this.closeDropdown.emit();
    // startDate/endDate are already "yyyy-MM-dd" straight from the native
    // date input - no DatePipe round-trip needed (and safer: DatePipe parses
    // a date-only string as UTC midnight, then formats in the browser's
    // local timezone, which can shift the date by a day in negative-UTC-
    // offset timezones).
    const filterData = {
      start_date: this.startDate || undefined,
      end_date: this.endDate || undefined,
      locations: this.selectedLocations,
      date_type: this.selectedDateType,
      ccva_graph_db_source: true,
    };
    this.filterService.setFilterData(filterData);
  }

  resetFilters(): void {
    this.selectedDateType = undefined;
    this.startDate = undefined;
    this.endDate = undefined;
    this.selectedLocations = [];
    const filterData = {
      start_date: undefined,
      end_date: undefined,
      locations: [],
      date_type: undefined,
      ccva_graph_db_source: true,
    };
    this.resetSelection.emit();
    this.filterService.setFilterData(filterData);
  }

  onLocationSelectionChange(selection: LocationSelection[]): void {
    this.selectedLocations = selection;
    if (this.autoApplyLocation) {
      this.applyFilters();
    }
  }

  onOpenSelectField(isOpen: boolean) {
    if (isOpen) {
      this.addHeightClass('h-[400px]', 'h-60');
    } else {
      this.addHeightClass('h-60', 'h-[400px]');
    }
  }

  addHeightClass(addclassName?: string, removeClassName?: string) {
    const dialogElement = document.querySelector(
      '.cdk-overlay-pane.mat-mdc-dialog-panel'
    );
    if (dialogElement) {
      if (addclassName) {
        (dialogElement as HTMLElement).classList.add(addclassName);
      }
      if (removeClassName) {
        (dialogElement as HTMLElement).classList.remove(removeClassName);
      }
    }
  }
}
