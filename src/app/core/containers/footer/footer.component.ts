import { Component, ChangeDetectionStrategy, ChangeDetectorRef } from '@angular/core';
import { ConfigService } from 'app/app.service';
import { VersionService } from 'app/shared/services/version.service';

@Component({
  standalone: false,
  selector: 'app-footer',
  templateUrl: './footer.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './footer.component.scss'
})
export class FooterComponent {
  copyrightYear: number = new Date().getFullYear();
  SOFTWARE_VERSION: string = '';

  constructor(private configService: ConfigService, private versionService: VersionService, private cdr: ChangeDetectorRef) { }

  ngOnInit(){
    this.getSoftwareVersion();
  }

  getSoftwareVersion(){
    return this.versionService.getVersionService().subscribe({
        next: (response: any) => {
            this.SOFTWARE_VERSION = response;
            // Settle this immediately rather than waiting for whatever zone
            // tick happens to pick it up next - otherwise it can land between
            // that tick's check pass and its dev-mode checkNoChanges
            // verification, throwing NG0100 on _FooterComponent.
            this.cdr.detectChanges();
        }
    })
  }
}
