import { ChangeDetectorRef, Component, OnDestroy, OnInit, ChangeDetectionStrategy } from '@angular/core';
import { DiscordantsVaService } from '../../services/discordants-va/discordants-va.service';
import { GenericIndexedDbService } from 'app/shared/services/indexedDB/generic-indexed-db.service';
import { SettingConfigService } from 'app/modules/settings/services/settings_configs.service';
import { MatDialog, MatDialogConfig } from '@angular/material/dialog';
import { lastValueFrom, Subscription } from 'rxjs';
import { ViewVaComponent } from 'app/shared/dialogs/view-va/view-va.component';
import { CodeVaComponent } from '../../dialogs/code-va/code-va.component';
import { PCVAConfigurations, settingsConfigData } from 'app/modules/settings/interface';
import { OBJECTSTORE_ICD10 } from 'app/shared/constants/indexedDB.constants';
import { OBJECTKEY_ICD10_INDEXDB } from 'app/shared/constants/pcva.constants';
import { MatSnackBar } from '@angular/material/snack-bar';
import { assign_coder_chat_name } from '../../helpers/discordants-chats.helpers';
import { PcvaSettingsService } from 'app/modules/settings/services/pcva-settings.service';
import { smartSearchFilter } from 'app/shared/utils/smart-search.util';

@Component({
  standalone: false,
  selector: 'app-discordants-va',
  templateUrl: './discordants-va.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './discordants-va.component.scss'
})
export class DiscordantsVaComponent implements OnInit, OnDestroy {
  current_user: any;
  loadingData: boolean = false;
  headers?: string[];
  fieldsMapping: any;
  icdCodes: any;

  // Fetched whole (unpaginated), once - searched/paginated entirely
  // client-side below, same pattern as the other PCVA list pages. This also
  // fixes the pre-existing "total records for pagination" TODO, since
  // totalFiltered is now computed locally instead of relying on a
  // server-reported total.
  private allDiscordants: any[] = [];
  displayedVas: any[] = [];
  totalFiltered: number = 0;
  searchTerm: string = '';
  private discordantsSub?: Subscription;

  pageNumber: number = 0;
  pageSizeOptions = [10, 20, 50, 100]
  limit: number = 10;

  pcvaSettings?: PCVAConfigurations;


  constructor(
      private discordantsVaService: DiscordantsVaService,
      public dialog: MatDialog,
      private genericIndexedDbService: GenericIndexedDbService,
      private settingConfigService: SettingConfigService,
      private pcvaSettingsService: PcvaSettingsService,
      private snackBar: MatSnackBar,
      private cdr: ChangeDetectorRef
    ) {}

   notificationMessage(message: string): void {
    this.snackBar.open(`${message}`, 'close', {
      horizontalPosition: 'end',
      verticalPosition: 'top',
      duration: 3 * 1000,
    });
  }


  ngOnInit(){
    this.current_user = JSON.parse(localStorage.getItem('current_user') || "")
    this.loadDiscordants()
    this.loadSettings()
    this.loadPCVASettings()
  }

  ngOnDestroy(): void {
    this.discordantsSub?.unsubscribe();
  }

  async loadSettings(){
    if(!this.icdCodes){
      const codes = await this.genericIndexedDbService.getDataObjectStore(OBJECTSTORE_ICD10, OBJECTKEY_ICD10_INDEXDB);
      this.icdCodes = codes?.value;
    }

    this.fieldsMapping ? this.fieldsMapping : this.settingConfigService.getSettingsConfig().subscribe({
      next: (response: settingsConfigData | null) => {
        if (response != null) {
          this.fieldsMapping = response.field_mapping
        }
      },
      error: (error: any) => console.error('Error fetching settings config:', error)
    });
  }

  loadPCVASettings(){
    this.pcvaSettingsService.getPCVAConfigurations().subscribe({
      next: (response: any) => {
        this.pcvaSettings = response?.data;
      }
    })
  }

  loadDiscordants() {
    this.loadingData = true
    this.discordantsSub?.unsubscribe();
    this.discordantsSub = this.discordantsVaService.getDiscordants(
        { paging: false },
        undefined,
        this.current_user?.uuid
      ).subscribe({
        next: (response: any) => {
          this.allDiscordants = response?.data ?? [];
          if (!this.headers) {
            this.headers = this.allDiscordants[0]
              ? Object.keys(this.allDiscordants[0]).filter((column: string) => column.toLowerCase() !== 'id' && column.toLowerCase() !== 'assignments')
              : [];
          }
          this.loadingData = false;
          this.applySearchAndPaging();
          this.cdr.detectChanges();
        },
        error: () => {
          this.allDiscordants = [];
          this.loadingData = false;
          this.applySearchAndPaging();
          this.cdr.detectChanges();
        },
      });
    }

    // Bound to the shared <app-smart-search> box's (searchChange) output,
    // which already debounces internally - this just applies the term.
    onSmartSearch(term: string): void {
      this.searchTerm = term;
      this.pageNumber = 0;
      this.applySearchAndPaging();
      this.cdr.detectChanges();
    }

    private applySearchAndPaging(): void {
      const filtered = smartSearchFilter(this.allDiscordants, this.headers ?? [], this.searchTerm);
      this.totalFiltered = filtered.length;
      const start = this.pageNumber * this.limit;
      this.displayedVas = filtered.slice(start, start + this.limit);
    }

    onOpenVA(va: any){
        let dialogConfig = new MatDialogConfig();
        dialogConfig.autoFocus = true;
        dialogConfig.width = "95vw";
        dialogConfig.height = "90vh";
        dialogConfig.panelClass = "cdk-overlay-pane"
        dialogConfig.data = {
          va: va,
        }
        this.dialog.open(ViewVaComponent, dialogConfig)
      }

    async onResolveDiscorant(va: any){
      const discordantData: any = await lastValueFrom(this.discordantsVaService.getDiscordantMessages(va));
      if(discordantData?.data?.coded && discordantData?.data?.discordants){
        let dialogConfig = new MatDialogConfig();
        dialogConfig.autoFocus = true;
        dialogConfig.width = "95vw";
        dialogConfig.height = "90vh";
        dialogConfig.panelClass = "cdk-overlay-pane"
        dialogConfig.data = {
          va: va,
          current_user: this.current_user,
          icdCodes: this.icdCodes?.map((code: any) => {
            return {
              label: `${code?.code} - ${code?.name}`,
              value: code?.uuid,
              code: code?.code,
              name: code?.name,
            }
          }),
          fieldsMapping: this.fieldsMapping,
          codedData: discordantData?.data?.coded,
          messages: discordantData?.data?.messages,
          discordants: discordantData?.data?.discordants,
          coders: assign_coder_chat_name(discordantData?.data?.coders),
          allowChat: true,
          showOtherCodersWork: this.pcvaSettings?.showOtherCodersWork
        }
        this.dialog.open(CodeVaComponent, dialogConfig).afterClosed().subscribe((response: any) => {
          if(response){
            this.loadDiscordants();
          }
        })
      } else {
        this.notificationMessage("This VA record failed to get coding results!")
      }
    }

    onPageChange(event: any) {
      this.pageNumber = event?.pageIndex ?? 0;
      this.limit = Number(event?.pageSize ?? this.limit);
      this.applySearchAndPaging();
    }

}
