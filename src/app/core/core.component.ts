import { Component, OnDestroy, ChangeDetectionStrategy } from '@angular/core';
import { UserActivityService } from './services/user-activity/user-activity.service';

@Component({
  standalone: false,
  selector: 'app-core',
  templateUrl: './core.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './core.component.scss'
})
export class CoreComponent implements OnDestroy {
  constructor(
    private userActivityService: UserActivityService
  ){}

  ngOnInit(){
    this.userActivityService.startIdleTimer();
  }

  ngOnDestroy(){
    this.userActivityService.stopIdleTimer();
  }
}
