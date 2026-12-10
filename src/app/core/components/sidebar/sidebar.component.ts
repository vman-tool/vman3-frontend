import { Component, Input, ChangeDetectionStrategy } from '@angular/core';
import { AuthService } from '../../services/authentication/auth.service';
import { Router } from '@angular/router';
import { forkJoin, lastValueFrom, map } from 'rxjs';
import { VaRecordsService } from 'app/modules/pcva/services/va-records/va-records.service';
import * as privileges from 'app/shared/constants/privileges.constants';
import { GenericIndexedDbService } from 'app/shared/services/indexedDB/generic-indexed-db.service';
import { OBJECTSTORE_VA_QUESTIONS } from 'app/shared/constants/indexedDB.constants';
import { OBJECTKEY_ODK_QUESTIONS } from 'app/shared/constants/odk.constants';

@Component({
  standalone: false,
  selector: 'app-sidebar',
  templateUrl: './sidebar.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './sidebar.component.scss',
})
export class SidebarComponent {
  @Input() collapsed = false;
  menuItems: any;
  selectedItem?: number = 0;
  selectedSubMenu: number = 0;

  constructor(
    private authService: AuthService,
    private router: Router,
    private vaRecordsService: VaRecordsService,
    private genericIndexedDBService: GenericIndexedDbService
  ) {
  }

  hasAccess(privileges: string[]){
    return this.authService.hasPrivilege(privileges)
  }

  async ngOnInit(): Promise<void> {
    // forkJoin + a single subscribe (rather than sequential `await
    // this.hasAccess(...)` calls scattered through the menuItems literal
    // below) matters here: hasPrivilege() resolves synchronously on a
    // cached-privileges hit, but `await` always defers through a Promise
    // microtask even for an already-resolved value - landing in the gap
    // between Angular's initial check and its dev-mode verification pass,
    // and throwing NG0100 (seen as "Previous value: 'undefined'. Current
    // value: '[...menuItems...]'" on this exact component). forkJoin of
    // all-synchronous sources also emits synchronously, so this sets
    // menuItems atomically and, on a cache hit, within ngOnInit itself
    // before the first check.
    forkJoin({
      pcvaModuleAccess: this.hasAccess([privileges.PCVA_MODULE_ACCESS]),
      pcvaViewConcordantVa: this.hasAccess([privileges.PCVA_VIEW_CONCORDANT_VA]),
      settingsModuleView: this.hasAccess([privileges.SETTINGS_MODULE_VIEW]),
      settingsConfigsView: this.hasAccess([privileges.SETTINGS_CONFIGS_VIEW]),
      odkModuleView: this.hasAccess([privileges.ODK_MODULE_VIEW]),
      settingsDataExport: this.hasAccess([privileges.SETTINGS_DATA_EXPORT]),
      usersModuleView: this.hasAccess([privileges.USERS_MODULE_VIEW]),
      pcvaConfiguration: this.hasAccess([]),
    }).subscribe(access => {
      this.buildMenuItems(access);
    });

    // Independent of menuItems - doesn't drive any template binding, so
    // awaiting it here doesn't risk the NG0100 pattern the forkJoin above
    // guards against. ngOnInit can safely stay async: the only part that
    // needed to resolve synchronously (menuItems) now lives entirely in
    // buildMenuItems(), called from the forkJoin's subscribe callback,
    // not from ngOnInit's own body.
    await this.syncVaQuestionsCache();
  }

