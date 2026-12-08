import { Component, ChangeDetectionStrategy } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { PcvaSettingsService } from '../../services/pcva-settings.service';
import { catchError, map, Observable } from 'rxjs';
import { AddIcd10CategoryTypeComponent } from '../../dialogs/add-icd10-category-type/add-icd10-category-type.component';
import * as privileges  from 'app/shared/constants/privileges.constants';
import { AuthService } from 'app/core/services/authentication/auth.service';

@Component({
  standalone: false,
  selector: 'app-icd10-category-type',
  templateUrl: './icd10-category-type.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './icd10-category-type.component.scss'
})
export class Icd10CategoryTypeComponent {
    icd10CategoryTypesData$?: Observable<any>;
    loadingData: boolean = false;
    pageNumber?: number;
    limit?: number;
  canUpdateCodeCategoryType: boolean = false;
  canDeleteCodeCategoryType: boolean = false;
  canAddCodeCategoryType: boolean = false;
    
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
      this.loadICD10CodeCategoryTypes();
      this.runPrivilegesCheck();
    }

    // Subscribing directly (rather than `await lastValueFrom(...)`) matters here:
    // hasPrivilege() resolves synchronously on a cached-privileges hit, but
    // `await` always defers through a Promise microtask even for an
    // already-resolved value - landing in the gap between Angular's initial
    // check and its dev-mode verification pass, and throwing NG0100.
    runPrivilegesCheck() {
      this.authService.hasPrivilege([privileges.PCVA_CREATE_ICD10_CATEGORY_TYPES]).subscribe(v => this.canAddCodeCategoryType = v);
      this.authService.hasPrivilege([privileges.PCVA_UPDATE_ICD10_CATEGORY_TYPES]).subscribe(v => this.canUpdateCodeCategoryType = v);
      this.authService.hasPrivilege([privileges.PCVA_DELETE_ICD10_CATEGORY_TYPES]).subscribe(v => this.canDeleteCodeCategoryType = v);
    }
  
    loadICD10CodeCategoryTypes(){
        this.loadingData = true
      this.icd10CategoryTypesData$ = this.pcvaSettings.getICD10CategoryTypes(
          {
            paging: true,
            page_number: this.pageNumber,
            limit: this.limit,
          },
          "false"
        ).pipe(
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
  
    onAddICD10CategoryType(){
      const dialogRef = this.dialog.open(AddIcd10CategoryTypeComponent, {
        width: '800px',
        data: {},
      });
  
      dialogRef.afterClosed().subscribe((result: any) => {
        if(result){
          this.loadICD10CodeCategoryTypes();
        }
      });
    }
  
    onPageChange(event: any) {
      this.pageNumber = this.pageNumber == 0 && this.pageNumber < event.pageIndex ? event.pageIndex + 1 : this.pageNumber !== 0 && this.pageNumber! > event.pageIndex ? event.pageIndex - 1 : event.pageIndex;
      this.pageNumber = this.pageNumber! < 0 ? 0 : this.pageNumber;
      this.limit = Number(event?.pageSize);
      this.loadICD10CodeCategoryTypes();
    }
}
