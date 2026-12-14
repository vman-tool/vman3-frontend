import { Component, OnInit, ChangeDetectionStrategy } from '@angular/core';
import { catchError, map, Observable } from 'rxjs';
import { UsersService } from '../../services/users.service';
import { MatDialog, MatDialogConfig } from '@angular/material/dialog';
import { RoleFormComponent } from '../../dialogs/role-form/role-form.component';
import { ViewRoleComponent } from '../../dialogs/view-role/view-role.component';
import { SharedConfirmationComponent } from 'app/shared/dialogs/shared-confirmation/shared-confirmation.component';
import { MatSnackBar } from '@angular/material/snack-bar';
import { AuthService } from 'app/core/services/authentication/auth.service';
import * as privileges  from 'app/shared/constants/privileges.constants';

@Component({
  standalone: false,
  selector: 'app-roles',
  templateUrl: './roles.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './roles.component.scss'
})
export class RolesComponent implements OnInit {
  loadingData: boolean = false;
  rolesData$?: Observable<any>;
  pageNumber?: number;
  limit?: number;
  canAddRoles: boolean = false;
  canUpdateRoles: boolean = false;
  canDeleteRoles: boolean = false;
  current_user?: any;

  constructor(
    private usersService: UsersService,
    private dialog: MatDialog,
    private snackBar: MatSnackBar,
    private authService: AuthService
  ){}

  ngOnInit() {
    this.current_user = JSON.parse(localStorage.getItem("current_user") || "{}");
    this.loadRoles()
    this.runPrivilegesCheck()
  }

  // Subscribing directly (rather than `await lastValueFrom(...)`) matters here:
  // hasPrivilege() resolves synchronously on a cached-privileges hit, but
  // `await` always defers through a Promise microtask even for an
  // already-resolved value - landing in the gap between Angular's initial
  // check and its dev-mode verification pass, and throwing NG0100.
  runPrivilegesCheck() {
    this.authService.hasPrivilege([privileges.USERS_CREATE_ROLES, privileges.USERS_VIEW_PRIVILEGES]).subscribe(v => this.canAddRoles = v)
    this.authService.hasPrivilege([privileges.USERS_UPDATE_ROLES, privileges.USERS_VIEW_PRIVILEGES]).subscribe(v => this.canUpdateRoles = v)
    this.authService.hasPrivilege([privileges.USERS_DELETE_ROLES]).subscribe(v => this.canDeleteRoles = v)
  }

  notificationMessage(message: string): void {
    this.snackBar.open(`${message}`, 'close', {
      horizontalPosition: 'end',
      verticalPosition: 'top',
      duration: 3 * 1000,
    });
  }


  loadRoles(){
     this.loadingData = true
    this.rolesData$ = this.usersService.getRoles(
      {
        paging: true,
        page_number: this.pageNumber,
        limit: this.limit,
      },
      "false"
    ).pipe(
      map((response: any) => {
        this.loadingData = false
       return response;
      }),
      catchError((error: any) => {
        this.loadingData = false
        return error;
      })
    );
  }

  onAddRole(){
    let dialogConfig = new MatDialogConfig();
    dialogConfig.autoFocus = true;
    dialogConfig.width = "60vw";
    dialogConfig.panelClass = "cdk-overlay-pane"
    this.dialog.open(RoleFormComponent, dialogConfig).afterClosed().subscribe({
      next: (response) => {
        if(response) this.loadRoles();
      }})
  }
  onEditRole(role: any){
    let dialogConfig = new MatDialogConfig();
    dialogConfig.autoFocus = true;
    dialogConfig.width = "60vw";
    dialogConfig.panelClass = "cdk-overlay-pane"
    dialogConfig.data = {
      role: role
    }
    this.dialog.open(RoleFormComponent, dialogConfig).afterClosed().subscribe({
      next: (response) => {
        if(response) this.loadRoles();
      }})
  }
  
  onViewRole(role: any){
    let dialogConfig = new MatDialogConfig();
    dialogConfig.autoFocus = true;
    dialogConfig.width = "50vw";
    dialogConfig.panelClass = "cdk-overlay-pane"
    dialogConfig.data = {
      role: role
    }
    this.dialog.open(ViewRoleComponent, dialogConfig)
  }

  onDeleteRole(role: any){
    let dialogConfig = new MatDialogConfig();
    dialogConfig.autoFocus = true;
    dialogConfig.width = "50vw";
    dialogConfig.panelClass = "cdk-overlay-pane"
    dialogConfig.data = {
      modalMessage: 'Are you sure you want to delete this role?',
      cancelButtonText: 'cancel',
      confirmationButtonText: 'Delete',
      confirmationButtonColor: 'red',
    }
    this.dialog.open(SharedConfirmationComponent, dialogConfig).afterClosed().subscribe(
      (confirmed) => {
        if(confirmed) this.usersService.deleteRole(role)?.subscribe({
          next: () => {
            this.notificationMessage("Role deleted successfully!")
            this.loadRoles();
          },
          error: () => this.notificationMessage("Failed to delete role!")
        } 
        )
      })
  }

  onPageChange(event: any) {
    this.pageNumber = this.pageNumber == 0 && this.pageNumber < event.pageIndex ? event.pageIndex + 1 : this.pageNumber !== 0 && this.pageNumber! > event.pageIndex ? event.pageIndex - 1 : event.pageIndex;
    this.pageNumber = this.pageNumber! < 0 ? 0 : this.pageNumber;
    this.limit = Number(event?.pageSize);
    this.loadRoles();
  }
}
