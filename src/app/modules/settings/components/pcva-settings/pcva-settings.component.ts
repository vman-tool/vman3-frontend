import { Component, ChangeDetectionStrategy } from '@angular/core';

@Component({
  standalone: false,
  selector: 'app-pcva-settings',
  templateUrl: './pcva-settings.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './pcva-settings.component.scss'
})
export class PcvaSettingsComponent {
  selectedTab: string = "configuration";
}
