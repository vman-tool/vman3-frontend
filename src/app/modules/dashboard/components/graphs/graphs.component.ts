import {
  Component,
  OnInit,
  ChangeDetectorRef,
  HostListener,
  effect,
  inject,
  ChangeDetectionStrategy
} from '@angular/core';
import {
  BubbleDataPoint,
  Chart,
  ChartData,
  ChartOptions,
  ChartType,
  Point,
} from 'chart.js';
import 'chartjs-plugin-datalabels';
import { Subscription } from 'rxjs';
import { ChartsService } from '../../services/charts/charts.service';
import { MonthlySubmission } from '../../interface';
import { DataFilterComponent } from '../../../../shared/dialogs/filters/data-filter/data-filter/data-filter.component';
import { MatDialog } from '@angular/material/dialog';
import { Router } from '@angular/router';
import { FilterService } from '../../../../shared/services/filter.service';
import { CcvaService } from '../../../ccva/services/ccva.service';
import {
  GeneralDqaService,
  GroupedStats,
  IciStats,
  DqaSnapshot,
} from '../../../data-quality/services/general-dqa.service';
import { DqaThresholdService, StatusBadge as TierBadge } from '../../../data-quality/services/dqa-threshold.service';
import { LocationSelection } from 'app/shared/components/location-tree-select/location-tree-select.component';
import { SettingConfigService } from '../../../settings/services/settings_configs.service';

@Component({
  standalone: false,
  selector: 'app-graphs',
  templateUrl: './graphs.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrls: ['./graphs.component.scss'],
})
export class GraphsComponent implements OnInit {
  graphData: any = {};
  filterData: {
    locations: LocationSelection[];
    start_date?: string;
    end_date?: string;
    date_type?: string;
  } = {
    locations: [],
    start_date: undefined,
    end_date: undefined,
    date_type: undefined,
  };

  // ── Dataset Overview ──────────────────────────────────────────────────────
  dataOverview: {
    total: number;
    first_submission: string | null;
    last_submission: string | null;
    distinct_regions: number;
    distinct_districts: number;
    consented: number;
  } | null = null;

  // ── Participation (Consent / No Consent / Percent) ──────────────────────
  get consentedCount(): number {
    return this.dataOverview?.consented ?? 0;
  }

  get notConsentedCount(): number {
    const total = this.dataOverview?.total;
    if (!total) return 0;
    return Math.max(0, total - this.consentedCount);
  }

  get consentPercentLabel(): string {
    const total = this.dataOverview?.total;
    if (!total) return '—';
    return `${Math.round((this.consentedCount / total) * 100)}%`;
  }

  get coverageDays(): number {
    if (!this.dataOverview?.first_submission || !this.dataOverview?.last_submission) return 0;
    const first = new Date(this.dataOverview.first_submission);
    const last  = new Date(this.dataOverview.last_submission);
    if (isNaN(first.getTime()) || isNaN(last.getTime())) return 0;
    return Math.max(0, Math.round((last.getTime() - first.getTime()) / 86_400_000));
  }

  get coverageDaysLabel(): string {
    const d = this.coverageDays;
    if (d === 0) return '—';
    return `${d} day${d !== 1 ? 's' : ''}`;
  }

  get coverageMonthsLabel(): string {
    const d = this.coverageDays;
    if (d < 30) return '';
    const months = Math.round(d / 30.44);
    return `~ ${months} month${months !== 1 ? 's' : ''}`;
  }

  // One space-joined string (not a template <br>) so the browser's normal
  // text wrapping decides the line break - two lines in this card's narrow
  // Span column, naturally collapsing to one line wherever there's enough
  // width for both. A single interpolation also avoids the stray leading/
  // trailing whitespace a `{{a}} <br> {{b}}` template produces around each
  // line, which was throwing off text-align: center between the two lines.
  get coverageSpanLabel(): string {
    const months = this.coverageMonthsLabel;
    return months ? `${this.coverageDaysLabel}, ${months}` : this.coverageDaysLabel;
  }

  get avgPerDay(): string {
    const d = this.coverageDays;
    if (!d || !this.dataOverview?.total) return '—';
    return (this.dataOverview.total / d).toFixed(1);
  }

  get avgPerWeek(): string {
    const d = this.coverageDays;
    if (!d || !this.dataOverview?.total) return '—';
    return ((this.dataOverview.total / d) * 7).toFixed(1);
  }

  get avgPerMonth(): string {
    const d = this.coverageDays;
    if (!d || !this.dataOverview?.total) return '—';
    return Math.round((this.dataOverview.total / d) * 30.44).toLocaleString();
  }

