import { Component, OnInit, ChangeDetectionStrategy } from '@angular/core';
import { AuthService } from 'app/core/services/authentication/auth.service';
import * as privileges  from 'app/shared/constants/privileges.constants';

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
    // Subscribing directly (rather than `await lastValueFrom(...)`) matters here:
    // hasPrivilege() resolves synchronously on a cached-privileges hit (of(...)),
    // but `await` always defers through a Promise microtask even for an
    // already-resolved value - landing in the gap between Angular's initial
    // check and its dev-mode "did anything change since" verification pass,
    // and throwing NG0100. A direct subscribe() sets these synchronously within
    // ngOnInit on a cache hit, before the first check happens at all; on a
    // genuine cache miss they update on a later, separate tick, which is fine.
    this.authService.hasPrivilege([privileges.USERS_VIEW]).subscribe(value => {
      this.canViewUsers = value;
    })
    this.authService.hasPrivilege([privileges.USERS_VIEW_ROLES]).subscribe(value => {
      this.canViewRoles = value;
    })
  }
}
