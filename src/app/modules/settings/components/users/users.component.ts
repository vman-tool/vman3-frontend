import { Component, OnInit, ChangeDetectionStrategy } from '@angular/core';
import { AuthService } from 'app/core/services/authentication/auth.service';
import * as privileges  from 'app/shared/constants/privileges.constants';
import { lastValueFrom } from 'rxjs';

@Component({
  standalone: false,
  selector: 'app-users',
  templateUrl: './users.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './users.component.scss',
})
export class UsersComponent implements OnInit {
  selectedTab = 'users-list'; 
  canViewRoles: boolean = false;
  canViewUsers: boolean = false;

  constructor(private authService: AuthService){}

  ngOnInit(){
    this.runPrivilegesCheck();
  }

  async runPrivilegesCheck() {
    this.canViewUsers = await lastValueFrom(this.authService.hasPrivilege([privileges.USERS_VIEW]))
    this.canViewRoles = await lastValueFrom(this.authService.hasPrivilege([privileges.USERS_VIEW_ROLES]))
  }
}