  // Geographic Coverage card labels - this deployment's own admin-level
  // names (e.g. "Province"/"District", "Region"/"District", "State"/
  // "County"), not the fixed "Regions"/"Districts" wording this used to be
  // hardcoded to, since that pairing doesn't hold for every country this
  // app is deployed in. Pluralized the simple way (append "s") since every
  // admin-level label configured so far is a plain noun; falls back to the
  // generic admin-level-1/2 wording only if a deployment hasn't configured
  // one, same fallback style used elsewhere (e.g. VaFiltersComponent).
  adminLevel1Label = 'Admin Level 1';
  adminLevel2Label = 'Admin Level 2';

  get adminLevel1LabelPlural(): string {
    return this.pluralize(this.adminLevel1Label);
  }

  get adminLevel2LabelPlural(): string {
    return this.pluralize(this.adminLevel2Label);
  }

  private pluralize(label: string): string {
    return label.endsWith('s') ? label : `${label}s`;
  }

  fmtDate(d: string | null | undefined): string {
    if (!d) return '—';
    const dt = new Date(d);
    if (isNaN(dt.getTime())) return d;
    return dt.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  }

  // ── Bar chart ─────────────────────────────────────────────────────────────
  private readonly monthAbbreviations = [
    'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
    'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
  ];
  public barChartLabels: string[] = [...this.monthAbbreviations];
  public barChartData: any[] = [];

  // This chart's own x-axis basis, independent of the global Date Type
  // filter (va-filters) - submitted_date by default, or death_date when
  // switched locally. Only this chart's query is re-run on a switch; the
  // rest of the dashboard (age/gender distribution, dataset overview) keeps
  // using the global filter's own date type, same as before.
  monthlySubmissionsViewOptions: { value: string; label: string }[] = [
    { value: 'submission_date', label: 'Submission Date' },
    { value: 'death_date', label: 'Date of Death' },
  ];
  monthlySubmissionsViewMode: string = 'submission_date';
  isMonthlySubmissionsLoading: boolean = false;

  public doughnutChartData: ChartData<'doughnut'> = {
    labels: ['Neonates', 'Children', 'Adults'],
    datasets: [{ data: [], backgroundColor: ['#FF6384', '#36A2EB', '#FFCE56'] }],
  };
  public errorMessage: string = '';
  public isLoading: boolean = true;

  // ── DQA KPI state ─────────────────────────────────────────────────────────
  rrsStats:      GroupedStats | null = null;
  icsStats:      GroupedStats | null = null;
  durationStats: GroupedStats | null = null;
  iciStats:      IciStats     | null = null;

  isDqaRrsLoading      = true;
  isDqaIcsLoading      = true;
  isDqaDurationLoading = true;
  isDqaIciLoading      = true;

  hasDqaRrsError      = false;
  hasDqaIcsError      = false;
  hasDqaDurationError = false;
  hasDqaIciError      = false;

  dqaComputedAt: string | null = null;

  // ── DQA derived values (stable properties, set once in loadDqaKpis) ────────
  dqaRrs:          string       = '--';
  dqaRrsCount:     number       = 0;
  dqaRrsTier:      TierBadge | null = null;

  dqaIcs:          string       = '--';
  dqaIcsCount:     number       = 0;
  dqaIcsTier:      TierBadge | null = null;

  dqaIci:          string       = '--';
  dqaIciTotal:     number       = 0;
  dqaIciPassed:    number       = 0;
  dqaIciTier:      TierBadge | null = null;

  dqaDuration:     string       = '--';
  dqaDurationCount: number      = 0;
  dqaDurationTier: TierBadge | null = null;

  // ── DQA formatters ────────────────────────────────────────────────────────
  fmtDqaMin(v: number | null): string {
    if (v === null || v === undefined) return '--';
    const m = Math.round(v);
    if (m < 60) return `${m} min`;
    const h = Math.floor(m / 60), r = m % 60;
    return r === 0 ? `${h}h` : `${h}h ${r}m`;
  }
  // ICS already arrives as a percentage (0-100) from compute_ics, like ICI and
  // RRS below. Multiplying by 100 here rendered 98.5% as 9854.2%.
  fmtDqaPct(v: number | null): string {
    if (v === null || v === undefined) return '--';
    return `${v.toFixed(1)}%`;
  }
  fmtDqaRrs(v: number | null): string {
    if (v === null || v === undefined) return '--';
    return `${v.toFixed(1)} / 100`;
  }
  fmtDqaIci(v: number | null): string {
    if (v === null || v === undefined) return '--';
    return `${v.toFixed(1)}%`;
  }

  constructor(
    public chartsService: ChartsService,
    private cdr: ChangeDetectorRef,
    private ccvaService: CcvaService,
    private filterService: FilterService,
    private dqaService: GeneralDqaService,
    private thresholdSvc: DqaThresholdService,
    private settingConfigService: SettingConfigService,
    private router: Router,
  ) {
    this.filterService = inject(FilterService);
    this.setupEffect();
  }

