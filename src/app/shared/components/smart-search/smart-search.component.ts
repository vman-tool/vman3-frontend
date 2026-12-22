import { Component, EventEmitter, Input, OnDestroy, Output, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';

// A single reusable search box: auto-search as you type (debounced, no
// Search/Clear buttons - clearing the box naturally falls back to showing
// everything, same as emitting an empty term). Right-aligned by default,
// since every page that uses this so far puts it alone in its own toolbar
// row, floated to the end.
//
// This is UI only - what counts as a "match" (which fields, which rows)
// is entirely up to the host, typically via smart-search.util.ts's
// smartSearchFilter() against whatever columns that page's table has.
@Component({
  selector: 'app-smart-search',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './smart-search.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
})
export class SmartSearchComponent implements OnDestroy {
  @Input() placeholder = 'Search...';
  @Input() widthClass = 'w-72';
  @Input() alignRight = true;
  @Input() debounceMs = 200;
  @Output() searchChange = new EventEmitter<string>();

  term = '';
  private debounceHandle?: ReturnType<typeof setTimeout>;

  onInputChange(): void {
    if (this.debounceHandle) clearTimeout(this.debounceHandle);
    this.debounceHandle = setTimeout(() => this.searchChange.emit(this.term.trim()), this.debounceMs);
  }

  ngOnDestroy(): void {
    if (this.debounceHandle) clearTimeout(this.debounceHandle);
  }
}
