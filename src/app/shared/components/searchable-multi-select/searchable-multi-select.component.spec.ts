import { ComponentFixture, TestBed } from '@angular/core/testing';

import { SearchableMultiSelectComponent } from './searchable-multi-select.component';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';

describe('SearchableMultiSelectComponent', () => {
  let component: SearchableMultiSelectComponent;
  let fixture: ComponentFixture<SearchableMultiSelectComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [SearchableMultiSelectComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()]
    })
    .compileComponents();

    fixture = TestBed.createComponent(SearchableMultiSelectComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('shows just the cause name, not the ICD code, once selected', () => {
    component.selectedOptions = [{ value: 'u1', label: 'VAs 01.01 - Sepsis', code: 'VAs 01.01', name: 'Sepsis' }];
    expect(component.displayValue).toBe('Sepsis');
  });

  it('falls back to the full label when an option has no split name (non-ICD callers)', () => {
    component.selectedOptions = [{ value: 'u1', label: 'Plain option' }];
    expect(component.displayValue).toBe('Plain option');
  });
});