  setupEffect() {
    effect(() => {
      this.filterData = this.filterService.filterData();
      this.loadStatistics();
      this.loadMonthlySubmissionsChart();
      this.loadMore();
    });
  }

  ngOnInit(): void {
    this.loadDqaKpis();
    this.loadAdminLevelLabels();
  }

  loadAdminLevelLabels(): void {
    // Cached by SettingConfigService (and already fetched by the
    // <app-va-filters> sibling on this same page), so this is effectively
    // a free cache hit, not an extra network round trip.
    this.settingConfigService.getSettingsConfig().subscribe({
      next: (data) => {
        if (data?.system_configs?.admin_level1) this.adminLevel1Label = data.system_configs.admin_level1;
        if (data?.system_configs?.admin_level2) this.adminLevel2Label = data.system_configs.admin_level2;

        // "Submission by DoD" only makes sense when this deployment actually
        // maps a date-of-death field (field_mapping.death_date, often
        // id10023) - without it the backend has no column to group by.
        if (!data?.field_mapping?.death_date) {
          this.monthlySubmissionsViewOptions = this.monthlySubmissionsViewOptions.filter(
            (o) => o.value !== 'death_date'
          );
        }
      },
    });
  }

  loadDqaKpis(): void {
    this.dqaService.getAnalyticsSnapshot().subscribe({
      next: r => {
        const snap: DqaSnapshot | null = r?.data ?? null;
        const clearLoading = () => {
          this.isDqaRrsLoading = this.isDqaIcsLoading = this.isDqaDurationLoading = this.isDqaIciLoading = false;
        };
        if (snap?.status === 'completed') {
          this.rrsStats      = snap.rrs;
          this.icsStats      = snap.ics;
          this.iciStats      = snap.ici;
          this.durationStats = snap.aid;
          this.dqaComputedAt = snap.computed_at ?? null;

          this.dqaRrs          = this.fmtDqaRrs(snap.rrs?.overall?.avg ?? null);
          this.dqaRrsCount     = snap.rrs?.overall?.count ?? 0;
          this.dqaRrsTier      = this.thresholdSvc.classifyRrs(snap.rrs?.overall?.avg ?? null);

          this.dqaIcs          = this.fmtDqaPct(snap.ics?.overall?.avg ?? null);
          this.dqaIcsCount     = snap.ics?.overall?.count ?? 0;
          this.dqaIcsTier      = this.thresholdSvc.classifyIcs(snap.ics?.overall?.avg ?? null);

          this.dqaIci          = this.fmtDqaIci(snap.ici?.overall_ici ?? null);
          this.dqaIciTotal     = snap.ici?.overall_total  ?? 0;
          this.dqaIciPassed    = snap.ici?.overall_passed ?? 0;
          this.dqaIciTier      = this.thresholdSvc.classifyIci(snap.ici?.overall_ici ?? null);

          // Median, not mean - interview durations are right-skewed, so the
          // median is the representative "typical interview" statistic
          // (matches the General DQA page and the vman_dq manuscript's own
          // Median Interview Duration (MID) definition).
          this.dqaDuration     = this.fmtDqaMin(snap.aid?.overall?.p50 ?? null);
          this.dqaDurationCount = snap.aid?.overall?.count ?? 0;
          this.dqaDurationTier  = this.thresholdSvc.classifyAid(snap.aid?.overall?.p50 ?? null);

          clearLoading();
        } else if (snap?.status === 'running') {
          // keep spinners — snapshot is still being computed
        } else if (snap?.status === 'failed') {
          this.hasDqaRrsError = this.hasDqaIcsError = this.hasDqaDurationError = this.hasDqaIciError = true;
          clearLoading();
        } else {
          clearLoading();
        }
      },
      error: () => {
        this.hasDqaRrsError = this.hasDqaIcsError = this.hasDqaDurationError = this.hasDqaIciError = true;
        this.isDqaRrsLoading = this.isDqaIcsLoading = this.isDqaDurationLoading = this.isDqaIciLoading = false;
      },
    });
  }

