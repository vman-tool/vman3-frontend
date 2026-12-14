import { Component, ChangeDetectionStrategy } from '@angular/core';
import { PcvaSettingsService } from '../../services/pcva-settings.service';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { catchError, map, Observable, tap } from 'rxjs';
import { AddIcd10CodesComponent } from '../../dialogs/add-icd10-codes/add-icd10-codes.component';
import { AuthService } from 'app/core/services/authentication/auth.service';
import * as privileges  from 'app/shared/constants/privileges.constants';
@Component({
  standalone: false,
  selector: 'app-icd10-codes-list',
  templateUrl: './icd10-codes-list.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './icd10-codes-list.component.scss'
})
export class Icd10CodesListComponent {

  icd10Data$?: Observable<any>;
  loadingData: boolean = false;
  pageNumber?: number;
  limit?: number;
  
  selectedICD10Categories: any[] = [];
  selectedICD10CategoryTypes: any[] = [];
  searchText?: string;
  categoryTypes: any[] = [];
  categories: any[] = [];
  categoriesSelected: string[] = [];
  categoryTypesSelected: string[] = [];
  canUpdateCodes: boolean = false;
  canAddCodes: boolean = false;
  canDeleteCodes: boolean = false;
  
  constructor(
    private snackBar: MatSnackBar,
    public dialog: MatDialog,
    private pcvaSettings: PcvaSettingsService,
    private authService: AuthService
  ){}

  notificationMessage(message: string): void {
    this.snackBar.open(`${message}`, 'close', {
      horizontalPosition: 'end',
      verticalPosition: 'top',
      duration: 3 * 1000,
    });
  }

  ngOnInit(): void {
    this.loadICD10Codes();
    this.loadICD10Categories();
    this.loadICD10CategoryTypes();
    this.runPrivilegesCheck();
  }
  
  // Subscribing directly (rather than `await lastValueFrom(...)`) matters here:
  // hasPrivilege() resolves synchronously on a cached-privileges hit, but
  // `await` always defers through a Promise microtask even for an
  // already-resolved value - landing in the gap between Angular's initial
  // check and its dev-mode verification pass, and throwing NG0100.
  runPrivilegesCheck() {
    this.authService.hasPrivilege([privileges.PCVA_CREATE_ICD10_CODES]).subscribe(v => this.canAddCodes = v);
    this.authService.hasPrivilege([privileges.PCVA_UPDATE_ICD10_CODES]).subscribe(v => this.canUpdateCodes = v);
    this.authService.hasPrivilege([privileges.PCVA_DELETE_ICD10_CODES]).subscribe(v => this.canDeleteCodes = v);
  }

  loadICD10Codes(){
    
    this.loadingData = true
    this.icd10Data$ = this.pcvaSettings.getICD10Codes(
        {
          paging: true,
          page_number: this.pageNumber,
          limit: this.limit,
        },
        this.searchText,
        this.categoriesSelected,
        this.categoryTypesSelected
      ).pipe(
        tap((response) => {
          // DEBUG: inspect API response for troubleshooting
          console.debug('ICD10 API response:', response);
        }),
        map((response) => {
          this.loadingData = false
         return response;
        }),
        catchError((error: any) => {
          this.loadingData = false
          return error;
        })
      );
    }

  onAddICD10(){
    const dialogRef = this.dialog.open(AddIcd10CodesComponent, {
      width: '800px',
      data: {},
    });

    dialogRef.afterClosed().subscribe((result: any) => {
      if(result){
        this.loadICD10Codes();
      }
    });
  }

  loadICD10Categories(){
    this.pcvaSettings.getICD10Categories(
      {
        paging: false,
      }
    ).pipe(
      map((response: any) => {
        this.categories = response?.data?.map((category: any) => {
          return {
            value: category?.uuid,
            label: category?.name 
          }
        });
        return this.categories 
      }),
      catchError((error: any) => {
        return error;
      })
    ).subscribe();
  }
  
  loadICD10CategoryTypes(){
    this.pcvaSettings.getICD10CategoryTypes(
      {
        paging: false,
      }
    ).pipe(
      map((response: any) => {
        this.categoryTypes = response?.data?.map((categoryType: any) => {
          return {
            value: categoryType?.uuid,
            label: categoryType?.name 
          }
        });
        return this.categoryTypes; 
      }),
      catchError((error: any) => {
        return error;
      })
    ).subscribe();
  }

  applyFilters(){
    this.categoriesSelected = this.selectedICD10Categories.map(category => category.value);
    this.categoryTypesSelected = this.selectedICD10CategoryTypes.map(categoryType => categoryType.value);

    this.loadICD10Codes();
  }

  onSelectDropdown(value: any, key?: string){
    if(key === 'category'){
      this.selectedICD10Categories = this.categories.filter(category => value.includes(category.value));
    } 
    
    if(key === 'type'){
      this.selectedICD10CategoryTypes = this.categoryTypes.filter(categoryType => value.includes(categoryType.value));
    }
  }

  clearFilters(){
    this.searchText = undefined;
    this.selectedICD10Categories = []
    this.selectedICD10CategoryTypes = []
    this.categoriesSelected = []
    this.categoryTypesSelected = []
    this.loadICD10Codes();
  }


  onPageChange(event: any) {
    this.pageNumber = this.pageNumber == 0 && this.pageNumber < event.pageIndex ? event.pageIndex + 1 : this.pageNumber !== 0 && this.pageNumber! > event.pageIndex ? event.pageIndex - 1 : event.pageIndex;
    this.pageNumber = this.pageNumber! < 0 ? 0 : this.pageNumber;
    this.limit = Number(event?.pageSize);
    this.loadICD10Codes();
  }
}