  private buildMenuItems(access: {
    pcvaModuleAccess: boolean;
    pcvaViewConcordantVa: boolean;
    settingsModuleView: boolean;
    settingsConfigsView: boolean;
    odkModuleView: boolean;
    settingsDataExport: boolean;
    usersModuleView: boolean;
    pcvaConfiguration: boolean;
  }): void {
    this.menuItems = [
      {
        displayText: 'Dashboard',
        icon: '',
        icon_asset: '../../../../assets/icons/dashboard.svg',
        route: '/dashboard',
        hasAccess: true,
      },
      {
        displayText: 'VA Records ',
        icon_asset: '../../../../assets/icons/ind-record.svg',
        route: '/records',
        hasAccess: true,
        subMenuItems: [
          {
            displayText: 'Table 1',
            icon: 'ph ph-table',
            route: '/table-1',
            hasAccess: true,
          },
          {
            displayText: 'Table 2',
            icon: 'ph ph-gauge',
            route: '/table-2',
            hasAccess: true,
          },
        ],
      },
      {
        displayText: 'Data Quality',
        icon_asset: '../../../../assets/icons/data.svg',
        route: '/data-quality',
        hasAccess: true,
        subMenuItems:[
          {
            displayText: 'General DQA',
            icon: 'ph ph-clipboard-text',
            route: '/sub-item-1',
            hasAccess: true,
          },
          {
            displayText: 'CCVA Errors',
            icon: 'ph ph-cpu',
            route: '/sub-item-2',
            hasAccess: true,
          }
        ]
      },
      {
        displayText: 'Data Map',
        icon_asset: '../../../../assets/icons/data-map.svg',
        route: '/data-map',
        hasAccess: true,
      },
      {
        displayText: 'PCVA',
        icon_asset: '../../../../assets/icons/pcva.svg',
        route: '/pcva',
        hasAccess: access.pcvaModuleAccess,
        subMenuItems: [
          {
            displayText: 'Coders',
            icon: 'flaticon-stethoscope',
            icon_asset: '',
            route: '/coders',
            hasAccess: true,
          },
          {
            displayText: 'Assigned VA',
            icon: 'flaticon-stethoscope',
            icon_asset: '',
            route: '/all-assigned',
            hasAccess: true,
          },
          {
            displayText: 'Coded VA',
            icon: 'flaticon-stethoscope',
            icon_asset: '',
            route: '/coded-va',
            hasAccess: true,
          },
          {
            displayText: 'Discordant VA',
            icon: 'flaticon-stethoscope',
            icon_asset: '',
            route: '/discordants',
            hasAccess: true,
          },
          {
            // Gated on the privilege, unlike its siblings which are open to
            // anyone with PCVA access. Admin roles receive every privilege, so
            // they see this; the built-in coder role has an explicit privilege
            // list that does not include it, so coders do not.
            displayText: 'Concordant VA',
            icon: 'ph-handshake',
            icon_asset: '',
            route: '/concordant-va',
            hasAccess: access.pcvaViewConcordantVa,
          },
          {
            displayText: 'Data Export',
            icon: 'ph-download',
            icon_asset: '',
            route: '/pcva-results',
            hasAccess: true,
          },
        ],
      },
      {
        displayText: 'CCVA',
        icon_asset: '../../../../assets/icons/ccva.svg',
        route: '/ccva',
        hasAccess: true,
      },
      {
        displayText: 'Settings',
        icon_asset: '../../../../assets/icons/settings.svg',
        route: '/settings',
        hasAccess: access.settingsModuleView,
        subMenuItems: [
          {
            displayText: 'Configurations',
            icon: 'flaticon-setting', // Replace with the actual Flaticon class for a gear/settings icon
            icon_asset: '',
            route: '/configurations',
            hasAccess: access.settingsConfigsView,
          },
          {
            displayText: 'Synchronization',
            icon: 'flaticon-target', // Replace with the actual Flaticon class for a sync/refresh icon
            icon_asset: '',
            route: '/sync',
            hasAccess: access.odkModuleView,
          },
          {
            displayText: 'Data Export',
            icon: 'ph ph-file-arrow-down',
            icon_asset: '',
            route: '/data-export',
            hasAccess: access.settingsDataExport
          },
          {
            displayText: 'Users',
            icon: 'flaticon-people', // Replace with the actual Flaticon class for a sync/refresh icon
            icon_asset: '',
            route: '/users',
            hasAccess: access.usersModuleView
          },
          {
            displayText: 'PCVA Configuration',
            icon: 'ph ph-first-aid-kit', // Replace with the actual Flaticon class for a sync/refresh icon
            icon_asset: '',
            route: '/pcva-configuration',
            hasAccess: access.pcvaConfiguration
          },
        ],
      },
    ];

    for(var i = 0; i < this.menuItems.length; i++){
      if(this.router!.url.includes(this.menuItems[i]?.route)){
        this.selectedItem = i;

        if(this.menuItems[i].subMenuItems?.length){
          for(var j = 1; j < this.menuItems[i]?.subMenuItems?.length; j++){
            if(this.router!.url.includes(this.menuItems[i].subMenuItems[j]?.route)){
              this.selectedSubMenu = i+(j+1);
              break;
            }
            if(!this.selectedSubMenu){
              this.selectedSubMenu = i+1;
            }
          }
        }
      }
    }
  }

  // Always refresh from the backend here, rather than only when the local
  // store is empty - this runs once per app load (sidebar is instantiated
  // once, outside the router-outlet), so it's cheap, but it's also the one
  // reliable point where a browser that already has a cached (and
  // possibly outdated) question list picks up fields the backend has
  // since started reporting - e.g. data-driven fields like isadult/
  // ischild/instanceid that a stale cache would otherwise hide from
  // Field Mapping's search forever, since it only reads this local store.
  //
  // Independent of menuItems/template bindings, so it's fine for this to
  // stay a fire-and-forget async method called from ngOnInit.
  private async syncVaQuestionsCache(): Promise<void> {
    await lastValueFrom(this.vaRecordsService.getQuestions().pipe(
      map(async (response: any) => {
        if(response?.data){
          await this.genericIndexedDBService.addDataAsObjectValues(OBJECTSTORE_VA_QUESTIONS, response?.data);
          await this.genericIndexedDBService.addDataAsIs(OBJECTSTORE_VA_QUESTIONS, OBJECTKEY_ODK_QUESTIONS,response?.data);
        }
      })
    ));
  }
  getCollapsedRoute(menuItem: any): string {
    if (menuItem.subMenuItems?.length) {
      return menuItem.route + menuItem.subMenuItems[0].route;
    }
    return menuItem.route;
  }

  onSelectMenu(menuIndex: number, subMenuIndex?: number): void {
    this.selectedItem =
      this.selectedItem === menuIndex && !subMenuIndex ? undefined : menuIndex;

    // A real submenu click (Table 1/Table 2, General DQA/CCVA Errors,
    // etc.) is the only thing that marks a submenu "active" - clicking
    // the main menu header above it only expands/collapses the list (see
    // the template's [routerLink], which no longer navigates for a menu
    // item that owns a submenu), so it must leave selectedSubMenu alone
    // rather than defaulting to the first entry every time.
    if (subMenuIndex) {
      this.selectedSubMenu = menuIndex + subMenuIndex;
    }
  }

  onLogout() {
    this.authService.logout();
  }
}