  public barChartOptions: ChartOptions = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: { display: true, position: 'bottom', align: 'center', fullSize: true, maxHeight: 100 },
    },
  };
  public barChartType: ChartType = 'bar';
  public barChartLegend = true;

  public doughnutChartOptions: ChartOptions = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: { display: true, position: 'bottom', align: 'center', fullSize: true },
      tooltip: {
        callbacks: {
          label(context) {
            const label = context.label || '';
            const value = context.raw || 0;
            const total = context.dataset.data?.reduce((acc: number, val: any) => acc + val, 0);
            const pct = ((Number(value) / (Number(total) ?? 0)) * 100).toFixed(2) + '%';
            return ` ${label} ${pct} (N = ${value.toLocaleString()})  `;
          },
        },
      },
      datalabels: {
        formatter: (value, context) => {
          const total = context.chart.data.datasets[0].data?.reduce(
            (acc: number, v: number | [number, number] | Point | BubbleDataPoint | null) => {
              if (typeof v === 'number') return acc + v;
              if (Array.isArray(v)) return acc + v[0];
              if (v && typeof v === 'object') return acc + (v as Point).x;
              return acc;
            }, 0);
          return ((value / total) * 100).toFixed(2) + '';
        },
        color: '#fff',
        font: { weight: 'bold' },
      },
    },
  };
  public doughnutChartLabels = ['Neonates', 'Children', 'Adults'];
  public doughnutChartType: ChartType = 'doughnut';
  public doughnutChartLegend = true;

  // Distinct fill colors per year's bar dataset - Chart.js 4's built-in
  // `colors` plugin only auto-assigns colors when NONE of a chart's datasets
  // specify one; once the Target line dataset below sets its own borderColor,
  // that plugin stops colorizing the whole chart, leaving every bar dataset
  // in the default gray unless it's given an explicit color too.
  private readonly barColorPalette: string[] = [
    '#36A2EB', '#4BC0C0', '#9966FF', '#FF9F40', '#4CAF50', '#FFCE56', '#C9CBCF', '#E91E63',
  ];

  // monthlyTarget is the annual expected-deaths total (summed across the
  // whole expected_deaths hierarchy, from Settings > Configuration > Data
  // Dictionary > Expected Number of Deaths) already divided by 12 by the
  // backend - rendered as a flat reference line across all 12 months.
  // Chart.js 4 supports a mixed `type: 'line'` dataset inside a `type: 'bar'`
  // chart natively, so no annotation plugin is needed for this.
  processBarChartData(monthly_submissions: MonthlySubmission[], monthlyTarget?: number | null) {
    this.selectedBarPoint = null;
    const rows = (monthly_submissions ?? []).filter((s) => s.year !== null && s.month !== null);
    const distinctYears = new Set(rows.map((s) => s.year));

    // A date field with a wide historical spread (e.g. date of death, which
    // can go back decades) produces one bar dataset per distinct year. Laid
    // out as colored sub-bars within 12 fixed month slots, more than a
    // handful of years makes each bar a near-invisible sliver rather than a
    // readable vertical bar. Past that point, switch to a single flat
    // timeline (oldest to newest) instead - same bar chart style, still
    // genuine vertical bars, just one bar per month actually present in the
    // data rather than competing for a slice of 12 fixed slots.
    if (distinctYears.size > this.barColorPalette.length) {
      this.renderChronologicalBarChart(rows, monthlyTarget);
      return;
    }

    this.barChartLabels = [...this.monthAbbreviations];
    const yearMap = new Map<number, number[]>();
    rows.forEach((s) => {
      if (!yearMap.has(s.year!)) yearMap.set(s.year!, new Array(12).fill(0));
      yearMap.get(s.year!)![s.month! - 1] = s.count;
    });
    const datasets: any[] = Array.from(yearMap.entries()).map(([year, counts], index) => {
      const color = this.barColorPalette[index % this.barColorPalette.length];
      // Carried on the dataset (ignored by Chart.js's own rendering) purely
      // so the tooltip/click handlers below can recover each bar's full
      // MonthlySubmission row - including the per-bucket who/when/where
      // breakdown - without re-deriving (year, month) from chart indices.
      const rowsForPoints = counts.map((_, i) => rows.find((r) => r.year === year && r.month === i + 1));
      return {
        data: counts,
        label: year.toString(),
        backgroundColor: color,
        borderColor: color,
        rowsForPoints,
      };
    });
    if (monthlyTarget != null) {
      datasets.push(this.targetLineDataset(new Array(12).fill(monthlyTarget)));
    }
    this.applyBarChartScale(datasets);
    this.barChartData = datasets;
  }

  private renderChronologicalBarChart(rows: MonthlySubmission[], monthlyTarget?: number | null) {
    this.selectedBarPoint = null;
    const sorted = [...rows].sort((a, b) => (a.year! - b.year!) || (a.month! - b.month!));
    this.barChartLabels = sorted.map((s) => `${this.monthAbbreviations[s.month! - 1]} ${s.year}`);
    const datasets: any[] = [{
      data: sorted.map((s) => s.count),
      label: 'Submissions',
      backgroundColor: this.barColorPalette[0],
      borderColor: this.barColorPalette[0],
      rowsForPoints: sorted,
    }];
    if (monthlyTarget != null) {
      datasets.push(this.targetLineDataset(new Array(sorted.length).fill(monthlyTarget)));
    }
    this.applyBarChartScale(datasets);
    this.barChartData = datasets;
  }

  // A single bucket far above the rest (e.g. a backlog of historical forms
  // bulk-synced to the server on one day, all stamped with that sync time
  // rather than their original dates) would otherwise set the Y-axis max via
  // Chart.js's own auto-scaling and flatten every other bar to near-zero
  // height - confirmed directly against a real deployment, where one such
  // day produced a bucket 2x+ any other month's. Cap the axis just above the
  // second-highest bucket once the top one is more than double it, and
  // surface the clipped bar's real value via a datalabel so the number
  // itself is never hidden, only its bar's height.
  private computeCappedYMax(values: number[]): number | undefined {
    const sorted = values.filter((v) => v > 0).sort((a, b) => a - b);
    if (sorted.length < 3) return undefined;
    const max = sorted[sorted.length - 1];
    const secondMax = sorted[sorted.length - 2];
    if (secondMax > 0 && max > secondMax * 2) {
      return Math.ceil(secondMax * 1.3);
    }
    return undefined;
  }

  private applyBarChartScale(datasets: any[]): void {
    const allValues = datasets
      .filter((d) => d.type !== 'line')
      .flatMap((d) => (d.data as number[]) ?? []);
    const yMax = this.computeCappedYMax(allValues);
    this.barChartOptions = {
      responsive: true,
      maintainAspectRatio: false,
      // A click selects the bar and opens a small "View" popover next to the
      // cursor (same pattern as the VA ID column's copy-id popover) - it
      // never navigates on its own. Viewing the underlying records is the
      // separate, explicit action of clicking that popover's View button
      // (viewSelectedRecords), so a stray click while just reading the chart
      // can't accidentally take someone to a different page.
      onClick: (event: any, elements: any[]) => {
        if (!elements?.length) {
          this.selectedBarPoint = null;
          this.viewPopoverOpen = false;
          return;
        }
        this.selectedBarPoint = { datasetIndex: elements[0].datasetIndex, index: elements[0].index };
        this.openViewPopover(event?.native);
      },
      onHover: (event: any, elements: any[]) => {
        if (event?.native?.target) {
          (event.native.target as HTMLElement).style.cursor = elements?.length ? 'pointer' : 'default';
        }
      },
      plugins: {
        legend: { display: true, position: 'bottom', align: 'center', fullSize: true, maxHeight: 100 },
        datalabels: {
          display: (context: any) =>
            yMax != null && (context.dataset.data[context.dataIndex] ?? 0) > yMax,
          formatter: (value: number) => value.toLocaleString(),
          anchor: 'end',
          align: 'end',
          offset: 4,
          color: '#111827',
          font: { weight: 'bold', size: 11 },
        },
        tooltip: {
          callbacks: {
            label: (context: any) =>
              `${context.dataset.label}: ${(context.parsed?.y ?? context.raw ?? 0).toLocaleString()} submissions`,
            afterBody: (items: any[]) => this.buildSubmissionTooltipDetail(items),
          },
        },
      },
      ...(yMax != null ? { scales: { y: { max: yMax } } } : {}),
    } as ChartOptions;
  }

  // Row-level who/when/where context for the hovered bar - this is an M&E
  // tool, so an anomalous bucket (a bulk-sync spike, an implausible date)
  // is meant to be investigated, not hidden; the dashboard's job is to
  // surface it clearly enough that a data manager notices and can drill in.
  private buildSubmissionTooltipDetail(items: any[]): string[] {
    const barItem = items?.find((i) => i.dataset?.type !== 'line');
    const row: MonthlySubmission | undefined = barItem?.dataset?.rowsForPoints?.[barItem.dataIndex];
    if (!row) return [];
    const lines: string[] = [];
    if (row.date_min && row.date_max) {
      const min = new Date(row.date_min).toLocaleDateString();
      const max = new Date(row.date_max).toLocaleDateString();
      lines.push(min === max ? `Date: ${min}` : `Date range: ${min} - ${max}`);
    }
    if (row.top_regions?.length) {
      lines.push('Top regions: ' + row.top_regions.map((r) => `${r.name} (${r.count})`).join(', '));
    }
    if (row.top_interviewers?.length) {
      lines.push('Top interviewers: ' + row.top_interviewers.map((r) => `${r.name} (${r.count})`).join(', '));
    }
    lines.push('Click bar for options');
    return lines;
  }

  // Selection state for the Monthly Submission chart, set by a bar click
  // (see applyBarChartScale's onClick). Drives the small "View" popover
  // below - the same click-to-open-a-small-popover pattern as the VA ID
  // column's copy-id popover (CopyableIdComponent), rather than a
  // right-click context menu.
  selectedBarPoint: { datasetIndex: number; index: number } | null = null;
  viewPopoverOpen = false;
  viewPopoverPosition: { top: number; left: number } = { top: 0, left: 0 };

  private getSelectedSubmissionRow(): MonthlySubmission | undefined {
    if (!this.selectedBarPoint) return undefined;
    const dataset = this.barChartData[this.selectedBarPoint.datasetIndex] as any;
    return dataset?.rowsForPoints?.[this.selectedBarPoint.index];
  }

  // Positions the popover next to the click, flipping above the cursor when
  // there isn't enough room below - same approach as CopyableIdComponent's
  // own popover, scaled to this one's smaller single-button footprint.
  private openViewPopover(nativeEvent?: MouseEvent): void {
    if (!nativeEvent) {
      this.viewPopoverOpen = false;
      return;
    }
    const POPOVER_HEIGHT_ESTIMATE = 48;
    const spaceBelow = window.innerHeight - nativeEvent.clientY;
    this.viewPopoverPosition = {
      top: spaceBelow < POPOVER_HEIGHT_ESTIMATE
        ? Math.max(8, nativeEvent.clientY - 8 - POPOVER_HEIGHT_ESTIMATE)
        : nativeEvent.clientY + 8,
      left: Math.min(nativeEvent.clientX, Math.max(8, window.innerWidth - 140)),
    };
    this.viewPopoverOpen = true;
  }

  // Closes the popover on any click outside of it - except clicks on the
  // chart's own canvas, which are what opens/moves it in the first place
  // (applyBarChartScale's onClick already runs for that same click, earlier
  // in the bubble phase, before this document-level listener sees it).
  @HostListener('document:click', ['$event'])
  onDocumentClick(event: MouseEvent): void {
    if (!this.viewPopoverOpen) return;
    const path = event.composedPath() as HTMLElement[];
    const insidePopover = path.some((el) => el?.classList?.contains?.('monthly-submissions-view-popover'));
    const onCanvas = path.some((el) => el?.tagName === 'CANVAS');
    if (!insidePopover && !onCanvas) this.viewPopoverOpen = false;
  }

  @HostListener('window:scroll')
  onWindowScroll(): void {
    this.viewPopoverOpen = false;
  }

  // The explicit "View" action (the popover's button) - the only thing that
  // navigates away from the dashboard. Passed as route query params, not a
  // direct FilterService write: VaFiltersComponent (embedded at the top of
  // the records page) unconditionally resets the shared filter to blank on
  // every one of its own mounts, which would otherwise race with and wipe
  // out a value set here before the records page finishes initializing -
  // see VaFiltersComponent.ngOnInit, which now reads these same query
  // params instead of blindly resetting when they're present.
  viewSelectedRecords(): void {
    this.viewPopoverOpen = false;
    const row = this.getSelectedSubmissionRow();
    if (!row || row.year == null || row.month == null) return;
    const startDate = new Date(Date.UTC(row.year, row.month - 1, 1));
    const endDate = new Date(Date.UTC(row.year, row.month, 0));
    const toIsoDate = (d: Date) => d.toISOString().slice(0, 10);
    this.router.navigate(['/records/table-1'], {
      // date_type carries over which date field this bucket was grouped
      // by (Submission Date/Date of Death, from the chart's own view
      // switcher) - without it, the records page's date range would
      // silently compare against a different field (interview_date by
      // default) than the one that actually produced this count.
      queryParams: {
        start_date: toIsoDate(startDate),
        end_date: toIsoDate(endDate),
        date_type: this.monthlySubmissionsViewMode,
      },
    });
  }

  private targetLineDataset(data: number[]) {
    return {
      type: 'line',
      label: 'Target',
      data,
      borderColor: '#DC2626',
      backgroundColor: '#DC2626',
      borderWidth: 2,
      borderDash: [6, 4],
      pointRadius: 0,
      pointHoverRadius: 0,
      fill: false,
      order: 0,
    };
  }

  // Cancels whichever of this loader's own previous requests is still in
  // flight before starting a new one - without this, a rapid double-fire of
  // the filterData effect (e.g. landing on the dashboard right after the
  // Monthly Submission chart's View action: one effect run with the
  // just-navigated-from page's leftover filter, immediately followed by
  // another once VaFiltersComponent resets it to blank) sends two requests
  // with different filters, and whichever happens to resolve LAST wins -
  // not necessarily the latest one requested. An unfiltered query over the
  // whole dataset is typically slower than a narrow date-filtered one, so
  // in practice the stale filtered response tends to win, leaving the
  // dashboard "stuck" showing a filtered count after returning to it.
  private statisticsSub?: Subscription;
  private monthlySubmissionsSub?: Subscription;

  loadStatistics() {
    this.isLoading = true;
    this.statisticsSub?.unsubscribe();
    this.statisticsSub = this.chartsService
      .getChartfetchStatistics(
        this.filterData.start_date,
        this.filterData.end_date,
        this.filterData.locations,
        this.filterData.date_type
      )
      .subscribe(
        (data) => {
          this.doughnutChartData = {
            ...this.doughnutChartData,
            datasets: [{
              ...this.doughnutChartData.datasets[0],
              data: [
                data.data.distribution_by_age.neonates,
                data.data.distribution_by_age.children,
                data.data.distribution_by_age.adults,
              ],
            }],
          };
          this.polarAreaChartData = {
            ...this.polarAreaChartData,
            datasets: [{
              ...this.polarAreaChartData.datasets[0],
              data: [
                data.data.distribution_by_gender.male  || 0,
                data.data.distribution_by_gender.female || 0,
                data.data.distribution_by_gender.other  || 0,
              ],
            }],
          };
          this.dataOverview = data.data.data_overview ?? null;
          this.deathPyramidBuckets = data.data.death_pyramid?.buckets ?? [];
          this.deathPyramidOtherSexExcluded = data.data.death_pyramid?.other_sex_excluded ?? 0;
          this.buildDeathPyramidChart();
          this.isLoading = false;
          this.cdr.detectChanges();
        },
        (error) => {
          this.errorMessage = error.message;
          this.isLoading = false;
        }
      );
  }

  onMonthlySubmissionsViewChange(value: string): void {
    this.monthlySubmissionsViewMode = value;
    this.loadMonthlySubmissionsChart();
  }

  loadMonthlySubmissionsChart(): void {
    this.isMonthlySubmissionsLoading = true;
    this.monthlySubmissionsSub?.unsubscribe();
    this.monthlySubmissionsSub = this.chartsService
      .getChartfetchStatistics(
        this.filterData.start_date,
        this.filterData.end_date,
        this.filterData.locations,
        this.monthlySubmissionsViewMode
      )
      .subscribe({
        next: (data) => {
          this.processBarChartData(data.data.monthly_submissions, data.data.monthly_target);
          this.isMonthlySubmissionsLoading = false;
          this.cdr.detectChanges();
        },
        error: (error) => {
          this.errorMessage = error.message;
          this.isMonthlySubmissionsLoading = false;
        },
      });
  }

  // ── Polar Area ────────────────────────────────────────────────────────────
  public polarAreaChartType: ChartType = 'polarArea';
  public polarAreaChartData: ChartData<'polarArea'> = {
    labels: ['Male', 'Female', 'Unspecified'],
    datasets: [{
      data: [0, 0, 0],
      backgroundColor: [
        'rgba(54, 162, 235, 0.5)',
        'rgba(255, 99, 132, 0.5)',
        'rgba(255, 206, 86, 0.5)',
      ],
      borderColor: ['#36A2EB', '#FF6384', '#FFCE56'],
      borderWidth: 1,
    }],
  };
  public polarAreaChartOptions: ChartOptions<'polarArea'> = {
    responsive: true,
    maintainAspectRatio: false,
    layout: { autoPadding: true },
    scales: {
      r: {
        beginAtZero: true,
        ticks: {
          callback: (v: number | string) =>
            typeof v === 'number' ? v.toLocaleString() : v,
        },
      },
    },
    plugins: {
      legend: { display: true, position: 'bottom', align: 'center', fullSize: true, maxHeight: 100 },
      tooltip: {
        callbacks: {
          label(context) {
            const label = context.label || '';
            const value = context.raw || 0;
            const total = context.dataset.data.reduce((acc: number, val: any) => acc + val, 0);
            const pct = ((Number(value) / (Number(total) ?? 0)) * 100).toFixed(2) + '%';
            return `${label} ${pct} (N=${value.toLocaleString()})`;
          },
        },
      },
      datalabels: {
        formatter: (value, context) => {
          const total = context.chart.data.datasets[0].data.reduce(
            (acc: number, v: number | [number, number] | Point | BubbleDataPoint | null) => {
              if (typeof v === 'number') return acc + v;
              if (Array.isArray(v)) return acc + v[0];
              if (v && typeof v === 'object') return acc + (v as Point).x;
              return acc;
            }, 0);
          return `${value.toLocaleString()} (${((value / total) * 100).toFixed(2)}%)`;
        },
        labels: {},
        color: '#fff',
        offset: 10,
        font: { weight: 'bold' },
      },
    },
  };

  // ── Death Pyramid ─────────────────────────────────────────────────────────
  deathPyramidBuckets: { bucket: string; male: number; female: number }[] = [];
  deathPyramidOtherSexExcluded = 0;

  // Default on, so the gap in the data isn't hidden without an explicit
  // choice. Driven entirely from the "Unknown Age" legend entry's onClick
  // below, not a separate control.
  private showUnknownAge = true;

  public deathPyramidChartData: ChartData<'bar'> = { labels: [], datasets: [] };
  public deathPyramidChartOptions: ChartOptions<'bar'> = {
    indexAxis: 'y',
    responsive: true,
    maintainAspectRatio: false,
    scales: {
      // Stacking (on both axes) is what makes this a pyramid rather than a
      // grouped bar chart - without it, Chart.js draws Male and Female as
      // two separate sub-bars offset within each category band, so the two
      // sides of the same age group don't sit on the same line.
      x: {
        stacked: true,
        ticks: {
          // Male values are stored negated so their bars extend left - never
          // show that minus sign to the user.
          callback: (v: number | string) => Math.abs(Number(v)).toLocaleString(),
        },
      },
      y: {
        stacked: true,
      },
    },
    plugins: {
      legend: {
        display: true, position: 'bottom', align: 'center', fullSize: true,
        labels: {
          // "Unknown Age" isn't its own dataset - it's the Unknown row's
          // slice of the Male/Female bars, recolored dark blue - so it has
          // no legend entry of its own by default. Inject one manually,
          // alongside Chart.js's normal Male/Female entries.
          generateLabels: (chart) => {
            const defaults = Chart.defaults.plugins.legend.labels.generateLabels(chart);
            defaults.push({
              text: 'Unknown Age',
              fillStyle: '#1E3A8A',
              strokeStyle: '#1E3A8A',
              hidden: !this.showUnknownAge,
              datasetIndex: -1,
            } as any);
            return defaults;
          },
        },
        onClick: (_event, legendItem, legend) => {
          // "Unknown Age" removes the whole row/label when clicked, not just
          // the dataset's values - unlike Male/Female (and the Monthly
          // Submissions chart's "Target" line), which use Chart.js's own
          // hide/show-the-dataset default here replicated for them.
          if (legendItem.text === 'Unknown Age') {
            this.showUnknownAge = !this.showUnknownAge;
            this.buildDeathPyramidChart();
            return;
          }
          const index = legendItem.datasetIndex!;
          const chart = legend.chart;
          if (chart.isDatasetVisible(index)) {
            chart.hide(index);
            legendItem.hidden = true;
          } else {
            chart.show(index);
            legendItem.hidden = false;
          }
        },
      },
      tooltip: {
        callbacks: {
          label(context) {
            const label = context.dataset.label || '';
            const value = Math.abs(Number(context.raw) || 0);
            return ` ${label}: ${value.toLocaleString()}`;
          },
        },
      },
    },
  };

  // Oldest ("80+") at the top, youngest ("0-4") at the bottom - standard
  // population-pyramid reading order. The "Unknown Age" row sits just below
  // "0-4" when shown, and disappears entirely (not just its bars) when
  // toggled off via its legend entry.
  //
  // "Unknown Age" isn't a 3rd dataset - it still splits by sex (a male bar
  // extending left, a female bar extending right, same as every other row),
  // just recolored dark blue at that one row, via Chart.js's per-point
  // (array) backgroundColor support on the same Male/Female datasets. A
  // dedicated 3rd dataset was tried first but only renders on one side
  // (whichever sign its merged male+female total has), not both.
  private buildDeathPyramidChart(): void {
    const known = this.deathPyramidBuckets.filter((b) => b.bucket !== 'Unknown').reverse();
    const unknown = this.deathPyramidBuckets.find((b) => b.bucket === 'Unknown')
      ?? { bucket: 'Unknown', male: 0, female: 0 };
    const ordered = this.showUnknownAge ? [...known, unknown] : known;
    const unknownIndex = this.showUnknownAge ? ordered.length - 1 : -1;

    this.deathPyramidChartData = {
      labels: ordered.map((b, i) => (i === unknownIndex ? 'Unknown Age' : b.bucket)),
      datasets: [
        {
          label: 'Male',
          data: ordered.map((b) => -b.male || 0),
          backgroundColor: ordered.map((_, i) => (i === unknownIndex ? '#1E3A8A' : '#36A2EB')),
          stack: 'pyramid', categoryPercentage: 1, barPercentage: 0.95,
        },
        {
          label: 'Female',
          data: ordered.map((b) => b.female),
          backgroundColor: ordered.map((_, i) => (i === unknownIndex ? '#1E3A8A' : '#FF6384')),
          stack: 'pyramid', categoryPercentage: 1, barPercentage: 0.95,
        },
      ],
    };
  }

  async loadMore() {
    this.ccvaService.get_ccva_Results().subscribe({
      next: (data: any) => {
        this.isLoading = false;
        this.graphData = data.data;
        // Without this, graphData (passed as @Input to app-ccva-dashboard-graphs)
        // settles on whatever later zone tick happens to pick it up, which can
        // land between that tick's check pass and its dev-mode checkNoChanges
        // verification - NG0100 on _GraphsComponent. Forcing the check through
        // immediately, same as loadStatistics()/loadMonthlySubmissionsChart()
        // above, settles it before any such tick runs.
        this.cdr.detectChanges();
      },
      error: () => { this.isLoading = false; },
    });
  }

  downloadChart(key: string) {
    const el = document.querySelector(`#${key} canvas`) as HTMLCanvasElement;
    if (el) {
      const link = document.createElement('a');
      link.href = el.toDataURL('image/png');
      link.download = `${key}-chart.png`;
      link.click();
    }
  }
}
