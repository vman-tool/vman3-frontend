import {
  Component,
  OnDestroy,
  OnInit,
  ChangeDetectionStrategy
} from '@angular/core';
import { SettingConfigService } from '../../../modules/settings/services/settings_configs.service';
import { settingsConfigData, SystemImages } from '../../../modules/settings/interface';
import { MatSnackBar } from '@angular/material/snack-bar';
import { ConfigService } from 'app/app.service';

@Component({
  standalone: false,
  selector: 'app-body',
  templateUrl: './body.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './body.component.scss',
})
export class BodyComponent implements OnInit, OnDestroy {
  sidebarHidden: boolean = false;
  page_title = 'Ministry of Health Tanzania';
  page_subtitle?: string = 'Ministry of Health Tanzania';
  app_name = 'Verbal Autospy Management Tool';

  systemImages: SystemImages = {};


  constructor(
    private settingsConfigsService: SettingConfigService,
    private configService: ConfigService,
    private snackBar: MatSnackBar

  ) {}
  ngOnInit(): void {
    this.loadSystemImages();
    this.initial();
  }

  initial() {
    this.settingsConfigsService
      .getSettingsConfig(true)
      .subscribe((config: settingsConfigData | null) => {
        // ODK API config is deliberately NOT required here - a deployment
        // that only ever uploads CSV/xForm data has no reason to fill in
        // that tab, and shouldn't be treated as "unconfigured" for it.
        if (
          config &&
          Object.keys(config.system_configs).length &&
          Object.keys(config.field_mapping).length
        ) {
          this.app_name = config.system_configs.app_name;
          this.page_title = config.system_configs.page_title;
          this.page_subtitle = config.system_configs.page_subtitle;
        } else {
          this.snackBar.open(
            'Please configure the system settings first!',
            'Close',
            {
              horizontalPosition: 'end',
              verticalPosition: 'top',
              duration: 3000,
            }
          );
        }
      });

    // catchError(() => {
    //   this.snackBar.open(
    //     'Unable to verify system settings. Please try again later.',
    //     'Close',
    //     {
    //       horizontalPosition: 'end',
    //       verticalPosition: 'top',
    //       duration: 3000,
    //     }
    //   );
    //   return false;
    // })
    // );
  }

  loadSystemImages(){
    this.settingsConfigsService.getSystemImages().subscribe(
      {
        next: async (response: any) => {
          if(response?.data?.length > 0){
            this.systemImages = response?.data[0]
          }
          this.updateSystemImages()
        },
        error: (error) => {
          console.log("Failed to load system images")
        }
      }
    )
  }

  private updateSystemImages(){
    if(this.systemImages === null || this.systemImages?.logo === null || !this.systemImages?.logo){
      this.systemImages = {
        ...this.systemImages,
        logo: '../../../../assets/images/vman_logo.svg'
      }
    } else {
      this.systemImages = {
        ...this.systemImages,
        logo: this.configService.BASE_URL+ this.systemImages?.logo
      }
    }
    
  }


  Openbar(e: any) {
    e.stopPropagation();
    this.sidebarHidden = !this.sidebarHidden;
  }

  ngOnDestroy(): void {
  }
}
