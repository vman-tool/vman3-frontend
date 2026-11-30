import { Component, Input, Output, EventEmitter, Directive, HostListener, ElementRef, ChangeDetectionStrategy, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CommonModule } from '@angular/common';

export interface SelectOption {
  value: any;
  label: string;
  // Optional split form of `label` (e.g. ICD code "VAs 01.01" + name
  // "Sepsis"). When present, the option and closed-value display show just
  // `name` so the cause itself stands out instead of the code prefix, while
  // `label` keeps the full "code - name" text for search matching.
  code?: string;
  name?: string;
}

@Component({
  standalone: true,
  selector: 'app-searchable-multi-select',
  templateUrl: './searchable-multi-select.component.html',
  styleUrls: ['./searchable-multi-select.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, FormsModule],
})
export class SearchableMultiSelectComponent implements OnInit {
  @Input() options: SelectOption[] = [];
  @Input() placeholder: string = 'Select options';
  @Input() multiSelect: boolean = false;
  @Input() selectedOptions: SelectOption[] = [];
  @Input() allowedAddOption: boolean = false;
  @Input() searchLabel: string = "Search options...";
  @Input() allowSearchOptions: boolean = true;

  // TODO: Add logic to arrange options for better view and usability
  @Input() sortOptionsBy: boolean = false;
  @Input() sortOptionsDirection: 'asc' | 'desc' = 'asc';

  @Output() change = new EventEmitter<any>();
  @Output() addOption = new EventEmitter<any>();

  searchTerm: string = '';
  isDropdownOpen: boolean = false;

  constructor(private elementRef: ElementRef){}

  ngOnInit(): void {
    this.onChange()
  }

  get displayValue(): string {
    return this.selectedOptions?.length ? this.selectedOptions?.map(opt => opt?.name || opt?.label || opt?.value)?.join(', ') : "";
  }

  get filteredOptions(): SelectOption[] {
    return this.options?.filter(option =>
      option?.label?.toLowerCase()?.includes(this.searchTerm?.toLowerCase())
    );
  }

  trackByOption(index: number, option: SelectOption): any {
    return option.value;
  }

  toggleDropdown() {
    this.isDropdownOpen = !this.isDropdownOpen;
    this.searchTerm = '';
  }

  onAddOption(){
    this.addOption.emit(this.searchTerm);
  }

  selectOption(option: SelectOption) {
    if (this.multiSelect) {
      const index = this.selectedOptions?.length ? this.selectedOptions?.findIndex(
        selected => selected?.value === option?.value
      ) : -1;
      
      if (index > -1) {
        this.selectedOptions?.splice(index, 1);
      } else {
        this.selectedOptions?.push(option);
      }

    } else {
      this.selectedOptions = [option];
      this.isDropdownOpen = false;
    }
    this.onChange()
  }

  onChange(){
    this.change.emit(
      this.multiSelect ?
        this.selectedOptions?.map(opt => opt?.value) :
        this.selectedOptions?.length ? this.selectedOptions[0]?.value: undefined
    );
  }

  isSelected(option: SelectOption): boolean {
    return this.selectedOptions!?.some(
      selected => selected?.value === option?.value
    );
  }

  isCleared(){
    this.selectedOptions = this.multiSelect ? this.selectedOptions : []
    this.onChange()
    this.closeDropdown();
  }


  closeDropdown() {
    this.isDropdownOpen = false;
  }

  @HostListener('document:click', ['$event.target'])
  public onClick(target: any) {
    const clickedInside = this.elementRef.nativeElement.contains(target);
    if (!clickedInside) {
      this.closeDropdown();
    }
  }
}