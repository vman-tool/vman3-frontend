import { Component, ChangeDetectionStrategy } from '@angular/core';

@Component({
  standalone: false,
  selector: 'app-records',
  templateUrl: './records.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './records.component.scss',
})
export class RecordsComponent {}
