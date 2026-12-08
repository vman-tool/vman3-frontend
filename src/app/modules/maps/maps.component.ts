import { Component, OnInit, ChangeDetectionStrategy } from '@angular/core';

@Component({
  standalone: false,
  selector: 'app-map',
  templateUrl: './maps.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrls: ['./maps.component.scss'],
})
export class MapsComponent {}
